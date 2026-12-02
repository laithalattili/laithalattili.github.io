// Past Years / Stats Page
PAGES.stats = async (container, app) => {
  container.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
  const currentYear = new Date().getFullYear();

  // Fetch all queue data for past years
  let allQueues = {};
  try {
    const url = `${DB.url}/rest/v1/yearly_queue?select=*,book:books(*)&order=year.asc,position.asc`;
    const res = await fetch(url, { headers: DB.headers() });
    const rows = await res.json();
    rows.forEach(item => {
      // Include all years including current (shows completed books)
      if (!allQueues[item.year]) allQueues[item.year] = [];
      allQueues[item.year].push(item);
    });
  } catch(e) { app.notify('Could not load this page fully: ' + e.message, 'error'); }

  // Also pull completed books from notes for older data
  const allBooks = await DB.getBooks();
  allBooks.filter(b => b.status === 'completed' && b.notes).forEach(b => {
    const match = (b.notes||'').match(/Read (\d{4})/);
    if (!match) return;
    const year = parseInt(match[1]);
    if (year > currentYear) return;
    if (!allQueues[year]) allQueues[year] = [];
    if (!allQueues[year].find(q => (q.book_id || q.book?.id) === b.id)) {
      allQueues[year].push({ book: b, book_id: b.id, year });
    }
  });

  // ── The record: what actually happened, worked out from dates ──
  // A book counts in the year it was finished; pages count in the year they were read.
  // Planned years do not decide either.
  const allLogs = await DB.getReadingLog();
  const yOf = (d) => d ? parseInt(String(d).slice(0, 4)) : null;
  const rec = {};   // year -> { finished: Map(bookId -> {book, date, startedIn}), progress: Map, planned: [] }
  const R = (y) => (rec[y] = rec[y] || { finished: new Map(), progress: new Map(), planned: [] });
  const bookById = new Map(allBooks.map(b => [b.id, b]));
  const finishYear = new Map();   // bookId -> latest year it was finished
  const rows = Object.values(allQueues).flat();
  rows.forEach(q => {
    const book = q.book || bookById.get(q.book_id);
    if (!book) return;
    let fy = null, date = null;
    if (q.completed_date) { fy = yOf(q.completed_date); date = q.completed_date; }
    else if ((book.status === 'completed') && q.year < currentYear) fy = q.year;   // older records without a date
    if (fy && fy <= currentYear) {
      const bookLogs = allLogs.filter(l => l.book_id === book.id && !l.is_review && !SCHEDULER.isSummary(l) && (!date || l.date <= date));
      const first = bookLogs.length ? bookLogs.reduce((a, c) => a.date < c.date ? a : c).date : null;
      R(fy).finished.set(book.id, { book, date, first, startedIn: first && yOf(first) < fy ? yOf(first) : null });
      if (!finishYear.has(book.id) || finishYear.get(book.id) < fy) finishYear.set(book.id, fy);
    }
  });
  // Books read in a year but not finished in it: "in progress at year end"
  allLogs.filter(l => !l.is_review && !SCHEDULER.isSummary(l) && (l.pages_read || 0) > 0).forEach(l => {
    const y = yOf(l.date);
    if (y > currentYear || (rec[y] && rec[y].finished.has(l.book_id))) return;
    const book = bookById.get(l.book_id);
    if (!book) return;
    const p = R(y).progress.get(book.id) || { book, to: 0, pages: 0 };
    p.to = Math.max(p.to, parseInt(l.current_page_after) || 0);
    p.pages += l.pages_read || 0;
    R(y).progress.set(book.id, p);
  });
  Object.values(rec).forEach(r => r.finished.forEach((v, id) => r.progress.delete(id)));
  // Past plans that were never read are listed quietly, so nothing silently disappears.
  rows.filter(q => q.year < currentYear).forEach(q => {
    const book = q.book || bookById.get(q.book_id);
    if (!book || (rec[q.year] && (rec[q.year].finished.has(book.id) || rec[q.year].progress.has(book.id)))) return;
    if (book.status === 'completed' && !q.completed_date) return;
    R(q.year).planned.push(book);
  });
  const pagesIn = (y) => allLogs.filter(l => yOf(l.date) === y && !l.is_review).reduce((s, l) => s + (l.pages_read || 0), 0);

  const years = Object.keys(rec).map(Number).filter(y => y <= currentYear)
    .filter(y => rec[y].finished.size || rec[y].progress.size || pagesIn(y) || rec[y].planned.length)
    .sort((a, b) => b - a);

  if (!years.length) {
    container.innerHTML = `
      <div class="page-title">Past Years</div>
      <div class="empty">
        <div class="empty-icon">◈</div>
        <div class="empty-text">No past years recorded yet</div>
        <div style="font-size:0.8rem;color:var(--text3);margin-top:0.5rem;">Books you complete will appear here</div>
      </div>
    `;
    return;
  }

  const collapseKey = 'llm_stats_collapse';
  let collapsed = JSON.parse(localStorage.getItem(collapseKey) || '{}');

  const renderYear = (year) => {
    const r = rec[year];
    const items = [...r.finished.values()].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const pagesRead = pagesIn(year);
    const isCollapsed = collapsed[year] !== false;

    const cats = {};
    items.forEach(({ book }) => {
      const bookCats = book.categories?.length ? book.categories : (book.category ? [book.category] : []);
      bookCats.forEach(c => { cats[c] = (cats[c]||0)+1; });
    });

    return `
      <div style="margin-bottom:0.875rem;">
        <div class="year-header-stats" data-year="${year}"
          style="display:flex;align-items:center;justify-content:space-between;
            padding:0.75rem 1rem;background:var(--bg2);border:1px solid var(--border);
            border-radius:var(--radius2);cursor:pointer;opacity:0.72;">
          <div style="display:flex;align-items:center;gap:0.75rem;">
            <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);letter-spacing:0.08em;">✓ ${year}</span>
            <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);">
              ${items.length} finished · ${pagesRead.toLocaleString()}p read
            </span>
          </div>
          <span class="stats-chevron" data-year="${year}" style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);">${isCollapsed ? '▼' : '▲'}</span>
        </div>

        <div class="stats-year-content" data-year="${year}" style="display:${isCollapsed ? 'none' : 'block'};">
          ${Object.keys(cats).length ? `
            <div class="card" style="margin-top:0.4rem;margin-bottom:0.4rem;">
              <div class="card-meta" style="margin-bottom:0.6rem;">By Category</div>
              ${Object.entries(cats).sort((a,b)=>b[1]-a[1]).map(([c,n]) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:0.3rem 0;border-bottom:1px solid var(--border);font-size:0.82rem;">
                  <span>${esc(c)}</span>
                  <div style="display:flex;align-items:center;gap:0.5rem;">
                    <div style="width:60px;height:2px;background:var(--bg4);border-radius:1px;">
                      <div style="width:${Math.round((n/items.length)*100)}%;height:100%;background:var(--accent);border-radius:1px;"></div>
                    </div>
                    <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);">${n}</span>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <div class="card" style="margin-top:0.4rem;">
            ${items.length ? '' : '<div style="font-size:0.82rem;color:var(--text3);padding:0.4rem 0;">No book finished this year.</div>'}
            ${items.map(({ book, date, first, startedIn }) => `
                <div class="book-item" style="opacity:0.85;">
                  <div class="book-cover">${book.cover_url ? `<img src="${esc(book.cover_url)}" alt="">` : ''}</div>
                  <div class="book-info">
                    <div class="book-title" style="color:var(--text2);font-size:0.88rem;">
                      ${book.is_favorite ? '<span style="color:var(--accent);">★ </span>' : ''}${esc(book.title)}
                    </div>
                    <div class="book-author">${esc(book.author)}</div>
                    <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);margin-top:0.2rem;">
                      ${first ? SCHEDULER.formatDateShort(first) + ' → ' : ''}${date ? SCHEDULER.formatDateShort(date) : 'finished'}${startedIn ? ` · started ${startedIn}` : ''}
                    </div>
                  </div>
                  <div class="book-right">${book.pages ? `<div class="book-pages">${book.pages}p</div>` : ''}</div>
                </div>`).join('')}
          </div>
          ${r.progress.size ? `
          <div class="card" style="margin-top:0.4rem;">
            <div class="card-meta" style="margin-bottom:0.4rem;">In progress at year end</div>
            ${[...r.progress.values()].map(p => {
              const fy = finishYear.get(p.book.id);
              return `<div style="display:flex;justify-content:space-between;gap:0.5rem;padding:0.35rem 0;border-top:1px solid var(--border);font-size:0.84rem;">
                <span style="min-width:0;">${esc(p.book.title)}</span>
                <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);flex-shrink:0;">${p.pages}p read${p.to ? ` · to p.${p.to}` : ''}${fy && fy > year ? ` · finished ${fy}` : ''}</span>
              </div>`;
            }).join('')}
          </div>` : ''}
          ${r.planned.length ? `
          <div style="font-size:0.78rem;color:var(--text3);margin:0.5rem 0.25rem 0;">Planned but not read: ${r.planned.map(b => esc(b.title)).join(', ')}</div>` : ''}
        </div>
      </div>
    `;
  };

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.25rem;">
      <div class="page-title">Past Years</div>
      <button class="btn btn-secondary btn-sm" id="btn-toggle-all-stats">Expand All</button>
    </div>
    <div class="page-subtitle">${years.length} year${years.length!==1?'s':''} of reading</div>
    ${years.map(y => renderYear(y)).join('')}
  `;

  // Toggle individual years
  document.querySelectorAll('.year-header-stats').forEach(header => {
    header.addEventListener('click', () => {
      const year = parseInt(header.dataset.year);
      const content = document.querySelector(`.stats-year-content[data-year="${year}"]`);
      const chevron = document.querySelector(`.stats-chevron[data-year="${year}"]`);
      const isHidden = content.style.display === 'none';
      content.style.display = isHidden ? 'block' : 'none';
      collapsed[year] = !isHidden;
      if (chevron) chevron.textContent = isHidden ? '▲' : '▼';
      localStorage.setItem(collapseKey, JSON.stringify(collapsed));
    });
  });

  // Toggle all
  document.getElementById('btn-toggle-all-stats')?.addEventListener('click', () => {
    const anyOpen = [...document.querySelectorAll('.stats-year-content')].some(c => c.style.display !== 'none');
    document.querySelectorAll('.stats-year-content').forEach(c => {
      const year = c.dataset.year;
      c.style.display = anyOpen ? 'none' : 'block';
      collapsed[year] = anyOpen;
      const chevron = document.querySelector(`.stats-chevron[data-year="${year}"]`);
      if (chevron) chevron.textContent = anyOpen ? '▼' : '▲';
    });
    localStorage.setItem(collapseKey, JSON.stringify(collapsed));
    document.getElementById('btn-toggle-all-stats').textContent = anyOpen ? 'Expand All' : 'Collapse All';
  });
};
