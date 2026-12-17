'use strict';
// ---------- Module 2: Downtime Log screens ----------
// Uses helpers from app.js: h, render, api, toast, today, dmy, canDo, isAdmin, routes, route, state.
// Lines = machines, shifts, operators (employees) and faults all come from the shared masters.

const DT = { masters: null, running: [], form: null, faultFilter: [], reportView: 'dt', preset: 'month' };
const dtHm = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const dtDiff = (s, e) => ((dtHm(e) - dtHm(s)) % 1440 + 1440) % 1440;
const dtPad = (n) => String(n).padStart(2, '0');
const dtAddDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const dtPct = (x) => (x * 100).toFixed(1) + '%';
const dtNum = (x) => Number(x || 0).toLocaleString('en-IN');
const dtHours = (m) => `${Math.floor(m / 60)} h ${m % 60} min`;
const dtStore = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
// replaceChildren that skips blank parts (null would show as the word "null").
const dtSet = (el, ...k) => el.replaceChildren(...k.flat().filter(x => x !== null && x !== undefined && x !== false && x !== ''));
async function dtLoadMasters() { DT.masters = await api('GET', '/api/masters'); return DT.masters; }
const dtLine = (id) => ((DT.masters && DT.masters.machines.find(m => m.id === id)) || { name: '' }).name;

// ---------- searchable fault picker (type a number or a name) ----------
function faultCombo(faults, { multi = false, value = null, placeholder = 'Type fault number or name', onPick = () => {}, exclude = () => [], canRequest = false } = {}) {
  const input = h('input', { placeholder, autocomplete: 'off', role: 'combobox' });
  const list = h('ul', { class: 'dtlist', hidden: true });
  let cur = value, shown = [], act = 0;
  const label = (f) => (f ? `${f.no} · ${f.name}` : '');
  const setVal = (no) => { cur = no || null; input.value = multi ? '' : label(faults.find(f => f.no === cur)); };
  const matches = () => {
    const q = input.value.trim().toLowerCase(), ex = exclude();
    const all = faults.filter(f => !ex.includes(f.no));
    if (!q || (!multi && cur && q === label(faults.find(f => f.no === cur)).toLowerCase())) return all;
    return /^\d+$/.test(q) ? all.filter(f => String(f.no).startsWith(q)) : all.filter(f => `${f.no} ${f.name} ${f.category || ''}`.toLowerCase().includes(q));
  };
  const draw = () => {
    shown = matches().slice(0, 60); act = Math.min(act, Math.max(shown.length - 1, 0));
    dtSet(list, ...(shown.length ? shown.map((f, i) => h('li', { 'data-i': i, class: i === act ? 'on' : '' }, h('b', {}, f.no), ' ', f.name))
      : [h('li', { class: 'none' }, 'No match'), canRequest && input.value.trim().length >= 3 && !/^\d+$/.test(input.value.trim())
        ? h('li', { class: 'ask', 'data-ask': '1' }, `+ Ask admin to add “${input.value.trim()}”`) : null].filter(Boolean)));
    list.hidden = false;
    const a = list.querySelector('li.on'); if (a) a.scrollIntoView({ block: 'nearest' });
  };
  const pick = (f) => { if (!f) return; if (multi) { input.value = ''; list.hidden = true; onPick(f.no); } else { setVal(f.no); list.hidden = true; onPick(f.no); } };
  input.addEventListener('focus', () => { act = 0; if (!multi) input.select(); draw(); });
  input.addEventListener('input', () => { act = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { act = Math.min(act + 1, shown.length - 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { act = Math.max(act - 1, 0); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (!list.hidden && shown[act]) { pick(shown[act]); e.preventDefault(); } }
    else if (e.key === 'Escape') { list.hidden = true; setVal(cur); }
  });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; if (!multi) setVal(cur); }, 150));
  list.addEventListener('mousedown', (e) => {
    if (e.target.closest('[data-ask]')) { e.preventDefault(); const q = input.value.trim(); list.hidden = true; setVal(cur); dtRequestFault(q); return; }
    const li = e.target.closest('[data-i]'); if (li) { e.preventDefault(); pick(shown[Number(li.dataset.i)]); } });
  setVal(value);
  return { el: h('div', { class: 'combo dtcombo' }, input, list), get: () => cur, set: setVal, input };
}

// ---------- line status lamps + running timers ----------
function dtTickers() {
  document.querySelectorAll('[data-since]').forEach(el => {
    const s = Math.max(0, Math.floor((Date.now() - Date.parse(el.dataset.since)) / 1000));
    el.textContent = `${dtPad(Math.floor(s / 3600))}:${dtPad(Math.floor(s / 60) % 60)}:${dtPad(s % 60)}`;
  });
}
setInterval(dtTickers, 1000);
function dtLamps() {
  const box = h('div', { class: 'lamps', id: 'dtLamps' });
  const draw = () => {
    const lines = (DT.masters ? DT.masters.machines : []);
    dtSet(box, ...lines.map(m => {
      const r = DT.running.find(x => x.machine_id === m.id);
      if (!r) return h('div', { class: 'lamp' }, h('span', { class: 'dot' }), h('div', {}, h('b', {}, m.name), h('div', { class: 'sub' }, 'Running')));
      return h('div', { class: 'lamp down' }, h('span', { class: 'dot' }),
        h('div', { style: 'flex:1' }, h('b', {}, `${m.name} stopped`), h('div', { class: 'sub' }, `since ${r.start_time} · ${r.fault_no ? r.fault_no + ' ' + (r.fault_name || '') : 'fault not chosen'}`),
          h('div', { class: 't', 'data-since': r.started_at })),
        canDo('downtime') ? h('button', { class: 'btn small', onclick: () => dtFinish(r) }, 'Running again') : null);
    }));
    dtTickers();
  };
  draw(); box._draw = draw;
  return box;
}
async function dtRefreshRunning() {
  if (!state.me || !canDo('downtime')) return;
  try { DT.running = await api('GET', '/api/downtime/running'); } catch { return; }
  const box = document.getElementById('dtLamps'); if (box && box._draw) box._draw();
}
setInterval(() => { if (location.hash.startsWith('#/dt')) dtRefreshRunning(); }, 20000);

function dtModal(...kids) {
  const d = h('dialog', { class: 'dtdialog' }, h('div', { class: 'card', style: 'margin:0' }, ...kids));
  document.body.append(d); d.showModal();
  d.addEventListener('close', () => d.remove());
  return d;
}
function dtFinish(r) {
  const fc = faultCombo(DT.masters.faults, { value: r.fault_no });
  const rem = h('input', { value: r.remarks || '', placeholder: 'What happened' });
  const rc = h('input', { value: r.root_cause || '', placeholder: 'Why did it stop?' }), ac = h('input', { value: r.action_taken || '', placeholder: 'What was done to fix it?' });
  const err = h('div', { class: 'err' });
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(r.started_at)) / 60000));
  const d = dtModal(h('h2', {}, `${r.machine} running again`), h('p', { class: 'muted' }, `Stopped at ${r.start_time} · ${mins} min so far`),
    h('label', { class: 'f' }, 'Fault', fc.el), h('label', { class: 'f', style: 'margin-top:10px' }, 'Remarks', rem),
    h('label', { class: 'f', style: 'margin-top:10px' }, 'Root cause', rc), h('label', { class: 'f', style: 'margin-top:10px' }, 'Action taken', ac), err,
    h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' },
      h('button', { class: 'btn ghost', onclick: () => d.close() }, 'Cancel'),
      h('button', { class: 'btn', onclick: async () => {
        err.textContent = '';
        if (!fc.get()) { err.textContent = 'Choose the fault first.'; return; }
        try { const x = await api('POST', `/api/downtime/timer/${r.id}/stop`, { fault_no: fc.get(), remarks: rem.value, root_cause: rc.value, action_taken: ac.value }); toast(`Saved · ${x.minutes} min`); d.close(); await dtRefreshRunning(); if (location.hash.startsWith('#/dt-list')) route(); }
        catch (e) { err.textContent = e.message; }
      } }, 'Save stop')));
}

