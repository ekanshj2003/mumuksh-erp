// ================= People module: shift roster =================
// A week at a time: each person × each day is Day / Night (with a line), Off or Leave.
// Supervisors fill it; everyone with view access sees it. The Downtime Log lists rostered people first.

const RS = { start: null, dept: 'Production', q: '', view: 'week', day: null, draft: null, orig: null, sel: new Set() };
const rsAdd = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const rsMonday = (d) => { const t = new Date(d + 'T00:00:00Z'); return rsAdd(d, -((t.getUTCDay() + 6) % 7)); };
const RS_DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const rsKey = (date, eid) => `${date}|${eid}`;
const rsVal = (c) => !c ? '' : c.status === 'work' ? `work|${c.shift}|${c.machine_id || ''}` : c.status;
const rsParse = (v) => { if (!v) return null; if (v === 'off' || v === 'leave') return { status: v }; const [, shift, m] = v.split('|'); return { status: 'work', shift, machine_id: m ? Number(m) : null }; };
const rsDirty = () => !!RS.draft && [...new Set([...RS.draft.keys(), ...RS.orig.keys()])].some(k => rsVal(RS.draft.get(k)) !== rsVal(RS.orig.get(k)));

async function viewRoster(arg) {
  if (rsDirty() && !confirm('You have unsaved roster changes. Leave without saving?')) { RS.keepDraft = true; }
  const M = await api('GET', '/api/masters');
  const t = today();
  if (arg && /^\d{4}-\d{2}-\d{2}$/.test(arg)) { RS.start = rsMonday(arg); RS.day = arg; }
  RS.start = RS.start || rsMonday(t); RS.day = RS.day || t;
  const from = RS.view === 'day' ? RS.day : RS.start, to = RS.view === 'day' ? RS.day : rsAdd(RS.start, 6);
  const data = await api('GET', `/api/roster?from=${from}&to=${to}`);
  const edit = canDo('roster');
  if (!RS.keepDraft || !RS.draft) {
    RS.orig = new Map(data.rows.map(r => [rsKey(r.roster_date, r.employee_id), { status: r.status, shift: r.shift, machine_id: r.machine_id }]));
    RS.draft = new Map([...RS.orig].map(([k, v]) => [k, { ...v }]));
  }
  RS.keepDraft = false;
  const lines = M.machines, shifts = M.shifts;
  const lineName = (id) => (lines.find(m => m.id === id) || {}).name || '';
  const label = (c) => !c ? '' : c.status === 'off' ? 'Off' : c.status === 'leave' ? 'Leave' : c.shift + (c.machine_id ? ' · ' + lineName(c.machine_id) : '');
  const shiftCls = (c) => !c ? '' : c.status !== 'work' ? c.status : 's' + Math.max(0, shifts.findIndex(s => s.name === c.shift));
  const depts = [...new Set(data.employees.map(e => e.department).filter(Boolean))].sort();
  if (RS.dept && RS.dept !== '*' && !depts.includes(RS.dept)) RS.dept = '*';

  const options = () => [h('option', { value: '' }, '—'), ...shifts.map(s => h('optgroup', { label: s.name },
    h('option', { value: `work|${s.name}|` }, `${s.name} (no line)`), lines.map(m => h('option', { value: `work|${s.name}|${m.id}` }, `${s.name} · ${m.name}`)))),
    h('option', { value: 'off' }, 'Off'), h('option', { value: 'leave' }, 'Leave')];

  // ----- toolbar -----
  const weekLbl = `${dmy(RS.start)} – ${dmy(rsAdd(RS.start, 6))}`;
  const go = (n) => { if (rsDirty() && !confirm('Unsaved changes will be lost. Continue?')) return; RS.draft = null; if (RS.view === 'day') RS.day = rsAdd(RS.day, n); else RS.start = rsAdd(RS.start, 7 * n); route(); };
  const pick = h('input', { type: 'date', value: RS.view === 'day' ? RS.day : RS.start, onchange: () => { if (!pick.value) return; RS.draft = null; RS.day = pick.value; RS.start = rsMonday(pick.value); route(); } });
  const tabs = h('div', { class: 'tabs', style: 'margin:0' }, [['week', 'Week'], ['day', 'Day view']].map(([k, l]) =>
    h('a', { href: '#/roster', class: RS.view === k ? 'on' : '', onclick: (e) => { e.preventDefault(); if (RS.view === k) return; if (rsDirty() && !confirm('Unsaved changes will be lost. Continue?')) return; RS.draft = null; RS.view = k; if (k === 'day' && (RS.day < RS.start || RS.day > rsAdd(RS.start, 6))) RS.day = RS.start; if (k === 'week') RS.start = rsMonday(RS.day); route(); } }, l)));
  const nav = h('div', { class: 'row rsnav' }, h('button', { class: 'btn ghost small', onclick: () => go(-1) }, '◀'),
    h('b', {}, RS.view === 'day' ? `${RS_DOW[(new Date(RS.day + 'T00:00:00Z').getUTCDay() + 6) % 7]} ${dmy(RS.day)}` : weekLbl), h('button', { class: 'btn ghost small', onclick: () => go(1) }, '▶'), pick,
    h('button', { class: 'btn ghost small', onclick: () => { RS.draft = null; RS.day = t; RS.start = rsMonday(t); route(); } }, RS.view === 'day' ? 'Today' : 'This week'));

  const head = [h('div', { class: 'uatop' }, h('div', {}, h('h1', {}, 'Shift roster'),
    h('p', { class: 'sub' }, edit ? 'Choose each person’s shift and line for every day, then Save. The Downtime Log lists rostered people first.' : 'Who works which shift and line.')),
    h('div', { class: 'row', style: 'gap:8px' }, tabs, h('button', { class: 'btn ghost small', onclick: () => window.print() }, 'Print'))), h('div', { class: 'card rsbar' }, nav)];

  if (RS.view === 'day') return render(...head, rosterDay(data, M, label));

  // ----- week grid -----
  const dates = [...Array(7)].map((_, i) => rsAdd(RS.start, i));
  const q = h('input', { type: 'search', placeholder: 'Search name or code', value: RS.q, oninput: () => { RS.q = q.value; drawGrid(); } });
  const fd = h('select', { onchange: () => { RS.dept = fd.value; RS.sel.clear(); drawGrid(); } }, h('option', { value: '*' }, 'All departments'), depts.map(d => h('option', { value: d }, d)));
  fd.value = RS.dept || '*';
  const people = () => {
    const term = RS.q.trim().toLowerCase();
    return data.employees.filter(e => (RS.dept === '*' || e.department === RS.dept) && (!term || `${e.name} ${e.code}`.toLowerCase().includes(term)));
  };
  const gridBox = h('div', {}), foot = h('div', {}), bar = h('div', {});
  const setCell = (date, eid, v) => { const c = rsParse(v); if (c) RS.draft.set(rsKey(date, eid), c); else RS.draft.delete(rsKey(date, eid)); };

  function drawBar() {
    const dirty = rsDirty();
    const err = h('div', { class: 'err' });
    const copyWeek = async (rotate) => {
      const prev = await api('GET', `/api/roster?from=${rsAdd(RS.start, -7)}&to=${rsAdd(RS.start, -1)}`);
      if (!prev.rows.length) { toast('Last week has no roster', true); return; }
      const order = shifts.map(s => s.name);
      const ids = new Set(people().map(e => e.id));
      let n = 0;
      for (const r of prev.rows) {
        if (!ids.has(r.employee_id)) continue;
        let shift = r.shift;
        if (rotate && r.status === 'work' && order.includes(shift)) shift = order[(order.indexOf(shift) + 1) % order.length];
        RS.draft.set(rsKey(rsAdd(r.roster_date, 7), r.employee_id), { status: r.status, shift, machine_id: r.machine_id }); n++;
      }
      toast(`${n} cells copied${rotate ? ' with shifts swapped' : ''} – check and Save`); drawGrid();
    };
    dtSet(bar, edit ? h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;align-items:center' },
      h('button', { class: 'btn ghost small', onclick: () => copyWeek(false) }, 'Copy last week'),
      h('button', { class: 'btn ghost small', onclick: () => copyWeek(true) }, shifts.length === 2 ? 'Copy last week, swap Day ↔ Night' : 'Copy last week, next shift'),
      h('button', { class: 'btn ghost small', onclick: () => { if (!confirm('Clear this week for the people shown?')) return; const ids = new Set(people().map(e => e.id)); for (const d of dates) for (const id of ids) RS.draft.delete(rsKey(d, id)); drawGrid(); } }, 'Clear week'),
      h('span', { style: 'flex:1' }),
      dirty ? h('span', { class: 'uadirty' }, '● Unsaved') : null,
      dirty ? h('button', { class: 'link', onclick: () => { RS.draft = new Map([...RS.orig].map(([k, v]) => [k, { ...v }])); drawGrid(); } }, 'Undo') : null,
      h('button', { class: 'btn', disabled: !dirty, onclick: async () => {
        const keys = [...new Set([...RS.draft.keys(), ...RS.orig.keys()])].filter(k => rsVal(RS.draft.get(k)) !== rsVal(RS.orig.get(k)));
        const items = keys.map(k => { const [date, eid] = k.split('|'); const c = RS.draft.get(k); return { date, employee_id: Number(eid), status: c ? c.status : '', shift: c && c.shift, machine_id: c && c.machine_id }; });
        try { const r = await api('POST', '/api/roster', { items }); toast(`Roster saved (${r.set + r.cleared} changes)`); RS.draft = null; RS.sel.clear(); route(); } catch (x) { err.textContent = x.message; }
      } }, 'Save'), err) : null);
  }

  function drawGrid() {
    const list = people();
    const selAll = h('input', { type: 'checkbox', title: 'Tick everyone shown', checked: list.length && list.every(e => RS.sel.has(e.id)), onchange: () => { list.forEach(e => selAll.checked ? RS.sel.add(e.id) : RS.sel.delete(e.id)); drawGrid(); } });
    const rows = list.map(e => h('tr', { class: e.active ? '' : 'dim' },
      h('td', { class: 'rsname' }, h('div', { class: 'rsn' }, edit ? h('input', { type: 'checkbox', checked: RS.sel.has(e.id), onchange: (ev) => { ev.target.checked ? RS.sel.add(e.id) : RS.sel.delete(e.id); drawBulk(); } }) : null,
        h('div', {}, h('b', {}, e.name), h('small', {}, [e.code, e.plant_role].filter(Boolean).join(' · ') + (e.active ? '' : ' · left'))))),
      ...dates.map(d => {
        const c = RS.draft.get(rsKey(d, e.id));
        const changed = rsVal(c) !== rsVal(RS.orig.get(rsKey(d, e.id)));
        const left = !e.active && e.left_on && d > e.left_on;
        if (!edit || left) return h('td', { class: 'rscell ' + shiftCls(c) }, h('span', {}, label(c) || (left ? 'left' : '—')));
        const s = h('select', { class: 'rssel ' + shiftCls(c), title: `${e.name} · ${dmy(d)}`, onchange: () => { setCell(d, e.id, s.value); drawGrid(); } }, options());
        s.value = rsVal(c);
        return h('td', { class: 'rscell' + (changed ? ' changed' : '') }, s);
      })));
    dtSet(gridBox, h('div', { class: 'rswrap' }, h('table', { class: 't rsgrid' },
      h('thead', {}, h('tr', {}, h('th', { class: 'rsname' }, h('div', { class: 'rsn' }, edit ? selAll : null, h('span', {}, `Person (${list.length})`))),
        dates.map(d => h('th', { class: d === t ? 'today' : '' }, RS_DOW[dates.indexOf(d)], h('small', {}, dmy(d).slice(0, 5)))))),
      h('tbody', {}, rows.length ? rows : [h('tr', {}, h('td', { colspan: 8, class: 'muted' }, 'No one in this list. Add people under Masters → Lines & people → Employees.'))]))));
    // Head count per day: for each shift and line, how many people.
    const all = data.employees;
    const countRows = shifts.flatMap(s => [null, ...lines.map(m => m.id)].map(mid => {
      const n = dates.map(d => all.filter(e => { const c = RS.draft.get(rsKey(d, e.id)); return c && c.status === 'work' && c.shift === s.name && (c.machine_id || null) === mid; }).length);
      return n.some(Boolean) ? h('tr', {}, h('td', {}, `${s.name} · ${mid ? lineName(mid) : 'no line'}`), n.map(x => h('td', { class: 'num' }, x || ''))) : null;
    })).filter(Boolean);
    const offs = ['off', 'leave'].map(st => { const n = dates.map(d => all.filter(e => (RS.draft.get(rsKey(d, e.id)) || {}).status === st).length);
      return n.some(Boolean) ? h('tr', { class: 'muted' }, h('td', {}, st === 'off' ? 'Off' : 'Leave'), n.map(x => h('td', { class: 'num' }, x || ''))) : null; }).filter(Boolean);
    dtSet(foot, countRows.length || offs.length ? h('div', { class: 'card' }, h('h2', {}, 'Head count'), h('p', { class: 'muted', style: 'margin-top:-8px;font-size:12px' }, 'All departments, including unsaved changes.'),
      h('div', { class: 'tablewrap' }, h('table', { class: 't rscount' }, h('thead', {}, h('tr', {}, h('th', {}, 'Shift · line'), dates.map((d, i) => h('th', { class: 'num' }, RS_DOW[i])))),
        h('tbody', {}, countRows, offs)))) : null);
    drawBar(); drawBulk();
  }

  // Bulk: give the ticked people the same shift on the chosen days.
  const bulkBox = h('div', {});
  function drawBulk() {
    if (!edit) return dtSet(bulkBox);
    const n = [...RS.sel].filter(id => people().some(e => e.id === id)).length;
    if (!n) return dtSet(bulkBox, h('p', { class: 'muted', style: 'font-size:12px;margin:6px 0 0' }, 'Tip: tick several people to set the same shift for many days at once.'));
    const sv = h('select', {}, options()); sv.value = `work|${shifts[0].name}|`;
    const dayBoxes = dates.map((d, i) => ({ d, b: h('input', { type: 'checkbox', checked: i < 6 }) }));
    dtSet(bulkBox, h('div', { class: 'rsbulk' }, h('b', {}, `${n} ticked:`), sv, h('span', { class: 'muted' }, 'on'),
      dayBoxes.map(({ d, b }, i) => h('label', { class: 'chk' }, b, RS_DOW[i])),
      h('button', { class: 'btn small', onclick: () => { const ids = [...RS.sel].filter(id => people().some(e => e.id === id));
        for (const { d, b } of dayBoxes) if (b.checked) for (const id of ids) setCell(d, id, sv.value); drawGrid(); } }, 'Apply'),
      h('button', { class: 'link', onclick: () => { RS.sel.clear(); drawGrid(); } }, 'Untick all')));
  }

  render(...head, h('div', { class: 'card' }, h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;margin-bottom:10px' },
      h('div', { style: 'flex:2;min-width:180px' }, q), h('div', { style: 'flex:1;min-width:160px' }, fd)), bar, bulkBox, gridBox), foot);
  drawGrid();
}
window.addEventListener('beforeunload', (e) => { if (location.hash.startsWith('#/roster') && rsDirty()) { e.preventDefault(); e.returnValue = ''; } });

