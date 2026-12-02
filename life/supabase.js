// Sign-in. The session is kept by the official client (self-hosted supabase.min.js) under its own
// storage name, so signing out here never touches another app on this site.
const AUTH = {
  client: null,
  session: null,
  onExpired: null,

  init() {
    if (this.client) return true;
    if (!window.supabase || !window.supabase.createClient) return false;
    this.client = window.supabase.createClient(CONFIG.supabase.url, CONFIG.supabase.key,
      { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'life_auth_prod' } });
    this.client.auth.onAuthStateChange((ev, s) => { this.session = s || null; });
    return true;
  },

  // Current session; the client renews the token here when it is about to run out.
  async getSession() {
    if (!this.client) return null;
    try {
      const r = await this.client.auth.getSession();
      this.session = (r && r.data && r.data.session) || null;
    } catch (e) { /* keep the last known session */ }
    return this.session;
  },

  async signIn(email, password) {
    const r = await this.client.auth.signInWithPassword({ email, password });
    if (r.error) throw r.error;
    this.session = r.data.session;
    return this.session;
  },

  async signOut() {
    try { await this.client.auth.signOut(); } catch (e) {}
    this.session = null;
  }
};

// Every request to the database carries the signed-in user's token (the public key stays as
// "apikey"). Done in one place so no page can forget it.
(function () {
  const raw = window.fetch.bind(window);
  const REST = CONFIG.supabase.url + '/rest/v1/';
  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : ((input && input.url) || '');
    if (url.indexOf(REST) !== 0 || !AUTH.client) return raw(input, init);
    const s = await AUTH.getSession();
    if (!s) {
      // Not signed in: nothing is sent. (An empty answer must never be mistaken for "no data".)
      if (AUTH.onExpired) AUTH.onExpired();
      return new Response('{"message":"Not signed in"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
    }
    const h = new Headers((init && init.headers) || {});
    h.set('apikey', CONFIG.supabase.key);
    h.set('Authorization', 'Bearer ' + s.access_token);
    const res = await raw(input, { ...(init || {}), headers: h });
    if (res.status === 401 && AUTH.onExpired) AUTH.onExpired();
    return res;
  };
})();