// ---------- New entry: date, operator, shift and line once; many stops ----------
const dtNowShift = (shifts) => {
  const n = new Date(), m = n.getHours() * 60 + n.getMinutes(), t = today();
  for (const s of shifts) { const st = dtHm(s.start_time); if ((m - st + 1440) % 1440 < s.length_min) return { date: m >= st ? t : dtAddDays(t, -1), shift: s.name }; }
  return { date: t, shift: shifts[0] ? shifts[0].name : '' };
};
async function viewDt() {
  const M = await dtLoadMasters();
  await dtRefreshRunning();
  const lines = M.machines, shifts = M.shifts;
  if (!lines.length || !shifts.length || !M.faults.length) {
    return render(h('h1', {}, 'Downtime – new entry'), h('div', { class: 'card err' },
      'Masters are not ready: the Downtime Log needs at least one machine / line, one shift and the fault list. ',
      canDo('masters') ? h('a', { href: '#/masters' }, 'Open Lines & people') : 'Ask the admin to set them up.'));
  }
  const ns = dtNowShift(shifts);
  const F = DT.form = DT.form || { date: ns.date, shift: ns.shift, machine_id: Number(dtStore.get('dt_line')) || lines[0].id,
    operator_id: dtStore.get('dt_op') || '', rows: [], mode: dtStore.get('dt_mode') === 'timer' ? 'timer' : 'type' };
  if (!lines.some(l => l.id === F.machine_id)) F.machine_id = lines[0].id;
  if (!shifts.some(s => s.name === F.shift)) F.shift = shifts[0].name;
  if (!F.rows.length) F.rows.push({ f: null, s: '', e: '', r: '' });
  const timer = F.mode === 'timer';
  if (timer) { const n = dtNowShift(shifts); F.date = n.date; F.shift = n.shift; }

  const seg = (items, cur, onPick, disabled) => h('div', { class: 'seg' + (disabled ? ' off' : '') }, items.map(([v, l]) =>
    h('button', { type: 'button', class: String(v) === String(cur) ? 'on' : '', disabled, onclick: () => onPick(v) }, l)));
  const shiftLabel = (s) => { const st = dtHm(s.start_time), en = (st + s.length_min) % 1440; return `${s.name} ${s.start_time}–${dtPad(Math.floor(en / 60))}:${dtPad(en % 60)}`; };

  const date = h('input', { type: 'date', value: F.date, disabled: timer, onchange: (e) => { F.date = e.target.value; loadRoster(); loadClosed(); } });
  const op = h('select', { onchange: (e) => { F.operator_id = e.target.value; dtStore.set('dt_op', e.target.value); } });
  // People usual on the chosen line come first.
  // People rostered on this date and shift come first (then people usual on the line).
  let roster = [];
  const fillOps = () => { const keep = op.value || String(F.operator_id || ''); dtSet(op, h('option', { value: '' }, M.employees.length ? '— Choose operator —' : '— No employees yet —'),
    ...operatorOptions(M.employees, F.machine_id, F.machine_id ? dtLine(F.machine_id) : '', roster)); op.value = keep; };
  const loadRoster = async () => { try { roster = await api('GET', `/api/roster/on?date=${F.date}&shift=${encodeURIComponent(F.shift)}`); } catch { roster = []; } fillOps(); };
  fillOps(); loadRoster();
  op.value = String(F.operator_id || '');
  const addName = canDo('names') ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => {
    const nm = h('input', { placeholder: 'Full name' }), err = h('div', { class: 'err' });
    const d = dtModal(h('h2', {}, 'Add operator name'), h('label', { class: 'f' }, 'Name', nm), err,
      h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' }, h('button', { class: 'btn ghost', onclick: () => d.close() }, 'Cancel'),
        h('button', { class: 'btn', onclick: async () => {
          try { const r = await api('POST', '/api/downtime/employees', { name: nm.value }); F.operator_id = r.id; dtStore.set('dt_op', r.id); d.close(); toast('Name added'); route(); }
          catch (e) { err.textContent = e.message; }
        } }, 'Add')));
    nm.focus();
  } }, '+ Name') : null;

  const offBox = h('input', { type: 'checkbox' });
  const reason = h('input', { placeholder: 'e.g. Diwali holiday, planned maintenance, no power' });
  const head = h('div', { class: 'card' }, h('h2', {}, 'Shift details'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, timer ? 'Date and shift are taken from the clock when you tap the red button.' : 'Fill these once – every stop below is saved under them.'),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Operator', h('div', { class: 'row', style: 'flex-wrap:nowrap;gap:6px' }, op, addName))),
    h('div', { class: 'f', style: 'margin-top:12px' }, 'Shift', seg(shifts.map(s => [s.name, shiftLabel(s)]), F.shift, (v) => { F.shift = v; route(); }, timer)),
    h('div', { class: 'f', style: 'margin-top:12px' }, 'Line', seg(lines.map(l => [l.id, l.name]), F.machine_id, (v) => { F.machine_id = Number(v); dtStore.set('dt_line', v); route(); })),
    canDo('shutdown') && !timer ? h('label', { class: 'dtcheck' }, offBox, h('span', {}, h('b', {}, 'Line closed – whole shift or part of it'),
      h('br'), h('span', { class: 'muted' }, 'Holiday, planned maintenance, no power, no manpower planned … Reported separately; the report can include or exclude it.'))) : null);
  // Whole shift, or part of it (from – to). A part closure leaves the rest of the shift for normal stops.
  let offPart = false;
  const offFrom = h('input', { type: 'time' }), offTo = h('input', { type: 'time' }), offMins = h('div', { class: 'dtmins' }, '—');
  const curShift = () => shifts.find(s => s.name === F.shift);
  const updOff = () => { offMins.textContent = offFrom.value && offTo.value ? `${(dtHm(offTo.value) - dtHm(offFrom.value) + 1440) % 1440} min` : '—'; };
  const fixOff = () => { const n = dtFix12((k) => (k === 's' ? offFrom : offTo).value, (k, v) => { (k === 's' ? offFrom : offTo).value = v; }, curShift()); if (n.length) toast(n.join(' · ') + ' (12-hour time)'); updOff(); };
  offFrom.addEventListener('input', updOff); offTo.addEventListener('input', updOff); offFrom.addEventListener('blur', fixOff); offTo.addEventListener('blur', fixOff);
  const partBox = h('div', { class: 'dtg3', hidden: true }, h('label', { class: 'f' }, 'Closed from', offFrom), h('label', { class: 'f' }, 'Closed to', offTo), h('div', { class: 'f' }, 'Minutes', offMins));
  const offSeg = h('div', {});
  const drawOffSeg = () => dtSet(offSeg, seg([['whole', 'Whole shift'], ['part', 'Only part of the shift']], offPart ? 'part' : 'whole', (v) => {
    offPart = v === 'part'; partBox.hidden = !offPart; save2.textContent = offPart ? 'Save closed time' : 'Mark shift shut down'; drawOffSeg(); }));
  const offCard = h('div', { class: 'card', hidden: true }, h('h2', {}, 'Line closed'), offSeg, partBox, h('label', { class: 'f', style: 'margin-top:10px' }, 'Reason', reason));
  // Closures already entered for this date, shift and line.
  const closedNote = h('div', {});
  const loadClosed = async () => {
    if (!date.value || timer) return dtSet(closedNote);
    try {
      const r = await api('GET', `/api/downtime/stops?from=${date.value}&to=${date.value}&machine_id=${F.machine_id}&shift=${encodeURIComponent(F.shift)}`);
      const z = (r.shutdowns || []).filter(x => x.shift === F.shift && x.machine_id === Number(F.machine_id));
      dtSet(closedNote, z.length ? h('div', { class: 'infobox' }, h('b', {}, 'Line closed: '), z.map(x => x.from_time ? `${x.from_time}–${x.to_time} (${x.minutes} min, ${x.reason})` : `whole shift (${x.reason})`).join(' · '),
        z.some(x => !x.from_time) ? '' : ' – enter stops only for the time it ran.') : null);
    } catch { dtSet(closedNote); }
  };

  const err = h('div', {});
  const total = h('span', { class: 'muted' });
  const rowsBox = h('div', {});
  let upds = [];
  const updAll = () => upds.forEach(f => f());
  const drawRows = () => {
    upds = [];
    dtSet(rowsBox, ...F.rows.map((r, i) => {
      const fc = faultCombo(M.faults, { value: r.f, onPick: (no) => { r.f = no; }, canRequest: canDo('fault_request') });
      const mins = h('div', { class: 'dtmins' });
      const warn = h('div', {});
      const upd = () => {
        mins.textContent = r.s && r.e ? `${dtDiff(r.s, r.e)} min` : '–';
        const w = dtRowWarn(r, i, F, shifts.find(s => s.name === F.shift));
        const note = [r.noteS, r.noteE].filter(Boolean).join(' · ');
        dtSet(warn, note ? h('div', { class: 'infobox' }, `${note} (12-hour time – please check)`) : null, w ? h('div', { class: 'warnbox' }, w) : null);
        updTotal();
      };
      upds.push(upd);
      const st = h('input', { type: 'time', value: r.s, oninput: (e) => { r.s = e.target.value; r.noteS = ''; updAll(); } });
      const en = h('input', { type: 'time', value: r.e, oninput: (e) => { r.e = e.target.value; r.noteE = ''; updAll(); } });
      const fix = () => {
        const notes = dtFix12((k) => r[k], (k, v) => { r[k] = v; (k === 's' ? st : en).value = v; }, shifts.find(s => s.name === F.shift));
        for (const n of notes) { if (n.startsWith('Start')) r.noteS = n; else r.noteE = n; }
        if (notes.length) updAll();
      };
      st.addEventListener('blur', fix); en.addEventListener('blur', fix);
      const rm = h('input', { value: r.r, placeholder: 'What happened', oninput: (e) => { r.r = e.target.value; } });
      const rc = h('input', { value: r.rc || '', placeholder: 'Why did it stop? (optional)', oninput: (e) => { r.rc = e.target.value; } });
      const ac = h('input', { value: r.ac || '', placeholder: 'What was done to fix it? (optional)', oninput: (e) => { r.ac = e.target.value; } });
      setTimeout(upd);
      return h('div', { class: 'dtstop' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', { class: 'dtnum' }, i + 1),
          F.rows.length > 1 ? h('button', { class: 'link', type: 'button', style: 'color:var(--danger)', onclick: () => { F.rows.splice(i, 1); drawRows(); } }, 'Remove') : null),
        h('label', { class: 'f' }, 'Fault', fc.el),
        h('div', { class: 'dtg3' }, h('label', { class: 'f' }, 'Start', st), h('label', { class: 'f' }, 'End', en), h('div', { class: 'f' }, 'Minutes', mins)),
        h('label', { class: 'f', style: 'margin-top:8px' }, 'Remarks', rm),
        h('div', { class: 'dtg2' }, h('label', { class: 'f' }, 'Root cause', rc), h('label', { class: 'f' }, 'Action taken', ac)), warn);
    }));
    updTotal();
  };
  const updTotal = () => {
    const done = F.rows.filter(r => r.s && r.e), m = done.reduce((a, r) => a + dtDiff(r.s, r.e), 0);
    total.textContent = `${done.length} stop${done.length === 1 ? '' : 's'} · ${m} min`;
    save.textContent = done.length > 1 ? `Save ${done.length} stops` : 'Save';
  };
  const save = h('button', { class: 'btn', type: 'button' }, 'Save');
  const addRow = h('button', { class: 'btn ghost dtadd', type: 'button', onclick: () => { F.rows.push({ f: null, s: '', e: '', r: '' }); drawRows(); rowsBox.lastChild.querySelector('input').focus(); } }, '+ Add another stop');

  // Timer card
  const tFault = faultCombo(M.faults, {});
  const tRem = h('input', { placeholder: 'What happened (optional now)' });
  const timerCard = h('div', { class: 'card' }, h('h2', {}, 'Start a live timer'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, `Line: ${dtLine(F.machine_id)} · Shift now: ${F.shift}, ${dmy(F.date)}. The clock starts when you tap the button; tap “Running again” at the top when the line restarts.`),
    h('label', { class: 'f' }, 'Fault (optional now – required when it restarts)', tFault.el), h('label', { class: 'f', style: 'margin-top:10px' }, 'Remarks', tRem),
    err, h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'btn dtred', type: 'button', onclick: async () => {
      dtSet(err, );
      try { await api('POST', '/api/downtime/timer', { machine_id: F.machine_id, operator_id: op.value, fault_no: tFault.get() || '', remarks: tRem.value }); toast(`Timer started for ${dtLine(F.machine_id)}`); route(); }
      catch (e) { dtSet(err, h('div', { class: 'err' }, e.message)); }
    } }, 'Machine stopped – start timer')));

  const stopsCard = h('div', { class: 'card' }, h('h2', {}, 'Stops'), closedNote, rowsBox, addRow, err,
    h('div', { class: 'dtsave' }, total, save));
  offBox.addEventListener('change', () => { stopsCard.hidden = offBox.checked; offCard.hidden = !offBox.checked; save2.hidden = !offBox.checked; });
  const save2 = h('button', { class: 'btn', type: 'button', hidden: true, onclick: async () => {
    const body = { stop_date: date.value, shift: F.shift, machine_id: F.machine_id, reason: reason.value,
      ...(offPart ? { from_time: offFrom.value, to_time: offTo.value } : {}) };
    if (offPart && (!offFrom.value || !offTo.value)) { toast('Fill closed from and to', true); return; }
    const go = async (force) => api('POST', '/api/downtime/shutdowns', { ...body, force });
    try { await go(false); } catch (e) {
      if (!/already entered/.test(e.message) || !confirm(e.message + `\n\n${offPart ? 'Save the closed time' : 'Mark it shut down'} anyway?`)) { toast(e.message, true); return; }
      try { await go(true); } catch (e2) { toast(e2.message, true); return; }
    }
    toast(offPart ? `Closed time ${offFrom.value}–${offTo.value} saved` : 'Shift marked shut down'); offBox.checked = false; offPart = false; route();
  } }, 'Mark shift shut down');
  offCard.append(h('div', { class: 'row', style: 'margin-top:12px' }, save2));
  drawOffSeg(); loadClosed();

  const send = async (force) => {
    dtSet(err, );
    const filled = F.rows.filter(r => r.f || r.s || r.e || r.r || r.rc || r.ac);
    if (!date.value) { dtSet(err, h('div', { class: 'err' }, 'Choose the date.')); return; }
    if (!op.value) { dtSet(err, h('div', { class: 'err' }, 'Choose the operator.')); return; }
    if (!filled.length) { dtSet(err, h('div', { class: 'err' }, 'Add at least one stop.')); return; }
    const bad = filled.find(r => !r.f || !r.s || !r.e);
    if (bad) { dtSet(err, h('div', { class: 'err' }, `Stop ${F.rows.indexOf(bad) + 1}: fill fault, start and end.`)); return; }
    save.disabled = true;
    try {
      const r = await fetch('/api/downtime/stops', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stop_date: date.value, shift: F.shift, machine_id: F.machine_id, operator_id: op.value, force,
          stops: filled.map(x => ({ fault_no: x.f, start_time: x.s, end_time: x.e, remarks: x.r, root_cause: x.rc || '', action_taken: x.ac || '' })) }) });
      const data = await r.json().catch(() => ({}));
      if (r.status === 409) {
        dtSet(err, h('div', { class: 'warnbox' }, h('b', {}, 'Please check before saving:'), h('ul', {}, data.warnings.map(w => h('li', {}, w))),
          h('button', { class: 'btn small', type: 'button', onclick: () => send(true) }, 'Save anyway')));
        return;
      }
      if (!r.ok) throw new Error(data.error || 'Could not save');
      const m = filled.reduce((a, x) => a + dtDiff(x.s, x.e), 0);
      toast(`Saved ${data.added} stop${data.added > 1 ? 's' : ''} · ${m} min`);
      F.rows = []; F.date = date.value; route();
    } catch (e) { dtSet(err, h('div', { class: 'err' }, e.message)); }
    finally { save.disabled = false; }
  };
  save.addEventListener('click', () => send(false));

  render(h('div', { class: 'row', style: 'align-items:flex-end' }, h('div', {}, h('h1', {}, 'Downtime – new entry'), h('p', { class: 'sub', style: 'margin:0' }, 'Record every machine stop. Times are 24-hour.')),
    h('span', { class: 'spacer' }), seg([['type', 'Enter stops'], ['timer', 'Live timer']], F.mode, (v) => { F.mode = v; dtStore.set('dt_mode', v); route(); })),
  dtLamps(), h('div', { class: 'dtcol' }, head, timer ? timerCard : [offCard, stopsCard]));
  if (!timer) drawRows();
}
// Same warnings the server gives, shown while typing.
// 12-hour mistakes, fixed as soon as the time box is left:
// - a start time outside the shift that fits the shift 12 hours later moves by 12 hours (Night 08:40 → 20:40);
// - an end time more than 12 hours after the start moves back 12 hours (start 20:40, end 08:50 → 20:50).
const dtFmt = (m) => `${dtPad(Math.floor(m / 60) % 24)}:${dtPad(m % 60)}`;
function dt12Start(t, sh) {
  if (!t || !sh) return t;
  const st = dtHm(sh.start_time), inShift = (m) => { const o = (m - st + 1440) % 1440; return o < sh.length_min || o >= 1410; };
  const m = dtHm(t); if (inShift(m)) return t;
  const m2 = (m + 720) % 1440; return inShift(m2) ? dtFmt(m2) : t;
}
function dt12End(s, e) {
  if (!s || !e || dtDiff(s, e) <= 720) return e;
  const e2 = dtFmt((dtHm(e) + 720) % 1440);
  return dtDiff(s, e2) < dtDiff(s, e) ? e2 : e;
}
// Applies both rules to a start / end pair; returns the notes to show.
function dtFix12(get, set, sh) {
  const notes = [];
  const s0 = get('s'), s1 = dt12Start(s0, sh);
  if (s1 !== s0) { set('s', s1); notes.push(`Start changed ${s0} → ${s1}`); }
  const e0 = get('e'), e1 = dt12End(get('s'), e0);
  if (e1 !== e0) { set('e', e1); notes.push(`End changed ${e0} → ${e1}`); }
  return notes;
}
function dtRowWarn(r, i, F, sh) {
  if (!r.s || !r.e || !sh) return '';
  const m = dtDiff(r.s, r.e);
  if (!m) return 'Start and end are the same – 0 minutes.';
  if (m > 360) return 'Over 6 hours – please check the times.';
  const off = (t) => ((dtHm(t) - dtHm(sh.start_time)) % 1440 + 1440) % 1440;
  const o = off(r.s);
  if (o >= sh.length_min && o < 1410) return `${r.s} is outside the ${sh.name} shift – use 24-hour time (8:40 PM = 20:40).`;
  if (o >= 1410) return `${r.s} is before the ${sh.name} shift starts (${sh.start_time}) – does it belong to the previous shift?`;
  const other = F.rows.find((x, j) => j !== i && x.s && x.e && off(x.s) < o + m && o < off(x.s) + dtDiff(x.s, x.e));
  if (other) return `Overlaps stop ${F.rows.indexOf(other) + 1} (${other.s}–${other.e}) – possible double entry.`;
  return '';
}

