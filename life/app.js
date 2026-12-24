// Pages namespace - must be declared before page scripts load
const PAGES = {};

// Where a sub-tab view may draw: the open sub-tab area if it shows that view, or the main area
// when the view is open as a page of its own. Anything else gets null (draw nothing).
PAGES._viewEl = (view, page) => {
  const m = document.getElementById('module-content');
  if (m) return m.dataset.view === view ? m : null;
  return (typeof APP !== 'undefined' && APP.currentPage === (page || view)) ? document.getElementById('main-content') : null;
};

// Text from the database or from typing goes through esc() before it is put into the page.
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Laith Life Manager - App Core
const APP = {
  currentPage: 'reading',
  defaultPage: 'today',
  schedule: [],
  routine: null,
  reviewRoutine: null,
  calendarRules: [],
  readingLog: [],
  yearQueue: [],
  phases: [],

  async init() {
    this.defaultPage = localStorage.getItem('llm_default_page') || 'reading';
    this._screen(`<div class="pin-title">Laith Life Manager</div><div class="pin-subtitle">Connecting...</div>`);
    if (!AUTH.init()) {
      this._screen(`
        <div class="pin-title">Laith Life Manager</div>
        <div class="pin-error" style="max-width:320px;text-align:center;line-height:1.7;">The sign-in part of the app did not load. Check your connection and try again.</div>
        <button class="btn btn-primary" onclick="location.reload()">Retry</button>`);
      return;
    }
    AUTH.onExpired = () => this.showLogin('Your session ended. Sign in again.');
    const s = await AUTH.getSession();
    if (!s) { this.showLogin(navigator.onLine === false ? 'You are offline. Connect to sign in.' : ''); return; }
    this._afterSession(false);
  },

  _screen(html) {
    const screen = document.getElementById('pin-screen');
    screen.style.display = 'flex';
    document.getElementById('app').classList.remove('visible');
    // A fresh node each time, so listeners of the previous screen are gone.
    const fresh = screen.cloneNode(false);
    fresh.innerHTML = html;
    screen.parentNode.replaceChild(fresh, screen);
    return fresh;
  },

  // ── Sign-in ────────────────────────────────────────────
  showLogin(msg) {
    if (document.getElementById('login-form')) {
      if (msg) document.getElementById('login-err').textContent = msg;
      return;
    }
    this.closeModal();
    this._screen(`
      <div class="pin-title">Laith Life Manager</div>
      <div class="pin-subtitle">Sign in</div>
      <form id="login-form" style="width:min(320px,86vw);display:flex;flex-direction:column;gap:0.7rem;">
        <input type="email" id="login-email" placeholder="Email" autocomplete="username" autocapitalize="none" spellcheck="false" style="font-size:16px;min-height:44px;">
        <input type="password" id="login-pass" placeholder="Password" autocomplete="current-password" style="font-size:16px;min-height:44px;">
        <button class="btn btn-primary" id="login-btn" type="submit" style="justify-content:center;min-height:44px;">Sign in</button>
        <div class="pin-error" id="login-err" style="min-height:1.2em;text-align:center;">${esc(msg || '')}</div>
      </form>`);
    let busy = false;
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const er = document.getElementById('login-err');
      const email = (document.getElementById('login-email').value || '').trim();
      const pass = document.getElementById('login-pass').value || '';
      if (!email || !pass) { er.textContent = 'Enter your email and password.'; return; }
      busy = true; er.textContent = 'Signing in...';
      try {
        await AUTH.signIn(email, pass);
        this._afterSession(true);
      } catch (err) {
        er.textContent = (err && err.message) || String(err);
        busy = false;
      }
    });
  },

  // Only the Owner of the Personal area may use this app (same rule as Omni). The database
  // rules are the real lock; this keeps the app itself private. The answer is remembered,
  // so a failed check (no connection) is not treated as a "no".
  async _isOwner() {
    try {
      const s = AUTH.session;
      if (!s) return false;
      const hs = await DB.query('households', { select: 'id', filter: { name: 'Personal' } });
      let ok = false;
      if (hs[0]) {
        const ms = await DB.query('members', { select: 'role_id', filter: { household_id: hs[0].id, user_id: s.user.id } });
        if (ms[0]) {
          const rr = await DB.query('roles', { select: 'name', filter: { id: ms[0].role_id } });
          ok = !!(rr[0] && rr[0].name === 'Owner');
        }
      }
      try { localStorage.setItem('life_owner_ok', ok ? '1' : '0'); } catch (e) {}
      return ok;
    } catch (e) {
      try { return localStorage.getItem('life_owner_ok') === '1'; } catch (_) { return false; }
    }
  },

  _forget() {
    try { ['life_owner_ok', 'life_pin_h', 'llm_last_unlock', 'llm_feed_hash'].forEach(k => localStorage.removeItem(k)); } catch (e) {}
  },

  async _afterSession(fresh) {
    let known = false;
    try { known = localStorage.getItem('life_owner_ok') === '1'; } catch (e) {}
    if (known && !fresh) {
      // Known owner on this device: open now, check in the background.
      this._isOwner().then(async ok => {
        if (ok) return;
        await AUTH.signOut(); this._forget();
        this.showLogin('This app is for Laith only.');
      }).catch(() => {});
    } else {
      this._screen(`<div class="pin-title">Laith Life Manager</div><div class="pin-subtitle">Checking...</div>`);
      if (!(await this._isOwner())) {
        await AUTH.signOut(); this._forget();
        this.showLogin('This app is for Laith only.');
        return;
      }
    }
    if (fresh) localStorage.removeItem('llm_last_unlock');   // a fresh sign-in always asks for the PIN once
    this.checkPin();
  },

  async signOut() {
    if (!confirm('Sign out of Life Manager on this device? You will need your email and password to sign in again.')) return;
    await AUTH.signOut();
    this._forget();
    location.reload();
  },

  // ── PIN (screen lock after sign-in) ────────────────────
  // One 6-digit PIN per person, shared by every app, kept in the database (never in this page).
  checkPin() {
    const lastUnlock = parseInt(localStorage.getItem('llm_last_unlock')) || 0;
    const windowMs = CONFIG.app.pinLockAfterDays * 24 * 60 * 60 * 1000;
    if (lastUnlock && (Date.now() - lastUnlock) <= windowMs) { this.unlock(); return; }
    this.showPin('unlock');
  },

  async _sha(text) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
  },
  async _pinKeep(p) { try { localStorage.setItem('life_pin_h', await this._sha('life:' + p)); } catch (e) {} },

  // 'ok' | 'bad' | 'nopin' | 'locked' | 'denied' | 'offline'
  async _pinVerify(p) {
    try { return await DB.rpc('verify_pin', { p }); }
    catch (e) { if (e && e.status === 401) return 'denied'; }
    // The database could not be reached: compare with the last PIN that was accepted on this device.
    let saved = null, h = null;
    try { saved = localStorage.getItem('life_pin_h'); h = await this._sha('life:' + p); } catch (e) {}
    if (saved && h && saved === h) return 'ok';
    return saved ? 'bad' : 'offline';
  },

  showPin(mode, changing) {
    const HINT = {
      unlock: 'Enter your PIN',
      old: 'Enter your current PIN',
      setup: changing ? 'Choose your new 6-digit PIN' : 'Set a 6-digit PIN',
      confirm: 'Type it again to confirm'
    };
    const screen = this._screen(`
      <div class="pin-title">Laith Life Manager</div>
      <div class="pin-subtitle" id="pin-hint">${HINT[mode]}</div>
      <div class="pin-dots" id="pin-dots">${[0,1,2,3,4,5].map(() => '<div class="pin-dot"></div>').join('')}</div>
      <div class="pin-keypad">
        ${[1,2,3,4,5,6,7,8,9,changing ? '✕' : '',0,'⌫'].map(k =>
          `<button class="pin-key${k === '⌫' || k === '✕' ? ' del' : ''}" data-key="${k}" ${k === '✕' ? 'aria-label="Cancel"' : ''}>${k}</button>`
        ).join('')}
      </div>
      <div class="pin-error" id="pin-error"></div>
      ${changing ? '' : '<button class="btn btn-secondary btn-sm" id="pin-signout" style="min-height:40px;">Sign out</button>'}
    `);
    let entry = '', first = '', oldPin = null, busy = false;
    const dots = () => screen.querySelectorAll('.pin-dot').forEach((d, i) => d.classList.toggle('filled', i < entry.length));
    const say = (msg, nextMode) => {
      document.getElementById('pin-error').textContent = msg || '';
      entry = ''; dots();
      if (nextMode) { mode = nextMode; first = ''; document.getElementById('pin-hint').textContent = HINT[mode]; }
    };
    const done = () => {
      localStorage.setItem('llm_last_unlock', Date.now().toString());
      if (changing) { this._back(); this.notify('PIN changed ✓ (it applies to every app)', 'success'); }
      else this.unlock();
    };
    const handle = async () => {
      if (busy) return; busy = true;
      const p = entry;
      try {
        if (mode === 'unlock' || mode === 'old') {
          const v = await this._pinVerify(p);
          if (v === 'ok') {
            await this._pinKeep(p);
            if (mode === 'old') { oldPin = p; say('', 'setup'); }
            else done();
          }
          else if (v === 'nopin') { oldPin = null; say('', 'setup'); }
          else if (v === 'locked') say('Too many tries. Wait 5 minutes.');
          else if (v === 'denied') { this.showLogin('Please sign in first.'); }
          else if (v === 'offline') say('Cannot check the PIN. Go online once first.');
          else say('Incorrect PIN');
        } else if (mode === 'setup') {
          first = p; entry = ''; dots(); mode = 'confirm';
          document.getElementById('pin-error').textContent = '';
          document.getElementById('pin-hint').textContent = HINT.confirm;
        } else {
          if (p !== first) { say('PINs did not match', 'setup'); return; }
          let res;
          try { res = await DB.rpc('set_pin', { old_pin: oldPin, new_pin: p }); } catch (e) { res = 'no connection'; }
          if (res === 'ok') { await this._pinKeep(p); done(); }
          else if (res === 'bad_old') say('Current PIN was wrong', 'old');
          else if (res === 'locked') say('Too many tries. Wait 5 minutes.', 'setup');
          else say('Could not save the PIN (' + res + ')', 'setup');
        }
      } finally { busy = false; }
    };
    screen.addEventListener('click', (e) => {
      if (e.target.id === 'pin-signout') { this.signOut(); return; }
      const key = e.target.dataset ? e.target.dataset.key : undefined;
      if (key === undefined || key === '' || busy) return;
      if (key === '✕') { this._back(); return; }
      if (key === '⌫') { entry = entry.slice(0, -1); dots(); document.getElementById('pin-error').textContent = ''; return; }
      if (entry.length >= 6) return;
      entry += key; dots();
      if (entry.length === 6) setTimeout(handle, 80);
    });
  },

  // Back to the app without reloading it (after changing the PIN, or cancelling that).
  _back() {
    document.getElementById('pin-screen').style.display = 'none';
    document.getElementById('app').classList.add('visible');
  },

  changePin() { this.showPin('old', true); },

  unlock() {
    localStorage.setItem('llm_last_unlock', Date.now().toString());
    document.getElementById('pin-screen').style.display = 'none';
    const app = document.getElementById('app');
    app.classList.add('visible');
    this.loadApp();
  },

  lock() {
    localStorage.removeItem('llm_last_unlock');
    this.showPin('unlock');
  },

  // ── App Load ───────────────────────────────────────────
  async loadApp() {
    this.renderShell();
    await this.loadData();
    this.navigate(this.defaultPage);
  },

  renderShell() {
    document.getElementById('app').innerHTML = `
      <header>
        <div class="header-left">
          <span class="app-logo">Laith <span>Life Manager</span></span>
        </div>
        <div class="header-right">
          <button class="icon-btn" id="btn-star" title="Set as default page">☆</button>
          <button class="icon-btn" id="btn-settings" title="Settings">⚙</button>
          <button class="icon-btn" id="btn-lock" title="Lock app">⏻</button>
        </div>
      </header>
      <div id="info-bar" style="display:none;"></div>
      <nav id="main-nav">
        <div class="nav-item" data-page="reading">Reading</div>
        <div class="nav-item" data-page="books">Books</div>
        <div class="nav-item" data-page="films">Films</div>
        <div class="nav-item" data-page="courses">Courses</div>
        <div class="nav-item" data-page="lists">Lists</div>
        <div class="nav-item" data-page="settings">Settings</div>
      </nav>
      <main id="main-content">
        <div class="loading"><div class="spinner"></div>Loading...</div>
      </main>

      <!-- bottom nav is in index.html -->
    `;

    document.getElementById('btn-lock').addEventListener('click', () => this.lock());
    document.getElementById('btn-settings').addEventListener('click', () => this.navigate('settings'));
    document.getElementById('btn-star').addEventListener('click', () => this.setDefaultPage());
    // Coming back to the app (another device may have changed things): reload if older than 60 s.
    if (!this._visBound) {
      this._visBound = true;
      document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState !== 'visible' || !this._loaded) return;
        if (Date.now() - (this._loadedAt || 0) < 60000) return;
        if (document.querySelector('.modal-overlay.visible, .modal.visible')) return;
        await this.loadData();
        this.rerender();
      });
    }

    document.getElementById('main-nav').addEventListener('click', (e) => {
      const page = e.target.closest('[data-page]')?.dataset.page;
      if (page) this.navigate(page);
    });

    this.initInfoBar();
    this.initTheme();
    // bottom nav wired in index.html
  },

  async initTheme() {
    // Instant apply from localStorage, then confirm from Supabase
    const local = localStorage.getItem('llm_theme');
    if (local && local !== 'default') {
      document.documentElement.setAttribute('data-theme', local);
    }
    try {
      const saved = await DB.getSetting('theme');
      if (saved && saved !== 'default') {
        document.documentElement.setAttribute('data-theme', saved);
        localStorage.setItem('llm_theme', saved);
      } else if (saved === 'default') {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('llm_theme', 'default');
      }
    } catch(e) { /* theme is cosmetic, fail silently */ }
  },

  applyTheme(theme) {
    if (theme === 'default') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', theme);
    }
    localStorage.setItem('llm_theme', theme);
    DB.setSetting('theme', theme);
  },

  async initInfoBar() {
    const bar = document.getElementById('info-bar');
    if (!bar) return;
    // Check localStorage first for instant display, then verify with Supabase
    const localShow = localStorage.getItem('llm_show_info_bar');
    if (localShow === 'true') {
      bar.style.display = 'flex';
      await this.updateInfoBarFull();
    }
    const showBar = await DB.getSetting('show_info_bar');
    if (showBar === 'true') {
      localStorage.setItem('llm_show_info_bar', 'true');
      bar.style.display = 'flex';
      document.body.classList.add('info-bar-visible');
      // Calculate nav top = header(52) + info bar height
      const barH = bar.offsetHeight || 52;
      document.documentElement.style.setProperty('--nav-top', (52 + barH) + 'px');
      await this.updateInfoBarFull();
      if (!this._infoBarInterval) {
        this._infoBarInterval = setInterval(() => this.updateInfoBar(bar, this._infoBarBirthday), 1000);
      }
    } else {
      localStorage.setItem('llm_show_info_bar', 'false');
      bar.style.display = 'none';
      document.body.classList.remove('info-bar-visible');
      document.documentElement.style.setProperty('--nav-top', '52px');
    }
  },

  async updateInfoBarFull() {
    const bar = document.getElementById('info-bar');
    if (!bar || bar.style.display === 'none') return;
    const birthday = await DB.getSetting('birthday') || '1993-12-30';
    const zonesRaw = await DB.getSetting('timezones') || JSON.stringify([
      { label: 'JO', tz: 'Asia/Amman', primary: true },
      { label: 'CN', tz: 'Asia/Shanghai', primary: false }
    ]);
    let zones = [];
    try { zones = JSON.parse(zonesRaw); } catch(e) { zones = []; }
    this._infoBarZones = zones;
    this._infoBarBirthday = birthday;
    this.updateInfoBar(bar, birthday);
  },

  updateInfoBar(bar, birthday) {
    const now = new Date();
    const zones = this._infoBarZones || [
      { label: 'JO', tz: 'Asia/Amman', primary: true },
      { label: 'CN', tz: 'Asia/Shanghai', primary: false }
    ];
    const bday = new Date(birthday || '1993-12-30');
    const age = Math.floor((now - bday) / (365.25 * 24 * 60 * 60 * 1000));
    const dateStr = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

    const clockHTML = zones.map(z => {
      const time = new Intl.DateTimeFormat('en-GB', {
        timeZone: z.tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).format(now);
      return z.primary
        ? `<div class="info-bar-clock primary"><span class="info-bar-label">${z.label}</span><span class="info-bar-time-primary">${time}</span></div>`
        : `<div class="info-bar-clock secondary"><span class="info-bar-label">${z.label}</span><span class="info-bar-time-secondary">${time}</span></div>`;
    }).join('<div class="info-bar-sep">·</div>');

    bar.innerHTML = `
      ${clockHTML}
      <div class="info-bar-sep">·</div>
      <div class="info-bar-clock secondary"><span class="info-bar-label">Date</span><span class="info-bar-time-secondary">${dateStr}</span></div>
      <div class="info-bar-sep">·</div>
      <div class="info-bar-clock secondary"><span class="info-bar-label">Age</span><span class="info-bar-time-secondary">${age}</span></div>
    `;
  },

  async loadData() {
    try {
      const year = new Date().getFullYear();
      let settings;
      let workHolidays;
      [this.routine, this.reviewRoutine, this.calendarRules, this.yearQueue, this.readingLog, settings, workHolidays] = await Promise.all([
        DB.getDefaultRoutine(),
        DB.getReviewRoutine(),
        DB.getCalendarRules(),
        DB.getQueueFrom(year),
        DB.getReadingLog(),
        DB.query('app_settings'),
        DB.getWorkHolidays().catch(() => [])
      ]);
      this.workHolidays = workHolidays || [];

      this.settings = {};
      (settings || []).forEach(r => { this.settings[r.key] = r.value; });
      const ws = parseInt(this.settings.week_start);
      SCHEDULER.weekStart = (ws >= 0 && ws <= 6) ? ws : 1;
      try { this.holidayChoices = JSON.parse(this.settings.work_holidays || '{}') || {}; } catch (e) { this.holidayChoices = {}; }

      // ── The reading plan is fixed in place: each started book has an anchor ──
      let plan = null;
      try { plan = this.settings.reading_plan ? JSON.parse(this.settings.reading_plan) : null; } catch (e) { plan = null; }
      const firstRun = !plan || !plan.anchors;
      this.plan = firstRun ? { v: 1, anchors: {}, week: null, undo: null } : plan;
      const before = JSON.stringify(this.plan);

      // New Year: unfinished books of the year just ended move to the top of the new year.
      // The first time this version runs it only records the year (older lists are left alone).
      if (this.plan.carriedYear == null) this.plan.carriedYear = year;
      else if (this.plan.carriedYear < year) {
        await this._carryOver(year);
        this.yearQueue = await DB.getQueueFrom(year);
      }

      const queueIds = this.yearQueue.map(q => q.id);
      this.phases = await DB.getBookPhases(queueIds);

      if (this.yearQueue.length) {
        const live = new Set(queueIds);
        Object.keys(this.plan.anchors).forEach(id => { if (!live.has(id)) delete this.plan.anchors[id]; });
      }
      this._buildSchedule();
      if (!firstRun && this._healOverlaps()) this._buildSchedule();
      this._ensureAnchors(firstRun);
      const today = SCHEDULER.formatDate(new Date());
      if (firstRun) this.plan.week = SCHEDULER.weekStartOf(today);
      else if (this._weeklyReplan()) {
        // A book moved forward: the books after it wait for it again (not run alongside it).
        this._buildSchedule();
        if (this._healOverlaps()) { this._buildSchedule(); this._ensureAnchors(false); }
      }
      if (this.plan.undo && this.plan.undo.day !== today) this.plan.undo = null;
      this._buildSchedule();
      this._loaded = true;
      this._loadedAt = Date.now();

      if (JSON.stringify(this.plan) !== before) await this._savePlan();
      if (!this._flushing && this._queue().length && await this._flushQueue()) { await this.loadData(); return; }
      this._reconcilePointers();
      this.syncOmniFeed();

      // Sync books.status to match actual schedule — fixes stale "reading" labels
      this._syncBookStatuses().catch(() => {});
      // Auto-assign main book if none set
      this._ensureMainBook().catch(() => {});
    } catch (e) {
      this._loaded = false;
      this.notify('Failed to load data: ' + e.message, 'error');
    }
  },

  async refreshData() {
    await this.loadData();
  },

  // Reload only when the data is older than maxAge (default 60 s). Pages call this instead of
  // reloading every table each time they are shown.
  async ensureFresh(maxAge = 60000) {
    if (!this._loaded || !this._loadedAt || Date.now() - this._loadedAt > maxAge) await this.loadData();
  },

  // Two books in the queue that were both started on the same days by mistake: the one lower in
  // the list goes back to waiting its turn, if nothing has been read in it yet.
  _healOverlaps() {
    let prevEnd = null, changed = false;
    // Finished books whose review is still planned count too: the next book waits for the review.
    const queued = this.schedule.filter(s => s.anchored && !s.pinnedStartDate && (!s.closed || (s.plan || []).length))
      .sort((x, y) => (x.year - y.year) || (x.position - y.position));
    for (const s of queued) {
      const a = this.plan.anchors[s.queueId];
      // Not read since its plan began. Pages read ahead before that day don't count: the book
      // still waits its turn, and picks up after the pages already read.
      const untouched = a &&
        !this.readingLog.some(l => l.book_id === s.bookId && l.date >= a.date && !SCHEDULER.isSummary(l));
      // A start date you picked on purpose (to read two at once) is left alone.
      if (prevEnd && s.readStart <= prevEnd && untouched && !a.chosen) {
        delete this.plan.anchors[s.queueId];
        changed = true;
        continue;
      }
      if (!prevEnd || s.reviewEnd > prevEnd) prevEnd = s.reviewEnd;
    }
    return changed;
  },

  // Move the unfinished books of last year's list to the top of this year's list.
  async _carryOver(year) {
    const prev = year - 1;
    const res = await fetch(`${DB.url}/rest/v1/yearly_queue?year=eq.${prev}&order=position.asc&select=*,book:books(*)`, { headers: DB.headers() });
    if (!res.ok) throw new Error('carry-over: ' + await res.text());
    const left = (await res.json()).filter(q => !q.completed_date && q.book && q.book.status !== 'completed');
    const now = this.yearQueue.filter(q => q.year === year).sort((a, b) => (a.position || 0) - (b.position || 0));
    const titles = [];
    let pos = 1;
    for (const q of left) {
      const dup = now.find(n => n.book_id === q.book_id);
      if (dup) {
        await DB.delete('yearly_queue', dup.id);
        now.splice(now.indexOf(dup), 1);
      }
      await DB.update('yearly_queue', q.id, { year, position: pos++ });
      this.plan.carried = this.plan.carried || {};
      this.plan.carried[q.id] = prev;
      titles.push(q.book.title);
    }
    for (const n of now) await DB.update('yearly_queue', n.id, { position: pos++ });
    this.plan.carriedYear = year;
    if (titles.length) this.plan.carryNote = { day: SCHEDULER.formatDate(new Date()), from: prev, titles };
  },

  planCtx() { return { anchors: (this.plan && this.plan.anchors) || {}, log: this.readingLog }; },

  _buildSchedule() {
    this.schedule = SCHEDULER.buildYearSchedule(
      this.yearQueue, this.phases, this.routine, this.reviewRoutine, this.calendarRules,
      new Date().getFullYear(), this.planCtx()
    );
  },

  async _savePlan() {
    try { await DB.setSetting('reading_plan', JSON.stringify(this.plan)); return true; }
    catch (e) { this.notify('Could not save the reading plan: ' + e.message, 'error'); return false; }
  },

  // Give every book that has reached its start date a fixed anchor (date + first page).
  _ensureAnchors(firstRun) {
    const today = SCHEDULER.formatDate(new Date());
    const ws = SCHEDULER.weekStartOf(today);
    const yearStart = today.slice(0, 4) + '-01-01';
    let made = false;
    for (let pass = 0; pass < 8; pass++) {
      let again = false;
      for (const s of this.schedule) {
        if (s.anchored || s.closed || s.readStart > today) continue;
        const q = this.yearQueue.find(x => x.id === s.queueId);
        if (!q) continue;
        const total = parseInt(s.pages) || 200;
        const date = (!firstRun && s.readStart >= ws) ? s.readStart : today;
        const from = (firstRun && q.started_date) || yearStart;
        const a = { date, since: from, page: Math.max(parseInt(q.start_page) || 1, parseInt(q.current_page) || 1) };
        if (firstRun) {
          // Take the true position from the log as well: the two apps used to disagree on it.
          let mx = 0, rmx = 0, recentReview = false;
          const recent = SCHEDULER.addDays(today, -21);
          for (const l of this.readingLog) {
            if (l.book_id !== s.bookId || l.date < from) continue;
            const v = parseInt(l.current_page_after) || 0;
            if (l.is_review) { if (l.date >= recent) { recentReview = true; if (v > rmx) rmx = v; } }
            else if (v > mx) mx = v;
          }
          a.page = Math.max(a.page, mx + 1);
          if (a.page > total && recentReview && rmx < total) { a.rdate = today; a.rpage = rmx + 1; }
        }
        this.plan.anchors[q.id] = a;
        made = again = true;
      }
      if (!again) break;
      this._buildSchedule();
    }
    return made;
  },

  // Once per week, on the first load on or after the week's first day: anything still unread
  // from before this week moves the plan (and so every later book) forward. Nothing else does.
  _weeklyReplan() {
    const today = SCHEDULER.formatDate(new Date());
    const W = SCHEDULER.weekStartOf(today);
    if (this.plan.week === W) return false;
    const prev = JSON.parse(JSON.stringify(this.plan.anchors));
    const moved = [];
    for (const s of this.schedule) {
      if (!s.anchored || !SCHEDULER.olderOpen(s).length) continue;
      this._reanchor(s, today);
      moved.push(s.title);
    }
    this.plan.week = W;
    this.plan.undo = moved.length ? { day: today, anchors: prev, moved } : null;
    return true;
  },

  _reanchor(s, date) {
    const a = this.plan.anchors[s.queueId];
    if (!a) return;
    const total = parseInt(s.pages) || 200;
    if (!s.closed && s.furthest < total) {
      this.plan.anchors[s.queueId] = { date, since: a.since || a.date, page: s.furthest + 1 };
    } else {
      a.rdate = date; a.rpage = Math.min(total, s.reviewFurthest + 1);
    }
  },

  async undoReplan() {
    if (!this.plan || !this.plan.undo) return;
    this.plan.anchors = this.plan.undo.anchors;
    this.plan.undo = null;
    if (await this._savePlan()) this.notify('Plan put back where it was', 'success');
    await this.refreshData();
    this.rerender();
  },

  // Move one book's plan so that it starts again from today (or tomorrow, if today is already read).
  async replanBook(queueId) {
    const s = this.schedule.find(x => x.queueId === queueId);
    if (!s || !s.anchored) return;
    const today = SCHEDULER.formatDate(new Date());
    const readToday = this.readingLog.some(l => l.book_id === s.bookId && l.date === today && !SCHEDULER.isSummary(l));
    this._reanchor(s, readToday ? SCHEDULER.addDays(today, 1) : today);
    this.plan.undo = null;
    if (await this._savePlan()) this.notify('Plan moved ✓', 'success');
    await this.refreshData();
    this.rerender();
  },

  // yearly_queue.current_page is kept at "furthest page + 1" so both apps read the same position.
  _reconcilePointers() {
    for (const s of this.schedule) {
      if (!s.anchored || s.closed) continue;
      const q = this.yearQueue.find(x => x.id === s.queueId);
      if (!q || parseInt(q.current_page) === s.currentPage) continue;
      q.current_page = s.currentPage;
      DB.update('yearly_queue', q.id, { current_page: s.currentPage })
        .catch(e => this.notify('Could not save the current page: ' + e.message, 'error'));
    }
  },

  // Record reading up to a page. Progress is the furthest page, so one entry can close
  // several plan days (catching up) or future days (reading ahead).
  async logReading({ queueId, toPage, isReview = false, date, notes = '', planned = null, fromQueue = false }) {
    const s = this.schedule.find(x => x.queueId === queueId);
    if (!s) return false;
    const today = SCHEDULER.formatDate(new Date());
    if (!date || date > today) date = today;
    const total = parseInt(s.pages) || 200;
    toPage = Math.min(total, parseInt(toPage) || 0);
    const beforePage = isReview ? s.reviewFurthest : s.furthest;
    const delta = toPage - beforePage;
    if (delta <= 0) { if (!fromQueue) this.notify('Already logged up to p.' + beforePage, 'warning'); return false; }
    const existing = this.readingLog.find(l =>
      l.date === date && l.book_id === s.bookId && !!l.is_review === !!isReview && !SCHEDULER.isSummary(l));
    const entry = {
      book_id: s.bookId, date, is_review: !!isReview,
      pages_planned: (existing ? (existing.pages_planned || 0) : 0) + (planned != null ? planned : delta),
      pages_read: (existing ? (existing.pages_read || 0) : 0) + delta,
      notes: notes || (existing ? existing.notes || '' : ''),
      current_page_after: toPage
    };
    try {
      if (existing) await DB.update('reading_log', existing.id, entry);
      else await DB.insert('reading_log', entry);
    } catch (e) {
      if (!fromQueue && (e instanceof TypeError || navigator.onLine === false)) {
        // No connection: keep "reached page X" on this device. It is safe to send later,
        // because sending it twice changes nothing.
        const q = this._queue();
        q.push({ queueId, bookId: s.bookId, toPage, isReview: !!isReview, date, notes, planned, at: Date.now() });
        this._queue(q);
        this.notify('No connection. Kept on this device and sent when you are back online.', 'warning');
        return false;
      }
      if (fromQueue) throw e;
      this.notify('Not saved: ' + e.message, 'error'); return false;
    }
    if (!fromQueue) await this._afterLogChange();
    return true;
  },

  // After a reading entry is saved or deleted: re-read only the log (one request), rebuild the
  // plan here, and hand it on. Much faster than reloading every table.
  async _afterLogChange() {
    try { this.readingLog = await DB.getReadingLog(); }
    catch (e) { await this.refreshData(); return; }
    this._buildSchedule();
    this._reconcilePointers();
    this.syncOmniFeed();
  },

  _queue(set) {
    try {
      if (set) { if (set.length) localStorage.setItem('llm_q', JSON.stringify(set)); else localStorage.removeItem('llm_q'); return set; }
      const q = JSON.parse(localStorage.getItem('llm_q') || '[]');
      return Array.isArray(q) ? q : [];
    } catch (e) { return []; }
  },

  // Send waiting entries, oldest first. Stops at the first one that still cannot be sent.
  async _flushQueue() {
    let q = this._queue();
    if (!q.length || this._flushing) return false;
    this._flushing = true;
    let sent = 0;
    try {
      while (q.length) {
        const it = q[0];
        const s = this.schedule.find(x => x.queueId === it.queueId && x.bookId === it.bookId);
        const reached = s ? (it.isReview ? s.reviewFurthest : s.furthest) : Infinity;
        if (reached < it.toPage) {
          try { await this.logReading({ ...it, fromQueue: true }); }
          catch (e) {
            if (e instanceof TypeError || navigator.onLine === false) break;   // still offline
            this.notify('A waiting entry was refused and dropped: ' + e.message, 'error');
          }
          // The next waiting entry is measured against what has just been sent.
          try { this.readingLog = await DB.getReadingLog(); } catch (e) { break; }
          if (s) { if (it.isReview) s.reviewFurthest = Math.max(s.reviewFurthest, it.toPage); else s.furthest = Math.max(s.furthest, it.toPage); }
          sent++;
        }
        q = q.slice(1); this._queue(q);
      }
    } finally { this._flushing = false; }
    return sent > 0;
  },

  async deleteLog(logId) {
    try { await DB.delete('reading_log', logId); }
    catch (e) { this.notify('Not deleted: ' + e.message, 'error'); return false; }
    await this._afterLogChange();
    return true;
  },

  // ── Holidays from the Work app: suggestions only ───────
  // Choices are kept in app_settings.work_holidays: { holidayId: { rule, start, end } | { ignored, start, end } }.
  workHolidayState() {
    const today = SCHEDULER.formatDate(new Date());
    const rules = new Map((this.calendarRules || []).map(r => [r.id, r]));
    return (this.workHolidays || []).filter(h => h.end >= today).map(h => {
      const c = this.holidayChoices[h.id];
      let state = 'open';
      if (c && c.ignored) state = (c.start === h.start && c.end === h.end) ? 'ignored' : 'open';
      else if (c && c.rule) state = !rules.has(c.rule) ? 'ignored' : ((c.start === h.start && c.end === h.end) ? 'used' : 'changed');
      return { ...h, state, choice: c || null, rule: c && c.rule ? rules.get(c.rule) : null };
    }).sort((a, b) => a.start < b.start ? -1 : 1);
  },

  ruleFromWork(ruleId) {
    return Object.values(this.holidayChoices || {}).some(c => c && c.rule === ruleId);
  },

  async decideWorkHoliday(id, choice, pages) {
    const h = (this.workHolidays || []).find(x => x.id === id);
    if (!h) return false;
    const c = this.holidayChoices[id];
    try {
      if (choice === 'ignore') {
        this.holidayChoices[id] = { ignored: true, start: h.start, end: h.end };
      } else if (choice === 'update' && c && c.rule) {
        await DB.update('calendar_rules', c.rule, { start_date: h.start, end_date: h.end });
        this.holidayChoices[id] = { ...c, start: h.start, end: h.end };
      } else {
        const data = { name: `${h.name} (Work)`, start_date: h.start, end_date: h.end,
          rule_type: choice === 'set-pages' ? 'set-pages' : 'no-reading',
          max_pages_per_day: choice === 'set-pages' ? pages : null };
        const rows = await DB.insert('calendar_rules', data);
        const row = Array.isArray(rows) ? rows[0] : rows;
        this.holidayChoices[id] = { rule: row && row.id, start: h.start, end: h.end };
      }
      await DB.setSetting('work_holidays', JSON.stringify(this.holidayChoices));
      await this.refreshData();
      return true;
    } catch (e) { this.notify('Not saved: ' + e.message, 'error'); return false; }
  },

  rerender(weekOffset) {
    const main = document.getElementById('main-content');
    if (!main) return;
    if (this.currentPage === 'year') PAGES.year(main, this);
    else if (this.currentPage === 'library' || this.currentPage === 'books') this.navigate(this.currentPage);
    else if (this.currentPage === 'reading') PAGES.reading(main, this, weekOffset || 0);
  },

  // ── Hand the plan to Omni ──────────────────────────────
  // One table (omni_schedule_feed) holds the plan days Omni shows. It is rewritten in two
  // requests whenever the plan or the progress changes, and left alone when nothing changed.
  _feedRows() {
    const today = SCHEDULER.formatDate(new Date());
    const from = SCHEDULER.weekStartOf(today);
    const to = SCHEDULER.addDays(today, 60);
    const rows = [];
    for (const s of this.schedule) {
      if (!s.anchored && s.readStart > to) continue;
      const a = (this.plan.anchors || {})[s.queueId] || null;
      const since = a ? (a.since || a.date) : null;
      for (const e of (s.plan || [])) {
        if (!SCHEDULER._active(e) || e.date > to) continue;
        // Earlier weeks: only days still open are sent, so Omni can say the plan is behind.
        if (e.date < from && (!s.anchored || SCHEDULER.entryDone(s, e))) continue;
        const isReview = e.type === 'review';
        rows.push({
          date: e.date,
          type: isReview ? 'reading-review' : 'reading',
          title: s.title,
          source_app: 'life',
          source_id: s.bookId,
          meta: JSON.stringify({
            fromPage: e.fromPage, toPage: e.toPage, pagesPlanned: e.pages,
            totalPages: s.pages || null, isReview, queueId: s.queueId,
            base: a ? (isReview ? ((a.rpage || 1) - 1) : (a.page - 1)) : 0,
            running: !!s.anchored,
            since
          })
        });
      }
    }
    return rows;
  },

  async syncOmniFeed(force) {
    if (!this._loaded) return;
    if (this._feedBusy) { this._feedAgain = true; return; }
    const rows = this._feedRows();
    const hash = JSON.stringify(rows);
    let last = null;
    try { last = localStorage.getItem('llm_feed_hash'); } catch (e) {}
    if (!force && last === hash) return;
    this._feedBusy = true;
    try {
      const base = `${DB.url}/rest/v1/omni_schedule_feed`;
      const del = await fetch(`${base}?source_app=eq.life&type=in.(reading,reading-review)`,
        { method: 'DELETE', headers: DB.headers() });
      if (!del.ok) throw new Error(await del.text());
      if (rows.length) {
        const stamp = new Date().toISOString();
        const ins = await fetch(base, {
          method: 'POST',
          headers: { ...DB.headers(), 'Prefer': 'return=minimal' },
          body: JSON.stringify(rows.map(r => ({ ...r, created_at: stamp })))
        });
        if (!ins.ok) throw new Error(await ins.text());
      }
      try { localStorage.setItem('llm_feed_hash', hash); } catch (e) {}
    } catch (e) {
      try { localStorage.removeItem('llm_feed_hash'); } catch (e2) {}
      this.notify('Omni did not get the reading plan: ' + e.message, 'error');
    } finally {
      this._feedBusy = false;
      if (this._feedAgain) { this._feedAgain = false; this.syncOmniFeed(); }
    }
  },

  async _ensureMainBook() {
    // If no main book is set but books are currently reading, auto-assign first one
    const today = SCHEDULER.formatDate(new Date());
    const readingItems = this.schedule.filter(s =>
      s.readStart <= today && s.readEnd >= today
    );
    if (readingItems.length === 0) return;
    const hasMain = readingItems.some(s => s.isMain);
    if (!hasMain) {
      // Set the first reading book as main
      await DB.update('yearly_queue', readingItems[0].queueId, { is_main: true });
    }
  },

  async _syncBookStatuses() {
    const today = SCHEDULER.formatDate(new Date());
    const updates = new Map(); // book.id -> correct status

    // Books with a schedule entry: derive status from dates
    for (const s of this.schedule) {
      const qItem = this.yearQueue.find(q => q.id === s.queueId);
      if (!qItem || !qItem.book) continue;
      const book = qItem.book;
      let correctStatus;
      if (s.closed && !(s.reviewStart <= today && s.reviewEnd >= today && s.plan.length)) correctStatus = 'completed';
      else if (s.reviewEnd < today && SCHEDULER.readFinished(s))                       correctStatus = 'completed';
      else if (s.reviewEnd < today)                                                    correctStatus = 'reading';   // behind, not finished
      else if (s.reviewStart <= today && s.reviewEnd >= today)                    correctStatus = 'review';
      else if (s.readStart <= today && s.readEnd >= today)                        correctStatus = 'reading';
      else                                                                        correctStatus = 'to-read';
      if (book.status === 'completed' && correctStatus === 'to-read') continue;   // a planned re-read
      if (book.status !== correctStatus) updates.set(book.id, correctStatus);
    }

    // Books in the queue but skipped by scheduler (no pages set) — reset to to-read
    const scheduledQueueIds = new Set(this.schedule.map(s => s.queueId));
    for (const qItem of this.yearQueue) {
      if (!scheduledQueueIds.has(qItem.id) && qItem.book) {
        const book = qItem.book;
        if (book.status === 'reading' || book.status === 'review') {
          updates.set(book.id, 'to-read');
        }
      }
    }

    // Books with status=reading but not in this year's queue at all
    try {
      const allBooks = await DB.getBooks();
      const queueBookIds = new Set(this.yearQueue.map(q => q.book_id));
      for (const book of allBooks) {
        if ((book.status === 'reading' || book.status === 'review') && !queueBookIds.has(book.id)) {
          updates.set(book.id, 'to-read');
        }
      }
    } catch(e) {}

    const validStatuses = new Set(['to-read', 'reading', 'review', 'completed']);
    for (const [id, status] of updates) {
      if (validStatuses.has(status)) {
        DB.update('books', id, { status }).catch(() => {});
      }
    }
  },

  // ── Navigation ─────────────────────────────────────────
  // Sub-tab to open: the remembered default when this page is the default page and the app has
  // just opened, otherwise the one last used on this page during this visit.
  _subFor(page, fallback) {
    if (this.subTab && this.subTab.page === page) return this.subTab.tab;
    if (page === this.defaultPage) {
      try { const t = localStorage.getItem('llm_default_sub'); if (t) return t; } catch (e) {}
    }
    return fallback;
  },
  setSubTab(page, tab) {
    this.subTab = { page, tab };
    const starBtn = document.getElementById('btn-star');
    if (starBtn && page === this.currentPage) {
      let def = null; try { def = localStorage.getItem('llm_default_sub'); } catch (e) {}
      const on = page === this.defaultPage && (!def || def === tab);
      starBtn.textContent = on ? '★' : '☆';
      starBtn.classList.toggle('active', on);
    }
  },

  navigate(page) {
    this.currentPage = page;

    document.querySelectorAll('.nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.page === page);
    });
    // Highlight bottom nav
    document.querySelectorAll('#bottom-nav .bnav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.page === page);
    });

    const starBtn = document.getElementById('btn-star');
    if (starBtn) {
      starBtn.textContent = page === this.defaultPage ? '★' : '☆';
      starBtn.classList.toggle('active', page === this.defaultPage);
    }

    const main = document.getElementById('main-content');
    main.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';

    switch (page) {
      case 'reading':  PAGES.reading(main, this); break;
      case 'books':    PAGES.books(main, this, this._subFor('books', 'library')); break;
      case 'films':    PAGES.films(main, this, this._subFor('films', 'library')); break;
      case 'courses':  PAGES.courses(main, this, this._subFor('courses', 'library')); break;
      case 'lists':    PAGES.listsPage(main, this); break;
      case 'settings': PAGES.settings(main, this); break;
      case 'year':     PAGES.year(main, this); break;
      case 'library':  PAGES.library(main, this); break;
      case 'add-book': PAGES.addBook(main, this); break;
      case 'stats':    PAGES.stats(main, this); break;
      case 'notes':    PAGES.notes(main, this); break;
    }
  },

  setDefaultPage() {
    this.defaultPage = this.currentPage;
    localStorage.setItem('llm_default_page', this.currentPage);
    // Pages with sub-tabs (Books, Films, Courses) also remember which one was open.
    this.defaultSub = this.subTab && this.subTab.page === this.currentPage ? this.subTab.tab : null;
    try { if (this.defaultSub) localStorage.setItem('llm_default_sub', this.defaultSub); else localStorage.removeItem('llm_default_sub'); } catch (e) {}
    const starBtn = document.getElementById('btn-star');
    if (starBtn) { starBtn.textContent = '★'; starBtn.classList.add('active'); }
    this.notify('Default page set', 'success');
  },

  // ── Notifications ──────────────────────────────────────
  notify(msg, type = 'info', title = null) {
    const existing = document.querySelector('.notification');
    if (existing) existing.remove();

    const titles = { error: 'Error', success: 'Done', warning: 'Note', info: 'Info' };
    const n = document.createElement('div');
    n.className = `notification ${type}`;
    n.innerHTML = `
      <div class="notif-title">${title || titles[type]}</div>
      <div class="notif-msg">${msg}</div>
    `;
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 4000);
  },

  // ── Modal ──────────────────────────────────────────────
  showModal(content, onClose) {
    // Always remove existing modal first
    this.closeModal();
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `<div class="modal">${content}</div>`;
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) { this.closeModal(); if (onClose) onClose(); }
    });
    document.body.appendChild(overlay);
    return overlay;
  },

  closeModal() {
    document.querySelectorAll('.modal-overlay').forEach(el => el.remove());
  }
};

