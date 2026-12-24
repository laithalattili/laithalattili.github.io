// Laith Life Manager - Scheduling Engine v4 (defensive)
const SCHEDULER = {

  DAYS: ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'],

  formatDate(d) {
    if (typeof d === 'string') d = new Date(d + 'T12:00:00');
    const y = d.getFullYear();
    const m = String(d.getMonth()+1).padStart(2,'0');
    const day = String(d.getDate()).padStart(2,'0');
    return `${y}-${m}-${day}`;
  },

  formatDateDisplay(s) {
    if (!s) return '—';
    const d = new Date(s + 'T12:00:00');
    return d.toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric'});
  },

  formatDateShort(s) {
    if (!s) return '—';
    const d = new Date(s + 'T12:00:00');
    const thisYear = new Date().getFullYear();
    if (d.getFullYear() !== thisYear) {
      return d.toLocaleDateString('en-GB', {day:'numeric', month:'short', year:'numeric'});
    }
    return d.toLocaleDateString('en-GB', {day:'numeric', month:'short'});
  },

  addDays(s, n) {
    const d = new Date(s + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return this.formatDate(d);
  },

  // First day of the week: 0 = Sunday … 6 = Saturday. Set from Settings (app_settings.week_start).
  weekStart: 1,
  SUMMARY: '[summary]',

  weekStartOf(dateStr) {
    const d = new Date(dateStr + 'T12:00:00');
    return this.addDays(dateStr, -((d.getDay() - this.weekStart + 7) % 7));
  },

  getWeekBounds(offset = 0) {
    const start = this.addDays(this.weekStartOf(this.formatDate(new Date())), offset * 7);
    return { start, end: this.addDays(start, 6) };
  },

  dayShort(dateStr) {
    return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(dateStr + 'T12:00:00').getDay()];
  },

  // A summary entry records a whole book (or its remainder) read at some earlier time.
  // It counts towards page totals, never towards streaks or reading days.
  isSummary(l) { return !!(l && typeof l.notes === 'string' && l.notes.indexOf(this.SUMMARY) === 0); },

  // A "set pages" rule fixes the reading pages for its dates, rest days included.
  // Returns the number, or null when no such rule covers the date.
  _setPages(dateStr, calRules) {
    for (const r of (calRules || [])) {
      if (r.rule_type === 'set-pages' && dateStr >= r.start_date && dateStr <= r.end_date) return Math.max(0, parseInt(r.max_pages_per_day) || 0);
    }
    return null;
  },

  // ── A book's own schedule (yearly_queue: read_days, review_days, custom_review_pages, review_off) ──
  // Empty fields mean "use my defaults". Days are stored as 'monday,wednesday,friday'.
  _dayList(v) {
    if (!v) return null;
    const a = (Array.isArray(v) ? v : String(v).split(',')).map(x => String(x).trim().toLowerCase()).filter(x => this.DAYS.includes(x));
    return a.length ? a : null;
  },
  // The routine this book reads by: only its own days; on a day the routine rests, its usual amount
  bookRoutine(q, routine) {
    const rd = this._dayList(q && q.read_days);
    if (!rd) return routine;
    const typical = Math.max(0, ...this.DAYS.map(d => parseInt(routine && routine[d]) || 0)) || 20;
    const r = { ...(routine || {}) };
    this.DAYS.forEach(d => { r[d] = rd.includes(d) ? ((parseInt(routine && routine[d]) || 0) || typical) : 0; });
    return r;
  },
  bookReview(q, rev) {
    const r = { ...(rev || {}) };
    if (parseInt(q && q.custom_review_pages) > 0) r.pages_per_day = parseInt(q.custom_review_pages);
    const rd = this._dayList(q && q.review_days);
    if (rd) this.DAYS.forEach(d => { r[d] = rd.includes(d); });
    return r;
  },
  hasOwnSchedule(q, phases) {
    if (!q) return false;
    const ph = (phases || []).filter(p => p.queue_id === q.id);
    return !!(ph.length || q.pinned_start_date || this._dayList(q.read_days) || this._dayList(q.review_days) || parseInt(q.custom_review_pages) > 0 || q.review_off);
  },
  // "Mon Wed Fri · 20 p/day · revise 30 p Sat Sun" — what makes this book different
  ownScheduleSummary(q, phases) {
    const S2 = d => d.slice(0, 1).toUpperCase() + d.slice(1, 3);
    const out = [];
    const ph = (phases || []).filter(p => p.queue_id === q.id).sort((a, b) => a.position - b.position);
    if (q.pinned_start_date) out.push('alongside from ' + this.formatDateDisplay(q.pinned_start_date));
    const rd = this._dayList(q.read_days);
    if (rd) out.push('reads ' + this.DAYS.filter(d => rd.includes(d)).map(S2).join(' '));
    if (ph.length) {
      const p0 = ph[0];
      out.push(ph.length > 1 ? ph.length + ' phases'
        : p0.phase_type === 'custom' ? (p0.daily_pages || 15) + ' p/day'
        : p0.phase_type === 'intensive' ? 'every day, ' + (p0.daily_pages || 20) + ' p'
        : p0.phase_type === 'finish_by' && p0.finish_by_date ? 'finish by ' + this.formatDateDisplay(p0.finish_by_date) : 'own phases');
    }
    if (q.review_off) out.push('no revision');
    else {
      const vd = this._dayList(q.review_days), vp = parseInt(q.custom_review_pages) || 0;
      if (vd || vp) out.push('revise' + (vp ? ' ' + vp + ' p' : '') + (vd ? ' ' + this.DAYS.filter(d => vd.includes(d)).map(S2).join(' ') : ''));
    }
    return out.join(' · ');
  },

  getPagesForDate(dateStr, routine, calRules) {
    const d = new Date(dateStr + 'T12:00:00');
    const dayName = this.DAYS[d.getDay()];
    const sp = this._setPages(dateStr, calRules);
    if (sp !== null) return sp;
    for (const r of (calRules || [])) {
      if (dateStr >= r.start_date && dateStr <= r.end_date) {
        if (r.rule_type === 'no-reading') return 0;
        if (r.rule_type === 'max-pages') return Math.min(parseInt(routine[dayName])||0, r.max_pages_per_day||0);
      }
    }
    return parseInt(routine[dayName]) || 0;
  },

  getReviewPagesForDate(dateStr, rev, calRules) {
    const d = new Date(dateStr + 'T12:00:00');
    const dayName = this.DAYS[d.getDay()];
    if (!rev[dayName]) return 0;
    for (const r of (calRules || [])) {
      if (dateStr >= r.start_date && dateStr <= r.end_date) {
        if (r.rule_type === 'no-reading') return 0;
        if (r.rule_type === 'max-pages') return Math.min(parseInt(rev.pages_per_day)||40, r.max_pages_per_day||0);
      }
    }
    return parseInt(rev.pages_per_day) || 40;
  },

  _applyRules(dateStr, calRules, basePages, ignoreRoutineRest) {
    for (const r of (calRules || [])) {
      if (dateStr >= r.start_date && dateStr <= r.end_date) {
        if (r.rule_type === 'no-reading') return 0;
        if (r.rule_type === 'max-pages') return Math.min(basePages, r.max_pages_per_day || basePages);
      }
    }
    return basePages;
  },

  // Count available reading days in a range
  countReadingDays(startDate, endDate, routine, calRules, everyDay) {
    let count = 0, d = startDate;
    while (d <= endDate) {
      const dayName = this.DAYS[new Date(d + 'T12:00:00').getDay()];
      const sp = this._setPages(d, calRules);
      const base = sp !== null ? sp : (everyDay ? 1 : (parseInt(routine[dayName]) || 0));
      let blocked = false;
      for (const r of (calRules || [])) {
        if (sp === null && d >= r.start_date && d <= r.end_date && r.rule_type === 'no-reading') { blocked = true; break; }
      }
      if (base > 0 && !blocked) count++;
      d = this.addDays(d, 1);
    }
    return count;
  },

  // Build plan for one book — returns {plan, readStart, readEnd, reviewStart, reviewEnd}
  buildBookPlan(book, queueItem, phases, routine, rev, calRules, startDate, opts) {
    opts = opts || {};
    // This book's own reading days and revision settings, where it has them
    routine = this.bookRoutine(queueItem, routine);
    rev = this.bookReview(queueItem, rev);
    if (queueItem && queueItem.review_off) opts = { ...opts, noReview: true };
    const totalPages = parseInt(book.pages) || 200;
    const startPage = parseInt(queueItem.start_page) || 1;
    const currentPage = parseInt(queueItem.current_page) || startPage;
    const plan = [];
    // opts.page fixes the first planned page (the plan's anchor); it may be past the last page
    // when the reading is already finished and only the review is left.
    let page = opts.page != null ? Math.max(1, parseInt(opts.page) || 1)
                                 : Math.max(startPage, Math.min(currentPage, totalPages));
    const pagesLeft = Math.max(1, totalPages - page + 1);
    let date = startDate;
    const MAX = 800;

    // Determine effective phases
    const activePhases = (phases && phases.length > 0)
      ? phases
      : [{ phase_type: 'routine', duration_days: null }];

    // Pre-calculate finish_by daily pages
    const resolvedPhases = activePhases.map(ph => {
      if (ph.phase_type === 'finish_by' && ph.finish_by_date) {
        const avail = this.countReadingDays(date, ph.finish_by_date, routine, calRules, ph.every_day || false);
        const dpd = avail > 0 ? Math.ceil(pagesLeft / avail) : Math.ceil(pagesLeft / 7);
        return { ...ph, _resolvedDaily: dpd };
      }
      return ph;
    });

    let daysUsed = 0;

    for (let pi = 0; pi < resolvedPhases.length && page <= totalPages; pi++) {
      const ph = resolvedPhases[pi];
      const isLast = pi === resolvedPhases.length - 1;
      const phaseDays = ph.duration_days || (isLast ? MAX : 30);
      let phDaysUsed = 0;

      while (page <= totalPages && phDaysUsed < phaseDays && daysUsed < MAX) {
        let pp = 0;
        const setP = this._setPages(date, calRules);
        if (setP !== null) {
          pp = setP;
          if (ph.phase_type === 'finish_by' && ph.finish_by_date && date > ph.finish_by_date) break;
        } else if (ph.phase_type === 'routine') {
          pp = this.getPagesForDate(date, routine, calRules);
        } else if (ph.phase_type === 'custom') {
          // Custom respects routine rest days unless every_day is set
          const dayName = this.DAYS[new Date(date + 'T12:00:00').getDay()];
          const isRestDay = !ph.every_day && (parseInt(routine[dayName]) || 0) === 0;
          pp = isRestDay ? 0 : this._applyRules(date, calRules, parseInt(ph.daily_pages) || 15, false);
        } else if (ph.phase_type === 'intensive') {
          pp = this._applyRules(date, calRules, parseInt(ph.daily_pages) || 20, true);
        } else if (ph.phase_type === 'finish_by') {
          const everyDay = ph.every_day || false;
          const dayName = this.DAYS[new Date(date + 'T12:00:00').getDay()];
          const isRestDay = !everyDay && (parseInt(routine[dayName]) || 0) === 0;
          pp = isRestDay ? 0 : this._applyRules(date, calRules, ph._resolvedDaily || 20, everyDay);
          // Stop this phase at finish_by_date
          if (ph.finish_by_date && date > ph.finish_by_date) break;
        }

        if (pp > 0) {
          const from = page;
          const to = Math.min(page + pp - 1, totalPages);
          plan.push({date, fromPage:from, toPage:to, pages:to-from+1, type:'reading', phaseName: ph.label||''});
          page = to + 1;
        } else {
          plan.push({date, fromPage:page, toPage:page, pages:0, type:'rest'});
        }
        date = this.addDays(date, 1);
        phDaysUsed++;
        daysUsed++;
      }
    }

    // Fallback: if nothing worked (all-zero routine), spread evenly over 60 days
    if (page <= totalPages) {
      const remaining = totalPages - page + 1;
      const perDay = Math.ceil(remaining / 60);
      for (let i = 0; i < 60 && page <= totalPages; i++) {
        const from = page;
        const to = Math.min(page + perDay - 1, totalPages);
        plan.push({date, fromPage:from, toPage:to, pages:to-from+1, type:'reading'});
        page = to + 1;
        date = this.addDays(date, 1);
      }
    }

    const readingDays = plan.filter(p => p.type==='reading' && p.pages>0);
    let readEnd = readingDays.length ? readingDays[readingDays.length-1].date : startDate;
    if (!readingDays.length && opts.reviewStart) readEnd = this.addDays(opts.reviewStart, -1);

    // Review: starts the day after reading ends, from page 1, unless the plan was re-anchored.
    const reviewStart = opts.reviewStart || this.addDays(readEnd, 1);
    date = reviewStart;
    let rPage = Math.max(1, parseInt(opts.reviewPage) || 1);
    let days = 0;
    while (!opts.noReview && rPage <= totalPages && days < 200) {
      let pp = this.getReviewPagesForDate(date, rev, calRules);
      if (pp > 0) {
        const from = rPage;
        const to = Math.min(rPage + pp - 1, totalPages);
        plan.push({date, fromPage:from, toPage:to, pages:to-from+1, type:'review'});
        rPage = to + 1;
      } else {
        plan.push({date, fromPage:rPage, toPage:rPage, pages:0, type:'review-rest'});
      }
      date = this.addDays(date, 1);
      days++;
    }

    const reviewDays = plan.filter(p => p.type==='review' && p.pages>0);
    const reviewEnd = reviewDays.length ? reviewDays[reviewDays.length-1].date : readEnd;

    return {plan, readStart:startDate, readEnd, reviewStart, reviewEnd};
  },

  buildYearSchedule(queue, phases, routine, rev, calRules, forYear, ctx) {
    const schedule = [];
    const today = this.formatDate(new Date());
    const currentYear = new Date().getFullYear();
    const targetYear = forYear || currentYear;
    const isFutureYear = targetYear > currentYear;
    const isPastYear = targetYear < currentYear;

    // cursor = start date for next book in sequence
    // Current year: first book starts today, each subsequent book starts after previous ends
    // Future/past year: first book starts Jan 1 of that year
    let cursor = (isFutureYear || isPastYear) ? `${targetYear}-01-01` : today;

    // One continuous queue: by year, then position within the year.
    const sortedQueue = [...queue].sort((a, b) => ((a.year||0) - (b.year||0)) || ((a.position||0) - (b.position||0)));

    // ctx = { anchors, log } applies to the current year only: each started book has a fixed
    // anchor (date + first page), so the plan stays in place from one day to the next.
    const A = (ctx && !isFutureYear && !isPastYear) ? (ctx.anchors || {}) : null;
    const LOG = (ctx && ctx.log) || [];
    const maxAfter = (bookId, isReview, since) => {
      let m = 0;
      for (const l of LOG) {
        if (l.book_id !== bookId || !!l.is_review !== isReview) continue;
        if (since && l.date < since) continue;
        const v = parseInt(l.current_page_after) || 0;
        if (v > m) m = v;
      }
      return m;
    };

    // Books already started (anchored) are placed first; the others queue after them in list
    // order. So a book that gets its page count later never starts next to a running book.
    const ordered = A
      ? sortedQueue.filter(q => A[q.id] || q.completed_date).concat(sortedQueue.filter(q => !(A[q.id] || q.completed_date)))
      : sortedQueue;

    for (const item of ordered) {
      const book = item.book;
      if (!book || !book.pages) continue;

      // Simple rule: pinned = use that date; otherwise = use cursor
      // Never start before today for current year
      const total = parseInt(book.pages) || 200;
      const a = A ? (A[item.id] || null) : null;
      const closed = !!A && (!!item.completed_date || (!!a && a.page > total && !a.rdate));
      let startDate, opts = {};
      if (closed) {
        // Finished book: no reading is planned. A review is planned only if one was asked for.
        opts = { page: total + 1, noReview: !(a && a.rdate), reviewStart: a && a.rdate, reviewPage: a && a.rpage };
        startDate = (a && a.rdate) || item.completed_date || (a && a.date) || today;
      } else if (a) {
        startDate = a.date;
        opts = { page: a.page, reviewStart: a.rdate || null, reviewPage: a.rpage || null };
      } else if (item.pinned_start_date) {
        startDate = item.pinned_start_date;
        if (!isFutureYear && !isPastYear && startDate < today) startDate = today;
      } else {
        startDate = cursor;
        // A book listed under a later year never starts before that year begins.
        const yStart = item.year ? `${item.year}-01-01` : null;
        if (yStart && startDate < yStart) startDate = yStart;
      }

      const itemPhases = (phases || [])
        .filter(p => p.queue_id === item.id)
        .sort((a, b) => a.position - b.position);

      let {plan, readStart, readEnd, reviewStart, reviewEnd} = this.buildBookPlan(
        book, item, itemPhases, routine, rev, calRules, startDate, opts
      );

      let cp = parseInt(item.current_page) || parseInt(item.start_page) || 1;
      const sp = parseInt(item.start_page) || 1;
      let furthest = Math.max(sp, cp) - 1, reviewFurthest = 0;
      if (A) {
        // Progress = the furthest page reached, taken from the log (never from a count of ticks).
        const since = a ? (a.since || a.date) : null;
        if (closed) furthest = total;
        else if (a) furthest = Math.min(total, Math.max(a.page - 1, maxAfter(book.id, false, since)));
        reviewFurthest = Math.min(total, Math.max(((a && a.rpage) || 1) - 1, a ? maxAfter(book.id, true, since) : 0));
        cp = Math.min(total, furthest + 1);
        if (closed) {
          readStart = item.started_date || item.completed_date || (a && a.date) || startDate;
          readEnd = item.completed_date || (a && a.rdate ? this.addDays(a.rdate, -1) : readStart);
          if (!(a && a.rdate)) { reviewStart = readEnd; reviewEnd = readEnd; }
        }
      }
      const pct = A
        ? Math.min(100, Math.max(0, Math.round(((furthest - sp + 1) / Math.max(1, total - sp + 1)) * 100)))
        : (book.pages > 1
          ? Math.min(100, Math.max(0, Math.round(((cp - sp) / (book.pages - sp)) * 100)))
          : 0);

      schedule.push({
        queueId: item.id,
        bookId: book.id,
        title: book.title,
        author: book.author,
        pages: book.pages,
        startPage: sp,
        currentPage: cp,
        pct,
        readStart, readEnd, reviewStart, reviewEnd,
        plan,
        pinnedStartDate: item.pinned_start_date,
        isMain: !!item.is_main,
        furthest, reviewFurthest,
        anchored: !!a, closed, completedDate: item.completed_date || null,
        position: item.position || 0,
        year: item.year || targetYear
      });

      // Advance cursor: next book starts the day after this book's review ends.
      // A finished book holds up the next one only while its review is still planned.
      const reviewPlanned = closed && !!(a && a.rdate) && plan.length > 0;
      if (!item.pinned_start_date && (!closed || reviewPlanned)) {
        const nextStart = this.addDays(reviewEnd, 1);
        if (nextStart > cursor) cursor = nextStart;
      }
    }
    return schedule.sort((x, y) => (x.year - y.year) || (x.position - y.position));
  },

  getPlanForDate(schedItem, dateStr) {
    return schedItem.plan ? schedItem.plan.find(p => p.date === dateStr) || null : null;
  },

  // A plan day is done when the furthest page reached covers its last page.
  entryDone(s, e) {
    return (e.type === 'review' ? s.reviewFurthest : s.furthest) >= e.toPage;
  },

  _item(s, e, today) {
    const f = e.type === 'review' ? s.reviewFurthest : s.furthest;
    const read = Math.max(0, Math.min(e.pages, (f || 0) - e.fromPage + 1));
    const done = read >= e.pages;
    return {
      type: e.type, book: s, date: e.date,
      fromPage: e.fromPage, toPage: e.toPage,
      pagesPlanned: e.pages, pagesRead: read,
      logged: done, done, logId: null,
      overdue: !done && e.date < today
    };
  },

  _active(e) { return e && e.pages > 0 && (e.type === 'reading' || e.type === 'review'); },

  // What a given day holds: its planned pages, or (where no plan covers the day) what was logged.
  getDayPlans(schedule, readingLog, dateStr) {
    const today = this.formatDate(new Date());
    const out = [];
    const planned = new Set();
    for (const s of schedule) {
      const e = this.getPlanForDate(s, dateStr);
      if (!this._active(e)) continue;
      planned.add(s.bookId + '|' + (e.type === 'review'));
      out.push(this._item(s, e, today));
    }
    for (const l of (readingLog || [])) {
      if (l.date !== dateStr || this.isSummary(l) || !(l.pages_read > 0)) continue;
      if (planned.has(l.book_id + '|' + !!l.is_review)) continue;
      const s = schedule.find(x => x.bookId === l.book_id);
      if (!s) continue;
      const to = parseInt(l.current_page_after) || 0;
      out.push({
        type: l.is_review ? 'review' : 'reading', book: s, date: dateStr,
        fromPage: to ? Math.max(1, to - l.pages_read + 1) : 0, toPage: to,
        pagesPlanned: l.pages_read, pagesRead: l.pages_read,
        logged: true, done: true, logId: l.id, overdue: false, history: true
      });
    }
    return out;
  },

  // Today's list: every open day of this week (oldest first, each its own goal), then today.
  getTodayPlans(schedule, readingLog) {
    const today = this.formatDate(new Date());
    const ws = this.weekStartOf(today);
    const plans = [];
    for (let d = ws; d < today; d = this.addDays(d, 1)) {
      for (const s of schedule) {
        const e = this.getPlanForDate(s, d);
        if (!this._active(e) || this.entryDone(s, e)) continue;
        plans.push(this._item(s, e, today));
      }
    }
    for (const s of schedule) {
      const e = this.getPlanForDate(s, today);
      if (this._active(e)) plans.push(this._item(s, e, today));
    }
    // Nothing planned today (a rest day or holiday): offer the next pages of each running book,
    // marked optional. Ticking puts you ahead; leaving it does nothing.
    if (!plans.length) {
      for (const s of schedule) {
        if (!s.anchored) continue;
        const e = (s.plan || []).find(x => x.date > today && this._active(x));
        if (!e) continue;
        const it = this._item(s, e, today);
        const f = e.type === 'review' ? s.reviewFurthest : s.furthest;
        if (!it.done && f >= e.fromPage) { it.fromPage = f + 1; it.pagesPlanned = e.toPage - f; it.pagesRead = 0; }
        it.optional = true; it.overdue = false; it.date = today;
        plans.push(it);
      }
    }
    return plans;
  },

  // Finished = every page read (or closed by hand). Passing the planned dates is not finishing:
  // a book you are behind on stays open until its pages are done.
  readFinished(s) { return !!s && (!!s.closed || (!!s.pages && (s.furthest || 0) >= parseInt(s.pages))); },
  isFinished(s, today) { return !!s && (!!s.closed || (s.reviewEnd < today && this.readFinished(s))); },

  // Open plan days from before this week (these are what a weekly re-plan clears).
  olderOpen(s) {
    const ws = this.weekStartOf(this.formatDate(new Date()));
    return (s.plan || []).filter(e => e.date < ws && this._active(e) && !this.entryDone(s, e));
  },

  // First future plan day that is already done (reading ahead), or null.
  aheadOf(s) {
    const today = this.formatDate(new Date());
    return (s.plan || []).some(e => e.date > today && this._active(e) && this.entryDone(s, e));
  },

  getWeekPlans(schedule, readingLog, weekStart) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const dateStr = this.addDays(weekStart, i);
      days.push({ dateStr, dayPlans: this.getDayPlans(schedule, readingLog, dateStr) });
    }
    return days;
  },

  calculateStreak(readingLog) {
    const today = this.formatDate(new Date());
    const dates = new Set(readingLog.filter(l => !l.is_review && l.pages_read > 0 && !this.isSummary(l)).map(l => l.date));
    let streak = 0, check = today;
    while (dates.has(check) && streak < 400) {
      streak++;
      check = this.addDays(check, -1);
    }
    return streak;
  }
};