// ---------- Entries ----------
async function viewDtList() {
  const M = await dtLoadMasters();
  await dtRefreshRunning();
  const q0 = DT.listQ || (DT.listQ = { from: dtAddDays(today(), -6), to: '', machine_id: '', shift: '', q: '', problems: false });
  const from = h('input', { type: 'date', value: q0.from }), to = h('input', { type: 'date', value: q0.to });
  const line = h('select', {}, h('option', { value: '' }, 'All lines'), M.machines.map(m => h('option', { value: m.id }, m.name))); line.value = String(q0.machine_id);
  const shift = h('select', {}, h('option', { value: '' }, 'All shifts'), M.shifts.map(s => h('option', { value: s.name }, s.name))); shift.value = q0.shift;
  const qs = h('input', { value: q0.q, placeholder: 'Remarks, root cause, action, operator' });
  const prob = h('input', { type: 'checkbox' }); prob.checked = q0.problems;
  const chips = h('div', { class: 'row', style: 'gap:6px;margin-top:8px' });
  const fc = faultCombo(M.faults, { multi: true, placeholder: 'Type a fault number or name to add it', exclude: () => DT.faultFilter,
    onPick: (no) => { DT.faultFilter.push(no); load(); } });
  const sum = h('div', { class: 'dtsum' }), out = h('div', {});
  const editBox = h('div', {});

  const load = async () => {
    Object.assign(q0, { from: from.value, to: to.value, machine_id: line.value, shift: shift.value, q: qs.value, problems: prob.checked });
    dtSet(chips, ...DT.faultFilter.map(no => h('button', { class: 'chip', onclick: () => { DT.faultFilter = DT.faultFilter.filter(x => x !== no); load(); } },
      `${no} · ${(M.faults.find(f => f.no === no) || { name: '' }).name} ×`)), DT.faultFilter.length > 1 ? h('button', { class: 'link', onclick: () => { DT.faultFilter = []; load(); } }, 'Clear all') : '');
    const p = new URLSearchParams({ from: from.value, to: to.value, machine_id: line.value, shift: shift.value, q: qs.value,
      faults: DT.faultFilter.join(','), problems: prob.checked ? '1' : '' });
    const d = await api('GET', '/api/downtime/stops?' + p);
    const mins = d.stops.reduce((a, r) => a + (r.status === 'done' ? (r.minutes || 0) : 0), 0);
    dtSet(sum, h('span', {}, h('b', {}, dtNum(d.total)), ' stops'), h('span', {}, h('b', {}, dtNum(mins)), ` min (${dtHours(mins)})`),
      d.shutdowns.length ? h('span', {}, h('b', {}, d.shutdowns.length), ' shifts shut down') : null,
      d.total > d.stops.length ? h('span', { class: 'muted' }, `showing newest ${d.stops.length} – narrow the dates`) : null);
    const all = d.stops.map(r => ({ ...r, kind: 'stop' })).concat(d.shutdowns.map(z => ({ ...z, kind: 'off' })))
      .sort((a, b) => b.stop_date.localeCompare(a.stop_date) || (a.kind === 'off' ? -1 : b.kind === 'off' ? 1 : 0));
    if (!all.length) { dtSet(out, h('div', { class: 'card muted' }, prob.checked ? 'No problems found for this filter.' : 'No entries for this filter.')); return; }
    const edit = canDo('downtime_edit'), del = canDo('downtime_delete'), undo = canDo('shutdown_undo');
    dtSet(out, h('div', { class: 'tablewrap' }, h('table', { class: 't dtt' },
      h('thead', {}, h('tr', {}, ['Date', 'Shift', 'Line', 'Time', 'Fault', 'Min', 'Operator', 'Remarks', 'Root cause', 'Action taken', ''].map((x, i) => h('th', { class: i === 5 ? 'num' : '' }, x)))),
      h('tbody', {}, all.map(r => r.kind === 'off'
        ? h('tr', { class: 'dtoff' }, h('td', { class: 'nw' }, dmy(r.stop_date)), h('td', {}, r.shift), h('td', {}, r.machine), h('td', { class: 'nw' }, r.from_time ? `${r.from_time}–${r.to_time}` : 'whole shift'),
          h('td', {}, h('b', {}, r.from_time ? 'Line closed (part of shift)' : 'Shift shut down')), h('td', { class: 'num' }, r.from_time ? h('b', {}, r.minutes) : '—'), h('td', {}, ''), h('td', {}, r.reason), h('td', {}, ''), h('td', {}, ''),
          h('td', { class: 'num' }, undo ? h('button', { class: 'link', onclick: async () => {
            if (!confirm(`Undo the ${r.from_time ? `closure ${r.from_time}–${r.to_time} of` : 'shutdown of'} ${r.machine} ${r.shift} on ${dmy(r.stop_date)}?`)) return;
            try { await api('DELETE', '/api/downtime/shutdowns/' + r.id); toast('Shutdown removed'); load(); } catch (e) { toast(e.message, true); }
          } }, 'Undo') : ''))
        : h('tr', {}, h('td', { class: 'nw c-date' }, h('b', {}, dmy(r.stop_date))), h('td', { class: 'c-shift' }, r.shift), h('td', { class: 'nw c-line' }, r.machine),
          h('td', { class: 'nw c-time' }, `${r.start_time}–${r.end_time || '…'}`),
          h('td', { class: 'c-fault' }, r.fault_no ? `${r.fault_no} · ${r.fault_name || ''}` : h('i', { class: 'muted' }, 'not chosen'),
            r.check ? h('div', { class: 'flag' }, r.check) : null),
          h('td', { class: 'num c-min' }, r.status === 'running' ? h('span', { class: 'pill' }, 'running') : h('b', {}, r.minutes ?? 0)),
          h('td', { class: 'c-op' }, r.operator), h('td', { class: 'muted c-rem' }, r.remarks, r.source === 'timer' ? ' · timer' : ''),
          h('td', { class: 'c-rc' }, r.root_cause || ''), h('td', { class: 'c-ac' }, r.action_taken || ''),
          h('td', { class: 'num nw c-act' }, (edit || del) && r.status !== 'running' ? [edit ? h('button', { class: 'link', onclick: () => dtEdit(r, editBox, load) }, 'Edit') : null, ' ',
            del ? h('button', { class: 'link', style: 'color:var(--danger)', onclick: async () => {
              if (!confirm(`Delete this stop?\n${dmy(r.stop_date)} ${r.shift} · ${r.machine}\n${r.start_time}–${r.end_time} · ${r.fault_no} ${r.fault_name} · ${r.minutes} min`)) return;
              try { await api('DELETE', '/api/downtime/stops/' + r.id); toast('Stop deleted'); load(); } catch (e) { toast(e.message, true); }
            } }, 'Delete') : null] : '')))))));
  };
  [from, to, line, shift, prob].forEach(x => x.addEventListener('change', load));
  let qt; qs.addEventListener('input', () => { clearTimeout(qt); qt = setTimeout(load, 300); });
  const fromRep = DT.listFrom && DT.listFrom.fresh ? DT.listFrom : null; if (DT.listFrom) DT.listFrom.fresh = false;
  if (!fromRep && DT.listFrom) { // came to Entries the normal way: back to the filters used before the report jump
    DT.listQ = DT.listFrom.prev.q; DT.faultFilter = DT.listFrom.prev.faults || []; DT.listFrom = null; return viewDtList(); }
  render(fromRep ? h('div', { class: 'dtonly' }, h('span', {}, 'Entries for ', h('b', {}, fromRep.label), ' · from the report'),
      h('button', { class: 'btn small ghost', onclick: () => history.back() }, '← Back to report')) : null,
    fromRep ? null : h('h1', {}, 'Downtime – entries'), fromRep ? null : h('p', { class: 'sub' }, canDo('downtime_edit') || canDo('downtime_delete') ? 'Fix a wrong entry here. Every change is recorded in the Activity log.' : 'Ask the admin or a supervisor to fix a wrong entry.'),
    fromRep ? null : dtLamps(),
    // Coming from the report the filters are folded away, so the entries show first.
    h(fromRep ? 'details' : 'div', { class: 'card' + (fromRep ? ' dtfold' : '') }, fromRep ? h('summary', {}, `Filters · ${dmy(from.value)} – ${to.value ? dmy(to.value) : 'today'}`) : null, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Line', line),
      h('label', { class: 'f' }, 'Shift', shift), h('label', { class: 'f' }, 'Search', qs)),
      h('label', { class: 'f', style: 'margin-top:12px' }, 'Faults – pick as many as you like', fc.el), chips,
      h('div', { class: 'row', style: 'justify-content:space-between;align-items:center;margin-top:4px' },
        h('label', { class: 'dtcheck' }, prob, h('span', {}, 'Show only entries with problems')),
        h('div', { class: 'row', style: 'gap:8px' },
          canDo('downtime_edit') ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => dtFix12Bulk({ from: from.value, to: to.value, machine_id: line.value, shift: shift.value }, load) }, 'Fix 12-hour times') : null,
          canDo('downtime_delete') ? h('button', { class: 'btn ghost small', type: 'button', onclick: () => dtDupClean({ from: from.value, to: to.value, machine_id: line.value, shift: shift.value }, load) }, 'Remove double entries') : null))),
    editBox, sum, out);
  await load();
}
// Shows the 12-hour corrections for the current filter, then applies them all.
async function dtFix12Bulk(f, reload) {
  let d; try { d = await api('POST', '/api/downtime/fix-12h', f); } catch (e) { toast(e.message, true); return; }
  if (!d.changes.length) { toast('No 12-hour times to fix for these dates'); return; }
  const dlg = dtModal(h('h2', {}, `Fix ${d.changes.length} time${d.changes.length > 1 ? 's' : ''} typed in 12-hour format`),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, 'Each stop moves by exactly 12 hours, so its minutes stay the same. Every change is recorded in Activity.'),
    h('div', { class: 'tablewrap', style: 'max-height:50vh;overflow:auto' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Date', 'Shift', 'Line', 'Fault', 'Now', 'Becomes'].map(x => h('th', {}, x)))),
      h('tbody', {}, d.changes.map(c => h('tr', {}, h('td', { class: 'nw' }, dmy(c.stop_date)), h('td', {}, c.shift), h('td', { class: 'nw' }, c.machine),
        h('td', {}, c.fault), h('td', { class: 'nw' }, c.from), h('td', { class: 'nw' }, h('b', {}, c.to))))))),
    h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn', type: 'button', onclick: async (e) => {
        e.target.disabled = true;
        try { const r = await api('POST', '/api/downtime/fix-12h', { ...f, apply: true }); toast(`Fixed ${r.fixed} stop${r.fixed > 1 ? 's' : ''}`); dlg.close(); reload(); }
        catch (err) { toast(err.message, true); e.target.disabled = false; }
      } }, `Fix all ${d.changes.length}`)));
  dlg.querySelector('.card').style.maxWidth = '760px'; dlg.style.width = 'min(760px, 96vw)';
}
function dtEdit(r, box, reload) {
  const M = DT.masters;
  const date = h('input', { type: 'date', value: r.stop_date });
  const shift = h('select', {}, M.shifts.map(s => h('option', { value: s.name }, s.name))); if (!M.shifts.some(s => s.name === r.shift)) shift.append(h('option', { value: r.shift }, r.shift)); shift.value = r.shift;
  const line = h('select', {}, M.machines.map(m => h('option', { value: m.id }, m.name))); line.value = String(r.machine_id);
  const op = h('select', {}, h('option', { value: '' }, r.operator_id ? '—' : `${r.operator} (as typed)`), M.employees.map(e => h('option', { value: e.id }, e.name))); op.value = r.operator_id ? String(r.operator_id) : '';
  const fc = faultCombo(M.faults, { value: r.fault_no });
  const st = h('input', { type: 'time', value: r.start_time }), en = h('input', { type: 'time', value: r.end_time || '' });
  const rm = h('input', { value: r.remarks || '' });
  const rc = h('input', { value: r.root_cause || '', placeholder: 'Why did it stop?' }), ac = h('input', { value: r.action_taken || '', placeholder: 'What was done to fix it?' });
  const err = h('div', { class: 'err' });
  const note = h('div', {});
  const fixEdit = () => {
    const notes = dtFix12((k) => (k === 's' ? st : en).value, (k, v) => { (k === 's' ? st : en).value = v; }, M.shifts.find(s => s.name === shift.value));
    if (notes.length) dtSet(note, h('div', { class: 'infobox' }, notes.join(' · ') + ' (12-hour time – please check)'));
  };
  st.addEventListener('blur', fixEdit); en.addEventListener('blur', fixEdit);
  dtSet(box, h('div', { class: 'card', style: 'border:2px solid var(--navy)' }, h('h2', {}, `Edit stop #${r.id}`),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Shift', shift), h('label', { class: 'f' }, 'Line', line),
      h('label', { class: 'f' }, 'Operator', op), h('label', { class: 'f' }, 'Start', st), h('label', { class: 'f' }, 'End', en)),
    note, h('label', { class: 'f', style: 'margin-top:10px' }, 'Fault', fc.el), h('label', { class: 'f', style: 'margin-top:10px' }, 'Remarks', rm),
    h('div', { class: 'dtg2' }, h('label', { class: 'f' }, 'Root cause', rc), h('label', { class: 'f' }, 'Action taken', ac)), err,
    h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: async () => {
      err.textContent = '';
      const body = { stop_date: date.value, shift: shift.value, machine_id: line.value, fault_no: fc.get(), start_time: st.value, end_time: en.value, remarks: rm.value, root_cause: rc.value, action_taken: ac.value };
      if (op.value) body.operator_id = op.value;
      try { await api('PUT', '/api/downtime/stops/' + r.id, body); toast('Saved'); dtSet(box, ); reload(); } catch (e) { err.textContent = e.message; }
    } }, 'Save changes'), h('button', { class: 'btn ghost', onclick: () => dtSet(box, ) }, 'Close'))));
  box.scrollIntoView({ block: 'start', behavior: 'smooth' });
}

