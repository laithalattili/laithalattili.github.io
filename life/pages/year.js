// Year Plan Page — multi-year, collapsible, past/present/future
// Year Plan Page — one continuous reading queue, shown year by year.
// Data is loaded once into PAGES._ys and drawn from memory, so moving a book redraws at once
// and saves in the background: open years, the past fold and the scroll position stay as they were.
PAGES._yearEl = () => PAGES._viewEl('plan', 'year');

PAGES.year = async (container, app) => {
  if (!container) return;
  const redraw = !!container.querySelector('.year-box');
  if (!redraw) container.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
  await app.ensureFresh();
  const st = await PAGES._yearLoad(app);
  if (!st) return;
  PAGES._ys = st;
  if (!container.isConnected) return;   // you moved on while it loaded
  PAGES._yearRender(container, app);
};

PAGES._yearLoad = async (app) => {
  const currentYear = new Date().getFullYear();
  const allQueues = {};
  try {
    const res = await fetch(`${DB.url}/rest/v1/yearly_queue?select=*,book:books(*)&order=year.asc,position.asc`, { headers: DB.headers() });
    if (!res.ok) throw new Error(await res.text());
    (await res.json()).forEach(item => { (allQueues[item.year] = allQueues[item.year] || []).push(item); });
  } catch (e) {
    allQueues[currentYear] = app.yearQueue.filter(q => q.year === currentYear);
    app.notify('Other years could not be loaded: ' + e.message, 'error');
  }
  // Older records kept only as "Read YYYY" in a book's notes
  try {
    (await DB.getBooks()).filter(b => b.status === 'completed' && b.notes).forEach(b => {
      const m = (b.notes || '').match(/Read (\d{4})/);
      if (!m) return;
      const y = parseInt(m[1]);
      if (y >= currentYear) return;
      allQueues[y] = allQueues[y] || [];
      if (!allQueues[y].find(q => (q.book_id || q.book?.id) === b.id))
        allQueues[y].push({ id: 'legacy-' + b.id, book: b, book_id: b.id, year: y, position: 999 });
    });
  } catch (e) {}
  let extraYears = [];
  try { extraYears = JSON.parse(await DB.getSetting('extra_years') || '[]'); } catch (e) {}
  extraYears.forEach(y => { if (y >= currentYear && !allQueues[y]) allQueues[y] = []; });
  if (!allQueues[currentYear]) allQueues[currentYear] = [];
  let phases = [];
  try { phases = await DB.getBookPhases(Object.values(allQueues).flat().map(q => q.id).filter(id => !String(id).startsWith('legacy-'))); }
  catch (e) { app.notify('Schedules could not be loaded: ' + e.message, 'error'); }
  return { allQueues, phases };
};

// Rows of one year in queue order (older "Read YYYY" records excluded).
PAGES._rowsOf = (y) => ((PAGES._ys && PAGES._ys.allQueues[y]) || [])
  .filter(q => !String(q.id).startsWith('legacy-'))
  .sort((a, b) => (a.position || 0) - (b.position || 0));

// Up/down arrows. At the edge of a year they cross into the year before or after.
PAGES._arrows = (s, i, schedule, year) => {
  const cur = new Date().getFullYear();
  const last = i === schedule.length - 1;
  const upLabel = i > 0 ? '▲' : (year > cur ? `↑ ${year - 1}` : '');
  const downLabel = last ? `↓ ${year + 1}` : '▼';
  const btn = (dir, label, title) => label ? `
    <button class="move-btn${label.length > 1 ? ' move-cross' : ''}" onclick="event.stopPropagation();PAGES.moveBook('${s.queueId}',${dir},${year})"
      aria-label="${title}" title="${title}">${label}</button>` : `<span class="move-btn move-off" aria-hidden="true">▲</span>`;
  return btn(-1, upLabel, i > 0 ? 'Move up' : `Move to ${year - 1}`) +
         btn(1, downLabel, last ? `Move to ${year + 1}` : 'Move down');
};