// Day view: one date, each shift → each line → who is on it. Handy on a phone and for the notice board.
function rosterDay(data, M, label) {
  const d = RS.day, emps = data.employees;
  const on = (e) => RS.draft.get(rsKey(d, e.id));
  const cards = M.shifts.map(s => {
    const groups = [...M.machines.map(m => [m.name, m.id]), ['No line given', null]].map(([nm, mid]) => {
      const ppl = emps.filter(e => { const c = on(e); return c && c.status === 'work' && c.shift === s.name && (c.machine_id || null) === mid; });
      return ppl.length ? h('div', { class: 'rsgroup' }, h('div', { class: 'rsgh' }, nm, h('span', { class: 'uacnt on' }, ppl.length)),
        ppl.map(e => h('div', { class: 'rsp' }, h('b', {}, e.name), h('small', {}, [e.code, e.plant_role].filter(Boolean).join(' · '))))) : null;
    }).filter(Boolean);
    const total = emps.filter(e => { const c = on(e); return c && c.status === 'work' && c.shift === s.name; }).length;
    return h('div', { class: 'card' }, h('h2', {}, `${s.name} shift`, h('span', { class: 'muted', style: 'font-weight:400;font-size:13px' }, ` · ${s.start_time} · ${total} people`)),
      groups.length ? h('div', { class: 'rsgroups' }, groups) : h('p', { class: 'muted' }, 'No one rostered.'));
  });
  const offs = ['off', 'leave'].map(st => [st, emps.filter(e => (on(e) || {}).status === st)]).filter(([, l]) => l.length);
  const none = emps.filter(e => e.active && !on(e) && /production/i.test(e.department || ''));
  return h('div', {}, cards, offs.length || none.length ? h('div', { class: 'card' },
    offs.map(([st, l]) => h('p', {}, h('b', {}, st === 'off' ? 'Off: ' : 'Leave: '), l.map(e => e.name).join(', '))),
    none.length ? h('p', { class: 'muted' }, h('b', {}, 'Production, not on the roster: '), none.map(e => e.name).join(', ')) : null) : null,
    canDo('roster') ? h('p', { class: 'muted', style: 'font-size:12px' }, 'To change the roster, switch to Week.') : null);
}

Object.assign(routes, { roster: viewRoster });