// ---------- Report ----------
const DT_PRESETS = [['today', 'Today'], ['yest', 'Yesterday'], ['7', 'Last 7 days'], ['month', 'This month'], ['lastm', 'Last month'], ['all', 'All']];
function dtRange(p) {
  const t = today(), n = new Date();
  if (p === 'today') return [t, t]; if (p === 'yest') return [dtAddDays(t, -1), dtAddDays(t, -1)]; if (p === '7') return [dtAddDays(t, -6), t];
  if (p === 'month') return [`${t.slice(0, 8)}01`, t];
  if (p === 'lastm') { const a = new Date(n.getFullYear(), n.getMonth() - 1, 1), b = new Date(n.getFullYear(), n.getMonth(), 0); const f = (d) => `${d.getFullYear()}-${dtPad(d.getMonth() + 1)}-${dtPad(d.getDate())}`; return [f(a), f(b)]; }
  return ['', ''];
}
// The chosen category is part of the address (#/dt-report/Mechanical), so the phone's back swipe returns to all categories.
const dtCatHref = (c) => '#/dt-report' + (c ? '/' + encodeURIComponent(c) : '');
async function viewDtReport(arg) {
  const M = await dtLoadMasters();
  const R0 = DT.rq || (DT.rq = { range: dtRange('month'), machine_id: '', shift: '', category: '', inc: dtStore.get('dt_inc') === '1' });
  let picked = ''; try { picked = arg ? decodeURIComponent(arg) : ''; } catch { picked = ''; }
  R0.category = picked;
  const from = h('input', { type: 'date', value: R0.range[0] }), to = h('input', { type: 'date', value: R0.range[1] });
  const line = h('select', {}, h('option', { value: '' }, 'All lines'), M.machines.map(m => h('option', { value: m.id }, m.name))); line.value = String(R0.machine_id);
  const shift = h('select', {}, h('option', { value: '' }, 'All shifts'), M.shifts.map(s => h('option', { value: s.name }, s.name))); shift.value = R0.shift;
  const inc = h('input', { type: 'checkbox' }); inc.checked = R0.inc;
  const cat = h('select', {}, h('option', { value: '' }, 'All categories'));
  const fillCats = (list) => { const keep = R0.category;
    dtSet(cat, h('option', { value: '' }, 'All categories'), ...list.map(c => h('option', { value: c }, c)), h('option', { value: 'Not categorised' }, 'Not categorised'),
      inc.checked ? h('option', { value: 'Whole-shift shutdown' }, 'Whole-shift shutdown') : null);
    cat.value = keep; if (cat.value !== keep) { cat.value = ''; } };
  DT.pickCat = (c) => { location.hash = dtCatHref(c); window.scrollTo(0, 0); };
  const presets = h('div', { class: 'row', style: 'gap:6px' });
  const views = h('div', { class: 'tabs' });
  const out = h('div', {});
  const xls = h('button', { class: 'btn ghost', type: 'button' }, '⬇ Excel');
  const params = () => new URLSearchParams({ from: from.value, to: to.value, machine_id: line.value, shift: shift.value, category: R0.category || '', inc: inc.checked ? '1' : '' });
  const load = async () => {
    Object.assign(R0, { range: [from.value, to.value], machine_id: line.value, shift: shift.value, inc: inc.checked });
    dtSet(presets, ...DT_PRESETS.map(([k, l]) => h('button', { class: 'chip' + (k === DT.preset ? ' on' : ''), onclick: () => { DT.preset = k; [from.value, to.value] = dtRange(k); load(); } }, l)));
    dtSet(views, ...[['dt', 'Downtime'], ['sd', 'Shift shutdowns']].map(([k, l]) => h('a', { href: 'javascript:void 0', class: DT.reportView === k ? 'on' : '', onclick: () => { DT.reportView = k; load(); } }, l)));
    incWrap.hidden = DT.reportView !== 'dt';
    const d = await api('GET', '/api/downtime/report?' + params());
    fillCats(d.categories || []);
    const only = R0.category && DT.reportView !== 'sd' ? h('div', { class: 'dtonly' }, h('span', {}, 'Showing ', h('b', {}, R0.category), ' only'),
      h('a', { class: 'btn small ghost', href: dtCatHref('') }, '← All categories')) : null;
    dtSet(out, only, ...(DT.reportView === 'sd' ? dtShutdownView(d) : dtReportView(d, inc.checked)));
  };
  const incWrap = h('label', { class: 'dtswitch' }, inc, h('span', {}, 'Include shutdowns and closed time'));
  [from, to].forEach(x => x.addEventListener('change', () => { DT.preset = ''; load(); }));
  [line, shift].forEach(x => x.addEventListener('change', load));
  cat.addEventListener('change', () => DT.pickCat(cat.value));
  inc.addEventListener('change', () => { dtStore.set('dt_inc', inc.checked ? '1' : ''); load(); });
  xls.addEventListener('click', () => dtExcel(params(), { from: from.value, to: to.value, line: line.value ? dtLine(Number(line.value)) : 'All lines', shift: shift.value || 'All shifts', category: R0.category || 'All categories' }, xls));
  render(h('h1', {}, 'Downtime – report'), h('p', { class: 'sub' }, 'Where machine time is lost, by category, fault, line, shift and day.'),
    views, h('div', { class: 'card', style: 'border-top-left-radius:0' }, h('div', { class: 'row', style: 'justify-content:space-between' }, presets, incWrap),
      h('div', { class: 'grid', style: 'margin-top:12px' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to),
        h('label', { class: 'f' }, 'Line', line), h('label', { class: 'f' }, 'Shift', shift), h('label', { class: 'f' }, 'Category', cat), h('div', { class: 'f' }, ' ', xls))), out);
  await load();
}
// From the report: open Entries filtered to these faults, with the report's dates, line and shift. Back returns to the report.
function dtOpenFaults(nos, label) {
  const R = DT.rq || {}; const [f, t] = R.range || [dtAddDays(today(), -6), ''];
  const prev = DT.listFrom ? DT.listFrom.prev : { q: DT.listQ, faults: DT.faultFilter };
  DT.listQ = { from: f, to: t, machine_id: R.machine_id || '', shift: R.shift || '', q: '', problems: false };
  DT.faultFilter = nos.filter(Boolean); DT.listFrom = { label, fresh: true, prev };
  location.hash = '#/dt-list'; window.scrollTo(0, 0);
}
const dtBarLink = (el, nos, label) => { if (!nos.filter(Boolean).length) return el; el.classList.add('click'); el.title = `See the ${label} entries`; el.onclick = () => dtOpenFaults(nos, label); return el; };
const dtBar = (name, val, max, cls, text) => h('div', { class: 'dtbar' }, h('span', { class: 'nm', title: name }, name),
  h('div', { class: 'tr' }, h('div', { class: 'fl ' + cls, style: `width:${max ? (val / max * 100).toFixed(1) : 0}%` })), h('span', { class: 'v' }, text));