PAGES._yearRender = (container, app) => {
  if (!container) return;
  const st = PAGES._ys;
  const allQueues = st.allQueues;
  const allPhases = st.phases;
  const currentYear = new Date().getFullYear();
  const today = SCHEDULER.formatDate(new Date());
  const keepY = window.scrollY;

  const years = Object.keys(allQueues).map(Number).sort((a, b) => a - b);
  if (!years.includes(currentYear)) years.push(currentYear);

  // This year and later: one continuous plan. Earlier years: each on its own, as a record.
  const schedulesByYear = {};
  const live = years.filter(y => y >= currentYear).flatMap(y => allQueues[y] || []);
  const liveSched = SCHEDULER.buildYearSchedule(live, allPhases, app.routine, app.reviewRoutine,
    app.calendarRules, currentYear, app.planCtx());
  years.filter(y => y >= currentYear).forEach(y => { schedulesByYear[y] = liveSched.filter(s => s.year === y); });
  years.filter(y => y < currentYear).forEach(y => {
    schedulesByYear[y] = SCHEDULER.buildYearSchedule(allQueues[y] || [], allPhases, app.routine,
      app.reviewRoutine, app.calendarRules, y, null);
  });

  // Current year stats: every page read this year counts, whatever book it was.
  const curSched = schedulesByYear[currentYear] || [];
  const pagesReadThisYear = app.readingLog
    .filter(l => l.date >= `${currentYear}-01-01` && l.date <= `${currentYear}-12-31` && !l.is_review)
    .reduce((s, l) => s + (l.pages_read || 0), 0);
  const totalPages = curSched.reduce((s, b) => s + (b.pages || 0), 0);
  const daysElapsed = Math.floor((new Date() - new Date(`${currentYear}-01-01T00:00:00`)) / 86400000);
  const expectedPct = Math.round((daysElapsed / 365) * 100);
  const actualPct = totalPages > 0 ? Math.min(100, Math.round((pagesReadThisYear / totalPages) * 100)) : 0;
  const onTrack = actualPct >= expectedPct - 5;
  const completed = curSched.filter(s => SCHEDULER.isFinished(s, today)).length;

  // Which years are open: remembered per year. This year starts open, the others closed.
  const collapseKey = 'llm_year_collapse';
  let collapsed = {};
  try { collapsed = JSON.parse(localStorage.getItem(collapseKey) || '{}') || {}; } catch (e) {}
  const isOpen = (y) => y === currentYear ? collapsed[y] !== true : collapsed[y] === false;
  const saveCollapse = () => { try { localStorage.setItem(collapseKey, JSON.stringify(collapsed)); } catch (e) {} };
  let pastOpen = false;
  try { pastOpen = localStorage.getItem('llm_past_open') === '1'; } catch (e) {}

  const fmtMonth = (d) => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '';

  const renderYearSection = (year, schedule, isPast, isFuture) => {
    const open = isOpen(year);
    const yearTotal = schedule.reduce((s, b) => s + (b.pages || 0), 0);
    const yearCompleted = schedule.filter(s => isPast || SCHEDULER.isFinished(s, today)).length;
    const lastEnd = schedule.length ? schedule.map(s => s.readEnd).sort().pop() : null;
    const kind = isPast ? 'past' : isFuture ? 'future' : 'current';
    const label = isPast ? 'Past' : isFuture ? (year === currentYear + 1 ? 'Next year' : 'Later') : 'This year';
    return `
      <section class="year-box year-${kind}${open ? ' open' : ''}" data-year="${year}">
        <div class="year-header year-head" data-year="${year}">
          <div class="year-head-main">
            <span class="year-num">${year}</span>
            <span class="year-kind">${label}</span>
          </div>
          <div class="year-head-actions">
            ${!isPast ? `<button class="btn btn-secondary btn-sm add-to-year-btn" data-year="${year}">+ Add</button>` : ''}
            <span class="year-chev" aria-hidden="true">${open ? '▲' : '▼'}</span>
          </div>
          <div class="year-head-meta">
            ${schedule.length} book${schedule.length !== 1 ? 's' : ''} · ${yearTotal.toLocaleString()}p${isPast ? ` · ${yearCompleted} done` : ''}${!isPast && lastEnd ? ` · reading ends ${fmtMonth(lastEnd)}` : ''}
          </div>
        </div>
        <div class="year-content" data-year="${year}" style="display:${open ? 'block' : 'none'};">
          ${year === currentYear ? renderCurrentYearStats(pagesReadThisYear, totalPages, actualPct, expectedPct, onTrack, completed, schedule.length) : renderYearProgressBar(year, schedule, app)}
          <div class="year-books">
            ${schedule.length === 0 ? `<div class="empty"><div class="empty-text">No books planned for ${year}</div></div>`
              : schedule.map((s, i) => renderBookRow(s, i, schedule, today, isPast, year, isFuture)).join('')}
          </div>
          ${renderNoPages(year, isPast)}
        </div>
      </section>`;
  };

  // Books in this year's list that cannot be planned because they have no page count.
  const renderNoPages = (year, isPast) => {
    const seen = new Set();
    const items = (allQueues[year] || []).filter(q => {
      const b = q.book;
      if (!b || b.pages || String(q.id).startsWith('legacy-') || seen.has(b.id)) return false;
      seen.add(b.id); return true;
    });
    if (!items.length) return '';
    return `
      <div class="card no-pages-card" style="margin-top:0.5rem;border-left:3px solid var(--red);">
        <div class="card-meta" style="margin-bottom:0.4rem;">Not planned yet: no page count</div>
        <div style="font-size:0.8rem;color:var(--text3);margin-bottom:0.6rem;">Add the number of pages and the book joins the plan.</div>
        ${items.map(q => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.4rem 0;border-top:1px solid var(--border);">
            <div style="min-width:0;font-size:0.88rem;">${esc(q.book.title)}<div class="card-meta">${esc(q.book.author || '')}</div></div>
            <div style="display:flex;gap:0.4rem;flex-shrink:0;">
              ${!isPast ? `<button class="btn btn-primary btn-sm set-pages-btn" data-book-id="${q.book.id}">Set pages</button>` : ''}
              <button class="btn btn-secondary btn-sm remove-nopages-btn" data-book-id="${q.book.id}" data-year="${year}" aria-label="Remove from ${year}">✕</button>
            </div>
          </div>`).join('')}
      </div>`;
  };

  const renderCurrentYearStats = (pagesRead, total, actual, expected, onTrack, completed, planned) => `
    <div style="display:flex;align-items:flex-start;flex-wrap:wrap;gap:0.75rem;margin-top:0.5rem;padding:1.1rem 1.25rem;
      background:var(--bg2);border:1px solid var(--border);border-radius:var(--radius2);border-left:3px solid var(--accent);">
      <div style="font-family:var(--mono);font-size:2.5rem;font-weight:500;color:var(--accent);letter-spacing:-0.04em;line-height:1;flex-shrink:0;">${pagesRead.toLocaleString()}</div>
      <div style="flex:1;min-width:0;">
        <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text2);letter-spacing:0.04em;">pages read this year</div>
        <div style="font-family:var(--mono);font-size:0.74rem;color:${onTrack ? 'var(--green)' : 'var(--red)'};margin-top:0.15rem;white-space:normal;word-break:break-word;">
          ${onTrack ? '▲ on track' : '▼ behind'} · ${actual}% of plan · ${expected}% of year elapsed
        </div>
      </div>
      <div style="flex-shrink:0;text-align:right;">
        <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);">${completed}/${planned} complete</div>
      </div>
    </div>
  `;

  const renderBookRow = (s, i, schedule, today, isPast, year, isFuture = false) => {
    const carriedFrom = app.plan && app.plan.carried ? app.plan.carried[s.queueId] : null;
    const runsInto = !isPast && !s.closed && s.reviewEnd && parseInt(s.reviewEnd.slice(0, 4)) > year ? parseInt(s.reviewEnd.slice(0, 4)) : null;
    // For past years, treat all books as done regardless of book.status
    const closedNoReview = !!s.closed && !(s.plan || []).length;
    // Behind = its planned days have passed but pages are still unread: still open, not done.
    const isBehind = !isPast && !SCHEDULER.readFinished(s) && s.reviewEnd < today;
    const isReading = (!isPast && !s.closed && s.readStart <= today && s.readEnd >= today) || isBehind;
    const isReview = !isPast && !closedNoReview && !isBehind && s.reviewStart <= today && s.reviewEnd >= today;
    const isDone = isPast || closedNoReview || (s.reviewEnd < today && !isBehind);
    const isMain = !!s.isMain;
    const isActive = isReading || isReview;
    const bookLogs = app.readingLog.filter(l => l.book_id === s.bookId && !l.is_review);
    const pagesRead = bookLogs.reduce((sum,l) => sum+(l.pages_read||0), 0);
    const pct = s.pages ? Math.min(100, Math.round((pagesRead/s.pages)*100)) : 0;

    // A book with its own schedule says so on its row
    const ownQ0 = (app.yearQueue || []).find(q => q.id === s.queueId) || ((PAGES._ys && PAGES._ys.allQueues) ? Object.values(PAGES._ys.allQueues).flat().find(q => q && q.id === s.queueId) : null);
    const ownQ = ownQ0 && SCHEDULER.hasOwnSchedule(ownQ0, app.phases) ? ownQ0 : null;

    // Color coding for book state
    let blockStyle = '';
    if (isPast) {
      // Past year books: clearly greyed out
      blockStyle = 'opacity:0.55;padding:0.5rem 0;';
    } else if (isDone) {
      blockStyle = 'background:rgba(46,125,82,0.06);border-radius:var(--radius2);padding:0.75rem;margin-bottom:0.25rem;';
    } else if (isReading || isReview) {
      blockStyle = 'background:rgba(196,98,45,0.06);border-left:3px solid var(--accent);border-radius:0 var(--radius2) var(--radius2) 0;padding:0.75rem;padding-left:1rem;margin-bottom:0.25rem;';
    }

    return `
      <div class="year-book ${isPast ? 'year-book-past' : ''}${PAGES._flash === s.queueId ? ' year-book-flash' : ''}" data-queue-id="${s.queueId}" data-pos="${i}"
        style="${blockStyle}">
        <div style="display:flex;flex-direction:column;gap:0.2rem;padding-top:0.15rem;flex-shrink:0;align-items:center;min-width:2rem;">
          <div class="year-book-pos" style="color:${isReading||isReview ? 'var(--accent)' : isDone ? 'var(--green-light)' : 'var(--text3)'};">
            ${isDone ? '✓' : isReading||isReview ? '▶' : i+1}
          </div>
          ${!isDone && !isPast ? PAGES._arrows(s, i, schedule, year) : ''}
        </div>
        <div class="year-book-bar" style="flex:1;">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;">
            <div style="min-width:0;flex:1 1 9rem;" data-action="${isDone ? '' : 'mark-complete'}" data-queue-id="${s.queueId}" data-book-id="${s.bookId}" data-pages="${s.pages||0}">
              ${isActive && isMain ? `<div style="font-size:0.74rem;font-family:var(--mono);letter-spacing:0.07em;text-transform:uppercase;color:var(--accent);margin-bottom:0.2rem;">★ Main Book</div>` : ''}
              ${isActive && !isMain ? `<div style="font-size:0.74rem;font-family:var(--mono);letter-spacing:0.07em;text-transform:uppercase;color:var(--text3);margin-bottom:0.15rem;cursor:pointer;" data-action="set-main" data-queue-id="${s.queueId}">○ Set as Main</div>` : ''}
              <div class="card-title" style="font-size:0.9rem;${isDone ? 'text-decoration:line-through;color:var(--text3);' : ''}">${esc(s.title)}</div>
              <div class="card-meta">${esc(s.author)} · ${s.pages||'?'}p</div>
              ${carriedFrom || runsInto || ownQ ? `<div style="display:flex;gap:0.3rem;flex-wrap:wrap;margin-top:0.25rem;">
                ${ownQ && !isDone ? `<button type="button" class="tag own" data-action="schedule" data-queue-id="${s.queueId}" title="This book has its own schedule. Tap to see or change it.">📅 Own schedule</button>` : ''}
                ${carriedFrom ? `<span class="tag gray">carried over from ${carriedFrom}</span>` : ''}
                ${runsInto && !isDone ? `<span class="tag">runs into ${runsInto}</span>` : ''}
              </div>` : ''}
              ${ownQ && !isDone ? `<div class="own-sum">${esc(SCHEDULER.ownScheduleSummary(ownQ, app.phases))}</div>` : ''}
            </div>
            <div style="display:flex;gap:0.3rem;flex-shrink:0;align-items:center;">
              ${isReading ? (isBehind ? '<div class="tag">Behind</div>' : '<div class="tag">Reading</div>') : ''}
              ${isReview ? '<div class="tag gray">Review</div>' : ''}
              ${isDone ? '<div class="tag green">Done</div>' : ''}
              ${!isDone ? `<button class="icon-btn" style="font-size:0.74rem;color:var(--green);" data-action="mark-complete" data-queue-id="${s.queueId}" data-book-id="${s.bookId}" data-pages="${s.pages||0}" title="Mark as complete">✓</button>` : ''}
              ${!isDone ? `<button class="icon-btn" style="font-size:0.74rem;color:var(--text3);" data-action="reset-book" data-queue-id="${s.queueId}" title="Reset start date to follow queue">↺</button>` : ''}
              <button class="icon-btn" style="font-size:0.74rem;color:${ownQ ? 'var(--accent)' : 'var(--text3)'};" data-action="schedule" data-queue-id="${s.queueId}" title="${ownQ ? 'Own schedule' : 'Give this book its own schedule'}" aria-label="Schedule">📅</button>
              <button class="icon-btn" style="font-size:0.74rem;color:var(--text3);" data-action="remove" data-queue-id="${s.queueId}">✕</button>
            </div>
          </div>

          <!-- Progress bar -->
          <div style="margin-top:0.5rem;">
            <div class="progress-bar" style="height:2px;margin-bottom:0.3rem;">
              <div class="progress-fill" style="width:${pct}%;${isDone?'background:var(--green);':''}"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:0.74rem;color:var(--text3);">
              <span>${pct}% · ${pagesRead}p read</span>
              <span>${isDone ? 'Complete' : isBehind ? 'Behind plan · moves forward at the weekly re-plan' : isReading ? `Finish ${SCHEDULER.formatDateShort(s.readEnd)}` : isFuture || !isReview ? `Start ${SCHEDULER.formatDateShort(s.readStart)}` : ''}</span>
            </div>
          </div>

          <!-- Date rows -->
          <div style="margin-top:0.5rem;display:flex;gap:1rem;flex-wrap:wrap;">
            <div style="display:flex;flex-direction:column;gap:0.05rem;">
              <span style="font-family:var(--mono);font-size:0.74rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--text3);">Reading</span>
              <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text2);">${SCHEDULER.formatDateShort(s.readStart)} → ${SCHEDULER.formatDateShort(s.readEnd)}</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:0.05rem;">
              <span style="font-family:var(--mono);font-size:0.74rem;letter-spacing:0.1em;text-transform:uppercase;color:var(--text3);">Review</span>
              <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);">${SCHEDULER.formatDateShort(s.reviewStart)} → ${SCHEDULER.formatDateShort(s.reviewEnd)}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  };

  const pastYears = years.filter(y => y < currentYear).sort((a, b) => b - a);
  const futureYears = years.filter(y => y > currentYear);

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.25rem;">
      <div class="page-title">Reading Plan</div>
      <div style="display:flex;gap:0.5rem;align-items:center;">
        <button class="btn btn-secondary btn-sm" id="btn-collapse-all">Collapse All</button>
        <button class="btn btn-secondary btn-sm" id="btn-add-year">+ Year</button>
      </div>
    </div>
    <div class="page-subtitle">One queue · each year starts when the one before runs out</div>

    ${renderYearSection(currentYear, schedulesByYear[currentYear] || [], false, false)}
    ${futureYears.map(y => renderYearSection(y, schedulesByYear[y] || [], false, true)).join('')}

    ${pastYears.length ? `
      <div class="past-fold">
        <button class="past-fold-head" id="btn-toggle-past" aria-expanded="${pastOpen}">
          <span>Past years · ${pastYears.length}</span>
          <span>${pastOpen ? '▲' : '▼'}</span>
        </button>
        <div id="past-years-content" style="display:${pastOpen ? 'block' : 'none'};">
          ${pastYears.map(y => renderYearSection(y, schedulesByYear[y] || [], true, false)).join('')}
        </div>
      </div>` : ''}
  `;

  // Year headers stay pinned under the app bar while their books scroll past.
  const top = Math.max(52, ...[...document.querySelectorAll('header, #info-bar, .info-bar')]
    .filter(e => getComputedStyle(e).position === 'sticky' && e.offsetHeight)
    .map(e => e.getBoundingClientRect().bottom));
  container.querySelectorAll('.year-head').forEach(h => { h.style.top = Math.round(top) + 'px'; });

  window.scrollTo(0, keepY);
  if (PAGES._flash) {
    const el = container.querySelector(`.year-book[data-queue-id="${PAGES._flash}"]`);
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < top + 60 || r.bottom > window.innerHeight - 70) el.scrollIntoView({ block: 'center' });
    }
    clearTimeout(PAGES._flashT);
    PAGES._flashT = setTimeout(() => { PAGES._flash = null; document.querySelectorAll('.year-book-flash').forEach(e => e.classList.remove('year-book-flash')); }, 1400);
  }

  // Open / close a year (remembered)
  container.querySelectorAll('.year-head').forEach(header => {
    header.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      const year = parseInt(header.dataset.year);
      const box = header.closest('.year-box');
      const content = box.querySelector('.year-content');
      const opening = content.style.display === 'none';
      content.style.display = opening ? 'block' : 'none';
      box.classList.toggle('open', opening);
      collapsed[year] = !opening;
      saveCollapse();
      header.querySelector('.year-chev').textContent = opening ? '▲' : '▼';
    });
  });
  document.getElementById('btn-toggle-past')?.addEventListener('click', (e) => {
    const el = document.getElementById('past-years-content');
    const opening = el.style.display === 'none';
    el.style.display = opening ? 'block' : 'none';
    e.currentTarget.setAttribute('aria-expanded', String(opening));
    e.currentTarget.lastElementChild.textContent = opening ? '▲' : '▼';
    try { localStorage.setItem('llm_past_open', opening ? '1' : '0'); } catch (err) {}
  });

  // Collapse all / expand all (this year and later)
  document.getElementById('btn-collapse-all').addEventListener('click', () => {
    const boxes = [...container.querySelectorAll('.year-box')].filter(b => !b.classList.contains('year-past'));
    const anyOpen = boxes.some(b => b.classList.contains('open'));
    boxes.forEach(b => {
      const y = parseInt(b.dataset.year);
      b.classList.toggle('open', !anyOpen);
      b.querySelector('.year-content').style.display = anyOpen ? 'none' : 'block';
      b.querySelector('.year-chev').textContent = anyOpen ? '▼' : '▲';
      collapsed[y] = anyOpen;
    });
    saveCollapse();
    document.getElementById('btn-collapse-all').textContent = anyOpen ? 'Expand All' : 'Collapse All';
  });

  // Add year
  document.getElementById('btn-add-year').addEventListener('click', () => {
    const maxYear = Math.max(...years, currentYear);
    app.showModal(`
      <div class="modal-title">Add Year</div>
      <div class="form-group">
        <label>Year</label>
        <input type="number" id="new-year-input" value="${maxYear + 1}" min="${currentYear}">
      </div>
      <div class="modal-actions">
        <button class="btn btn-secondary" onclick="APP.closeModal()">Cancel</button>
        <button class="btn btn-primary" id="btn-confirm-add-year">Add</button>
      </div>
    `);
    setTimeout(() => {
      document.getElementById('btn-confirm-add-year')?.addEventListener('click', async () => {
        const year = parseInt(document.getElementById('new-year-input').value);
        if (!year || year < currentYear) { app.notify('Enter a valid future year', 'error'); return; }
        // Store the new year in app settings so it persists
        const existingYears = JSON.parse(await DB.getSetting('extra_years') || '[]');
        if (!existingYears.includes(year)) {
          existingYears.push(year);
          await DB.setSetting('extra_years', JSON.stringify(existingYears));
        }
        app.closeModal();
        app.notify(`${year} added`, 'success');
        PAGES.year(PAGES._yearEl(), app);
      });
    }, 50);
  });

  document.querySelectorAll('.set-pages-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const all = Object.values(allQueues).flat();
      const book = (all.find(q => q.book && q.book.id === btn.dataset.bookId) || {}).book;
      if (book && await PAGES.askPages(book, app)) {
        await app.refreshData();
        PAGES.year(PAGES._yearEl(), app);
      }
    });
  });
  document.querySelectorAll('.remove-nopages-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Remove this book from the ${btn.dataset.year} plan? It stays in your library.`)) return;
      try {
        const r = await fetch(`${DB.url}/rest/v1/yearly_queue?year=eq.${btn.dataset.year}&book_id=eq.${btn.dataset.bookId}`, { method: 'DELETE', headers: DB.headers() });
        if (!r.ok) throw new Error(await r.text());
        app.notify('Removed from the plan', 'success');
        await app.refreshData();
        PAGES.year(PAGES._yearEl(), app);
      } catch (e) { app.notify('Not removed: ' + e.message, 'error'); }
    });
  });

  // Add to year buttons
  document.querySelectorAll('.add-to-year-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const year = parseInt(btn.dataset.year);
      PAGES.showAddToYear(app, year);
    });
  });

  // Single delegated handler for all main-content clicks (actions + move arrows)
  // Use a named handler stored on the element so re-renders don't stack up listeners
  const mainContent = container;
  if (mainContent._yearHandler) mainContent.removeEventListener('click', mainContent._yearHandler);
  let _actionPending = false;
  mainContent._yearHandler = (e) => {
    // Action buttons (schedule, remove, mark-complete, reset-book)
    // Arrows use direct onclick — no delegation needed
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    if (_actionPending) return;
    _actionPending = true;
    setTimeout(() => { _actionPending = false; }, 600);
    const action = btn.dataset.action;
    const queueId = btn.dataset.queueId;
    if (action === 'schedule') PAGES.openBookSchedule(queueId, app);
    if (action === 'reset-book') PAGES.resetBookToSequential(queueId, app);
    if (action === 'remove') PAGES.removeFromYear(queueId, app);
    if (action === 'mark-complete') PAGES.markBookComplete(btn.dataset.bookId, queueId, parseInt(btn.dataset.pages)||0, app);
    if (action === 'set-main') PAGES.setMainBook(queueId, app);
  };
  mainContent.addEventListener('click', mainContent._yearHandler);
};

