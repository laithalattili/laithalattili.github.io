// Week Page - with navigation, clickable days, past/future logging
PAGES.week = async (container, app, weekOffset = 0) => {
  container.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
  await app.ensureFresh();

  const { start, end } = SCHEDULER.getWeekBounds(weekOffset);
  const today = SCHEDULER.formatDate(new Date());
  const isCurrentWeek = weekOffset === 0;

  const DAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weekDays = SCHEDULER.getWeekPlans(app.schedule, app.readingLog, start);

  const totalPlanned = weekDays.reduce((s, d) => s + d.dayPlans.reduce((ss, p) => ss + p.pagesPlanned, 0), 0);
  const totalRead = weekDays.reduce((s, d) => s + d.dayPlans.reduce((ss, p) => ss + p.pagesRead, 0), 0);
  const weekPct = totalPlanned > 0 ? Math.round((totalRead / totalPlanned) * 100) : 0;

  container.innerHTML = `
    <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.25rem;">
      <div class="page-title" style="margin-bottom: 0;">Week</div>
      <div style="display: flex; align-items: center; gap: 0.5rem;">
        <button class="icon-btn" id="btn-prev-week" title="Previous week">◀</button>
        <span style="font-family: var(--mono); font-size: 0.74rem; color: var(--text3);">${isCurrentWeek ? 'This Week' : weekOffset < 0 ? `${Math.abs(weekOffset)}w ago` : `In ${weekOffset}w`}</span>
        <button class="icon-btn" id="btn-next-week" title="Next week">▶</button>
      </div>
    </div>
    <div class="page-subtitle">${SCHEDULER.formatDateShort(start)} — ${SCHEDULER.formatDateShort(end)}</div>

    <!-- 7-day grid -->
    <div class="week-grid" style="margin-bottom: 1.25rem;">
      ${weekDays.map((day, i) => {
        const isToday = day.dateStr === today;
        const isPast = day.dateStr < today;
        const hasPlan = day.dayPlans.length > 0;
        const dayTotal = day.dayPlans.reduce((s, p) => s + p.pagesPlanned, 0);
        const dayRead = day.dayPlans.reduce((s, p) => s + p.pagesRead, 0);
        const allLogged = hasPlan && day.dayPlans.every(p => p.logged && p.pagesRead >= p.pagesPlanned && p.pagesPlanned > 0);
        const dayPct = dayTotal > 0 ? Math.min(100, Math.round((dayRead / dayTotal) * 100)) : 0;

        return `
          ${(() => {
            const isPartial = hasPlan && dayRead > 0 && dayRead < dayTotal;
            const isMissed = hasPlan && isPast && !isToday && dayRead === 0;
            const stateClass = !hasPlan ? 'no-reading' :
              allLogged ? 'done' :
              isPartial ? 'partial' :
              isMissed ? 'missed' :
              'has-reading';
            return `
          <div class="week-day ${isToday ? 'today ' : ''}${stateClass}"
               style="cursor: pointer; position: relative;"
               data-date="${day.dateStr}">
            <div class="week-day-name">${DAYS_SHORT[i]}</div>
            <div style="font-family: var(--mono); font-size: 0.74rem; color: var(--text3); margin-bottom: 0.15rem;">
              ${new Date(day.dateStr + 'T00:00:00').getDate()}
            </div>
            <div class="week-day-pages" style="${isMissed ? 'color:var(--red);' : allLogged ? 'color:var(--green-light);' : ''}">
              ${hasPlan ? dayTotal : '—'}
            </div>
            ${hasPlan ? `
              <div style="font-size: 0.74rem; margin-top: 0.2rem; font-family: var(--mono);
                color: ${allLogged ? 'var(--green-light)' : isPartial ? 'var(--accent)' : isMissed ? 'var(--red)' : 'transparent'};">
                ${allLogged ? '✓' : isPartial ? `${dayPct}%` : isMissed ? '!' : '·'}
              </div>
              <div style="height: 3px; background: var(--bg4); border-radius: 2px; margin-top: 0.25rem; overflow: hidden;">
                <div style="height: 100%; width: ${allLogged ? 100 : dayPct}%;
                  background: ${allLogged ? 'var(--green)' : isPartial ? 'var(--red)' : 'transparent'};
                  border-radius: 2px;"></div>
              </div>
            ` : ''}
          </div>`;
          })()}
        `;
      }).join('')}
    </div>

    <!-- Weekly summary -->
    <div class="card" style="margin-bottom: 1rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
        <div>
          <div class="card-meta">Weekly Progress</div>
          <div style="font-family: var(--mono); font-size: 1.1rem; color: var(--text); margin-top: 0.2rem;">
            ${totalRead} <span style="color: var(--text3);">/ ${totalPlanned} pages</span>
          </div>
        </div>
        <div class="tag ${weekPct >= 100 ? 'green' : weekPct >= 60 ? '' : 'red'}">${weekPct}%</div>
      </div>
      <div class="progress-bar">
        <div class="progress-fill" style="width: ${weekPct}%;"></div>
      </div>
    </div>

    <!-- Day by day detail -->
    <div class="card">
      <div class="card-meta" style="margin-bottom: 1rem;">Day by Day</div>
      ${weekDays.map((day, i) => {
        const isToday = day.dateStr === today;
        const isPast = day.dateStr < today;
        const isFuture = day.dateStr > today;
        const hasPlan = day.dayPlans.length > 0;
        const totalPlanned = day.dayPlans.reduce((s,p) => s+p.pagesPlanned, 0);
        const totalRead = day.dayPlans.reduce((s,p) => s+p.pagesRead, 0);
        const pct = totalPlanned > 0 ? Math.min(100, Math.round((totalRead/totalPlanned)*100)) : 0;
        const isComplete = hasPlan && totalPlanned > 0 && totalRead >= totalPlanned && day.dayPlans.every(p => p.logged);
        const isPartial = hasPlan && totalRead > 0 && totalRead < totalPlanned;
        const isMissed = hasPlan && isPast && !isToday && totalRead === 0;

        // Border color based on state
        const borderColor = isComplete ? 'var(--green)' :
          isPartial ? 'var(--accent)' :
          isMissed ? 'var(--red)' :
          isToday ? 'var(--accent)' : 'transparent';

        return `
          <div class="book-item day-row" data-date="${day.dateStr}"
            style="cursor:pointer;border-left:3px solid ${borderColor};padding-left:0.75rem;
              background:${isComplete ? 'rgba(46,125,82,0.05)' : isPartial ? 'rgba(196,98,45,0.05)' : isMissed ? 'rgba(184,50,50,0.05)' : !hasPlan ? 'repeating-linear-gradient(45deg,var(--bg3),var(--bg3) 3px,var(--bg4) 3px,var(--bg4) 6px)' : 'transparent'};
              border-radius:0 var(--radius) var(--radius) 0;margin-left:-0.25rem;">
            <div class="book-info">
              <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.2rem;">
                <div class="book-title" style="font-size:0.85rem;font-weight:${isToday?'600':'400'};">
                  ${DAYS_SHORT[i]}, ${SCHEDULER.formatDateShort(day.dateStr)}
                </div>
                ${isToday ? '<span class="tag" style="font-size:0.74rem;">Today</span>' : ''}
                ${isComplete ? '<span style="font-family:var(--mono);font-size:0.74rem;color:var(--green);">✓ complete</span>' : ''}
                ${isMissed ? '<span style="font-family:var(--mono);font-size:0.74rem;color:var(--red);">missed</span>' : ''}
                ${isPartial ? `<span style="font-family:var(--mono);font-size:0.74rem;color:var(--accent);">${pct}%</span>` : ''}
              </div>
              ${hasPlan ? day.dayPlans.map(p => `
                <div style="font-size:0.74rem;color:var(--text2);margin-top:0.1rem;">
                  ${esc(p.book.title.length > 32 ? p.book.title.slice(0,32)+'…' : p.book.title)}
                  <span style="color:var(--text3);font-family:var(--mono);font-size:0.74rem;">
                    · pp.${p.fromPage}–${p.toPage}
                    ${p.pagesRead > 0 && p.pagesRead < p.pagesPlanned ? ` (read ${p.pagesRead}p)` : ''}
                    ${p.type === 'review' ? ' review' : ''}
                  </span>
                </div>
              `).join('') : '<div style="font-size:0.74rem;color:var(--text3);">Rest</div>'}

              ${isPartial ? `
                <div class="progress-bar" style="height:2px;margin-top:0.5rem;margin-bottom:0;">
                  <div class="progress-fill" style="width:${pct}%;"></div>
                </div>
              ` : ''}
            </div>
            <div class="book-right" style="align-self:center;">
              ${hasPlan ? `<div class="book-pages" style="color:${isComplete?'var(--green)':isMissed?'var(--red)':'var(--text2)'};">${totalPlanned}p</div>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  // Event delegation for all day clicks - use capture to avoid duplicates
  // Debounce flag to prevent multiple showDayDetail calls
  let _detailOpen = false;
  const weekClickHandler = (e) => {
    const dayEl = e.target.closest('[data-date]');
    if (!dayEl) return;
    if (e.target.closest('button')) return;
    if (_detailOpen) return;
    const dateStr = dayEl.dataset.date;
    if (!dateStr) return;
    _detailOpen = true;
    setTimeout(() => { _detailOpen = false; }, 500);
    PAGES.showDayDetail(dateStr, app, weekOffset);
  };
  const mc = document.getElementById('main-content');
  mc._weekHandler && mc.removeEventListener('click', mc._weekHandler);
  mc._weekHandler = weekClickHandler;
  mc.addEventListener('click', weekClickHandler);

  document.getElementById('btn-prev-week').addEventListener('click', () => {
    PAGES.week(document.getElementById('main-content'), app, weekOffset - 1);
  });
  document.getElementById('btn-next-week').addEventListener('click', () => {
    PAGES.week(document.getElementById('main-content'), app, weekOffset + 1);
  });
};


// Day dialog: the day's goals (on today, also every open day of this week), one tap to tick each,
// "I reached page …" for anything else, and the entries logged on that day.
PAGES.showDayDetail = (dateStr, app, weekOffset = 0) => {
  const today = SCHEDULER.formatDate(new Date());
  const isPast = dateStr < today;
  const isFuture = dateStr > today;
  const logDate = isFuture ? today : dateStr;
  const displayDate = SCHEDULER.formatDateDisplay(dateStr);

  const all = dateStr === today
    ? SCHEDULER.getTodayPlans(app.schedule, app.readingLog)
    : SCHEDULER.getDayPlans(app.schedule, app.readingLog, dateStr);
  const items = all.filter(p => !p.history);
  const dayLogs = app.readingLog.filter(l => l.date === dateStr && !SCHEDULER.isSummary(l));
  const titleOf = (bookId) => {
    const s = app.schedule.find(x => x.bookId === bookId);
    return s ? s.title : 'Book';
  };

  // Books that can take a "reached page" entry
  const opts = [];
  for (const s of app.schedule) {
    const total = parseInt(s.pages) || 200;
    if (s.closed && !(s.plan || []).length) continue;
    if (!s.anchored) continue;
    if (!s.closed && s.furthest < total) opts.push({ v: s.queueId + '|r', label: `${esc(s.title)} · reading, at p.${s.furthest}` });
    else if (s.reviewFurthest < total) opts.push({ v: s.queueId + '|v', label: `${esc(s.title)} · review, at p.${s.reviewFurthest}` });
  }
  const first = items.find(p => !p.done) || items[0];
  const firstV = first ? first.book.queueId + '|' + (first.type === 'review' ? 'v' : 'r') : null;

  app.showModal(`
    <div class="modal-title">${displayDate}</div>
    ${isPast ? '<div class="day-tag" style="font-family:var(--mono);font-size:0.74rem;color:var(--accent);margin-bottom:1rem;letter-spacing:0.06em;">PAST DAY</div>' : ''}
    ${isFuture ? '<div class="day-tag" style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);margin-bottom:1rem;letter-spacing:0.06em;">FUTURE DAY · reading ahead is logged on today</div>' : ''}

    ${items.length === 0 ? `<div style="font-size:0.85rem;color:var(--text3);margin-bottom:1rem;">Nothing planned on this day.</div>` : ''}

    ${items.map((plan, idx) => `
      <div class="plan-block" data-idx="${idx}" style="margin-bottom:0.875rem;padding-bottom:0.875rem;border-bottom:1px solid var(--border);">
        <div style="font-weight:500;font-size:0.92rem;margin-bottom:0.15rem;">${esc(plan.book.title)}</div>
        <div style="font-size:0.74rem;color:${plan.overdue ? 'var(--red)' : 'var(--text2)'};margin-bottom:0.6rem;font-family:var(--mono);">
          ${plan.optional ? 'Optional · ' : ''}${plan.type === 'review' ? 'Review' : 'Reading'}${plan.overdue && dateStr === today ? ' · missed ' + SCHEDULER.dayShort(plan.date) + ' ' + SCHEDULER.formatDateShort(plan.date) : ''} · pp.${plan.fromPage}–${plan.toPage} · ${plan.pagesPlanned}p${plan.pagesRead > 0 && !plan.done ? ` · ${plan.pagesRead}p read` : ''}
        </div>
        ${plan.done
          ? `<div class="plan-done" style="color:var(--green-light);font-family:var(--mono);font-size:0.75rem;">✓ Done</div>`
          : `<button class="btn btn-primary btn-sm quick-done-btn" data-idx="${idx}" style="width:100%;justify-content:center;min-height:40px;">✓ Done — pp.${plan.fromPage}–${plan.toPage}</button>`}
      </div>
    `).join('')}

    ${opts.length ? `
    <div style="background:var(--bg3);border:1px solid var(--border);border-radius:var(--radius);padding:0.875rem;margin-bottom:1rem;">
      <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);letter-spacing:0.08em;text-transform:uppercase;margin-bottom:0.5rem;">Read a different amount</div>
      <div class="form-group">
        <label>Book</label>
        <select id="reach-book">
          ${opts.map(o => `<option value="${o.v}" ${o.v === firstV ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label>I reached page</label>
        <input type="number" id="reach-page" min="1" inputmode="numeric" placeholder="e.g. 148">
        <div style="font-size:0.74rem;color:var(--text3);margin-top:0.3rem;">Every planned day up to that page is ticked: catching up and reading ahead both work this way.</div>
      </div>
      <div class="form-group" style="margin-bottom:0;">
        <label>Notes</label>
        <textarea id="reach-notes" rows="2" placeholder="Thoughts..."></textarea>
      </div>
    </div>` : ''}

    ${dayLogs.length ? `
    <div style="margin-bottom:1rem;">
      <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);letter-spacing:0.08em;text-transform:uppercase;margin-bottom:0.4rem;">Logged on this day</div>
      ${dayLogs.map(l => `
        <div class="day-log-row" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;padding:0.3rem 0;">
          <div style="font-size:0.8rem;color:var(--text2);min-width:0;">${esc(titleOf(l.book_id))}
            <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);"> · ${l.pages_read || 0}p${l.current_page_after ? ' · to p.' + l.current_page_after : ''}${l.is_review ? ' · review' : ''}</span>
          </div>
          <button class="btn btn-danger btn-sm del-log-btn" data-id="${l.id}" style="min-height:36px;">Delete</button>
        </div>`).join('')}
    </div>` : ''}

    <div class="modal-actions">
      <button class="btn btn-secondary" onclick="APP.closeModal()">Close</button>
      ${opts.length ? '<button class="btn btn-primary" id="btn-save-day-log">Save</button>' : ''}
    </div>
  `);

  const finish = (msg) => {
    app.closeModal();
    if (msg) app.notify(msg, 'success');
    app.rerender(weekOffset);
  };
  let busy = false;
  const once = async (fn) => { if (busy) return; busy = true; try { await fn(); } finally { busy = false; } };

  document.querySelectorAll('.quick-done-btn').forEach(btn => {
    btn.addEventListener('click', () => once(async () => {
      const plan = items[parseInt(btn.dataset.idx)];
      const ok = await app.logReading({
        queueId: plan.book.queueId, toPage: plan.toPage, isReview: plan.type === 'review',
        date: logDate, planned: plan.pagesPlanned
      });
      if (ok) finish('Logged ✓');
    }));
  });

  document.getElementById('btn-save-day-log')?.addEventListener('click', () => once(async () => {
    const v = document.getElementById('reach-book')?.value || '';
    const page = parseInt(document.getElementById('reach-page')?.value);
    const notes = document.getElementById('reach-notes')?.value || '';
    if (!v || isNaN(page) || page < 1) { app.notify('Enter the page you reached', 'error'); return; }
    const [queueId, kind] = v.split('|');
    const ok = await app.logReading({ queueId, toPage: page, isReview: kind === 'v', date: logDate, notes });
    if (ok) finish('Saved ✓');
  }));

  document.querySelectorAll('.del-log-btn').forEach(btn => {
    btn.addEventListener('click', () => once(async () => {
      if (!confirm('Delete this entry? The pages it covered become unread again.')) return;
      const ok = await app.deleteLog(btn.dataset.id);
      if (ok) finish('Entry deleted');
    }));
  });
};