function dtKpis(items) { return h('div', { class: 'dtkpis' }, items.map(([v, l, cls]) => h('div', { class: 'dtkpi ' + (cls || '') }, h('b', {}, v), h('span', {}, l)))); }
function dtReportView(d, inc) {
  const t = d.totals;
  if (!t.stops && !t.shutdown_minutes) return [h('div', { class: 'card muted' }, 'No stops recorded for these dates.')];
  const pmax = d.pareto[0] ? d.pareto[0].minutes : 1, cmax = d.byCount[0] ? d.byCount[0].times : 1;
  const dmax = Math.max(...d.daily.map(x => x.pct), 0.01);
  return [
    inc && t.shutdown_minutes ? h('div', { class: 'lock' }, `Including whole-shift shutdowns: ${dtNum(t.shutdown_minutes)} min. Turn the switch off for running-time downtime only.`) : null,
    dtKpis([[dtPct(t.pct), 'Downtime % of available time', 'bad'], [dtNum(t.minutes), `Downtime min (${dtHours(t.minutes)})`], [dtNum(t.stops), 'Stops'],
      [t.shifts, inc ? 'Shifts counted' : 'Shifts worked'], [dtNum(Math.round(t.available / 60)), 'Available hours']]),
    !inc && t.part_minutes ? h('p', { class: 'muted', style: 'font-size:12px;margin:-6px 0 12px' }, `${dtNum(t.part_minutes)} min of closed time (part of a shift) is taken off the available hours. Tick “Include shutdowns and closed time” to count it as downtime instead.`) : null,
    dtCategoryCard(d),
    h('div', { class: 'dttwo' },
      h('div', { class: 'card' }, h('h2', {}, 'Faults losing the most time'), h('p', { class: 'muted', style: 'margin-top:-8px;font-size:12px' }, `% = that fault’s share of all downtime. Red = the top faults that together make 80% of it${inc ? '; amber = shutdowns' : ''}.`),
        d.pareto.slice(0, 15).map(p => dtBarLink(dtBar(p.no ? `${p.no} · ${p.name}` : p.name, p.minutes, pmax, p.shutdown ? 'sd' : (p.cum - p.pct < 0.8 ? 'hot' : ''), `${dtNum(p.minutes)} min · ${(p.pct * 100).toFixed(1)}%`), [p.no], `${p.no} · ${p.name}`))),
      h('div', { class: 'card' }, h('h2', {}, 'Most repeated faults'), h('p', { class: 'muted', style: 'margin-top:-8px;font-size:12px' }, 'By number of stops.'),
        d.byCount.slice(0, 15).map(p => dtBarLink(dtBar(`${p.no} · ${p.name}`, p.times, cmax, '', `${p.times} times`), [p.no], `${p.no} · ${p.name}`)))),
    h('div', { class: 'dttwo' },
      h('div', { class: 'card' }, h('h2', {}, 'By line and shift'), h('p', { class: 'muted', style: 'margin-top:-8px;font-size:12px' }, `A shift counts when it has at least one stop${inc ? ' or was shut down' : ' and wasn’t shut down'}.`),
        h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Line / shift', 'Shifts', 'Available min', 'Downtime min', '%'].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))),
          h('tbody', {}, d.lineShift.map(x => h('tr', { class: x.total ? 'dttot' : '' }, h('td', {}, x.name), h('td', { class: 'num' }, x.shifts), h('td', { class: 'num' }, dtNum(x.available)),
            h('td', { class: 'num' }, dtNum(x.minutes)), h('td', { class: 'num' }, dtPct(x.pct)))))))),
      dtDailyCard(d, t)),
  ];
}
// Daily downtime %: value on every bar, date under it, average line; tap a bar for that day's details.
function dtDailyCard(d, t) {
  const days = d.daily;
  const card = h('div', { class: 'card dtdailycard' }, h('h2', {}, 'Daily downtime %'));
  if (!days.length) return card.append(h('p', { class: 'muted' }, 'No stops in these dates.')), card;
  const top = Math.max(...days.map(x => x.pct), t.pct || 0, 0.01);
  // Round axis: steps of 5, 10, 20 or 25 %.
  const step = [0.05, 0.1, 0.2, 0.25].find(x => top / x <= 4) || 0.25;
  const scale = Math.min(1, step * Math.ceil((top + 0.0001) / step + 0.15));
  const ticks = []; for (let v = 0; v <= scale + 1e-9; v += step) ticks.push(v);
  const twoMonths = days[0].date.slice(0, 7) !== days[days.length - 1].date.slice(0, 7);
  const dayLbl = (dt) => twoMonths ? `${dt.slice(8)}/${dt.slice(5, 7)}` : dt.slice(8);
  const many = days.length > 16, every = Math.ceil(days.length / 12);
  const info = h('div', { class: 'dtdayinfo' });
  let sel = days.reduce((a, b) => (b.pct > a.pct ? b : a));
  const dow = (dt) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(dt + 'T00:00:00Z').getUTCDay()];
  const showInfo = () => dtSet(info,
    h('div', {}, h('b', {}, `${dow(sel.date)} ${dmy(sel.date)}`), h('div', { class: 'muted', style: 'font-size:12px' }, `${sel.shifts} shift${sel.shifts === 1 ? '' : 's'} worked`)),
    h('div', { class: 'dtdk' }, h('b', { class: sel.pct > t.pct ? 'bad' : '' }, dtPct(sel.pct)), h('span', {}, 'downtime')),
    h('div', { class: 'dtdk' }, h('b', {}, dtNum(sel.minutes)), h('span', {}, `min of ${dtNum(sel.available)}`)),
    h('div', { class: 'dtdk' }, h('b', {}, sel.stops), h('span', {}, 'stops')),
    sel.top_fault ? h('div', { class: 'dtdk wide' }, h('b', {}, sel.top_fault), h('span', {}, `top fault · ${dtNum(sel.top_minutes)} min`)) : null,
    h('a', { class: 'btn small ghost', href: '#/dt-list', onclick: () => { DT.listQ = Object.assign(DT.listQ || { machine_id: '', shift: '', q: '', problems: false }, { from: sel.date, to: sel.date }); } }, 'See entries →'));
  const bars = h('div', { class: 'dtdbars' });
  const draw = () => dtSet(bars, ...days.map((x, i) => h('button', { type: 'button', class: 'dtdb' + (x === sel ? ' on' : '') + (x.pct > t.pct ? ' hi' : ''), title: `${dmy(x.date)} · ${dtPct(x.pct)}`,
      onclick: () => { sel = x; draw(); showInfo(); } },
    h('span', { class: 'v' + (many ? ' sm' : '') }, many && x !== sel ? '' : dtPct(x.pct).replace('.0%', '%')),
    h('span', { class: 'bar', style: `height:${Math.max(x.pct / scale * 100, 1)}%` },
      x.shutdown_minutes ? h('i', { style: `height:${x.shutdown_minutes / x.minutes * 100}%` }) : null),
    h('span', { class: 'd' }, !many || i % every === 0 || x === sel ? dayLbl(x.date) + (many ? '' : ` ${dow(x.date)}`) : ''))));
  draw(); showInfo();
  const avgY = Math.min(t.pct / scale, 1) * 100;
  card.append(h('p', { class: 'muted', style: 'margin-top:-8px;font-size:12px' }, `Tap a bar to see that day. Dashed line = average for these dates (${dtPct(t.pct)}); red bars are above it.`),
    h('div', { class: 'dtdchart' },
      h('div', { class: 'dtdaxis' }, ticks.map(v => h('span', { style: `bottom:${v / scale * 100}%` }, `${Math.round(v * 100)}%`))),
      h('div', { class: 'dtdplot' }, ticks.map(v => h('i', { class: 'grid', style: `bottom:${v / scale * 100}%` })),
        h('i', { class: 'avg', style: `bottom:${avgY}%` }), bars)),
    info);
  return card;
}
// Downtime grouped by the fault's category (set in Masters → Fault list). Tap a category to see its faults.
function dtCategoryCard(d) {
  const cats = d.byCategory || [];
  if (!cats.length) return null;
  const max = cats[0].minutes || 1;
  const none = cats.find(c => c.none), allNone = cats.every(c => c.none || c.shutdown);
  const hint = none ? h('p', { class: 'infobox' }, allNone ? 'No fault has a category yet, so everything shows as “Not categorised”. ' : `${dtNum(none.minutes)} min is from faults without a category. `,
    canDo('masters') ? h('a', { href: '#/masters/faults' }, 'Set categories in the Fault list') : 'Ask the admin to set categories in the Fault list.') : null;
  const open = DT.catOpen || (DT.catOpen = new Set());
  const body = h('div', {});
  const draw = () => dtSet(body, ...cats.map(c => {
    const isOpen = open.has(c.name);
    return h('div', { class: 'dtcat' + (isOpen ? ' open' : '') },
      h('button', { class: 'dtcathead', type: 'button', onclick: () => { isOpen ? open.delete(c.name) : open.add(c.name); draw(); } },
        h('span', { class: 'chev' }, isOpen ? '▾' : '▸'),
        dtBar(c.name, c.minutes, max, c.shutdown ? 'sd' : c.none ? 'none' : 'cat', `${dtNum(c.minutes)} min · ${dtPct(c.pct)} · ${c.times}×`)),
      isOpen ? h('div', { class: 'dtcatfaults' },
        h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Fault', 'Minutes', 'Times', '% of category', '% of total'].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))),
          h('tbody', {}, c.faults.map(f => h('tr', f.no ? { class: 'click', title: `See the ${f.name} entries`, onclick: () => dtOpenFaults([f.no], `${f.no} · ${f.name}`) } : {},
            h('td', { class: f.no ? 'lnk' : '' }, f.no ? `${f.no} · ${f.name}` : f.name), h('td', { class: 'num' }, dtNum(f.minutes)),
            h('td', { class: 'num' }, f.times), h('td', { class: 'num' }, dtPct(c.minutes ? f.minutes / c.minutes : 0)), h('td', { class: 'num' }, h('b', {}, dtPct(f.pct || 0))))))),
        h('p', { class: 'muted', style: 'font-size:12px;margin:6px 0 0' }, 'Tap a fault to see its entries.'),
        c.faults.some(f => f.no) ? h('button', { class: 'link', type: 'button', style: 'margin-top:6px;display:block', onclick: () => dtOpenFaults(c.faults.map(f => f.no), c.name) }, `See all ${c.times} ${c.name} entries →`) : null,
        h('button', { class: 'link', type: 'button', style: 'margin-top:6px;display:block', onclick: () => DT.pickCat(c.name) }, `Show the whole report for ${c.name} only →`)) : null);
  }));
  draw();
  return h('div', { class: 'card' }, h('h2', {}, 'Downtime by category'),
    h('p', { class: 'muted', style: 'margin-top:-8px;font-size:12px' }, 'Minutes lost · share of downtime · number of stops. Tap a category to see its faults.'), hint, body);
}
function dtShutdownView(d) {
  const z = d.shutdowns;
  if (!z.length) return [h('div', { class: 'card muted' }, 'No shutdowns or closed time in these dates.')];
  const byR = {}; z.forEach(x => { byR[x.reason] = (byR[x.reason] || 0) + x.minutes; });
  const reasons = Object.entries(byR).sort((a, b) => b[1] - a[1]);
  const mins = z.reduce((a, x) => a + x.minutes, 0), whole = z.filter(x => !x.part).length, part = z.length - whole;
  return [dtKpis([[whole, 'Whole shifts shut down', 'am'], [part, 'Part-shift closures', 'am'], [dtNum(Math.round(mins / 60 * 10) / 10), 'Hours closed'], [reasons.length, 'Reasons']]),
    h('div', { class: 'dttwo' }, h('div', { class: 'card' }, h('h2', {}, 'By reason'), reasons.map(([r, n]) => dtBar(r, n, reasons[0][1], 'sd', `${dtNum(n)} min`))),
      h('div', { class: 'card' }, h('h2', {}, 'Every shutdown and closure'), h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['Date', 'Line', 'Shift', 'Closed', 'Min', 'Reason'].map((x, i) => h('th', { class: i === 4 ? 'num' : '' }, x)))),
        h('tbody', {}, z.map(x => h('tr', {}, h('td', { class: 'nw' }, dmy(x.stop_date)), h('td', {}, x.machine), h('td', {}, x.shift),
          h('td', { class: 'nw' }, x.part ? `${x.from_time}–${x.to_time}` : 'Whole shift'), h('td', { class: 'num' }, x.minutes), h('td', {}, x.reason)))))))) ];
}