PAGES._togglePastYears = () => {
  const el = document.getElementById('past-years-content');
  const ch = document.getElementById('past-chevron');
  if (!el) return;
  const hidden = el.style.display === 'none';
  el.style.display = hidden ? 'block' : 'none';
  if (ch) ch.textContent = hidden ? '▲' : '▼';
};

PAGES._toggleFutureYears = () => {
  const el = document.getElementById('future-years-content');
  const ch = document.getElementById('future-chevron');
  if (!el) return;
  const hidden = el.style.display === 'none';
  el.style.display = hidden ? 'block' : 'none';
  if (ch) ch.textContent = hidden ? '▲' : '▼';
};

PAGES.showAddToYear = async (app, year) => {
  year = year || new Date().getFullYear();
  const books = await DB.getBooks();

  // Filter out books already in this year's queue
  // Only exclude books that are genuinely scheduled (have pages and are in queue)
  // Books in queue with no pages are stuck — still allow re-adding them
  const existingRes = await fetch(
    `${DB.url}/rest/v1/yearly_queue?year=eq.${year}&select=book_id`,
    { headers: DB.headers() }
  );
  const existingRows = await existingRes.json().catch(() => []);
  const alreadyInYearIds = new Set((existingRows || []).map(r => r.book_id));
  // A book is "genuinely in queue" only if it has pages (otherwise it's stuck and needs re-adding)
  // A book already in this year's list is not offered again (adding it twice made duplicates).
  const toRead = books.filter(b => !alreadyInYearIds.has(b.id));

  if (books.length === 0) {
    app.notify('No books in library. Add books first.', 'warning');
    return;
  }

  app.showModal(`
    <div class="modal-title">Add to ${year}</div>
    <div class="form-group">
      <input type="text" id="search-to-read" placeholder="Search by title or author...">
    </div>
    <div id="book-results" style="max-height:360px;overflow-y:auto;">
      ${renderPickList(toRead)}
    </div>
    <div class="modal-actions">
      <button class="btn btn-secondary" onclick="APP.closeModal()">Cancel</button>
    </div>
  `);

  setTimeout(() => {
    document.getElementById('search-to-read')?.addEventListener('input', e => {
      const q = e.target.value.toLowerCase();
      const filtered = q ? toRead.filter(b =>
        b.title.toLowerCase().includes(q) || (b.author||'').toLowerCase().includes(q)
      ) : toRead;
      document.getElementById('book-results').innerHTML = renderPickList(filtered);
      bindPick(filtered, year, app);
    });
    bindPick(toRead, year, app);
  }, 50);
};

