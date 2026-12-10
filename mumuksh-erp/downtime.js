// Module 2: Downtime Log — machine stops per line (machine) and shift, live timer, whole-shift shutdowns,
// Pareto and downtime % reports, and import from the Downtime Excel.
// Uses the shared masters: machines (lines), shifts, employees, faults.

const TZ = 'Asia/Kolkata';
const MAX_ROWS = 600; // stops per save / import chunk

function register(app, { db, auth, need, wrap, bad, log, str, isDate, now, employeeCode }) {
  const hm = (v) => { const s = str(v, 5); return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null; };
  const hm2m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const minsBetween = (a, b) => ((hm2m(b) - hm2m(a)) % 1440 + 1440) % 1440; // crosses midnight
  // Minutes after the shift started (a Night stop at 02:00 is 390 minutes into a 19:30 shift).
  const offsetIn = (t, sh) => ((hm2m(t) - hm2m(sh.start_time)) % 1440 + 1440) % 1440;
  const shiftMap = async (q = db) => Object.fromEntries((await q.all('SELECT * FROM shifts')).map(s => [s.name, s]));
  const nowIST = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };

  // The shift running right now, and the date it belongs to (a Night shift after midnight keeps the evening's date).
  async function currentShift() {
    const { date, time } = nowIST();
    const m = hm2m(time);
    for (const s of await db.all('SELECT * FROM shifts WHERE active = 1 ORDER BY sort, id')) {
      const st = hm2m(s.start_time);
      if ((m - st + 1440) % 1440 < s.length_min) return { shift: s.name, date: m >= st ? date : addDays(date, -1), time };
    }
    return null;
  }

  // Same checks as the Excel's "Data Check" column, plus overlap with another stop on the same line and shift.
  function checkOf(r, sh, siblings) {
    if (r.status === 'running') return 'Running now';
    if (!r.end_time) return 'End time missing';
    if (!r.minutes) return '0 minutes – not counted';
    if (!r.fault_no) return 'Fault not chosen';
    if (r.minutes > 360) return 'Very long stop (over 6 hours) – please confirm';
    if (sh) {
      const off = offsetIn(r.start_time, sh);
      if (off > sh.length_min && off < 1410) return `Start ${r.start_time} is outside the ${sh.name} shift – use 24-hour time (8:40 PM = 20:40)`;
      const a = off, b = off + r.minutes;
      const o = (siblings || []).find(x => x.id !== r.id && x.status === 'done' && x.minutes > 0 &&
        offsetIn(x.start_time, sh) < b && a < offsetIn(x.start_time, sh) + x.minutes);
      if (o) return `Same time as ${o.start_time}–${o.end_time} (${o.fault_name || 'fault ' + o.fault_no}) – possible double entry`;
    }
    return '';
  }

  const SELECT = `SELECT d.*, m.name AS machine, m.code AS machine_code, f.name AS fault_name, f.category AS fault_category
    FROM downtime_stops d JOIN machines m ON m.id = d.machine_id LEFT JOIN faults f ON f.no = d.fault_no`;

  async function fetchStops({ from, to, machine_id, shift }) {
    const where = ['d.deleted_at IS NULL'], p = [];
    if (from) { where.push('d.stop_date >= ?'); p.push(from); }
    if (to) { where.push('d.stop_date <= ?'); p.push(to); }
    if (machine_id) { where.push('d.machine_id = ?'); p.push(Number(machine_id)); }
    if (shift) { where.push('d.shift = ?'); p.push(shift); }
    return db.all(`${SELECT} WHERE ${where.join(' AND ')}`, p);
  }
  async function fetchShutdowns({ from, to, machine_id, shift }) {
    const where = ['1=1'], p = [];
    if (from) { where.push('z.stop_date >= ?'); p.push(from); }
    if (to) { where.push('z.stop_date <= ?'); p.push(to); }
    if (machine_id) { where.push('z.machine_id = ?'); p.push(Number(machine_id)); }
    if (shift) { where.push('z.shift = ?'); p.push(shift); }
    return db.all(`SELECT z.*, m.name AS machine FROM shift_shutdowns z JOIN machines m ON m.id = z.machine_id
      WHERE ${where.join(' AND ')} ORDER BY z.stop_date DESC`, p);
  }
  const keyOf = (r) => `${r.stop_date}|${r.shift}|${r.machine_id}`;
  function withChecks(rows, shifts) {
    const groups = new Map();
    for (const r of rows) { const k = keyOf(r); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    for (const r of rows) r.check = checkOf(r, shifts[r.shift], groups.get(keyOf(r)));
    return rows;
  }
  const filters = (q) => ({ from: isDate(q.from || '') ? q.from : '', to: isDate(q.to || '') ? q.to : '',
    machine_id: q.machine_id ? Number(q.machine_id) : '', shift: str(q.shift, 20) });

  // Lookups shared by saves.
  async function validMachine(id, keep) {
    const m = await db.get('SELECT * FROM machines WHERE id = ?', [Number(id)]);
    if (!m || (!m.active && m.id !== keep)) throw bad('Choose the line from the list');
    return m;
  }
  async function validShift(name, keep) {
    const s = await db.get('SELECT * FROM shifts WHERE name = ?', [str(name, 20)]);
    if (!s || (!s.active && s.name !== keep)) throw bad('Choose the shift from the list');
    return s;
  }
  async function validFault(no, keep, required = true) {
    if (no === '' || no === null || no === undefined) { if (required) throw bad('Choose the fault'); return null; }
    const f = await db.get('SELECT * FROM faults WHERE no = ?', [Number(no)]);
    if (!f || (!f.active && f.no !== keep)) throw bad('Choose the fault from the list');
    return f;
  }
  async function validOperator(b, keep = {}) {
    if (!('operator_id' in b) || b.operator_id === '' || b.operator_id === null) {
      if (keep.operator) return { operator_id: keep.operator_id ?? null, operator: keep.operator };
      throw bad('Choose the operator');
    }
    const e = await db.get('SELECT * FROM employees WHERE id = ?', [Number(b.operator_id)]);
    if (!e || (!e.active && e.id !== keep.operator_id)) throw bad('Choose the operator from the list');
    return { operator_id: e.id, operator: e.name };
  }

  // ---------- Read ----------
  const needAny = (...perms) => (req, res, next) =>
    (req.user.is_super || perms.some(p => (req.user.perms || []).includes(p))) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." });
  app.get('/api/downtime/stops', auth, need('downtime_view'), wrap(async (req, res) => {
    const f = filters(req.query);
    const shifts = await shiftMap();
    let rows = withChecks(await fetchStops(f), shifts);
    const faults = String(req.query.faults || '').split(',').map(Number).filter(Boolean);
    if (faults.length) rows = rows.filter(r => faults.includes(r.fault_no));
    const q = str(req.query.q, 60).toLowerCase();
    if (q) rows = rows.filter(r => `${r.remarks} ${r.operator}`.toLowerCase().includes(q));
    if (req.query.problems === '1') rows = rows.filter(r => r.check && r.status !== 'running');
    rows.sort((a, b) => b.stop_date.localeCompare(a.stop_date) || ((shifts[b.shift] || {}).sort || 0) - ((shifts[a.shift] || {}).sort || 0)
      || (shifts[b.shift] ? offsetIn(b.start_time, shifts[b.shift]) : 0) - (shifts[a.shift] ? offsetIn(a.start_time, shifts[a.shift]) : 0) || b.id - a.id);
    const shutdowns = (faults.length || q || req.query.problems === '1') ? [] : await fetchShutdowns(f);
    res.json({ stops: rows.slice(0, 2000), total: rows.length, shutdowns });
  }));

  app.get('/api/downtime/running', auth, needAny('downtime_view', 'downtime'), wrap(async (req, res) => {
    res.json(await db.all(`${SELECT} WHERE d.status = 'running' AND d.deleted_at IS NULL ORDER BY d.started_at`));
  }));

  // ---------- Save many stops for one date + shift + line ----------
  // Warnings (overlap, 12-hour times, very long) come back with status 409; the page shows them and sends force: true.
  app.post('/api/downtime/stops', auth, need('downtime'), wrap(async (req, res) => {
    const b = req.body;
    if (!isDate(b.stop_date || '')) throw bad('Choose the date');
    const sh = await validShift(b.shift), m = await validMachine(b.machine_id), op = await validOperator(b);
    if (await db.get('SELECT 1 AS x FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ?', [b.stop_date, sh.name, m.id])) {
      throw bad(`${m.name} ${sh.name} shift on this date is marked as shut down. A supervisor can undo that first.`);
    }
    const list = Array.isArray(b.stops) ? b.stops : [];
    if (!list.length) throw bad('Add at least one stop');
    if (list.length > MAX_ROWS) throw bad('Too many stops in one save');
    const rows = [];
    for (const [i, x] of list.entries()) {
      const start = hm(x.start_time), end = hm(x.end_time);
      if (!start || !end) throw bad(`Stop ${i + 1}: start and end time (HH:MM, 24-hour)`);
      const f = await validFault(x.fault_no);
      rows.push({ id: -(i + 1), stop_date: b.stop_date, shift: sh.name, machine_id: m.id, fault_no: f.no, fault_name: f.name,
        start_time: start, end_time: end, minutes: minsBetween(start, end), status: 'done', remarks: str(x.remarks, 300) });
    }
    const existing = (await fetchStops({ from: b.stop_date, to: b.stop_date, machine_id: m.id, shift: sh.name })).filter(r => r.status === 'done');
    const warnings = rows.map((r, i) => { const c = checkOf(r, sh, existing.concat(rows)); return c ? `Stop ${i + 1}: ${c}` : ''; }).filter(Boolean);
    if (warnings.length && !b.force) return res.status(409).json({ error: 'Please check these stops', warnings });
    const at = now();
    await db.tx(async (t) => {
      for (const r of rows) {
        await t.run(`INSERT INTO downtime_stops (stop_date, shift, machine_id, fault_no, start_time, end_time, minutes, status,
          operator_id, operator, remarks, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [r.stop_date, r.shift, r.machine_id, r.fault_no, r.start_time, r.end_time, r.minutes, 'done', op.operator_id, op.operator,
          r.remarks, 'typed', req.user.id, at]);
      }
      await log(t, req.user, 'downtime_added', `${m.name} ${b.stop_date} ${sh.name}: ${rows.length} stop(s), ${rows.reduce((a, r) => a + r.minutes, 0)} min`
        + (warnings.length ? ` · saved with ${warnings.length} warning(s)` : ''));
    });
    res.json({ added: rows.length });
  }));

  // ---------- Live timer ----------
  app.post('/api/downtime/timer', auth, need('downtime'), wrap(async (req, res) => {
    const m = await validMachine(req.body.machine_id), op = await validOperator(req.body);
    const f = await validFault(req.body.fault_no, null, false);
    const cur = await currentShift();
    if (!cur) throw bad('No shift is running at this time. Check the shift times under Masters.');
    if (await db.get("SELECT 1 AS x FROM downtime_stops WHERE machine_id = ? AND status = 'running' AND deleted_at IS NULL", [m.id])) {
      throw bad(`${m.name} is already stopped. Tap “Running again” when it restarts.`);
    }
    const r = await db.run(`INSERT INTO downtime_stops (stop_date, shift, machine_id, fault_no, start_time, status, started_at,
      operator_id, operator, remarks, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [cur.date, cur.shift, m.id, f ? f.no : null, cur.time, 'running', new Date().toISOString(), op.operator_id, op.operator,
      str(req.body.remarks, 300), 'timer', req.user.id, now()]);
    await log(db, req.user, 'downtime_timer_started', `${m.name} stopped at ${cur.time} (${cur.date} ${cur.shift})`);
    res.json({ id: r.id });
  }));
  app.post('/api/downtime/timer/:id/stop', auth, need('downtime'), wrap(async (req, res) => {
    const r = await db.get("SELECT * FROM downtime_stops WHERE id = ? AND status = 'running' AND deleted_at IS NULL", [Number(req.params.id)]);
    if (!r) throw bad('This timer was already stopped. Reload the page.', 409);
    const f = await validFault(req.body.fault_no ?? r.fault_no);
    const end = nowIST().time;
    const minutes = Math.max(0, Math.round((Date.now() - Date.parse(r.started_at)) / 60000));
    await db.run(`UPDATE downtime_stops SET status = 'done', end_time = ?, minutes = ?, fault_no = ?, remarks = ?, edited_by = ?, edited_at = ?
      WHERE id = ?`, [end, minutes, f.no, 'remarks' in req.body ? str(req.body.remarks, 300) : r.remarks, req.user.id, now(), r.id]);
    await log(db, req.user, 'downtime_timer_stopped', `#${r.id}: ${r.start_time}–${end}, ${minutes} min, fault ${f.no}`);
    res.json({ ok: true, minutes });
  }));

  // ---------- Fix 12-hour times in bulk (supervisors) ----------
  // A stop whose start is outside its shift but fits the shift 12 hours later (Night 08:40 → 20:40) is moved by
  // exactly 12 hours, start and end together, so its minutes stay the same. First call: preview; apply: true saves.
  app.post('/api/downtime/fix-12h', auth, need('downtime_edit'), wrap(async (req, res) => {
    const f = filters(req.body || {});
    const shifts = await shiftMap();
    const plus12 = (t) => { const m = (hm2m(t) + 720) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
    const outside = (t, sh) => { const o = offsetIn(t, sh); return o > sh.length_min && o < 1410; };
    const changes = [];
    for (const r of await fetchStops(f)) {
      const sh = shifts[r.shift];
      if (!sh || r.status !== 'done' || !r.end_time || !outside(r.start_time, sh) || outside(plus12(r.start_time), sh)) continue;
      changes.push({ id: r.id, stop_date: r.stop_date, shift: r.shift, machine: r.machine, fault: r.fault_no ? `${r.fault_no} · ${r.fault_name || ''}` : '',
        from: `${r.start_time}–${r.end_time}`, to: `${plus12(r.start_time)}–${plus12(r.end_time)}`, start: plus12(r.start_time), end: plus12(r.end_time), minutes: r.minutes });
    }
    changes.sort((a, b) => a.stop_date.localeCompare(b.stop_date) || a.id - b.id);
    if (!req.body.apply) return res.json({ changes });
    await db.tx(async (t) => {
      for (const c of changes) await t.run('UPDATE downtime_stops SET start_time = ?, end_time = ?, edited_by = ?, edited_at = ? WHERE id = ?', [c.start, c.end, req.user.id, now(), c.id]);
      if (changes.length) await log(t, req.user, 'downtime_12h_fixed', `${changes.length} stop(s): ` + changes.slice(0, 40).map(c => `#${c.id} ${c.from} → ${c.to}`).join(', ') + (changes.length > 40 ? ' …' : ''));
    });
    res.json({ fixed: changes.length });
  }));

  // ---------- Edit / delete (supervisors) ----------
  app.put('/api/downtime/stops/:id', auth, need('downtime_edit'), wrap(async (req, res) => {
    const r = await db.get('SELECT * FROM downtime_stops WHERE id = ? AND deleted_at IS NULL', [Number(req.params.id)]);
    if (!r) return res.status(404).json({ error: 'Not found' });
    const b = req.body;
    const date = 'stop_date' in b ? str(b.stop_date, 10) : r.stop_date;
    if (!isDate(date)) throw bad('Date is not valid');
    const sh = await validShift('shift' in b ? b.shift : r.shift, r.shift);
    const m = await validMachine('machine_id' in b ? b.machine_id : r.machine_id, r.machine_id);
    const f = await validFault('fault_no' in b ? b.fault_no : r.fault_no, r.fault_no);
    const op = 'operator_id' in b ? await validOperator(b, r) : { operator_id: r.operator_id, operator: r.operator };
    const start = 'start_time' in b ? hm(b.start_time) : r.start_time;
    const end = 'end_time' in b ? hm(b.end_time) : r.end_time;
    if (!start || !end) throw bad('Start and end time (HH:MM, 24-hour)');
    const remarks = 'remarks' in b ? str(b.remarks, 300) : r.remarks;
    const minutes = minsBetween(start, end);
    const changes = [['date', r.stop_date, date], ['shift', r.shift, sh.name], ['line', r.machine_id, m.id], ['fault', r.fault_no, f.no],
      ['operator', r.operator, op.operator], ['start', r.start_time, start], ['end', r.end_time, end], ['remarks', r.remarks, remarks]]
      .filter(([, a, c]) => String(a ?? '') !== String(c ?? '')).map(([k, a, c]) => `${k} ${a ?? ''} → ${c ?? ''}`);
    await db.run(`UPDATE downtime_stops SET stop_date=?, shift=?, machine_id=?, fault_no=?, operator_id=?, operator=?, start_time=?, end_time=?,
      minutes=?, status='done', remarks=?, edited_by=?, edited_at=? WHERE id=?`,
    [date, sh.name, m.id, f.no, op.operator_id, op.operator, start, end, minutes, remarks, req.user.id, now(), r.id]);
    if (changes.length) await log(db, req.user, 'downtime_changed', `#${r.id}: ${changes.join(', ')}`);
    res.json({ ok: true });
  }));
  app.delete('/api/downtime/stops/:id', auth, need('downtime_delete'), wrap(async (req, res) => {
    const r = await db.get('SELECT * FROM downtime_stops WHERE id = ? AND deleted_at IS NULL', [Number(req.params.id)]);
    if (!r) return res.status(404).json({ error: 'Not found' });
    await db.run('UPDATE downtime_stops SET deleted_at = ?, deleted_by = ? WHERE id = ?', [now(), req.user.id, r.id]);
    await log(db, req.user, 'downtime_deleted', `#${r.id}: ${r.stop_date} ${r.shift} ${r.start_time}–${r.end_time || ''}, ${r.minutes ?? 0} min, fault ${r.fault_no ?? ''}`);
    res.json({ ok: true });
  }));

  // ---------- Quick-add an operator name from the entry screen (supervisors) ----------
  app.post('/api/downtime/employees', auth, need('names'), wrap(async (req, res) => {
    const name = str(req.body.name, 80).replace(/\s+/g, ' ');
    if (!name) throw bad('Name is required');
    const e = await db.get('SELECT * FROM employees WHERE lower(name) = lower(?)', [name]);
    if (e) { if (!e.active) throw bad(`${e.name} is marked as left. The admin can bring them back under Lines & people.`); return res.json({ id: e.id }); }
    // Quick-added operators go to Production (if that department exists) and get the next Production code.
    const d = await db.get("SELECT id FROM departments WHERE lower(name) = 'production'");
    const code = await employeeCode(d ? d.id : null);
    const r = await db.run("INSERT INTO employees (code, name, plant_role, department_id, created_at) VALUES (?, ?, 'Operator', ?, ?) RETURNING id", [code, name, d ? d.id : null, now()]);
    await log(db, req.user, 'employee_added', `${name} (Operator)`);
    res.json({ id: r.id });
  }));

  // ---------- Fault requests: anyone entering downtime asks, the admin approves ----------
  const isAdminUser = (u) => !!(u.is_super || (u.perms || []).includes('fault_approve'));
  const REQ_SELECT = `SELECT r.*, u.name AS requested_by_name, d.name AS decided_by_name
    FROM fault_requests r LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by`;
  app.get('/api/downtime/fault-requests', auth, needAny('fault_request', 'fault_approve'), wrap(async (req, res) => {
    // The admin sees everyone's requests; others see their own.
    const rows = isAdminUser(req.user)
      ? await db.all(`${REQ_SELECT} ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.id DESC LIMIT 200`)
      : await db.all(`${REQ_SELECT} WHERE r.requested_by = ? ORDER BY r.id DESC LIMIT 100`, [req.user.id]);
    const pending = Number((await db.get("SELECT COUNT(*) AS n FROM fault_requests WHERE status = 'pending'")).n);
    res.json({ requests: rows, pending });
  }));
  app.post('/api/downtime/fault-requests', auth, need('fault_request'), wrap(async (req, res) => {
    const name = str(req.body.name, 80).replace(/\s+/g, ' ');
    if (name.length < 3) throw bad('Type the fault name (at least 3 letters)');
    const f = await db.get('SELECT * FROM faults WHERE lower(name) = lower(?)', [name]);
    if (f) throw bad(f.active ? `It is already in the list: ${f.no} · ${f.name}` : `${f.no} · ${f.name} exists but is switched off. Ask the admin to switch it on.`);
    if (await db.get("SELECT 1 AS x FROM fault_requests WHERE lower(name) = lower(?) AND status = 'pending'", [name])) throw bad('This fault has already been requested and is waiting for the admin');
    const r = await db.run('INSERT INTO fault_requests (name, remarks, requested_by, requested_at) VALUES (?,?,?,?) RETURNING id',
      [name, str(req.body.remarks, 200), req.user.id, now()]);
    await log(db, req.user, 'fault_requested', name);
    res.json({ id: r.id });
  }));
  app.post('/api/admin/fault-requests/:id/approve', auth, need('fault_approve'), wrap(async (req, res) => {
    const r = await db.get("SELECT * FROM fault_requests WHERE id = ? AND status = 'pending'", [Number(req.params.id)]);
    if (!r) throw bad('This request was already decided. Reload the page.', 409);
    const name = 'name' in req.body ? str(req.body.name, 80).replace(/\s+/g, ' ') : r.name; // the admin may correct the spelling
    if (!name) throw bad('Fault name is required');
    const f = await db.get('SELECT * FROM faults WHERE lower(name) = lower(?)', [name]);
    if (f) throw bad(`${f.no} · ${f.name} is already in the list. Reject this request with a note instead.`);
    let no;
    await db.tx(async (t) => {
      no = (Number((await t.get('SELECT MAX(no) AS m FROM faults')).m) || 0) + 1;
      await t.run('INSERT INTO faults (no, name, remarks) VALUES (?,?,?)', [no, name, r.remarks]);
      await t.run("UPDATE fault_requests SET status = 'approved', fault_no = ?, name = ?, decided_by = ?, decided_at = ? WHERE id = ?", [no, name, req.user.id, now(), r.id]);
      await log(t, req.user, 'fault_request_approved', `${no} · ${name}${name !== r.name ? ` (asked as "${r.name}")` : ''}`);
    });
    res.json({ no });
  }));
  app.post('/api/admin/fault-requests/:id/reject', auth, need('fault_approve'), wrap(async (req, res) => {
    const r = await db.get("SELECT * FROM fault_requests WHERE id = ? AND status = 'pending'", [Number(req.params.id)]);
    if (!r) throw bad('This request was already decided. Reload the page.', 409);
    const note = str(req.body.note, 200);
    await db.run("UPDATE fault_requests SET status = 'rejected', decision_note = ?, decided_by = ?, decided_at = ? WHERE id = ?", [note, req.user.id, now(), r.id]);
    await log(db, req.user, 'fault_request_rejected', `${r.name}${note ? ': ' + note : ''}`);
    res.json({ ok: true });
  }));

  // ---------- Whole-shift shutdowns (supervisors) ----------
  app.post('/api/downtime/shutdowns', auth, need('shutdown'), wrap(async (req, res) => {
    const b = req.body;
    if (!isDate(b.stop_date || '')) throw bad('Choose the date');
    const sh = await validShift(b.shift), m = await validMachine(b.machine_id);
    const reason = str(b.reason, 120) || 'Shift shut down';
    if (await db.get('SELECT 1 AS x FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ?', [b.stop_date, sh.name, m.id])) {
      throw bad('This shift is already marked as shut down');
    }
    const n = Number((await db.get("SELECT COUNT(*) AS n FROM downtime_stops WHERE stop_date = ? AND shift = ? AND machine_id = ? AND deleted_at IS NULL AND minutes > 0",
      [b.stop_date, sh.name, m.id])).n);
    if (n && !b.force) return res.status(409).json({ error: `${n} stop(s) are already entered for this shift. They will not count while it is marked shut down.`, warnings: [] });
    await db.run('INSERT INTO shift_shutdowns (stop_date, shift, machine_id, reason, created_by, created_at) VALUES (?,?,?,?,?,?)',
      [b.stop_date, sh.name, m.id, reason, req.user.id, now()]);
    await log(db, req.user, 'shift_shutdown', `${m.name} ${b.stop_date} ${sh.name}: ${reason}`);
    res.json({ ok: true });
  }));
  app.delete('/api/downtime/shutdowns/:id', auth, need('shutdown_undo'), wrap(async (req, res) => {
    const z = await db.get('SELECT z.*, m.name AS machine FROM shift_shutdowns z JOIN machines m ON m.id = z.machine_id WHERE z.id = ?', [Number(req.params.id)]);
    if (!z) return res.status(404).json({ error: 'Not found' });
    await db.run('DELETE FROM shift_shutdowns WHERE id = ?', [z.id]);
    await log(db, req.user, 'shift_shutdown_undone', `${z.machine} ${z.stop_date} ${z.shift}: ${z.reason}`);
    res.json({ ok: true });
  }));

  // ---------- Report ----------
  // A shift counts as worked when it has at least one finished stop over 0 minutes and is not shut down.
  // Downtime % = downtime minutes ÷ (shifts worked × that shift's length). With shutdowns included,
  // each shut shift adds its full length to both.
  app.get('/api/downtime/report', auth, need('downtime_reports'), wrap(async (req, res) => {
    const f = filters(req.query);
    const inc = req.query.inc === '1';
    const shifts = await shiftMap();
    const len = (name) => (shifts[name] ? shifts[name].length_min : 720);
    const machines = await db.all('SELECT id, name, code, active FROM machines ORDER BY name');
    const allOffs = await fetchShutdowns({ from: f.from, to: f.to });
    const offKeys = new Set(allOffs.map(keyOf));
    const stops = (await fetchStops({ from: f.from, to: f.to })).filter(r => r.status === 'done' && r.minutes > 0 && !offKeys.has(keyOf(r)));
    const sd = inc ? allOffs.map(z => ({ ...z, minutes: len(z.shift), sd: true })) : [];
    // Categories come from the fault list. Shutdowns form their own group; faults without one are "Not categorised".
    const SD_CAT = 'Whole-shift shutdown', NO_CAT = 'Not categorised';
    const catOf = (r) => r.sd ? SD_CAT : ((r.fault_category || '').trim() || NO_CAT);
    const cat = str(req.query.category, 60);
    const rows = stops.concat(sd).filter(r => !cat || catOf(r) === cat);
    const sel = rows.filter(r => (!f.machine_id || r.machine_id === f.machine_id) && (!f.shift || r.shift === f.shift));

    const byF = new Map();
    for (const r of sel) {
      const k = r.sd ? 'sd:' + r.reason : 'f:' + r.fault_no;
      if (!byF.has(k)) byF.set(k, { no: r.sd ? null : r.fault_no, category: catOf(r), name: r.sd ? `Shutdown – ${r.reason || 'shift shut down'}` : (r.fault_name || `Fault ${r.fault_no}`), shutdown: !!r.sd, times: 0, minutes: 0 });
      const x = byF.get(k); x.times++; x.minutes += r.minutes;
    }
    const total = sel.reduce((a, r) => a + r.minutes, 0);
    const pareto = [...byF.values()].sort((a, b) => b.minutes - a.minutes || b.times - a.times || (a.no || 0) - (b.no || 0));
    let cum = 0; for (const p of pareto) { p.pct = total ? p.minutes / total : 0; cum += p.minutes; p.cum = total ? cum / total : 0; }
    const byC = new Map();
    for (const p of pareto) {
      if (!byC.has(p.category)) byC.set(p.category, { name: p.category, shutdown: p.shutdown, none: p.category === NO_CAT, minutes: 0, times: 0, faults: [] });
      const c = byC.get(p.category); c.minutes += p.minutes; c.times += p.times; c.faults.push(p);
    }
    const byCategory = [...byC.values()].sort((a, b) => b.minutes - a.minutes || b.times - a.times);
    for (const c of byCategory) c.pct = total ? c.minutes / total : 0;
    // Every category in use (for the filter), even if this date range has none of it.
    const categories = [...new Set((await db.all("SELECT DISTINCT category FROM faults WHERE category <> ''")).map(r => r.category.trim()).filter(Boolean))].sort();
    const byCount = pareto.filter(p => !p.shutdown).slice().sort((a, b) => b.times - a.times || b.minutes - a.minutes || a.no - b.no);

    const shiftKeys = (list) => new Map(list.map(r => [keyOf(r), r.shift]));
    const avail = (keys) => [...keys.values()].reduce((a, s) => a + len(s), 0);
    const selKeys = shiftKeys(sel);
    const totals = { minutes: total, shutdown_minutes: sel.filter(r => r.sd).reduce((a, r) => a + r.minutes, 0),
      stops: sel.filter(r => !r.sd).length, shifts: selKeys.size, available: avail(selKeys) };
    totals.pct = totals.available ? totals.minutes / totals.available : 0;

    const shiftNames = Object.values(shifts).sort((a, b) => a.sort - b.sort || a.id - b.id).map(s => s.name);
    const lineShift = [];
    const all = { name: 'All lines – Total', total: true, shifts: 0, available: 0, minutes: 0, stops: 0, shutdowns: 0 };
    for (const m of machines) {
      const parts = shiftNames.map(sn => {
        const rr = rows.filter(r => r.machine_id === m.id && r.shift === sn), k = shiftKeys(rr);
        return { name: `${m.name} – ${sn}`, shifts: k.size, available: avail(k), minutes: rr.reduce((a, r) => a + r.minutes, 0),
          stops: rr.filter(r => !r.sd).length, shutdowns: rr.filter(r => r.sd).length };
      }).filter(p => p.shifts || shifts[p.name.split(' – ').pop()]?.active);
      const t = { name: `${m.name} – Total`, total: true };
      for (const k of ['shifts', 'available', 'minutes', 'stops', 'shutdowns']) { t[k] = parts.reduce((a, p) => a + p[k], 0); all[k] += t[k]; }
      if (m.active || t.shifts) lineShift.push(...parts, t);
    }
    lineShift.push(all);
    for (const x of lineShift) x.pct = x.available ? x.minutes / x.available : 0;

    const daily = new Map();
    for (const r of sel) {
      if (!daily.has(r.stop_date)) daily.set(r.stop_date, { date: r.stop_date, minutes: 0, shutdown_minutes: 0, stops: 0, keys: new Map(), faults: new Map() });
      const d = daily.get(r.stop_date); d.minutes += r.minutes; if (r.sd) d.shutdown_minutes += r.minutes; d.keys.set(keyOf(r), r.shift);
      if (!r.sd) { d.stops++; const fk = r.fault_no ? `${r.fault_no} · ${r.fault_name}` : 'No fault'; d.faults.set(fk, (d.faults.get(fk) || 0) + r.minutes); }
    }
    const days = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map(d => { const top = [...d.faults].sort((a, b) => b[1] - a[1])[0];
        return { date: d.date, minutes: d.minutes, shutdown_minutes: d.shutdown_minutes, stops: d.stops, shifts: d.keys.size, pct: d.minutes / (avail(d.keys) || 1),
          available: avail(d.keys), top_fault: top ? top[0] : '', top_minutes: top ? top[1] : 0 }; });

    const offs = allOffs.filter(z => (!f.machine_id || z.machine_id === f.machine_id) && (!f.shift || z.shift === f.shift))
      .map(z => ({ ...z, minutes: len(z.shift) }));
    res.json({ totals, pareto, byCount, byCategory, categories, lineShift, daily: days, shutdowns: offs });
  }));

  // ---------- Import from the Downtime Excel (admin) ----------
  // The page reads the Excel and sends rows in chunks. Lines are matched by name or code, operators by name
  // (combined names like "Kamal/Tuhin" are kept as typed), faults by number.
  app.post('/api/admin/downtime/import', auth, need('downtime_import'), wrap(async (req, res) => {
    const stops = Array.isArray(req.body.stops) ? req.body.stops : [];
    const offs = Array.isArray(req.body.shutdowns) ? req.body.shutdowns : [];
    if (stops.length > MAX_ROWS || offs.length > MAX_ROWS) throw bad('Send at most 600 rows at a time');
    const shifts = await shiftMap();
    const machines = await db.all('SELECT * FROM machines');
    const emps = await db.all('SELECT * FROM employees');
    const faults = new Set((await db.all('SELECT no FROM faults')).map(r => r.no));
    const findLine = (v) => { const s = str(v, 60).toLowerCase(); return machines.find(m => m.name.toLowerCase() === s || (m.code && m.code.toLowerCase() === s)); };
    const errors = []; let added = 0, offAdded = 0, skipped = 0;
    const at = now();
    await db.tx(async (t) => {
      for (const [i, x] of stops.entries()) {
        const line = findLine(x.line), sh = shifts[str(x.shift, 20)];
        const start = hm(x.start), end = x.end ? hm(x.end) : null, fno = Number(x.fault_no);
        const err = !isDate(x.date || '') ? 'date' : !sh ? `shift "${x.shift}"` : !line ? `line "${x.line}"` : !start ? 'start time'
          : (x.end && !end) ? 'end time' : !faults.has(fno) ? `fault ${x.fault_no}` : '';
        if (err) { errors.push(`Row ${x.row || i + 1}: unknown ${err}`); continue; }
        const dup = await t.get(`SELECT 1 AS x FROM downtime_stops WHERE stop_date = ? AND shift = ? AND machine_id = ? AND start_time = ?
          AND fault_no = ? AND COALESCE(end_time, '') = ? AND source = 'import' AND deleted_at IS NULL`, [x.date, sh.name, line.id, start, fno, end || '']);
        if (dup) { skipped++; continue; } // importing the same file twice adds nothing
        const name = str(x.operator, 80);
        const e = emps.find(p => p.name.toLowerCase() === name.toLowerCase());
        await t.run(`INSERT INTO downtime_stops (stop_date, shift, machine_id, fault_no, start_time, end_time, minutes, status,
          operator_id, operator, remarks, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [x.date, sh.name, line.id, fno, start, end, end ? minsBetween(start, end) : null, 'done', e ? e.id : null, e ? e.name : name,
          str(x.remarks, 300), 'import', req.user.id, at]);
        added++;
      }
      for (const [i, z] of offs.entries()) {
        const line = findLine(z.line), sh = shifts[str(z.shift, 20)];
        if (!isDate(z.date || '') || !sh || !line) { errors.push(`Shutdown ${i + 1}: unknown ${!sh ? 'shift' : !line ? 'line' : 'date'}`); continue; }
        if (await t.get('SELECT 1 AS x FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ?', [z.date, sh.name, line.id])) { skipped++; continue; }
        await t.run('INSERT INTO shift_shutdowns (stop_date, shift, machine_id, reason, created_by, created_at) VALUES (?,?,?,?,?,?)',
          [z.date, sh.name, line.id, str(z.reason, 120) || 'Shift shut down', req.user.id, at]);
        offAdded++;
      }
      if (added || offAdded) await log(t, req.user, 'downtime_imported', `${added} stops, ${offAdded} shutdowns from Excel`);
    });
    res.json({ added, shutdowns: offAdded, skipped, errors: errors.slice(0, 50), error_count: errors.length });
  }));
}

module.exports = { register };