// ---------- Excel (SheetJS, loaded only when needed) ----------
function dtLoadXLSX() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, no) => { const s = h('script', { src: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js' });
    s.onload = ok; s.onerror = () => no(new Error('Could not load the Excel tool – check the internet')); document.head.append(s); });
}
async function dtExcel(params, info, btn) {
  btn.disabled = true; const old = btn.textContent; btn.textContent = 'Preparing…';
  try {
    await dtLoadXLSX();
    const pInc = new URLSearchParams(params); pInc.set('inc', '1'); const pExc = new URLSearchParams(params); pExc.set('inc', '');
    const [R, I, X, L] = await Promise.all([api('GET', '/api/downtime/report?' + params), api('GET', '/api/downtime/report?' + pInc), api('GET', '/api/downtime/report?' + pExc),
      api('GET', '/api/downtime/stops?' + new URLSearchParams({ from: params.get('from'), to: params.get('to'), machine_id: params.get('machine_id'), shift: params.get('shift') }))]);
    const wb = XLSX.utils.book_new();
    const add = (name, rows, w) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = w.map(x => ({ wch: x })); XLSX.utils.book_append_sheet(wb, ws, name); };
    const p1 = (v) => +(v * 100).toFixed(1);
    add('Summary', [['Downtime report', `${dmy(info.from) || 'start'} to ${dmy(info.to) || 'latest'}`], ['Line', info.line], ['Shift', info.shift], [],
      ['', 'Excluding shutdowns', 'Including shutdowns'], ['Downtime (min)', X.totals.minutes, I.totals.minutes], ['Stops', X.totals.stops, I.totals.stops],
      ['Shifts counted', X.totals.shifts, I.totals.shifts], ['Available (min)', X.totals.available, I.totals.available],
      ['Downtime %', p1(X.totals.pct), p1(I.totals.pct)], ['Shifts shut down', '', R.shutdowns.length]].concat(info.category ? [[], ['Category', info.category]] : []), [20, 22, 22]);
    const catRows = [['Category', 'Minutes Lost', 'No. of Times', '% of Downtime']].concat(R.byCategory.map(c => [c.name, c.minutes, c.times, p1(c.pct)]));
    catRows.push([], ['Category', 'Fault No', 'Fault Name', 'Minutes Lost', 'No. of Times', '% of Category', '% of Total Downtime']);
    R.byCategory.forEach(c => c.faults.forEach(f => catRows.push([c.name, f.no || '', f.name, f.minutes, f.times, p1(c.minutes ? f.minutes / c.minutes : 0), p1(f.pct || 0)])));
    add('By Category', catRows, [26, 12, 32, 12, 12, 13, 16]);
    const log = L.stops.slice().sort((a, b) => a.stop_date.localeCompare(b.stop_date) || a.machine.localeCompare(b.machine) || a.shift.localeCompare(b.shift) || a.id - b.id);
    add('Downtime Log', [['Date', 'Shift', 'Line', 'Fault No', 'Fault Name', 'Start Time', 'End Time', 'Downtime (min)', 'Operator', 'Remarks', 'Root Cause', 'Action Taken', 'Data Check']]
      .concat(log.map(r => [dmy(r.stop_date), r.shift, r.machine, r.fault_no || '', r.fault_name || '', r.start_time, r.end_time || '', r.minutes ?? '', r.operator, r.remarks,
        r.root_cause || '', r.action_taken || '', r.check || 'OK'])),
    [11, 7, 10, 8, 30, 9, 9, 10, 14, 40, 40, 40, 40]);
    add('Pareto', [['Rank', 'Fault No', 'Fault Name', 'Category', 'Minutes Lost', 'No. of Times', '% of Downtime', 'Cumulative %']]
      .concat(R.pareto.map((p, i) => [i + 1, p.no || '', p.name, p.category, p.minutes, p.times, p1(p.pct), p1(p.cum)])), [6, 8, 36, 22, 12, 12, 13, 13]);
    add('Most Repeated', [['Rank', 'Fault No', 'Fault Name', 'No. of Times', 'Minutes Lost']].concat(R.byCount.map((p, i) => [i + 1, p.no, p.name, p.times, p.minutes])), [6, 8, 32, 12, 12]);
    add('Line Summary', [['Line / Shift', 'Shifts', 'Available (min)', 'Downtime (min)', 'Downtime %', 'Stops', 'Shutdowns']]
      .concat(R.lineShift.map(x => [x.name, x.shifts, x.available, x.minutes, p1(x.pct), x.stops, x.shutdowns])), [22, 8, 14, 14, 11, 8, 10]);
    add('Daily', [['Date', 'Downtime (min)', 'Shifts', 'Downtime %']].concat(R.daily.map(x => [dmy(x.date), x.minutes, x.shifts, p1(x.pct)])), [11, 14, 8, 11]);
    add('Shift Shutdowns', [['Date', 'Line', 'Shift', 'Reason', 'Minutes']].concat(R.shutdowns.slice().reverse().map(z => [dmy(z.stop_date), z.machine, z.shift, z.reason, z.minutes])), [11, 10, 7, 30, 9]);
    XLSX.writeFile(wb, `Downtime ${info.from || info.to ? `${dmy(info.from) || 'start'} to ${dmy(info.to) || 'today'}` : 'all dates'}.xlsx`);
  } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.textContent = old;
}