function renderPickList(books) {
  if (!books.length) return `<div style="color:var(--text3);font-size:0.85rem;padding:1rem 0;">No books to add (all already in this year's plan)</div>`;
  return books.map(b => `
    <div class="book-item">
      <div class="book-cover">${b.cover_url ? `<img src="${b.cover_url}" alt="">` : ''}</div>
      <div class="book-info">
        <div class="book-title" style="font-size:0.88rem;">${esc(b.title)}</div>
        <div class="book-author">${b.author || ''}${b.pages ? ` · ${b.pages}p` : ''}</div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:0.35rem;flex-shrink:0;">
        <button class="btn btn-primary btn-sm add-pick-btn" data-book-id="${b.id}">Add</button>
      </div>
    </div>
  `).join('');
}

function bindPick(books, year, app) {
  document.querySelectorAll('.add-pick-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      try {
        const bookToAdd = books.find(b => b.id === btn.dataset.bookId);
        if (!(await PAGES.addToPlan(bookToAdd, year, app, btn))) return;
        // Don't force status='reading' here — _syncBookStatuses will set the correct status
        // based on the actual schedule after refreshData
        const currentYear = new Date().getFullYear();
        if (year === currentYear && bookToAdd?.status === 'completed') {
          // increment read_count for re-reads
          try {
            await DB.update('books', btn.dataset.bookId, {
              read_count: (bookToAdd.read_count || 1) + 1
            });
          } catch(e) { app.notify('Re-read count not saved: ' + e.message, 'error'); }
        }
        app.closeModal();
        app.notify('Book added ✓', 'success');
        // Redraw the plan straight away; the rest of the app (Reading, Omni) catches up behind it.
        PAGES.year(PAGES._yearEl(), app);
        app.loadData();
      } catch(e) { app.notify('Failed: ' + e.message, 'error'); }
    });
  });
}