// Supabase client - REST API implementation
const DB = {
  url: CONFIG.supabase.url,
  key: CONFIG.supabase.key,

  headers() {
    return {
      'Content-Type': 'application/json',
      'apikey': this.key,
      'Authorization': `Bearer ${(AUTH.session && AUTH.session.access_token) || this.key}`,
      'Prefer': 'return=representation'
    };
  },

  async query(table, options = {}) {
    let url = `${this.url}/rest/v1/${table}`;
    const params = [];
    params.push(`select=${options.select || '*'}`);
    if (options.filter) {
      Object.entries(options.filter).forEach(([key, val]) => {
        if (typeof val === 'boolean') params.push(`${key}=is.${val}`);
        else params.push(`${key}=eq.${encodeURIComponent(val)}`);
      });
    }
    if (options.order) params.push(`order=${options.order}`);
    if (options.limit) params.push(`limit=${options.limit}`);
    url += '?' + params.join('&');
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new Error(`${table}: ${await res.text()}`);
    return res.json();
  },

  async insert(table, data) {
    const res = await fetch(`${this.url}/rest/v1/${table}`, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  },

  async update(table, id, data) {
    const res = await fetch(`${this.url}/rest/v1/${table}?id=eq.${id}`, {
      method: 'PATCH', headers: this.headers(), body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await res.text());
    const text = await res.text();
    return text ? JSON.parse(text) : {};
  },

  async delete(table, id) {
    const res = await fetch(`${this.url}/rest/v1/${table}?id=eq.${id}`, {
      method: 'DELETE', headers: this.headers()
    });
    if (!res.ok) throw new Error(await res.text());
    return true;
  },

  async deleteWhere(table, field, value) {
    const res = await fetch(`${this.url}/rest/v1/${table}?${field}=eq.${encodeURIComponent(value)}`, {
      method: 'DELETE', headers: this.headers()
    });
    if (!res.ok) throw new Error(await res.text());
    return true;
  },

  async upsert(table, data, onConflict = 'id') {
    const res = await fetch(`${this.url}/rest/v1/${table}?on_conflict=${onConflict}`, {
      method: 'POST',
      headers: { ...this.headers(), 'Prefer': 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  },

  async getSetting(key) {
    try {
      const rows = await this.query('app_settings', { filter: { key } });
      return rows[0]?.value ?? null;
    } catch (e) { return null; }
  },

  async setSetting(key, value) {
    return this.upsert('app_settings', { key, value, updated_at: new Date().toISOString() }, 'key');
  },

  async getBooks(status = null) {
    const options = { order: 'title.asc' };
    if (status) options.filter = { status };
    return this.query('books', options);
  },

  async getReadingLog(bookId = null) {
    const options = { order: 'date.desc' };
    if (bookId) options.filter = { book_id: bookId };
    return this.query('reading_log', options);
  },

  // The live plan: this year and every later year, in queue order.
  async getQueueFrom(year) {
    const url = `${this.url}/rest/v1/yearly_queue?year=gte.${year}&order=year.asc,position.asc&select=*,book:books(*)`;
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new Error('yearly_queue: ' + await res.text());
    return res.json();
  },

  // Holidays kept by the Work app (read only; nothing else from that table is read).
  async getWorkHolidays() {
    const res = await fetch(`${this.url}/rest/v1/work_app_data?key=eq.holidaysData&select=value`, { headers: this.headers() });
    if (!res.ok) return [];
    const rows = await res.json();
    let v = rows && rows[0] ? rows[0].value : null;
    for (let i = 0; i < 2 && typeof v === 'string'; i++) { try { v = JSON.parse(v); } catch (e) { return []; } }
    return Array.isArray(v) ? v.filter(h => h && h.id && h.start && h.end) : [];
  },

  async getYearlyQueue(year) {
    // Errors are thrown, never turned into an empty list: an empty plan must not look like a real one.
    const url = `${this.url}/rest/v1/yearly_queue?year=eq.${year}&order=position.asc&select=*,book:books(*)`;
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) throw new Error('yearly_queue: ' + await res.text());
    return res.json();
  },

  async getDefaultRoutine() {
    const rows = await this.query('reading_routine', { filter: { is_default: true } });
    return rows[0] || { monday:15, tuesday:15, wednesday:15, thursday:15, friday:20, saturday:20, sunday:0 };
  },

  async getReviewRoutine() {
    const rows = await this.query('review_routine', { limit: 1 });
    return rows[0] || { pages_per_day:40, monday:true, tuesday:true, wednesday:true, thursday:true, friday:true, saturday:true, sunday:false };
  },

  async getCalendarRules() {
    return this.query('calendar_rules', { order: 'start_date.asc' });
  },

  async getBookPhases(queueIds) {
    if (!queueIds || queueIds.length === 0) return [];
    try {
      // Use select with filter for each id
      const url = `${this.url}/rest/v1/book_phases?select=*&order=position.asc`;
      const res = await fetch(url, { headers: this.headers() });
      if (!res.ok) throw new Error(await res.text());
      const all = await res.json();
      // Filter client-side to avoid malformed IN clause
      return all.filter(p => queueIds.includes(p.queue_id));
    } catch (e) {
      throw new Error('book_phases: ' + e.message);
    }
  },

  async ping() {
    try {
      const res = await fetch(`${this.url}/rest/v1/app_settings?limit=1`, {
        headers: this.headers()
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`HTTP ${res.status}: ${txt}`);
      }
      return true;
    } catch (e) {
      console.error('Ping failed:', e.message);
      throw e;
    }
  },

  async rpc(name, args) {
    const res = await fetch(`${this.url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(args || {})
    });
    if (!res.ok) { const e = new Error(await res.text()); e.status = res.status; throw e; }
    return res.json();
  }
};