// ---------- Import from the Downtime Excel (admin) ----------
// Reads the original "Downtime_Fault_Analysis" workbook, or the Excel downloaded from the old Downtime Log page.
function dtCellDate(v) {
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5).toISOString().slice(0, 10);
  const s = String(v || '').trim();
  let m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s); if (m) return `${m[3]}-${dtPad(m[2])}-${dtPad(m[1])}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}
function dtCellTime(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') { const t = Math.round((v % 1) * 1440) % 1440; return `${dtPad(Math.floor(t / 60))}:${dtPad(t % 60)}`; }
  const m = /^(\d{1,2}):(\d{2})/.exec(String(v).trim()); return m ? `${dtPad(m[1])}:${m[2]}` : '';
}
function dtParseWorkbook(wb) {
  const rowsOf = (name) => { const ws = wb.Sheets[name]; return ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }) : null; };
  const cols = (rows, want) => {
    const hi = rows.findIndex(r => r.some(c => String(c).trim().toLowerCase() === 'date'));
    if (hi < 0) return null;
    const head = rows[hi].map(c => String(c).trim().toLowerCase());
    const ix = {}; for (const [k, starts] of Object.entries(want)) ix[k] = head.findIndex(c => starts.some(s => c.startsWith(s)));
    return { hi, ix };
  };
  const out = { stops: [], shutdowns: [], faultText: '' };
  const fl = rowsOf('Fault List');
  if (fl) out.faultText = fl.filter(r => /^\d+$/.test(String(r[0]).trim()) && String(r[1]).trim()).map(r => [r[0], r[1], r[2]].map(c => String(c ?? '').trim()).join('\t')).join('\n');
  const log = rowsOf('Downtime Log');
  if (!log) throw new Error('This file has no “Downtime Log” sheet.');
  const c = cols(log, { date: ['date'], shift: ['shift'], line: ['line'], fault: ['fault no'], start: ['start'], end: ['end'], op: ['operator'], rem: ['remarks'], rc: ['root cause', 'root-cause', 'rootcause', 'cause'], ac: ['action'] });
  if (!c || c.ix.fault < 0 || c.ix.start < 0) throw new Error('Could not find the columns Date, Shift, Line, Fault No, Start Time, End Time.');
  const raw = [];
  log.slice(c.hi + 1).forEach((r, i) => {
    const date = dtCellDate(r[c.ix.date]); if (!date) return;
    raw.push({ row: c.hi + i + 2, date, shift: String(r[c.ix.shift]).trim(), line: String(r[c.ix.line]).trim(), fault_no: Number(r[c.ix.fault]) || '',
      start: dtCellTime(r[c.ix.start]), end: dtCellTime(r[c.ix.end]), operator: c.ix.op >= 0 ? String(r[c.ix.op]).trim() : '', remarks: c.ix.rem >= 0 ? String(r[c.ix.rem]).trim() : '',
      root_cause: c.ix.rc >= 0 ? String(r[c.ix.rc] ?? '').trim() : '', action_taken: c.ix.ac >= 0 ? String(r[c.ix.ac] ?? '').trim() : '' });
  });
  // In the original Excel a holiday / maintenance day is a 00:00–00:00 row (fault 41 Maintenance or 42 Machine stop)
  // with no other stop in that shift: it becomes a whole-shift shutdown.
  const groups = new Map(); raw.forEach(x => { const k = `${x.date}|${x.shift}|${x.line}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); });
  const reasonOf = { 41: 'Maintenance', 42: 'Machine stop – holiday / weekly off' };
  for (const list of groups.values()) {
    const zero = list.filter(x => x.start === '00:00' && x.end === '00:00' && [41, 42].includes(x.fault_no));
    const other = list.filter(x => !zero.includes(x) && x.start && x.end && x.start !== x.end);
    if (zero.length && !other.length) {
      out.shutdowns.push({ date: zero[0].date, shift: zero[0].shift, line: zero[0].line, reason: reasonOf[zero[0].fault_no] });
      out.stops.push(...list.filter(x => !zero.includes(x)));
    } else out.stops.push(...list);
  }
  const sd = rowsOf('Shift Shutdowns'); // sheet in the old Downtime Log page's Excel
  if (sd) {
    const s = cols(sd, { date: ['date'], line: ['line'], shift: ['shift'], reason: ['reason'] });
    if (s) sd.slice(s.hi + 1).forEach(r => { const date = dtCellDate(r[s.ix.date]); if (date) out.shutdowns.push({ date, line: String(r[s.ix.line]).trim(), shift: String(r[s.ix.shift]).trim(), reason: String(r[s.ix.reason] || '').trim() }); });
  }
  return out;
}
async function viewDtImport() {
  const file = h('input', { type: 'file', accept: '.xlsx,.xls' });
  const info = h('div', {}), result = h('div', {});
  let data = null, P = null;
  const faultList = () => (data.faultText || '').split('\n').map(l => l.split('\t')).filter(c => Number(c[0]) > 0).map(c => ({ no: Number(c[0]), name: c[1] || '' }));
  file.addEventListener('change', async () => {
    dtSet(info, h('p', { class: 'muted' }, 'Reading and checking against the app…')); dtSet(result); data = null; P = null;
    try {
      await dtLoadXLSX();
      const wb = XLSX.read(await file.files[0].arrayBuffer(), { type: 'array' });
      data = dtParseWorkbook(wb);
      if (!data.stops.length) throw new Error('No downtime rows found in this file.');
      P = await api('POST', '/api/admin/downtime/import', { stops: data.stops, shutdowns: data.shutdowns, fault_list: faultList(), preview: true });
      drawPreview();
    } catch (e) { dtSet(info, h('div', { class: 'card err' }, e.message)); }
  });
  function drawPreview() {
    const dates = data.stops.map(x => x.date).sort();
    const rm = P.extra.map(x => ({ x, b: h('input', { type: 'checkbox', checked: x.remove }) }));
    const nRm = () => rm.filter(z => z.b.checked).length;
    const go = h('button', { class: 'btn', onclick: () => run(rm.filter(z => z.b.checked).map(z => z.x.id)) });
    const label = () => { go.textContent = `Import: add ${P.add}, update ${P.update.length}${nRm() ? `, remove ${nRm()}` : ''}`; };
    rm.forEach(z => z.b.addEventListener('change', label)); label();
    const nothing = !P.add && !P.update.length && !P.extra.length;
    const stat = (n, t, cls) => h('div', { class: 'dtkpi ' + (cls || '') }, h('b', {}, dtNum(n)), h('span', {}, t));
    dtSet(info, h('div', { class: 'card' }, h('h2', {}, 'Checked against the app'),
      h('p', { class: 'muted', style: 'margin-top:-8px' }, `${data.stops.length} rows, ${dmy(dates[0])} to ${dmy(dates[dates.length - 1])}. Every row was compared with the stops already in the app for the same date, line and shift.`),
      h('div', { class: 'dtkpis' }, stat(P.add, 'new stops to add', 'good'), stat(P.same, 'already in the app – skipped'), stat(P.update.length, 'in the app with other details – updated'),
        stat(P.extra.length, 'in the app but not in this Excel', P.extra.length ? 'warn' : '')),
      P.fixed ? h('p', { class: 'infobox' }, `${P.fixed} rows had 12-hour times (e.g. Night 08:40) – they are saved in 24-hour time (20:40).`) : null,
      P.dupInFile ? h('p', { class: 'infobox' }, `${P.dupInFile} rows appear twice in the Excel itself – entered once.`) : null,
      P.update.length ? h('details', { class: 'dtfold' }, h('summary', {}, `Updated (${P.update.length})`),
        h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Date', 'Line · shift', 'Time', 'Fault', 'What changes'].map(x => h('th', {}, x)))),
          h('tbody', {}, P.update.map(u => h('tr', {}, h('td', { class: 'nw' }, dmy(u.date)), h('td', { class: 'nw' }, `${u.machine} · ${u.shift}`), h('td', { class: 'nw' }, u.time), h('td', {}, u.fault), h('td', { class: 'muted' }, u.why))))))) : null,
      P.extra.length ? h('div', { style: 'margin-top:14px' }, h('h3', {}, `In the app but not in this Excel (${P.extra.length})`),
        h('p', { class: 'muted', style: 'font-size:13px' }, 'Ticked = an old copy (same time as a stop in the Excel, or from an earlier Excel import) – it will be removed so nothing is counted twice. Unticked = typed into the app and not clashing with the Excel – kept unless you tick it.'),
        h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Remove', 'Date', 'Line · shift', 'Time', 'Min', 'Fault', 'Same time as in Excel'].map(x => h('th', {}, x)))),
          h('tbody', {}, rm.map(({ x, b }) => h('tr', {}, h('td', {}, b), h('td', { class: 'nw' }, dmy(x.date)), h('td', { class: 'nw' }, `${x.machine} · ${x.shift}`), h('td', { class: 'nw' }, x.time),
            h('td', { class: 'num' }, x.minutes ?? ''), h('td', {}, x.fault), h('td', { class: 'muted' }, x.overlaps || '—'))))))) : null,
      P.error_count ? h('div', { class: 'err', style: 'margin-top:12px' }, `${P.error_count} rows can’t be imported:`, h('ul', {}, P.errors.slice(0, 30).map(e => h('li', {}, e)))) : null,
      h('div', { class: 'row', style: 'margin-top:14px;gap:10px;align-items:center' }, nothing ? h('b', {}, 'Everything in this Excel is already in the app. Nothing to import.') : go)));
  }
  const run = async (removeIds) => {
    dtSet(result, h('p', { class: 'muted' }, 'Importing…'));
    try {
      let f = null;
      if (data.faultText) f = await api('POST', '/api/admin/faults/bulk', { text: data.faultText });
      const r = await api('POST', '/api/admin/downtime/import', { stops: data.stops, shutdowns: data.shutdowns, remove_ids: removeIds });
      dtSet(info);
      dtSet(result, h('div', { class: 'card' }, h('h2', {}, 'Import finished'),
        h('ul', {}, f && f.added ? h('li', {}, `${f.added} faults added to the fault list`) : null,
          h('li', {}, h('b', {}, r.added), ' stops added'), h('li', {}, h('b', {}, r.updated), ' stops updated'),
          h('li', {}, h('b', {}, r.same), ' already in the app (skipped)'), r.removed ? h('li', {}, h('b', {}, r.removed), ' old copies removed') : null,
          h('li', {}, h('b', {}, r.shutdowns), ' shutdowns added'),
          r.error_count ? h('li', { class: 'err' }, `${r.error_count} rows not imported:`, h('ul', {}, r.errors.slice(0, 30).map(e => h('li', {}, e)))) : null),
        h('p', { class: 'muted', style: 'font-size:12px' }, 'Everything is recorded in the Activity log.'),
        h('a', { class: 'btn', href: '#/dt-report' }, 'Open the report')));
    } catch (e) { dtSet(result, h('div', { class: 'card err' }, e.message)); }
  };
  render(h('h1', {}, 'Downtime – import from Excel'),
    h('p', { class: 'sub' }, 'Load the Downtime Excel. Every row is checked against the stops already in the app first: nothing is entered twice, corrected rows update the app, and you see everything before it is saved.'),
    lockNote('Set up the lines (machine names or codes such as “Line 1”), shifts and employees first.'),
    h('div', { class: 'card' }, h('label', { class: 'f' }, 'Excel file', file)), info, result);
}