// Move a book one step. Within a year it passes the next book; at the edge of a year it crosses
// into the year before or after. The page redraws from memory at once; saving follows.
PAGES.moveBook = (queueId, direction, fromYear) => {
  const app = APP;
  const st = PAGES._ys;
  if (!st) return;
  const cur = new Date().getFullYear();
  const Y = parseInt(fromYear);
  const list = PAGES._rowsOf(Y);
  const idx = list.findIndex(q => q.id === queueId);
  if (idx === -1) return;
  const item = list[idx];
  const shown = (q) => q.book && q.book.pages;
  let j = idx + direction;
  while (j >= 0 && j < list.length && !shown(list[j])) j += direction;

  const touched = new Set([Y]);
  let planChanged = false;
  const fromYearOfItem = item.year;
  if (j >= 0 && j < list.length) {
    list.splice(idx, 1);
    list.splice(j, 0, item);
    list.forEach((q, k) => { q._order = k; });
    st.allQueues[Y] = list.concat((st.allQueues[Y] || []).filter(q => String(q.id).startsWith('legacy-')));
  } else {
    const T = Y + direction;
    if (T < cur) return;
    const target = PAGES._rowsOf(T);
    if (target.some(q => q.book_id === item.book_id)) {
      app.notify(`Already in the ${T} plan`, 'warning');
      return;
    }
    const a = app.plan && app.plan.anchors[item.id];
    if (a && Y === cur && T > cur) {
      const s = app.schedule.find(x => x.queueId === item.id);
      const at = s ? s.furthest : 0;
      if (!confirm(`Move "${item.book.title}" to ${T}? It is paused${at ? ` at page ${at}` : ''} and continues when its turn comes.`)) return;
      delete app.plan.anchors[item.id];
      app.plan.undo = null;
      planChanged = true;
    }
    list.splice(idx, 1);
    st.allQueues[Y] = list.concat((st.allQueues[Y] || []).filter(q => String(q.id).startsWith('legacy-')));
    item.year = T;
    if (direction > 0) target.unshift(item); else target.push(item);
    st.allQueues[T] = target;
    touched.add(T);
    PAGES._setOpen(T, true);
  }

  // Renumber the years touched; only rows that changed are saved.
  const patches = [];
  touched.forEach(y => {
    const rows = y === Y && j >= 0 && j < list.length ? list : PAGES._rowsOfOrdered(y, st);
    rows.forEach((q, k) => {
      const changes = {};
      if (q.position !== k + 1) { q.position = k + 1; changes.position = k + 1; }
      if (q === item && item.year !== fromYearOfItem) changes.year = item.year;
      if (Object.keys(changes).length) patches.push([q.id, changes]);
    });
  });

  // A started book now behind a book not started yet is paused (its page is kept).
  if (app.plan) {
    const order = Object.keys(st.allQueues).map(Number).filter(y => y >= cur).sort((a, b) => a - b)
      .flatMap(y => PAGES._rowsOf(y));
    let waiting = false;
    for (const q of order) {
      if (q.completed_date || !shown(q)) continue;
      const an = app.plan.anchors[q.id];
      if (an) {
        if (waiting && !q.pinned_start_date && !(an.page > (parseInt(q.book?.pages) || 200))) { delete app.plan.anchors[q.id]; planChanged = true; }
      } else if (!q.pinned_start_date) waiting = true;
    }
    if (planChanged) app.plan.undo = null;
  }

  PAGES._flash = item.id;
  PAGES._yearRender(PAGES._yearEl(), app);
  PAGES._saveMove(app, patches, planChanged);
};

