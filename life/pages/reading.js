// Reading Page — consolidated Today + This Week
PAGES.reading = async (container, app, weekOffset = 0) => {
  if (!app._loaded) container.innerHTML = '<div class="loading"><div class="spinner"></div>Loading...</div>';
  await app.ensureFresh();

  const today = SCHEDULER.formatDate(new Date());
  const todayDisplay = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  const { start, end } = SCHEDULER.getWeekBounds(weekOffset);
  const isCurrentWeek = weekOffset === 0;
  const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

  // Today's plans
  const todayPlans = isCurrentWeek ? SCHEDULER.getTodayPlans(app.schedule, app.readingLog) : [];
  const required = todayPlans.filter(p => !p.optional);
  const totalPlanned = required.reduce((s,p) => s + p.pagesPlanned, 0);
  const totalRead = required.reduce((s,p) => s + p.pagesRead, 0);
  const totalPct = totalPlanned > 0 ? Math.min(100, Math.round((totalRead/totalPlanned)*100)) : 0;
  const allDone = required.length > 0 && required.every(p => p.pagesRead >= p.pagesPlanned && p.pagesPlanned > 0);

  // Year stats
  const year = new Date().getFullYear();
  // Every page read this year counts, whichever book and whichever year's list it was in.
  const yearLogs = app.readingLog.filter(l => l.date >= `${year}-01-01` && l.date <= `${year}-12-31` && !l.is_review);
  const pagesThisYear = yearLogs.reduce((s,l) => s + (l.pages_read||0), 0);
  const streak = SCHEDULER.calculateStreak(app.readingLog);

  // Week days
  const weekDays = SCHEDULER.getWeekPlans(app.schedule, app.readingLog, start);

  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.2rem;">
      <div class="page-title">Reading</div>
      <div style="display:flex;align-items:center;gap:0.4rem;">
        <button class="icon-btn" id="btn-prev-week" title="Previous week">◀</button>
        <span style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);">
          ${isCurrentWeek ? 'This Week' : weekOffset < 0 ? `${Math.abs(weekOffset)}w ago` : `In ${weekOffset}w`}
        </span>
        <button class="icon-btn" id="btn-next-week" title="Next week">▶</button>
      </div>
    </div>
    <div class="page-subtitle">${SCHEDULER.formatDateShort(start)} — ${SCHEDULER.formatDateShort(end)}</div>

    ${isCurrentWeek ? `
    ${PAGES._planNotices(app, today)}
    <!-- Today section -->
    <div style="font-family:var(--mono);font-size:0.74rem;color:var(--accent);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:0.5rem;">
      Today · ${todayDisplay}
    </div>

    ${todayPlans.length === 0 ? `
      <div class="card" style="text-align:center;padding:1.5rem;margin-bottom:1rem;">
        <div style="color:var(--text3);font-size:0.9rem;">
          ${(() => { const next = app.schedule.find(s => s.readStart > today); return next ? `Next: <span style="color:var(--accent);">${esc(next.title)}</span> · ${SCHEDULER.formatDateDisplay(next.readStart)}` : 'No reading scheduled — rest day'; })()}
        </div>
      </div>
    ` : `
      ${required.length > 1 ? `
        <div class="card" style="margin-bottom:0.75rem;border-color:${allDone ? 'var(--green)' : 'var(--border)'};">
          <div class="today-label">Combined Target</div>
          <div class="pages-target">
            <div class="pages-number" style="color:${allDone ? 'var(--green-light)' : 'var(--accent)'};">${totalRead}</div>
            <div class="pages-label">of ${totalPlanned}<br>pages today</div>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${totalPct}%;"></div></div>
          <div class="progress-labels"><span>${required.length} books</span><span>${totalPct}%</span></div>
        </div>
      ` : ''}

      ${todayPlans.map((plan, idx) => {
        const pct = plan.pagesPlanned > 0 ? Math.min(100, Math.round((plan.pagesRead/plan.pagesPlanned)*100)) : 0;
        const done = plan.pagesRead >= plan.pagesPlanned && plan.pagesPlanned > 0;
        const isReview = plan.type === 'review';
        return `
          <div class="today-card${plan.optional ? ' optional-card' : ''}" style="margin-bottom:0.75rem;${plan.optional && !done ? 'opacity:0.72;border-style:dashed;' : ''}${done ? 'border-color:var(--green);' : isReview ? 'border-left:3px solid var(--blue);' : ''}">
            <div class="today-label" style="${isReview ? 'color:var(--blue);' : ''}">${plan.optional ? 'Optional · rest day · ' : ''}${isReview ? 'Review Session' : 'Reading'}${plan.overdue ? ' · missed ' + SCHEDULER.dayShort(plan.date) + ' ' + SCHEDULER.formatDateShort(plan.date) : ''}${required.length > 1 && !plan.optional ? ` · ${idx+1}/${todayPlans.length}` : ''}</div>
            <div class="today-book-title">${esc(plan.book.title)}</div>
            <div class="today-book-author">${esc(plan.book.author)}</div>
            ${(() => { const q = (app.yearQueue || []).find(x => x.id === plan.book.queueId);
              return q && SCHEDULER.hasOwnSchedule(q, app.phases) ? `<div class="own-sum" style="color:var(--accent);">📅 Own schedule · ${esc(SCHEDULER.ownScheduleSummary(q, app.phases))}</div>` : ''; })()}
            <div style="display:flex;align-items:baseline;gap:1rem;margin:0.875rem 0;">
              <div style="text-align:center;">
                <div style="font-family:var(--mono);font-size:1.6rem;color:var(--accent);line-height:1;">${plan.fromPage}</div>
                <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);text-transform:uppercase;letter-spacing:0.08em;">from</div>
              </div>
              <div style="color:var(--text3);font-family:var(--mono);">→</div>
              <div style="text-align:center;">
                <div style="font-family:var(--mono);font-size:1.6rem;color:var(--accent);line-height:1;">${plan.toPage}</div>
                <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);text-transform:uppercase;letter-spacing:0.08em;">to</div>
              </div>
              <div style="color:var(--text3);font-family:var(--mono);">·</div>
              <div style="text-align:center;">
                <div style="font-family:var(--mono);font-size:1.6rem;line-height:1;">${plan.pagesPlanned}</div>
                <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);text-transform:uppercase;letter-spacing:0.08em;">pages</div>
              </div>
            </div>
            <div class="progress-bar"><div class="progress-fill" style="width:${pct}%;${done ? 'background:var(--green);' : ''}"></div></div>
            <div class="progress-labels">
              <span style="color:var(--text3);font-size:0.74rem;">${plan.book.pct}% of book · Finish ${SCHEDULER.formatDateShort(plan.book.readEnd)} · Review ends ${SCHEDULER.formatDateShort(plan.book.reviewEnd)}</span>
              <span>${pct}%</span>
            </div>
            ${done ? `<div style="color:var(--green-light);font-family:var(--mono);font-size:0.74rem;margin-bottom:0.5rem;">✓ Done</div>` : ''}
            <div style="display:flex;gap:0.5rem;flex-wrap:wrap;margin-top:0.5rem;">
              ${done ? '' : `<button class="btn btn-primary btn-sm tick-btn" data-idx="${idx}" style="min-height:40px;">✓ Done pp.${plan.fromPage}–${plan.toPage}</button>`}
              <button class="btn btn-secondary btn-sm log-today-btn" data-idx="${idx}" style="min-height:40px;">${done ? 'Details' : 'Other pages…'}</button>
            </div>
          </div>
        `;
      }).join('')}
    `}

    <!-- Year stats strip -->
    <div style="display:flex;gap:0.6rem;margin-bottom:1.25rem;">
      <div class="stat-card" style="flex:1;padding:0.875rem;">
        <div class="stat-number" style="font-size:1.3rem;">${pagesThisYear.toLocaleString()}</div>
        <div class="stat-label">Pages ${year}</div>
      </div>
      <div class="stat-card" style="flex:1;padding:0.875rem;">
        <div class="stat-number" style="font-size:1.3rem;color:${streak >= 7 ? 'var(--accent)' : 'var(--text)'};">${streak}${streak >= 7 ? ' 🔥' : ''}</div>
        <div class="stat-label">Streak</div>
      </div>
    </div>
    ` : ''}

    <!-- Week grid -->
    <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);letter-spacing:0.1em;text-transform:uppercase;margin-bottom:0.5rem;">Week Overview</div>
    <div class="week-grid" style="margin-bottom:1.25rem;">
      ${weekDays.map((day, i) => {
        const isToday = day.dateStr === today;
        const isPast = day.dateStr < today;
        const hasPlan = day.dayPlans.length > 0;
        const hasReview = day.dayPlans.some(p => p.type === 'review');
        const hasReading = day.dayPlans.some(p => p.type === 'reading');
        const dayTotal = day.dayPlans.reduce((s,p) => s+p.pagesPlanned, 0);
        const dayRead = day.dayPlans.reduce((s,p) => s+p.pagesRead, 0);
        const dayPct = dayTotal > 0 ? Math.min(100, Math.round((dayRead/dayTotal)*100)) : 0;
        const isComplete = hasPlan && dayTotal > 0 && day.dayPlans.every(p => p.logged && p.pagesRead >= p.pagesPlanned);
        const isPartial = hasPlan && dayRead > 0 && !isComplete;
        const isMissed = hasPlan && isPast && !isToday && dayRead === 0;
        const stateClass = !hasPlan ? 'no-reading' : isComplete ? 'done' : isPartial ? 'partial' : isMissed ? 'missed' : 'has-reading';
        const borderColor = hasReview && !hasReading ? 'var(--blue)' : '';

        return `
          <div class="week-day ${isToday ? 'today ' : ''}${stateClass}"
               style="cursor:pointer;${borderColor ? 'border-color:'+borderColor+';' : ''}"
               data-date="${day.dateStr}">
            <div class="week-day-name">${SCHEDULER.dayShort(day.dateStr)}</div>
            <div style="font-family:var(--mono);font-size:0.74rem;color:var(--text3);margin-bottom:0.15rem;">${new Date(day.dateStr+'T12:00:00').getDate()}</div>
            <div class="week-day-pages" style="${isMissed ? 'color:var(--red);' : isComplete ? 'color:var(--green-light);' : hasReview && !hasReading ? 'color:var(--blue);' : ''}">
              ${hasPlan ? dayTotal : '—'}
            </div>
            ${hasPlan ? `
              <div style="font-size:0.74rem;margin-top:0.15rem;font-family:var(--mono);color:${isComplete ? 'var(--green-light)' : isPartial ? 'var(--accent)' : isMissed ? 'var(--red)' : 'transparent'};">
                ${isComplete ? '✓' : isPartial ? dayPct+'%' : isMissed ? '!' : '·'}
              </div>
              <div style="height:3px;background:var(--bg4);border-radius:2px;margin-top:0.2rem;overflow:hidden;">
                <div style="height:100%;width:${isComplete ? 100 : dayPct}%;background:${isComplete ? 'var(--green)' : isPartial ? 'var(--red)' : 'transparent'};border-radius:2px;"></div>
              </div>
            ` : ''}
          </div>
        `;
      }).join('')}
    </div>

    <!-- Week progress -->
    ${(() => {
      const wkPlanned = weekDays.reduce((s,d) => s+d.dayPlans.reduce((ss,p) => ss+p.pagesPlanned, 0), 0);
      const wkRead = weekDays.reduce((s,d) => s+d.dayPlans.reduce((ss,p) => ss+p.pagesRead, 0), 0);
      const wkPct = wkPlanned > 0 ? Math.round((wkRead/wkPlanned)*100) : 0;
      return `
        <div class="card" style="margin-bottom:1rem;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;">
            <div class="card-meta">Weekly Progress</div>
            <div style="font-family:var(--mono);font-size:0.85rem;">${wkRead} <span style="color:var(--text3);">/ ${wkPlanned}p</span></div>
            <div class="tag ${wkPct >= 100 ? 'green' : wkPct >= 60 ? '' : 'red'}">${wkPct}%</div>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${wkPct}%;"></div></div>
        </div>
      `;
    })()}

    <!-- Day by day list -->
    <div class="card">
      <div class="card-meta" style="margin-bottom:0.875rem;">Day by Day</div>
      ${weekDays.map((day, i) => {
        const isToday = day.dateStr === today;
        const isPast = day.dateStr < today;
        const hasPlan = day.dayPlans.length > 0;
        const totalPlanned = day.dayPlans.reduce((s,p) => s+p.pagesPlanned, 0);
        const totalRead = day.dayPlans.reduce((s,p) => s+p.pagesRead, 0);
        const pct = totalPlanned > 0 ? Math.min(100, Math.round((totalRead/totalPlanned)*100)) : 0;
        const isComplete = hasPlan && totalPlanned > 0 && totalRead >= totalPlanned && day.dayPlans.every(p => p.logged);
        const isPartial = hasPlan && totalRead > 0 && !isComplete;
        const isMissed = hasPlan && isPast && !isToday && totalRead === 0;
        const hasReview = day.dayPlans.some(p => p.type === 'review');

        return `
          <div class="book-item day-row" data-date="${day.dateStr}"
            style="cursor:pointer;
              border-left:3px solid ${isComplete ? 'var(--green)' : isPartial ? 'var(--accent)' : isMissed ? 'var(--red)' : hasPlan ? 'var(--border)' : 'transparent'};
              padding-left:0.75rem;
              background:${isComplete ? 'rgba(46,125,82,0.04)' : isPartial ? 'rgba(196,98,45,0.04)' : isMissed ? 'rgba(184,50,50,0.04)' : !hasPlan ? 'repeating-linear-gradient(45deg,var(--bg3),var(--bg3) 3px,var(--bg4) 3px,var(--bg4) 6px)' : 'transparent'};
              border-radius:0 var(--radius) var(--radius) 0;margin-left:-0.25rem;">
            <div class="book-info">
              <div style="display:flex;align-items:center;gap:0.4rem;margin-bottom:0.15rem;">
                <span style="font-size:0.85rem;font-weight:${isToday?'600':'400'};">${SCHEDULER.dayShort(day.dateStr)}, ${SCHEDULER.formatDateShort(day.dateStr)}</span>
                ${isToday ? '<span class="tag" style="font-size:0.74rem;">Today</span>' : ''}
                ${isComplete ? '<span style="font-family:var(--mono);font-size:0.74rem;color:var(--green);">✓</span>' : ''}
                ${isMissed ? '<span style="font-family:var(--mono);font-size:0.74rem;color:var(--red);">missed</span>' : ''}
                ${isPartial ? `<span style="font-family:var(--mono);font-size:0.74rem;color:var(--accent);">${pct}%</span>` : ''}
              </div>
              ${hasPlan ? day.dayPlans.map(p => `
                <div style="font-size:0.74rem;color:${p.type === 'review' ? 'var(--blue)' : 'var(--text2)'};margin-top:0.1rem;">
                  ${esc(p.book.title.length > 32 ? p.book.title.slice(0,32)+'…' : p.book.title)}
                  <span style="color:var(--text3);font-family:var(--mono);font-size:0.74rem;">
                    · pp.${p.fromPage}–${p.toPage} ${p.type === 'review' ? '(review)' : ''}
                    ${p.pagesRead > 0 && p.pagesRead < p.pagesPlanned ? `(${p.pagesRead}p read)` : ''}
                  </span>
                </div>
              `).join('') : '<div style="font-size:0.74rem;color:var(--text3);">Rest</div>'}
              ${isPartial ? `<div class="progress-bar" style="height:2px;margin-top:0.4rem;"><div class="progress-fill" style="width:${pct}%;"></div></div>` : ''}
            </div>
            <div class="book-right" style="align-self:center;">
              ${hasPlan ? `<div class="book-pages" style="color:${isComplete ? 'var(--green)' : isMissed ? 'var(--red)' : 'var(--text2)'};">${totalPlanned}p</div>` : ''}
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;

  // Navigation
  document.getElementById('btn-prev-week')?.addEventListener('click', () => PAGES.reading(document.getElementById('main-content'), app, weekOffset - 1));
  document.getElementById('btn-next-week')?.addEventListener('click', () => PAGES.reading(document.getElementById('main-content'), app, weekOffset + 1));

  // One tap: tick one goal (a missed day of this week, or today)
  document.querySelectorAll('.tick-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      const plan = todayPlans[parseInt(btn.dataset.idx)];
      const ok = await app.logReading({
        queueId: plan.book.queueId, toPage: plan.toPage, isReview: plan.type === 'review',
        date: today, planned: plan.pagesPlanned
      });
      if (ok) { app.notify('Logged ✓', 'success'); PAGES.reading(document.getElementById('main-content'), app, weekOffset); }
      else btn.disabled = false;
    });
  });
  document.getElementById('btn-undo-replan')?.addEventListener('click', () => app.undoReplan());
  document.querySelectorAll('.hol-btn').forEach(btn => btn.addEventListener('click', async () => {
    const id = btn.dataset.id, c = btn.dataset.c;
    if (c === 'later') {
      let d = {};
      try { d = JSON.parse(localStorage.getItem('llm_hol_later') || '{}') || {}; } catch (e) {}
      d[id] = SCHEDULER.addDays(today, 3);
      try { localStorage.setItem('llm_hol_later', JSON.stringify(d)); } catch (e) {}
      PAGES.reading(document.getElementById('main-content'), app, weekOffset);
      return;
    }
    if (await PAGES.decideHoliday(id, c, app)) PAGES.reading(document.getElementById('main-content'), app, weekOffset);
  }));
  document.querySelectorAll('.replan-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!confirm(btn.dataset.msg)) return;
      app.replanBook(btn.dataset.q);
    });
  });

  // Today log buttons
  document.querySelectorAll('.log-today-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const plan = todayPlans[parseInt(btn.dataset.idx)];
      PAGES.showDayDetail(today, app, weekOffset);
    });
  });

  // Day click
  let _clicking = false;
  const mc = document.getElementById('main-content');
  mc._readingHandler && mc.removeEventListener('click', mc._readingHandler);
  mc._readingHandler = (e) => {
    const dayEl = e.target.closest('[data-date]');
    if (!dayEl || e.target.closest('button')) return;
    if (_clicking) return;
    _clicking = true;
    setTimeout(() => { _clicking = false; }, 500);
    PAGES.showDayDetail(dayEl.dataset.date, app, weekOffset);
  };
  mc.addEventListener('click', mc._readingHandler);
};


// Notices above Today: a weekly re-plan that just happened (with Undo), days left open from
// earlier weeks, and reading ahead (which never moves the plan by itself).
PAGES._planNotices = (app, today) => {
  const box = (id, html) => `<div class="card plan-note" ${id ? `id="${id}"` : ''} style="margin-bottom:0.75rem;border-left:3px solid var(--accent);font-size:0.82rem;line-height:1.5;color:var(--text2);">${html}</div>`;
  const out = [];
  // New Year: books carried over from last year's list
  const cn = app.plan && app.plan.carryNote;
  if (cn && cn.day >= SCHEDULER.addDays(today, -6)) {
    out.push(box('carry-note', `<div><strong>New year.</strong> ${cn.titles.length} unfinished book${cn.titles.length === 1 ? '' : 's'} from ${cn.from} moved to the top of this year: ${cn.titles.map(esc).join(', ')}. Pages you read last year stay in last year's record.</div>`));
  }
  // A Work holiday coming up that you have not decided on yet
  const soon = app.workHolidayState().filter(h => h.state === 'open' && h.start <= SCHEDULER.addDays(today, 14));
  let dismissed = {};
  try { dismissed = JSON.parse(localStorage.getItem('llm_hol_later') || '{}') || {}; } catch (e) {}
  soon.filter(h => !(dismissed[h.id] && dismissed[h.id] >= today)).slice(0, 1).forEach(h => {
    out.push(box('holiday-note', `<div><strong>${esc(h.name)}</strong> (Work) · ${SCHEDULER.formatDateShort(h.start)} – ${SCHEDULER.formatDateShort(h.end)}. Plan your reading for it?</div>
      <div style="display:flex;gap:0.4rem;flex-wrap:wrap;margin-top:0.5rem;">
        <button class="btn btn-secondary btn-sm hol-btn" data-id="${esc(h.id)}" data-c="no-reading" style="min-height:36px;">No reading</button>
        <button class="btn btn-secondary btn-sm hol-btn" data-id="${esc(h.id)}" data-c="set-pages" style="min-height:36px;">Set pages…</button>
        <button class="btn btn-secondary btn-sm hol-btn" data-id="${esc(h.id)}" data-c="ignore" style="min-height:36px;">Ignore</button>
        <button class="btn btn-secondary btn-sm hol-btn" data-id="${esc(h.id)}" data-c="later" style="min-height:36px;">Later</button>
      </div>`));
  });
  const waiting = app._queue().length;
  if (waiting) out.push(box('queue-note', `<div><strong>${waiting} reading entr${waiting === 1 ? 'y is' : 'ies are'} waiting</strong> on this device and will be sent when the database can be reached.</div>`));
  const u = app.plan && app.plan.undo;
  if (u && u.day === today) {
    const clash = app.schedule.filter(s => s.pinnedStartDate && !s.anchored && !s.closed &&
      app.schedule.some(o => o !== s && o.anchored && !o.closed && o.reviewEnd >= s.readStart));
    out.push(box('replan-banner', `
      <div><strong>New week: the plan moved.</strong> Pages left unread before this week now start from today
        (${u.moved.map(esc).join(', ')}). Books that follow moved with it.</div>
      ${clash.length ? `<div style="color:var(--red);margin-top:0.3rem;">${clash.map(s => esc(s.title)).join(', ')} keeps its fixed start date and now overlaps.</div>` : ''}
      <button class="btn btn-secondary btn-sm" id="btn-undo-replan" style="margin-top:0.5rem;min-height:40px;">Undo</button>`));
  }
  for (const s of app.schedule) {
    if (!s.anchored) continue;
    const older = SCHEDULER.olderOpen(s).length;
    if (older) {
      out.push(box('', `<div><strong>${esc(s.title)}</strong>: ${older} planned day${older === 1 ? '' : 's'} from before this week still unread.</div>
        <button class="btn btn-secondary btn-sm replan-btn" data-q="${s.queueId}" data-msg="Start the plan for this book again from today? Books that follow move with it." style="margin-top:0.5rem;min-height:40px;">Re-plan from today</button>`));
    } else if (SCHEDULER.aheadOf(s)) {
      out.push(box('', `<div><strong>${esc(s.title)}</strong>: you are ahead of the plan. Nothing has moved.</div>
        <button class="btn btn-secondary btn-sm replan-btn ahead-btn" data-q="${s.queueId}" data-msg="Pull the plan forward so the next unread pages come next? Books that follow move earlier too." style="margin-top:0.5rem;min-height:40px;">Pull the plan forward</button>`));
    }
  }
  return out.join('');
};


// Decide on a Work holiday: no reading, set pages (asks how many), or ignore. Resolves true when saved.
PAGES.decideHoliday = async (id, choice, app) => {
  let pages = null;
  if (choice === 'set-pages') {
    const v = prompt('Pages per day during this holiday (rest days included):', '20');
    if (v === null) return false;
    pages = parseInt(v);
    if (!(pages >= 0 && pages <= 1000)) { app.notify('Enter a number of pages', 'error'); return false; }
  }
  const ok = await app.decideWorkHoliday(id, choice, pages);
  if (ok) app.notify(choice === 'ignore' ? 'Ignored. The plan is unchanged.' : 'Added to your calendar rules ✓', 'success');
  return ok;
};