// Entries page: find stops entered twice (same date, line, shift, times and fault) and remove the extra copies.
async function dtDupClean(q, done) {
  let r;
  try { r = await api('POST', '/api/downtime/duplicates', q); } catch (e) { return toast(e.message, true); }
  if (!r.duplicates.length) return toast('No double entries in these dates');
  const dlg = dtModal(h('h2', {}, `${r.duplicates.length} double entries`),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, `These stops are in the app twice (same date, line, shift, times and fault). The extra copies – ${dtNum(r.minutes)} min counted twice – will be removed; the first copy stays.`),
    h('div', { class: 'tablewrap', style: 'max-height:50vh;overflow:auto' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Date', 'Line · shift', 'Time', 'Min', 'Fault'].map(x => h('th', {}, x)))),
      h('tbody', {}, r.duplicates.map(x => h('tr', {}, h('td', { class: 'nw' }, dmy(x.stop_date)), h('td', { class: 'nw' }, `${x.machine} · ${x.shift}`), h('td', { class: 'nw' }, x.time),
        h('td', { class: 'num' }, x.minutes), h('td', {}, x.fault)))))),
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        try { const x = await api('POST', '/api/downtime/duplicates', { ...q, apply: true }); toast(`${x.removed} double entries removed`); dlg.close(); done(); }
        catch (e) { toast(e.message, true); }
      } }, `Remove ${r.duplicates.length} copies`)));
  dlg.classList.add('wide');
}

// ---------- Fault requests: the floor asks, the admin approves ----------
// Count of requests waiting, shown as a badge for the admin.
async function dtPendingFaults() {
  if (!canDo('fault_request') && !canDo('fault_approve')) return 0;
  try { const r = await api('GET', '/api/downtime/fault-requests'); state.faultReqs = canDo('fault_approve') ? r.pending : 0; }
  catch { return 0; }
  const b = document.getElementById('faultReqBadge');
  if (b) { b.textContent = String(state.faultReqs || ''); b.hidden = !state.faultReqs; }
  return state.faultReqs;
}
// The request form, used from the fault picker ("Ask admin to add …") and on the Fault requests page.
function dtRequestForm(prefill = '', onDone = () => {}) {
  const name = h('input', { value: prefill, placeholder: 'e.g. Ear loop cutter jam', maxlength: 80 });
  const why = h('input', { placeholder: 'Optional: what happens, which machine part', maxlength: 200 });
  const similar = h('div', { class: 'muted', style: 'font-size:13px;margin-top:6px' });
  const err = h('div', { class: 'err' });
  const showSimilar = () => {
    const words = name.value.toLowerCase().split(/\s+/).filter(w => w.length >= 3);
    const hits = words.length ? (DT.masters ? DT.masters.faults : []).filter(f => words.some(w => f.name.toLowerCase().includes(w))).slice(0, 6) : [];
    dtSet(similar, hits.length ? ['Already in the list – check these first: ', hits.map(f => `${f.no} · ${f.name}`).join(', ')] : null);
  };
  name.addEventListener('input', showSimilar); setTimeout(showSimilar);
  const send = h('button', { class: 'btn', type: 'button', onclick: async () => {
    err.textContent = '';
    try { await api('POST', '/api/downtime/fault-requests', { name: name.value, remarks: why.value }); toast('Request sent to the admin'); onDone(); }
    catch (e) { err.textContent = e.message; }
  } }, 'Send request');
  return { el: h('div', {}, h('label', { class: 'f' }, 'New fault name', name), similar, h('label', { class: 'f', style: 'margin-top:10px' }, 'Why is it needed?', why), err), send, name };
}
function dtRequestFault(prefill) {
  const f = dtRequestForm(prefill, () => d.close());
  const d = dtModal(h('h2', {}, 'Ask the admin to add a fault'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, 'The admin approves it and it gets the next fault number. Until then, pick the closest fault or save this stop later.'),
    f.el, h('div', { class: 'row', style: 'margin-top:14px;justify-content:flex-end' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Cancel'), f.send));
  f.name.focus();
}
async function viewDtFaults() {
  await dtLoadMasters();
  const d = await api('GET', '/api/downtime/fault-requests');
  state.faultReqs = canDo('fault_approve') ? d.pending : 0;
  const badge = document.getElementById('faultReqBadge'); if (badge) { badge.textContent = String(state.faultReqs || ''); badge.hidden = !state.faultReqs; }
  const pill = (r) => h('span', { class: 'pill ' + (r.status === 'approved' ? '' : r.status === 'rejected' ? 'off' : 'wait') },
    r.status === 'approved' ? `Approved · fault ${r.fault_no}` : r.status === 'rejected' ? 'Rejected' : 'Waiting for admin');
  const when = (t) => (t ? dmy(t.slice(0, 10)) : '');
  const pending = d.requests.filter(r => r.status === 'pending'), done = d.requests.filter(r => r.status !== 'pending');
  const adminCard = (r) => {
    const nm = h('input', { value: r.name, maxlength: 80 });
    const note = h('input', { placeholder: 'Reason (shown to the person who asked)', maxlength: 200 });
    const err = h('div', { class: 'err' });
    return h('div', { class: 'reqcard' },
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('b', {}, r.name), pill(r)),
      h('div', { class: 'muted', style: 'font-size:13px' }, `Asked by ${r.requested_by_name || 'someone'} on ${when(r.requested_at)}`, r.remarks ? ` · “${r.remarks}”` : ''),
      h('div', { class: 'grid', style: 'margin-top:10px' }, h('label', { class: 'f' }, 'Fault name (correct the spelling if needed)', nm), h('label', { class: 'f' }, 'If rejecting, why?', note)), err,
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', type: 'button', onclick: async () => {
          try { const x = await api('POST', `/api/admin/fault-requests/${r.id}/approve`, { name: nm.value }); toast(`Added as fault ${x.no}`); route(); } catch (e) { err.textContent = e.message; } } }, '✓ Approve'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
          try { await api('POST', `/api/admin/fault-requests/${r.id}/reject`, { note: note.value }); toast('Request rejected'); route(); } catch (e) { err.textContent = e.message; } } }, 'Reject')));
  };
  const row = (r) => h('tr', {}, h('td', {}, h('b', {}, r.status === 'approved' ? `${r.fault_no} · ${r.name}` : r.name), r.remarks ? h('div', { class: 'muted' }, r.remarks) : null),
    canDo('fault_approve') ? h('td', {}, r.requested_by_name || '') : null, h('td', { class: 'nw' }, when(r.requested_at)), h('td', {}, pill(r)),
    h('td', { class: 'muted' }, r.status === 'rejected' ? (r.decision_note || '—') : r.decided_at ? `by ${r.decided_by_name || 'admin'} on ${when(r.decided_at)}` : ''));
  const form = dtRequestForm('', () => route());
  render(h('h1', {}, canDo('fault_approve') ? 'Fault requests' : 'Request a fault'),
    h('p', { class: 'sub' }, canDo('fault_approve') ? 'People on the floor ask for faults that are missing from the list. Approve to add it with the next number, or reject with a reason.'
      : 'Missing a fault in the list? Ask the admin to add it. You can see here when it is approved.'),
    canDo('fault_approve') ? h('div', { class: 'card' }, h('h2', {}, pending.length ? `Waiting for you (${pending.length})` : 'Nothing waiting'),
      pending.length ? pending.map(adminCard) : h('p', { class: 'muted' }, 'All requests are decided.'))
      : h('div', { class: 'card dtcol' }, h('h2', {}, 'Ask for a new fault'), form.el, h('div', { class: 'row', style: 'margin-top:12px' }, form.send)),
    h('div', { class: 'card' }, h('h2', {}, canDo('fault_approve') ? 'Decided' : 'Your requests'),
      (canDo('fault_approve') ? done : d.requests).length ? h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['Fault', canDo('fault_approve') ? 'Asked by' : null, 'Asked on', 'Status', 'Note'].filter(Boolean).map(x => h('th', {}, x)))),
        h('tbody', {}, (canDo('fault_approve') ? done : d.requests).map(row)))) : h('p', { class: 'muted' }, 'No requests yet.')));
}

Object.assign(routes, { dt: viewDt, 'dt-list': viewDtList, 'dt-report': viewDtReport, 'dt-faults': viewDtFaults, 'dt-import': viewDtImport });
// Keep the admin's badge fresh.
setTimeout(() => { if (state.me && canDo('fault_approve')) dtPendingFaults(); }, 1500);
setInterval(() => { if (state.me && canDo('fault_approve')) dtPendingFaults(); }, 60000);

// PO module screens (purchase.js) load from here, so index.html needs no change. They load after the other module files.
(function loadPoModule() {
  // Checked once the page is read, so it is not loaded twice when index.html has its own purchase.js line.
  const go = () => { if (window.__poModuleLoaded || document.querySelector('script[src="/purchase.js"]')) return; const sc = document.createElement('script'); sc.src = '/purchase.js'; document.body.append(sc); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