// A year's rows in the order they are held in memory (used right after a cross-year move,
// before positions are renumbered).
PAGES._rowsOfOrdered = (y, st) => (st.allQueues[y] || []).filter(q => !String(q.id).startsWith('legacy-'));

PAGES._setOpen = (year, open) => {
  let c = {};
  try { c = JSON.parse(localStorage.getItem('llm_year_collapse') || '{}') || {}; } catch (e) {}
  c[year] = !open;
  try { localStorage.setItem('llm_year_collapse', JSON.stringify(c)); } catch (e) {}
};

// Saves run one after another, in the order the moves were made. When they have all gone
// through, the rest of the app (Reading page, Omni) is brought up to date once.
PAGES._saveChain = Promise.resolve();
PAGES._saveMove = (app, patches, planChanged) => {
  PAGES._pendingSaves = (PAGES._pendingSaves || 0) + 1;
  PAGES._saveChain = PAGES._saveChain.then(async () => {
    for (const [id, changes] of patches) await DB.update('yearly_queue', id, changes);
    if (planChanged) await app._savePlan();
  }).catch(async (e) => {
    app.notify('Move not saved: ' + e.message, 'error');
    const el = PAGES._yearEl();
    if (el) await PAGES.year(el, app);
  }).finally(() => {
    PAGES._pendingSaves--;
    clearTimeout(PAGES._syncT);
    PAGES._syncT = setTimeout(() => { if (!PAGES._pendingSaves) app.loadData(); }, 1200);
  });
};

PAGES.removeFromYear = async (queueId, app) => {
  // Use app.showModal instead of confirm to avoid multiple-fire issue
  app.showModal(`
    <div class="modal-title">Remove from Year Plan?</div>
    <div style="font-size:0.85rem;color:var(--text2);margin-bottom:1.5rem;">
      The book will be removed from this year's plan. Reading logs are kept.
    </div>
    <div class="modal-actions">
      <button class="btn btn-secondary" onclick="APP.closeModal()">Cancel</button>
      <button class="btn btn-danger" id="btn-confirm-remove">Remove</button>
    </div>
  `);
  setTimeout(() => {
    document.getElementById('btn-confirm-remove')?.addEventListener('click', async () => {
      app.closeModal();
      try {
        await PAGES._promoteMainBookIfNeeded(queueId, app);
        await DB.delete('yearly_queue', queueId);
        app.notify('Removed', 'success');
        await app.refreshData();
        PAGES.year(PAGES._yearEl(), app);
      } catch(e) { app.notify('Failed: ' + e.message, 'error'); }
    });
  }, 50);
};

// Helper: render progress bar for non-current years
function renderYearProgressBar(year, schedule, app) {
  if (!schedule.length) return '';
  const totalPages = schedule.reduce((s,b) => s+(b.pages||0), 0);
  const today = SCHEDULER.formatDate(new Date());
  const done = schedule.filter(s => SCHEDULER.isFinished(s, today)).length;
  const pct = schedule.length > 0 ? Math.round((done/schedule.length)*100) : 0;
  return `
    <div style="margin-top:0.5rem;padding:0.875rem 1rem;background:var(--bg2);border:1px solid var(--border);border-radius:var(--radius2);">
      <div style="display:flex;justify-content:space-between;font-family:var(--mono);font-size:0.74rem;color:var(--text3);margin-bottom:0.4rem;">
        <span>${done} of ${schedule.length} books complete</span>
        <span>${totalPages.toLocaleString()}p total · ${pct}%</span>
      </div>
      <div class="progress-bar" style="height:3px;">
        <div class="progress-fill" style="width:${pct}%;"></div>
      </div>
    </div>
  `;
}

