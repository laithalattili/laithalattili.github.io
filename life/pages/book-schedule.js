// Book Schedule Modal — phases, start/end dates, everyday toggle

PAGES.openBookSchedule = async (queueId, app) => {
  const queueItem = app.yearQueue.find(q => q.id === queueId);
  if (!queueItem) return;
  const book = queueItem.book;
  const existingPhases = app.phases.filter(p => p.queue_id === queueId).sort((a,b) => a.position - b.position);

  // Local state for editing
  let phases = existingPhases.length > 0
    ? existingPhases.map(p => ({ ...p }))
    : [{ id: null, queue_id: queueId, position: 1, label: 'Normal', phase_type: 'routine', daily_pages: null, every_day: false, finish_by_date: null, duration_days: null }];

  // This book's own reading days and revision (empty = your defaults)
  const DAYS7 = ['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
  const SH = d => d.slice(0, 1).toUpperCase() + d.slice(1, 3);
  let readDays = SCHEDULER._dayList(queueItem.read_days) || [];
  let revDays = SCHEDULER._dayList(queueItem.review_days) || [];
  let revOff = !!queueItem.review_off;
  const routineDays = DAYS7.filter(d => (parseInt((app.routine || {})[d]) || 0) > 0);
  const revDefDays = DAYS7.filter(d => (app.reviewRoutine || {})[d]);
  const revDefPages = parseInt((app.reviewRoutine || {}).pages_per_day) || 40;
  const chips = (cls, sel) => `<div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:0.3rem;">${DAYS7.map(d =>
    `<button type="button" class="${cls}${sel.includes(d) ? ' on' : ''}" data-day="${d}" aria-pressed="${sel.includes(d)}">${SH(d)}</button>`).join('')}</div>`;
  const dayList = L => L.length ? L.map(SH).join(' ') : 'none';

  const renderPhaseRow = (ph, idx, total) => `
    <div class="phase-row" data-idx="${idx}" style="background: var(--bg3); border: 1px solid var(--border); border-radius: var(--radius); padding: 1rem; margin-bottom: 0.75rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
        <div style="display: flex; align-items: center; gap: 0.5rem;">
          ${total > 1 ? `
            <button class="icon-btn phase-up" data-idx="${idx}" style="font-size: 0.74rem; width: 22px; height: 22px; ${idx === 0 ? 'opacity:0.2;pointer-events:none' : ''}">▲</button>
            <button class="icon-btn phase-down" data-idx="${idx}" style="font-size: 0.74rem; width: 22px; height: 22px; ${idx === total-1 ? 'opacity:0.2;pointer-events:none' : ''}">▼</button>
          ` : ''}
          <span style="font-family: var(--mono); font-size: 0.74rem; color: var(--text3); letter-spacing: 0.06em; text-transform: uppercase;">Phase ${idx + 1}</span>
        </div>
        ${total > 1 ? `<button class="icon-btn phase-delete" data-idx="${idx}" style="font-size: 0.74rem; color: var(--text3);">✕</button>` : ''}
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; margin-bottom: 0.6rem;">
        <div class="form-group" style="margin-bottom: 0;">
          <label>Phase name</label>
          <input class="phase-label" data-idx="${idx}" value="${ph.label || 'Normal'}" placeholder="e.g. Normal, Intensive">
        </div>
        <div class="form-group" style="margin-bottom: 0;">
          <label>Type</label>
          <select class="phase-type" data-idx="${idx}">
            <option value="routine" ${ph.phase_type === 'routine' ? 'selected' : ''}>Follow routine</option>
            <option value="custom" ${ph.phase_type === 'custom' ? 'selected' : ''}>Custom pages/day</option>
            <option value="intensive" ${ph.phase_type === 'intensive' ? 'selected' : ''}>Intensive (every day)</option>
            <option value="finish_by" ${ph.phase_type === 'finish_by' ? 'selected' : ''}>Finish by date</option>
          </select>
        </div>
      </div>

      <div class="phase-extras-${idx}" style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem;">
        ${ph.phase_type === 'routine' ? `
          <div class="form-group" style="margin-bottom: 0; grid-column: 1/-1;">
            <label>Number of reading days in this phase — leave blank for "until book ends"</label>
            <input class="phase-duration" data-idx="${idx}" type="number" min="1" value="${ph.duration_days || ''}" placeholder="e.g. 14">
          </div>
        ` : ph.phase_type === 'custom' ? `
          <div class="form-group" style="margin-bottom: 0;">
            <label>Pages per day</label>
            <input class="phase-daily" data-idx="${idx}" type="number" min="1" value="${ph.daily_pages || ''}" placeholder="e.g. 25">
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label>Duration (days)</label>
            <input class="phase-duration" data-idx="${idx}" type="number" min="1" value="${ph.duration_days || ''}" placeholder="e.g. 14">
          </div>
        ` : ph.phase_type === 'intensive' ? `
          <div class="form-group" style="margin-bottom: 0;">
            <label>Pages per day</label>
            <input class="phase-daily" data-idx="${idx}" type="number" min="1" value="${ph.daily_pages || ''}" placeholder="e.g. 40">
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label>Duration (days)</label>
            <input class="phase-duration" data-idx="${idx}" type="number" min="1" value="${ph.duration_days || ''}" placeholder="e.g. 10">
          </div>
        ` : ph.phase_type === 'finish_by' ? `
          <div class="form-group" style="margin-bottom: 0;">
            <label>Finish by date</label>
            <input class="phase-finish-by" data-idx="${idx}" type="date" value="${ph.finish_by_date || ''}">
          </div>
          <div class="form-group" style="margin-bottom: 0;">
            <label style="display: flex; align-items: center; gap: 0.4rem; cursor: pointer; text-transform: none; letter-spacing: 0; font-size: 0.82rem; color: var(--text2);">
              <input type="checkbox" class="phase-everyday" data-idx="${idx}" ${ph.every_day ? 'checked' : ''} style="width: auto;">
              Read every day (no rest days)
            </label>
          </div>
        ` : ''}
      </div>
    </div>
  `;

  const renderModal = () => {
    // Calculate default start date from schedule
  const schedItem = app.schedule.find(s => s.queueId === queueId);
  const defaultStart = queueItem.pinned_start_date || schedItem?.readStart || SCHEDULER.formatDate(new Date());
  const existingPin = queueItem.pinned_start_date || '';
    return `
      <div class="modal-title" style="font-family: var(--serif);">${book?.title || 'Book'}</div>
      <div style="font-size: 0.8rem; color: var(--text2); margin-bottom: 0.75rem;">${book?.author || ''} · ${book?.pages || '?'} pages</div>
      <div id="sched-own" class="sched-own"></div>

      <div style="font-family: var(--mono); font-size: 0.74rem; color: var(--text3); letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 0.75rem;">When</div>
      <div style="display:flex;flex-direction:column;gap:0.4rem;margin-bottom:0.75rem;">
        <label style="display:flex;align-items:center;gap:0.6rem;font-size:0.88rem;min-height:40px;">
          <input type="radio" name="sched-mode" value="queue" ${existingPin ? '' : 'checked'} style="width:20px;height:20px;">
          In the queue: starts after the book before it
        </label>
        <label style="display:flex;align-items:center;gap:0.6rem;font-size:0.88rem;min-height:40px;">
          <input type="radio" name="sched-mode" value="alongside" ${existingPin ? 'checked' : ''} style="width:20px;height:20px;">
          Alongside: read at the same time as other books
        </label>
      </div>
      <div id="sched-alongside" style="display:${existingPin ? 'grid' : 'none'};grid-template-columns:1fr 1fr;gap:0.6rem;margin-bottom:0.75rem;">
        <div class="form-group" style="margin-bottom:0;">
          <label>From</label>
          <input type="date" id="sched-start-date" value="${existingPin || SCHEDULER.formatDate(new Date())}">
        </div>
        <div class="form-group" style="margin-bottom:0;">
          <label>Pages a day</label>
          <input type="number" id="sched-alongside-pages" min="1" inputmode="numeric" placeholder="routine" value="">
        </div>
        <div style="grid-column:1/-1;font-size:0.74rem;color:var(--text3);">Leave pages empty to follow the phases below. A number here replaces them with that many pages a day.</div>
      </div>
      <div class="form-group" style="margin-bottom:1.25rem;">
        <label>Start on page</label>
        <input type="number" id="sched-start-page" min="1" value="${queueItem.start_page || 1}" placeholder="1">
      </div>

      <div class="sched-h">Reading days</div>
      ${chips('sd-chip sd-read', readDays)}
      <div class="sched-hint" id="sched-read-hint"></div>

      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
        <div style="font-family: var(--mono); font-size: 0.74rem; color: var(--text3); letter-spacing: 0.08em; text-transform: uppercase;">Reading Phases</div>
        <button class="btn btn-secondary btn-sm" id="btn-add-phase">+ Add Phase</button>
      </div>

      <div id="phases-container">
        ${phases.map((ph, idx) => renderPhaseRow(ph, idx, phases.length)).join('')}
      </div>

      <div class="sched-h" style="margin-top:1rem;">Revision</div>
      <label style="display:flex;align-items:center;gap:0.6rem;font-size:0.88rem;min-height:40px;">
        <input type="checkbox" id="sched-rev-on" ${revOff ? '' : 'checked'} style="width:20px;height:20px;">
        Revise this book after reading it
      </label>
      <div id="sched-rev-box" style="display:${revOff ? 'none' : 'block'};">
        <div class="form-group" style="margin:0.4rem 0 0.6rem;">
          <label>Pages a day</label>
          <input type="number" id="sched-rev-pages" min="1" inputmode="numeric" value="${parseInt(queueItem.custom_review_pages) || ''}" placeholder="${revDefPages} (your default)">
        </div>
        ${chips('sd-chip sd-rev', revDays)}
        <div class="sched-hint" id="sched-rev-hint"></div>
      </div>
      <div style="height:1rem;"></div>

      <div style="background: var(--bg3); border: 1px solid var(--border); border-radius: var(--radius); padding: 0.75rem; margin-bottom: 1.5rem; font-family: var(--mono); font-size: 0.74rem; color: var(--text3); line-height: 1.7;" id="sched-preview">
        Calculating...
      </div>

      <div class="modal-actions">
        <button class="btn btn-danger btn-sm" id="btn-clear-sched">Use my defaults</button>
        <button class="btn btn-secondary" onclick="APP.closeModal()">Cancel</button>
        <button class="btn btn-primary" id="btn-save-sched">Save Schedule</button>
      </div>
    `;
  };

  const isAlongside = () => (document.querySelector('input[name="sched-mode"]:checked') || {}).value === 'alongside';
  // The book as this form would save it (used for the preview and the "own schedule" line)
  const formQueueItem = () => {
    const rp = parseInt(document.getElementById('sched-rev-pages')?.value) || null;
    return { ...queueItem,
      start_page: parseInt(document.getElementById('sched-start-page')?.value) || 1,
      pinned_start_date: isAlongside() ? (document.getElementById('sched-start-date')?.value || null) : null,
      read_days: readDays.length ? readDays.join(',') : null,
      review_days: revDays.length ? revDays.join(',') : null,
      custom_review_pages: rp, review_off: revOff };
  };
  const formPhases = () => {
    const along = isAlongside() ? parseInt(document.getElementById('sched-alongside-pages')?.value) : NaN;
    if (along > 0) return [{ queue_id: queueId, position: 1, label: 'Alongside', phase_type: 'custom', daily_pages: along, every_day: false }];
    const def = phases.length === 1 && phases[0].phase_type === 'routine' && !phases[0].duration_days;
    return def ? [] : phases.map((p, i) => ({ ...p, queue_id: queueId, position: i + 1 }));
  };
  const rebuildPreview = () => {
    readFromDOM();
    const q = formQueueItem(), ph = formPhases();
    const startDate = q.pinned_start_date || (app.schedule.find(x => x.queueId === queueId) || {}).readStart || SCHEDULER.formatDate(new Date());
    const rh = document.getElementById('sched-read-hint');
    if (rh) rh.textContent = readDays.length ? 'Only on these days. Tap a day to take it off; none picked = your routine.' : 'Following your routine: ' + dayList(routineDays) + '. Tap days to give this book its own.';
    const vh = document.getElementById('sched-rev-hint');
    if (vh) vh.textContent = revDays.length ? 'Revision only on these days.' : 'Following your revision days: ' + dayList(revDefDays) + '. Tap days to choose others.';
    const own = SCHEDULER.hasOwnSchedule(q, ph);
    const ob = document.getElementById('sched-own');
    if (ob) ob.innerHTML = own
      ? `<span>📅 <b>Own schedule</b> · ${SCHEDULER.ownScheduleSummary(q, ph) || 'custom'}</span><button type="button" id="btn-own-reset">Use my defaults</button>`
      : `<span>Follows your default reading and revision settings.</span>`;
    const rb = document.getElementById('btn-own-reset');
    if (rb) rb.onclick = () => document.getElementById('btn-clear-sched').click();
    const pv = document.getElementById('sched-preview');
    try {
      const r = SCHEDULER.buildBookPlan(book || { pages: 200 }, q, ph, app.routine || {}, app.reviewRoutine || {}, app.calendarRules || [], startDate, {});
      const rd = r.plan.filter(x => x.type === 'reading' && x.pages > 0).length;
      const vd = r.plan.filter(x => x.type === 'review' && x.pages > 0).length;
      pv.innerHTML = `Reading: ${rd} day${rd === 1 ? '' : 's'}, from ${SCHEDULER.formatDateDisplay(r.readStart)} to ${SCHEDULER.formatDateDisplay(r.readEnd)}`
        + (q.review_off ? '<br>No revision' : `<br>Revision: ${vd} day${vd === 1 ? '' : 's'}, ends ${SCHEDULER.formatDateDisplay(r.reviewEnd)}`);
    } catch (e) { pv.textContent = ''; }
  };

  const readFromDOM = () => {
    phases = phases.map((ph, idx) => ({
      ...ph,
      label: document.querySelector(`.phase-label[data-idx="${idx}"]`)?.value || ph.label,
      phase_type: document.querySelector(`.phase-type[data-idx="${idx}"]`)?.value || ph.phase_type,
      daily_pages: parseInt(document.querySelector(`.phase-daily[data-idx="${idx}"]`)?.value) || null,
      duration_days: parseInt(document.querySelector(`.phase-duration[data-idx="${idx}"]`)?.value) || null,
      finish_by_date: document.querySelector(`.phase-finish-by[data-idx="${idx}"]`)?.value || null,
      every_day: document.querySelector(`.phase-everyday[data-idx="${idx}"]`)?.checked || false
    }));
  };

  const rerender = () => {
    readFromDOM();
    document.getElementById('phases-container').innerHTML =
      phases.map((ph, idx) => renderPhaseRow(ph, idx, phases.length)).join('');
    bindPhaseEvents();
    rebuildPreview();
  };

  const bindPhaseEvents = () => {
    document.querySelectorAll('.phase-type').forEach(sel => {
      sel.addEventListener('change', rerender);
    });
    document.querySelectorAll('.phase-up').forEach(btn => {
      btn.addEventListener('click', () => {
        readFromDOM();
        const i = parseInt(btn.dataset.idx);
        if (i === 0) return;
        [phases[i-1], phases[i]] = [phases[i], phases[i-1]];
        document.getElementById('phases-container').innerHTML =
          phases.map((ph, idx) => renderPhaseRow(ph, idx, phases.length)).join('');
        bindPhaseEvents();
      });
    });
    document.querySelectorAll('.phase-down').forEach(btn => {
      btn.addEventListener('click', () => {
        readFromDOM();
        const i = parseInt(btn.dataset.idx);
        if (i >= phases.length - 1) return;
        [phases[i], phases[i+1]] = [phases[i+1], phases[i]];
        document.getElementById('phases-container').innerHTML =
          phases.map((ph, idx) => renderPhaseRow(ph, idx, phases.length)).join('');
        bindPhaseEvents();
      });
    });
    document.querySelectorAll('.phase-delete').forEach(btn => {
      btn.addEventListener('click', () => {
        readFromDOM();
        const i = parseInt(btn.dataset.idx);
        phases.splice(i, 1);
        document.getElementById('phases-container').innerHTML =
          phases.map((ph, idx) => renderPhaseRow(ph, idx, phases.length)).join('');
        bindPhaseEvents();
        rebuildPreview();
      });
    });
    document.querySelectorAll('.phase-daily, .phase-duration, .phase-finish-by, .phase-label').forEach(inp => {
      inp.addEventListener('input', rebuildPreview);
    });
  };

  const overlay = app.showModal(renderModal());

  bindPhaseEvents();
  const bindOwn = () => {
    document.querySelectorAll('.sd-read').forEach(b => b.onclick = () => {
      const d = b.dataset.day; readDays = readDays.includes(d) ? readDays.filter(x => x !== d) : DAYS7.filter(x => x === d || readDays.includes(x));
      b.classList.toggle('on', readDays.includes(d)); b.setAttribute('aria-pressed', readDays.includes(d)); rebuildPreview();
    });
    document.querySelectorAll('.sd-rev').forEach(b => b.onclick = () => {
      const d = b.dataset.day; revDays = revDays.includes(d) ? revDays.filter(x => x !== d) : DAYS7.filter(x => x === d || revDays.includes(x));
      b.classList.toggle('on', revDays.includes(d)); b.setAttribute('aria-pressed', revDays.includes(d)); rebuildPreview();
    });
    document.getElementById('sched-rev-on').onchange = e => { revOff = !e.target.checked; document.getElementById('sched-rev-box').style.display = revOff ? 'none' : 'block'; rebuildPreview(); };
    document.getElementById('sched-rev-pages').oninput = rebuildPreview;
    document.getElementById('sched-start-page').oninput = rebuildPreview;
    const ap = document.getElementById('sched-alongside-pages'); if (ap) ap.oninput = rebuildPreview;
  };
  bindOwn();
  rebuildPreview();

  document.getElementById('btn-add-phase').addEventListener('click', () => {
    readFromDOM();
    phases.push({ id: null, queue_id: queueId, position: phases.length + 1, label: 'Phase ' + (phases.length + 1), phase_type: 'routine', daily_pages: null, every_day: false, finish_by_date: null, duration_days: null });
    document.getElementById('phases-container').innerHTML =
      phases.map((ph, idx) => renderPhaseRow(ph, idx, phases.length)).join('');
    bindPhaseEvents();
    rebuildPreview();
  });

  document.getElementById('btn-clear-sched').addEventListener('click', async () => {
    if (!confirm('Use your default reading and revision settings for this book again?')) return;
    try {
      // Delete all existing phases for this queue item
      const existing = app.phases.filter(p => p.queue_id === queueId);
      for (const p of existing) await DB.delete('book_phases', p.id);
      const sR = app.schedule.find(x => x.queueId === queueId);
      await DB.update('yearly_queue', queueId, { pinned_start_date: null, start_page: 1, current_page: sR && sR.anchored ? Math.max(1, (sR.furthest || 0) + 1) : 1,
        read_days: null, review_days: null, custom_review_pages: null, review_off: false });
      app.closeModal();
      app.notify('Schedule reset to default', 'success');
      await app.refreshData();
      PAGES.year(document.getElementById('main-content'), app);
    } catch (e) { app.notify('Failed: ' + e.message, 'error'); }
  });

  document.querySelectorAll('input[name="sched-mode"]').forEach(r => r.addEventListener('change', () => {
    document.getElementById('sched-alongside').style.display = isAlongside() ? 'grid' : 'none';
    rebuildPreview();
  }));

  document.getElementById('sched-start-date').addEventListener('change', () => {
    const newStart = document.getElementById('sched-start-date').value;
    if (!newStart) return;
    // Check for overlaps with other books
    const conflicts = app.schedule.filter(s =>
      s.queueId !== queueId &&
      newStart >= s.readStart && newStart <= s.reviewEnd
    );
    const preview = document.getElementById('sched-preview');
    if (conflicts.length > 0) {
      preview.innerHTML = `<span style="color: var(--accent);">⚠ Overlaps with: ${conflicts.map(s => s.title.split(':')[0]).join(', ')}</span><br>
        <span style="font-size: 0.9em;">Books can run in parallel — pages will be tracked separately per book.</span>`;
    }
  });

  document.getElementById('btn-save-sched').addEventListener('click', async () => {
    readFromDOM();
    const alongside = isAlongside();
    const today = SCHEDULER.formatDate(new Date());
    // Only "Alongside" fixes a start date; "In the queue" never does.
    const startDate = alongside ? (document.getElementById('sched-start-date').value || today) : null;
    const startPage = parseInt(document.getElementById('sched-start-page').value) || 1;
    const alongPages = alongside ? parseInt(document.getElementById('sched-alongside-pages').value) : NaN;
    if (alongPages > 0) phases = [{ label: 'Alongside', phase_type: 'custom', daily_pages: alongPages, every_day: false, duration_days: null }];
    const sNow = app.schedule.find(x => x.queueId === queueId);
    const reached = sNow && sNow.anchored ? (sNow.furthest || 0) : 0;

    try {
      // Save queue item updates. Progress already made is kept.
      const rp = parseInt(document.getElementById('sched-rev-pages').value) || null;
      await DB.update('yearly_queue', queueId, {
        pinned_start_date: startDate,
        start_page: startPage,
        current_page: Math.max(startPage, reached + 1),
        read_days: readDays.length ? readDays.join(',') : null,
        review_days: revDays.length ? revDays.join(',') : null,
        custom_review_pages: rp,
        review_off: revOff
      });

      // Delete old phases and re-insert
      const existing = app.phases.filter(p => p.queue_id === queueId);
      for (const p of existing) await DB.delete('book_phases', p.id);

      // Only save phases if more than the default single routine phase
      const isDefault = phases.length === 1 && phases[0].phase_type === 'routine' && !phases[0].duration_days;
      if (!isDefault) {
        for (let i = 0; i < phases.length; i++) {
          const ph = phases[i];
          await DB.insert('book_phases', {
            queue_id: queueId,
            position: i + 1,
            label: ph.label || 'Phase ' + (i + 1),
            phase_type: ph.phase_type,
            daily_pages: ph.daily_pages || null,
            every_day: ph.every_day || false,
            finish_by_date: ph.finish_by_date || null,
            duration_days: ph.duration_days || null
          });
        }
      }

      // A started book is planned afresh from today (or its new "alongside" date) at the next
      // unread page; earlier days stay as they were. A book not started yet just waits its turn.
      if (app.plan && app.plan.anchors[queueId]) {
        const old = app.plan.anchors[queueId];
        const total = parseInt(book?.pages) || 200;
        if (reached < total) {
          const d = startDate && startDate > today ? startDate : today;
          app.plan.anchors[queueId] = { date: d, since: old.since || old.date, page: Math.max(startPage, reached + 1) };
        }
        app.plan.undo = null;
        await app._savePlan();
      }
      app.closeModal();
      app.notify('Schedule saved ✓', 'success');
      await app.refreshData();

      PAGES.year(document.getElementById('main-content'), app);
    } catch (e) { app.notify('Failed: ' + e.message, 'error'); }
  });
};