// Mark book as fully complete
// "I finished this book": closes a book that was read without being logged, on a day or in a
// month, and lets the next book start (tomorrow unless another day is chosen).
PAGES.markBookComplete = async (bookId, queueId, totalPages, app) => {
  const today = SCHEDULER.formatDate(new Date());
  const s = app.schedule.find(x => x.queueId === queueId);
  const inPlan = !!s;                       // current year: part of the live plan
  const total = parseInt(totalPages) || (s && parseInt(s.pages)) || 0;
  const furthest = s ? (s.furthest || 0) : 0;
  const remaining = Math.max(0, total - furthest);
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const now = new Date();
  const next = inPlan ? app.schedule.find(x => x.queueId !== queueId && !x.closed && !x.anchored && !x.pinnedStartDate && x.year === new Date().getFullYear()) : null;

  app.showModal(`
    <div class="modal-title">I finished this book</div>
    <div style="font-size:0.85rem;color:var(--text2);margin-bottom:1rem;">
      ${s ? esc(s.title) + ': ' : ''}${remaining > 0 ? `the ${remaining} pages not yet logged are added as one entry.` : 'every page is already logged.'}
    </div>
    <div class="form-group">
      <label>When did you finish?</label>
      <select id="fin-mode">
        <option value="day">On a day</option>
        <option value="month">Some time in a month</option>
      </select>
    </div>
    <div class="form-group" id="fin-day-wrap">
      <label>Day</label>
      <input type="date" id="complete-date" value="${today}" max="${today}">
    </div>
    <div class="form-group" id="fin-month-wrap" style="display:none;">
      <label>Month and year</label>
      <div style="display:flex;gap:0.5rem;">
        <select id="fin-month">${MONTHS.map((m, i) => `<option value="${i}" ${i === now.getMonth() ? 'selected' : ''}>${m}</option>`).join('')}</select>
        <select id="fin-year">${[0,1,2,3,4,5].map(d => `<option value="${now.getFullYear() - d}">${now.getFullYear() - d}</option>`).join('')}</select>
      </div>
    </div>
    ${inPlan ? `
    <label style="display:flex;align-items:center;gap:0.6rem;font-size:0.85rem;margin-bottom:1rem;min-height:40px;">
      <input type="checkbox" id="fin-review-done" style="width:20px;height:20px;"> Review is done too (do not plan one)
    </label>` : ''}
    ${next ? `
    <div class="form-group">
      <label>Next book (${esc(next.title)}) starts</label>
      <select id="fin-next-when">
        <option value="after" ${inPlan ? 'selected' : ''}>After the review</option>
        <option value="date">On a date</option>
      </select>
      <input type="date" id="fin-next-start" value="${SCHEDULER.addDays(today, 1)}" min="${today}" style="margin-top:0.5rem;display:none;">
      <div id="fin-next-hint" style="font-size:0.74rem;color:var(--text3);margin-top:0.3rem;">It starts the day after the review ends. Pick a date to read both at once.</div>
    </div>` : ''}
    <div class="modal-actions">
      <button class="btn btn-secondary" onclick="APP.closeModal()">Cancel</button>
      <button class="btn btn-primary" id="btn-confirm-complete">Finish book</button>
    </div>
  `);
  // Next book: after the review by default; on a date when chosen (or when there is no review).
  const whenEl = document.getElementById('fin-next-when');
  const revEl = document.getElementById('fin-review-done');
  const syncNext = () => {
    if (!whenEl) return;
    const noReview = !revEl || revEl.checked;
    whenEl.querySelector('option[value="after"]').textContent = noReview ? 'Tomorrow' : 'After the review';
    document.getElementById('fin-next-start').style.display = whenEl.value === 'date' ? '' : 'none';
    document.getElementById('fin-next-hint').textContent = whenEl.value === 'date' ? ''
      : (noReview ? 'It starts tomorrow.' : 'It starts the day after the review ends. Pick a date to read both at once.');
  };
  whenEl?.addEventListener('change', syncNext);
  revEl?.addEventListener('change', syncNext);
  syncNext();
  const modeEl = document.getElementById('fin-mode');
  modeEl.addEventListener('change', () => {
    document.getElementById('fin-day-wrap').style.display = modeEl.value === 'day' ? '' : 'none';
    document.getElementById('fin-month-wrap').style.display = modeEl.value === 'month' ? '' : 'none';
  });
  let busy = false;
  document.getElementById('btn-confirm-complete').addEventListener('click', async () => {
    if (busy) return; busy = true;
    try {
      let date, summary = false;
      if (modeEl.value === 'month') {
        date = PAGES._monthDate(parseInt(document.getElementById('fin-year').value), parseInt(document.getElementById('fin-month').value));
        summary = true;
      } else {
        date = document.getElementById('complete-date').value || today;
        if (date > today) date = today;
      }
      const reviewDone = !inPlan || !!document.getElementById('fin-review-done')?.checked;
      const nextWhen = document.getElementById('fin-next-when')?.value || 'after';
      // "After the review": the next book is simply left to wait its turn (no fixed start).
      const nextStart = !document.getElementById('fin-next-when') ? null
        : nextWhen === 'date' ? (document.getElementById('fin-next-start').value || null)
        : (reviewDone ? SCHEDULER.addDays(today, 1) : null);

      if (remaining > 0) {
        await DB.insert('reading_log', {
          book_id: bookId, date,
          pages_planned: remaining, pages_read: remaining,
          is_review: false, current_page_after: total,
          notes: (summary ? SCHEDULER.SUMMARY + ' ' : '') + 'Finished the book'
        });
      }
      const q = app.yearQueue.find(x => x.id === queueId);
      await DB.update('yearly_queue', queueId, {
        started_date: (q && q.started_date) || date,
        completed_date: date,
        current_page: total || 1
      });
      await DB.update('books', bookId, { status: 'completed' });

      if (inPlan && app.plan) {
        const a = app.plan.anchors[queueId] || { date: today, since: today.slice(0, 4) + '-01-01', page: total + 1 };
        if (reviewDone) delete app.plan.anchors[queueId];
        else {
          const d = SCHEDULER.addDays(date, 1);
          app.plan.anchors[queueId] = { ...a, rdate: d < today ? today : d, rpage: Math.min(total || 1, (s.reviewFurthest || 0) + 1) };
        }
        if (next && nextStart) {
          const nq = app.yearQueue.find(x => x.id === next.queueId);
          app.plan.anchors[next.queueId] = {
            date: nextStart < today ? today : nextStart, since: today.slice(0, 4) + '-01-01',
            ...(nextWhen === 'date' ? { chosen: true } : {}),
            page: Math.max(parseInt(nq && nq.start_page) || 1, parseInt(nq && nq.current_page) || 1)
          };
        }
        app.plan.undo = null;
        await app._savePlan();
      }
      app.closeModal();
      app.notify('Book finished ✓', 'success');
      await app.refreshData();
      PAGES.year(PAGES._yearEl(), app);
    } catch(e) { busy = false; app.notify('Failed: ' + e.message, 'error'); }
  });
};

// The date a "some time in that month" entry is filed under: the month's last day,
// or today when the month is the current one. Local time, never UTC.
PAGES._monthDate = (year, month) => {
  const today = SCHEDULER.formatDate(new Date());
  const last = SCHEDULER.formatDate(new Date(year, month + 1, 0, 12));
  return last > today ? today : last;
};

PAGES.resetBookToSequential = async (queueId, app) => {
  // Find this book in the current schedule to show its current start date
  const schedItem = app.schedule.find(s => s.queueId === queueId);
  const currentStart = schedItem ? schedItem.readStart : '?';

  app.showModal(`
    <div class="modal-title">Reset Start Date</div>
    <div style="font-size:0.85rem;color:var(--text2);margin-bottom:0.75rem;">
      Clear any pinned date and move this book to the <strong>end of the queue</strong>.
      It will start automatically after all other books finish, following your reading routine.
    </div>
    ${currentStart !== '?' ? `<div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);margin-bottom:1.25rem;">Current scheduled start: ${currentStart}</div>` : ''}
    <div class="modal-actions">
      <button class="btn btn-secondary" onclick="APP.closeModal()">Cancel</button>
      <button class="btn btn-primary" id="btn-confirm-reset">Reset to Queue End</button>
    </div>
  `);
  setTimeout(() => {
    document.getElementById('btn-confirm-reset')?.addEventListener('click', async () => {
      try {
        const year = new Date().getFullYear();
        const queue = await DB.getYearlyQueue(year);
        // Normalise positions first
        const sorted = [...queue].sort((a,b) => (a.position||0)-(b.position||0));
        for (let i = 0; i < sorted.length; i++) {
          if (sorted[i].position !== i+1) {
            await DB.update('yearly_queue', sorted[i].id, { position: i+1 });
          }
        }
        const maxPos = sorted.length;
        await DB.update('yearly_queue', queueId, {
          pinned_start_date: null,
          started_date: null,
          completed_date: null,
          current_page: 1,
          start_page: 1,
          position: maxPos + 1
        });
        if (app.plan && app.plan.anchors[queueId]) { delete app.plan.anchors[queueId]; await app._savePlan(); }
        app.closeModal();
        app.notify('Start date reset — book moved to end of queue ✓', 'success');
        await app.refreshData();
        PAGES.year(PAGES._yearEl(), app);
      } catch(e) { app.notify('Failed: ' + e.message, 'error'); }
    });
  }, 50);
};

// ── Main Book Management ─────────────────────────────────

PAGES.setMainBook = async (queueId, app) => {
  try {
    const year = new Date().getFullYear();
    const queue = await DB.getYearlyQueue(year);
    // Clear is_main on all, set on this one
    for (const q of queue) {
      const shouldBeMain = q.id === queueId;
      if (!!q.is_main !== shouldBeMain) {
        await DB.update('yearly_queue', q.id, { is_main: shouldBeMain });
      }
    }
    app.notify('Main book updated ✓', 'success');
    await app.refreshData();
    PAGES.year(PAGES._yearEl(), app);
  } catch(e) { app.notify('Failed: ' + e.message, 'error'); }
};

PAGES._promoteMainBookIfNeeded = async (removedQueueId, app) => {
  // Called when a book is removed from the year plan.
  // If the removed book was the main book, promote the next reading book.
  const year = new Date().getFullYear();
  const queue = await DB.getYearlyQueue(year);
  const removedItem = queue.find(q => q.id === removedQueueId);
  if (!removedItem?.is_main) return; // not main — nothing to do

  // Find next reading book (has schedule, readStart <= today <= readEnd)
  const today = SCHEDULER.formatDate(new Date());
  const schedule = app.schedule || [];
  const nextReading = schedule.find(s =>
    s.queueId !== removedQueueId &&
    s.readStart <= today && s.readEnd >= today
  );
  if (nextReading) {
    await DB.update('yearly_queue', nextReading.queueId, { is_main: true });
    app.notify('Main book updated to: ' + nextReading.title, 'success');
  }
};


// Ask for a book's page count (needed to plan it). Resolves true once it is saved.
PAGES.askPages = (book, app) => new Promise(resolve => {
  app.showModal(`
    <div class="modal-title">How many pages?</div>
    <div style="font-size:0.85rem;color:var(--text2);margin-bottom:1rem;">${esc(book.title)} has no page count, so it cannot be planned yet. Use the number on the last numbered page of your copy.</div>
    <div class="form-group">
      <label>Pages</label>
      <input type="number" id="ask-pages" min="1" max="5000" inputmode="numeric" placeholder="e.g. 320">
    </div>
    <div class="modal-actions">
      <button class="btn btn-secondary" id="ask-pages-cancel">Cancel</button>
      <button class="btn btn-primary" id="ask-pages-save">Save</button>
    </div>
  `);
  let done = false;
  const finish = (v) => { if (done) return; done = true; resolve(v); };
  document.getElementById('ask-pages-cancel').addEventListener('click', () => { app.closeModal(); finish(false); });
  document.getElementById('ask-pages-save').addEventListener('click', async () => {
    const n = parseInt(document.getElementById('ask-pages').value);
    if (!(n > 0 && n <= 5000)) { app.notify('Enter the number of pages', 'error'); return; }
    try {
      await DB.update('books', book.id, { pages: n });
      book.pages = n;
      app.closeModal();
      finish(true);
    } catch (e) { app.notify('Not saved: ' + e.message, 'error'); }
  });
});

// Put a book on a year's plan: never twice, and never without a page count.
// Resolves true when it was added.
// Only one add runs at a time: further taps while it is saving are ignored, and the buttons say
// "Adding…" so it is clear the first tap was taken.
PAGES.addToPlan = async (book, year, app, btn) => {
  if (PAGES._adding) return false;
  PAGES._adding = true;
  const btns = [...document.querySelectorAll('.add-pick-btn, #btn-confirm-add-plan')];
  btns.forEach(b => { b.disabled = true; });
  const label = btn ? btn.textContent : null;
  if (btn) btn.textContent = 'Adding…';
  try {
    const res = await fetch(`${DB.url}/rest/v1/yearly_queue?year=eq.${year}&select=book_id,position&order=position.desc`, { headers: DB.headers() });
    if (!res.ok) throw new Error(await res.text());
    const rows = await res.json();
    if (rows.some(r => r.book_id === book.id)) {
      app.closeModal();
      app.notify(`Already in the ${year} plan`, 'warning');
      return false;
    }
    if (!book.pages && !(await PAGES.askPages(book, app))) return false;
    const maxPos = rows[0]?.position || 0;
    await DB.insert('yearly_queue', { book_id: book.id, year, position: maxPos + 1, current_page: 1, start_page: 1 });
    return true;
  } finally {
    PAGES._adding = false;
    btns.forEach(b => { if (b.isConnected) b.disabled = false; });
    if (btn && btn.isConnected) btn.textContent = label;
  }
};
