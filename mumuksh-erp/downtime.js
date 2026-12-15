// Module 2: Downtime Log — machine stops per line (machine) and shift, live timer, whole-shift shutdowns,
// Pareto and downtime % reports, and import from the Downtime Excel.
// Uses the shared masters: machines (lines), shifts, employees, faults.

const TZ = 'Asia/Kolkata';
const MAX_ROWS = 600; // stops per save / import chunk

function register(app, { db, auth, need, wrap, bad, log, str, isDate, now, employeeCode }) {
  // Part-shift closures: a shutdown row with from / to times closes only that part of the shift (no from_time = whole shift).
  // Added here so this module brings its own columns.
  (async () => {
    for (const col of ['from_time TEXT', 'to_time TEXT', 'minutes INTEGER']) {
      try { await db.run(`ALTER TABLE shift_shutdowns ADD COLUMN IF NOT EXISTS ${col}`); }
      catch { try { await db.run(`ALTER TABLE shift_shutdowns ADD COLUMN ${col}`); } catch { /* already there */ } }
    }
    // Several part closures can be on one shift, so the old one-row-per-shift rule goes (Postgres name of that rule).
    try { await db.run('ALTER TABLE shift_shutdowns DROP CONSTRAINT IF EXISTS shift_shutdowns_stop_date_shift_machine_id_key'); } catch { /* not Postgres */ }
  })().catch(e => console.error('Downtime: could not add part-shift columns', e.message));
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
      // A stop can't start at or after the shift's end (Night 07:30 is the end, not a start).
      if (off >= sh.length_min && off < 1410) return `Start ${r.start_time} is outside the ${sh.name} shift – use 24-hour time (8:40 PM = 20:40)`;
      if (off >= 1410) return `Starts ${r.start_time}, before the ${sh.name} shift begins (${sh.start_time}) – does it belong to the previous shift?`;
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
    if (q) rows = rows.filter(r => `${r.remarks} ${r.operator} ${r.root_cause} ${r.action_taken}`.toLowerCase().includes(q));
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
    if (await db.get('SELECT 1 AS x FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ? AND from_time IS NULL', [b.stop_date, sh.name, m.id])) {
      throw bad(`${m.name} ${sh.name} shift on this date is marked as shut down. A supervisor can undo that first.`);
    }
    const closures = await db.all('SELECT * FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ? AND from_time IS NOT NULL', [b.stop_date, sh.name, m.id]);
    const list = Array.isArray(b.stops) ? b.stops : [];
    if (!list.length) throw bad('Add at least one stop');
    if (list.length > MAX_ROWS) throw bad('Too many stops in one save');
    const rows = [];
    for (const [i, x] of list.entries()) {
      const start = hm(x.start_time), end = hm(x.end_time);
      if (!start || !end) throw bad(`Stop ${i + 1}: start and end time (HH:MM, 24-hour)`);
      const f = await validFault(x.fault_no);
      rows.push({ id: -(i + 1), stop_date: b.stop_date, shift: sh.name, machine_id: m.id, fault_no: f.no, fault_name: f.name,
        start_time: start, end_time: end, minutes: minsBetween(start, end), status: 'done', remarks: str(x.remarks, 300),
        root_cause: str(x.root_cause, 300), action_taken: str(x.action_taken, 300) });
    }
    const existing = (await fetchStops({ from: b.stop_date, to: b.stop_date, machine_id: m.id, shift: sh.name })).filter(r => r.status === 'done');
    const inClosure = (r) => { const a = offsetIn(r.start_time, sh), e = a + r.minutes;
      return closures.find(z => { const za = offsetIn(z.from_time, sh), ze = za + (z.minutes || 0); return a < ze && za < e; }); };
    const warnings = rows.flatMap((r, i) => { const z = inClosure(r);
      return [checkOf(r, sh, existing.concat(rows)), z ? `${r.start_time}–${r.end_time} is inside the time the line was closed (${z.from_time}–${z.to_time}, ${z.reason})` : '']
        .filter(Boolean).map(c => `Stop ${i + 1}: ${c}`); });
    if (warnings.length && !b.force) return res.status(409).json({ error: 'Please check these stops', warnings });
    const at = now();
    await db.tx(async (t) => {
      for (const r of rows) {
        await t.run(`INSERT INTO downtime_stops (stop_date, shift, machine_id, fault_no, start_time, end_time, minutes, status,
          operator_id, operator, remarks, root_cause, action_taken, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [r.stop_date, r.shift, r.machine_id, r.fault_no, r.start_time, r.end_time, r.minutes, 'done', op.operator_id, op.operator,
          r.remarks, r.root_cause, r.action_taken, 'typed', req.user.id, at]);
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
    await db.run(`UPDATE downtime_stops SET status = 'done', end_time = ?, minutes = ?, fault_no = ?, remarks = ?, root_cause = ?, action_taken = ?, edited_by = ?, edited_at = ?
      WHERE id = ?`, [end, minutes, f.no, 'remarks' in req.body ? str(req.body.remarks, 300) : r.remarks,
      'root_cause' in req.body ? str(req.body.root_cause, 300) : r.root_cause, 'action_taken' in req.body ? str(req.body.action_taken, 300) : r.action_taken, req.user.id, now(), r.id]);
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
    const outside = (t, sh) => { const o = offsetIn(t, sh); return o >= sh.length_min && o < 1410; };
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
    const root_cause = 'root_cause' in b ? str(b.root_cause, 300) : r.root_cause;
    const action_taken = 'action_taken' in b ? str(b.action_taken, 300) : r.action_taken;
    const minutes = minsBetween(start, end);
    const changes = [['date', r.stop_date, date], ['shift', r.shift, sh.name], ['line', r.machine_id, m.id], ['fault', r.fault_no, f.no],
      ['operator', r.operator, op.operator], ['start', r.start_time, start], ['end', r.end_time, end], ['remarks', r.remarks, remarks], ['root cause', r.root_cause, root_cause], ['action', r.action_taken, action_taken]]
      .filter(([, a, c]) => String(a ?? '') !== String(c ?? '')).map(([k, a, c]) => `${k} ${a ?? ''} → ${c ?? ''}`);
    await db.run(`UPDATE downtime_stops SET stop_date=?, shift=?, machine_id=?, fault_no=?, operator_id=?, operator=?, start_time=?, end_time=?,
      minutes=?, status='done', remarks=?, root_cause=?, action_taken=?, edited_by=?, edited_at=? WHERE id=?`,
    [date, sh.name, m.id, f.no, op.operator_id, op.operator, start, end, minutes, remarks, root_cause, action_taken, req.user.id, now(), r.id]);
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

  // ---------- Shift shutdowns (supervisors): the whole shift, or part of it (from – to) ----------
  // A part closure is planned time the line didn't run (no power, holiday half-day, planned maintenance). It is taken
  // off the shift's available time, or counted as downtime when the report includes shutdowns. A shift can have several.
  app.post('/api/downtime/shutdowns', auth, need('shutdown'), wrap(async (req, res) => {
    const b = req.body;
    if (!isDate(b.stop_date || '')) throw bad('Choose the date');
    const sh = await validShift(b.shift), m = await validMachine(b.machine_id);
    const reason = str(b.reason, 120) || 'Shift shut down';
    const here = await db.all('SELECT * FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ?', [b.stop_date, sh.name, m.id]);
    if (here.some(z => !z.from_time)) throw bad('This shift is already marked as shut down');
    const part = b.from_time || b.to_time;
    let from_time = null, to_time = null, minutes = null;
    if (part) {
      from_time = hm(b.from_time); to_time = hm(b.to_time);
      if (!from_time || !to_time) throw bad('Closed from and to (HH:MM, 24-hour)');
      const a = offsetIn(from_time, sh); minutes = minsBetween(from_time, to_time);
      if (a >= sh.length_min || a + minutes > sh.length_min) throw bad(`${from_time}–${to_time} is not inside the ${sh.name} shift (${sh.start_time}, ${sh.length_min / 60} h). Use 24-hour time.`);
      if (!minutes) throw bad('From and to are the same time');
      if (minutes >= sh.length_min) throw bad('That is the whole shift – untick "Only part of the shift"');
      const clash = here.find(z => { const za = offsetIn(z.from_time, sh); return a < za + (z.minutes || 0) && za < a + minutes; });
      if (clash) throw bad(`Overlaps the closure already entered: ${clash.from_time}–${clash.to_time} (${clash.reason})`);
      const used = here.reduce((t, z) => t + (z.minutes || 0), 0);
      if (used + minutes >= sh.length_min) throw bad('With the closures already entered this covers the whole shift – mark the whole shift shut down instead');
    } else if (here.length) throw bad(`Part of this shift is already marked closed (${here.map(z => `${z.from_time}–${z.to_time}`).join(', ')}). Undo that first to close the whole shift.`);
    // Stops already entered in that time no longer count (whole shift) – or are probably wrong (part).
    const stops = await db.all("SELECT start_time, minutes FROM downtime_stops WHERE stop_date = ? AND shift = ? AND machine_id = ? AND deleted_at IS NULL AND minutes > 0",
      [b.stop_date, sh.name, m.id]);
    const hit = part ? stops.filter(r => { const x = offsetIn(r.start_time, sh), za = offsetIn(from_time, sh); return x < za + minutes && za < x + r.minutes; }) : stops;
    if (hit.length && !b.force) return res.status(409).json({ error: part ? `${hit.length} stop(s) already entered fall inside ${from_time}–${to_time}. Check them after saving – that time would be counted twice.`
      : `${hit.length} stop(s) are already entered for this shift. They will not count while it is marked shut down.`, warnings: [] });
    await db.run('INSERT INTO shift_shutdowns (stop_date, shift, machine_id, reason, from_time, to_time, minutes, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [b.stop_date, sh.name, m.id, reason, from_time, to_time, minutes, req.user.id, now()]);
    await log(db, req.user, part ? 'shift_part_closed' : 'shift_shutdown', `${m.name} ${b.stop_date} ${sh.name}${part ? ` ${from_time}–${to_time} (${minutes} min)` : ''}: ${reason}`);
    res.json({ ok: true });
  }));
  app.delete('/api/downtime/shutdowns/:id', auth, need('shutdown_undo'), wrap(async (req, res) => {
    const z = await db.get('SELECT z.*, m.name AS machine FROM shift_shutdowns z JOIN machines m ON m.id = z.machine_id WHERE z.id = ?', [Number(req.params.id)]);
    if (!z) return res.status(404).json({ error: 'Not found' });
    await db.run('DELETE FROM shift_shutdowns WHERE id = ?', [z.id]);
    await log(db, req.user, 'shift_shutdown_undone', `${z.machine} ${z.stop_date} ${z.shift}${z.from_time ? ` ${z.from_time}–${z.to_time}` : ''}: ${z.reason}`);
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
    const wholeOffs = allOffs.filter(z => !z.from_time);
    const offKeys = new Set(wholeOffs.map(keyOf));
    const partOffs = allOffs.filter(z => z.from_time && !offKeys.has(keyOf(z)));
    // Minutes closed in part of a shift, per shift: off the available time when shutdowns are excluded.
    const partMin = new Map(); for (const z of partOffs) partMin.set(keyOf(z), (partMin.get(keyOf(z)) || 0) + (z.minutes || 0));
    const stops = (await fetchStops({ from: f.from, to: f.to })).filter(r => r.status === 'done' && r.minutes > 0 && !offKeys.has(keyOf(r)));
    const sd = inc ? wholeOffs.map(z => ({ ...z, minutes: len(z.shift), sd: true })).concat(partOffs.map(z => ({ ...z, minutes: z.minutes || 0, sd: true, part: true }))) : [];
    // Categories come from the fault list. Shutdowns form their own group; faults without one are "Not categorised".
    const SD_CAT = 'Whole-shift shutdown', PART_CAT = 'Part-shift closure', NO_CAT = 'Not categorised';
    const catOf = (r) => r.sd ? (r.part ? PART_CAT : SD_CAT) : ((r.fault_category || '').trim() || NO_CAT);
    const cat = str(req.query.category, 60);
    // A part-closed shift ran for the rest of the time, so it counts as worked even with no stop (marker rows, 0 min).
    const marks = !inc && !cat ? partOffs.map(z => ({ ...z, minutes: 0, mark: true })) : [];
    const rows = stops.concat(sd).filter(r => !cat || catOf(r) === cat).concat(marks);
    const sel = rows.filter(r => (!f.machine_id || r.machine_id === f.machine_id) && (!f.shift || r.shift === f.shift));

    const byF = new Map();
    for (const r of sel) {
      if (r.mark) continue;
      const k = r.sd ? (r.part ? 'pz:' : 'sd:') + r.reason : 'f:' + r.fault_no;
      if (!byF.has(k)) byF.set(k, { no: r.sd ? null : r.fault_no, category: catOf(r),
        name: r.sd ? `${r.part ? 'Part closed' : 'Shutdown'} – ${r.reason || 'shift shut down'}` : (r.fault_name || `Fault ${r.fault_no}`), shutdown: !!r.sd, times: 0, minutes: 0 });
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
    const avail = (keys) => [...keys].reduce((a, [k, s]) => a + len(s) - (inc ? 0 : (partMin.get(k) || 0)), 0);
    const selKeys = shiftKeys(sel);
    const totals = { minutes: total, shutdown_minutes: sel.filter(r => r.sd).reduce((a, r) => a + r.minutes, 0),
      stops: sel.filter(r => !r.sd && !r.mark).length, shifts: selKeys.size, available: avail(selKeys),
      part_minutes: [...selKeys.keys()].reduce((a, k) => a + (partMin.get(k) || 0), 0) };
    totals.pct = totals.available ? totals.minutes / totals.available : 0;

    const shiftNames = Object.values(shifts).sort((a, b) => a.sort - b.sort || a.id - b.id).map(s => s.name);
    const lineShift = [];
    const all = { name: 'All lines – Total', total: true, shifts: 0, available: 0, minutes: 0, stops: 0, shutdowns: 0 };
    for (const m of machines) {
      const parts = shiftNames.map(sn => {
        const rr = rows.filter(r => r.machine_id === m.id && r.shift === sn), k = shiftKeys(rr);
        return { name: `${m.name} – ${sn}`, shifts: k.size, available: avail(k), minutes: rr.reduce((a, r) => a + r.minutes, 0),
          stops: rr.filter(r => !r.sd && !r.mark).length, shutdowns: rr.filter(r => r.sd).length };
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
      if (!r.sd && !r.mark) { d.stops++; const fk = r.fault_no ? `${r.fault_no} · ${r.fault_name}` : 'No fault'; d.faults.set(fk, (d.faults.get(fk) || 0) + r.minutes); }
    }
    const days = [...daily.values()].sort((a, b) => a.date.localeCompare(b.date))
      .map(d => { const top = [...d.faults].sort((a, b) => b[1] - a[1])[0];
        return { date: d.date, minutes: d.minutes, shutdown_minutes: d.shutdown_minutes, stops: d.stops, shifts: d.keys.size, pct: d.minutes / (avail(d.keys) || 1),
          available: avail(d.keys), top_fault: top ? top[0] : '', top_minutes: top ? top[1] : 0 }; });

    const offs = allOffs.filter(z => (!f.machine_id || z.machine_id === f.machine_id) && (!f.shift || z.shift === f.shift))
      .map(z => ({ ...z, minutes: z.from_time ? (z.minutes || 0) : len(z.shift), part: !!z.from_time }));
    res.json({ totals, pareto, byCount, byCategory, categories, lineShift, daily: days, shutdowns: offs });
  }));

  // ---------- Import from the Downtime Excel ----------
  // Every row is checked against what is already in the app, so nothing is entered twice:
  //  • 12-hour times are corrected first (Night 08:40 → 20:40), in the file and in the app's own rows when comparing;
  //  • same line, shift, date, start, end and fault as a stop in the app → already there, skipped;
  //  • same times but a different fault / operator / remarks → the app's stop is updated to the Excel;
  //  • otherwise → new stop;
  //  • stops in the app for the same date, line and shift that the Excel doesn't have are listed. Those that overlap an
  //    Excel stop, or came from an earlier Excel import, are old copies and are removed by default; stops typed into the
  //    app are kept unless the admin ticks them.
  // preview: true only reports; the page then sends the same rows with the chosen removals.
  const IMPORT_MAX = 6000;
  const plus12 = (t) => { const m = (hm2m(t) + 720) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
  const minus12 = plus12;
  const outsideShift = (t, sh) => { const o = offsetIn(t, sh); return o >= sh.length_min && o < 1410; };
  function norm12(start, end, sh) {
    let s0 = start, e0 = end, note = '';
    if (sh && outsideShift(s0, sh) && !outsideShift(plus12(s0), sh)) { s0 = plus12(s0); if (e0) e0 = plus12(e0); note = `time was ${start}–${end || ''}`; }
    if (e0 && minsBetween(s0, e0) > 720 && minsBetween(s0, minus12(e0)) < minsBetween(s0, e0)) { const e1 = minus12(e0); note = note || `end was ${e0}`; e0 = e1; }
    return { start: s0, end: e0, note };
  }
  async function importPlan(req) {
    const stops = Array.isArray(req.body.stops) ? req.body.stops : [];
    if (stops.length > IMPORT_MAX) throw bad(`At most ${IMPORT_MAX} rows in one file`);
    const shifts = await shiftMap();
    const machines = await db.all('SELECT * FROM machines');
    const emps = await db.all('SELECT * FROM employees');
    const faultNames = new Map((await db.all('SELECT no, name FROM faults')).map(r => [r.no, r.name]));
    // Faults from the file's Fault List sheet count as known in the preview (they are added just before saving).
    for (const f of (Array.isArray(req.body.fault_list) ? req.body.fault_list : []).slice(0, 1000)) { const no = Number(f.no); if (no > 0 && !faultNames.has(no)) faultNames.set(no, str(f.name, 80)); }
    const findLine = (v) => { const x = str(v, 60).toLowerCase(); return machines.find(m => m.name.toLowerCase() === x || (m.code && m.code.toLowerCase() === x)); };
    const errors = [], groups = new Map();
    for (const [i, x] of stops.entries()) {
      const line = findLine(x.line), sh = shifts[str(x.shift, 20)];
      const start = hm(x.start), end = x.end ? hm(x.end) : null, fno = Number(x.fault_no);
      const err = !isDate(x.date || '') ? 'date' : !sh ? `shift "${x.shift}"` : !line ? `line "${x.line}"` : !start ? 'start time'
        : (x.end && !end) ? 'end time' : !faultNames.has(fno) ? `fault ${x.fault_no}` : '';
      if (err) { errors.push(`Row ${x.row || i + 1}: unknown ${err}`); continue; }
      const n = norm12(start, end, sh);
      const name = str(x.operator, 80), e = emps.find(p => p.name.toLowerCase() === name.toLowerCase());
      const row = { row: x.row || i + 1, date: x.date, shift: sh.name, machine_id: line.id, machine: line.name, fault_no: fno, fault: `${fno} · ${faultNames.get(fno)}`,
        start: n.start, end: n.end, fixed: n.note, operator_id: e ? e.id : null, operator: e ? e.name : name, remarks: str(x.remarks, 300),
        root_cause: str(x.root_cause, 300), action_taken: str(x.action_taken, 300) };
      const k = `${x.date}|${sh.name}|${line.id}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(row);
    }
    const plan = { add: [], same: [], update: [], dupInFile: [], extra: [], errors };
    for (const [k, rows] of groups) {
      const [date, shift, mid] = k.split('|');
      const sh = shifts[shift];
      const have = (await db.all(`SELECT s.*, f.name AS fault_name FROM downtime_stops s LEFT JOIN faults f ON f.no = s.fault_no
        WHERE s.stop_date = ? AND s.shift = ? AND s.machine_id = ? AND s.deleted_at IS NULL AND s.status = 'done' ORDER BY s.id`, [date, shift, Number(mid)]))
        .map(r => ({ ...r, n: norm12(r.start_time, r.end_time, sh) }));
      const used = new Set(), seen = new Set();
      const sameTimes = (h0, r) => h0.n.start === r.start && (h0.n.end || '') === (r.end || '');
      for (const r of rows) {
        const sig = `${r.start}|${r.end}|${r.fault_no}`;
        if (seen.has(sig)) { plan.dupInFile.push(r); continue; }
        seen.add(sig);
        let m = have.find(h0 => !used.has(h0.id) && sameTimes(h0, r) && h0.fault_no === r.fault_no);
        if (m) {
          used.add(m.id);
          const timeFix = m.start_time !== r.start || (m.end_time || '') !== (r.end || '');
          const details = (m.operator || '') !== r.operator || (m.remarks || '') !== r.remarks
            || (r.root_cause && (m.root_cause || '') !== r.root_cause) || (r.action_taken && (m.action_taken || '') !== r.action_taken);
          if (timeFix) plan.update.push({ id: m.id, row: r, why: `time ${m.start_time}–${m.end_time || ''} → ${r.start}–${r.end || ''}` });
          else if (details && (r.operator || r.remarks || r.root_cause || r.action_taken)) plan.update.push({ id: m.id, row: r, why: 'operator / remarks / root cause / action updated' });
          else plan.same.push(r);
          continue;
        }
        m = have.find(h0 => !used.has(h0.id) && sameTimes(h0, r));
        if (m) { used.add(m.id); plan.update.push({ id: m.id, row: r, why: `fault ${m.fault_no ?? '—'} → ${r.fault_no}${m.start_time !== r.start ? `, time ${m.start_time} → ${r.start}` : ''}` }); continue; }
        plan.add.push(r);
      }
      // In the app, not in the Excel.
      const off = (t) => offsetIn(t, sh);
      for (const h0 of have.filter(x => !used.has(x.id))) {
        const a = off(h0.n.start), b = a + (h0.minutes || 0);
        const ov = rows.find(r => off(r.start) < b && a < off(r.start) + (r.end ? minsBetween(r.start, r.end) : 0));
        plan.extra.push({ id: h0.id, date, shift, machine: (machines.find(x => x.id === Number(mid)) || {}).name, time: `${h0.start_time}–${h0.end_time || ''}`,
          minutes: h0.minutes, fault: h0.fault_no ? `${h0.fault_no} · ${h0.fault_name || ''}` : '—', operator: h0.operator, source: h0.source,
          overlaps: ov ? `${ov.start}–${ov.end || ''} ${ov.fault}` : '', remove: !!ov || h0.source === 'import' });
      }
    }
    return plan;
  }
  app.post('/api/admin/downtime/import', auth, need('downtime_import'), wrap(async (req, res) => {
    const plan = await importPlan(req);
    const offs = Array.isArray(req.body.shutdowns) ? req.body.shutdowns : [];
    const brief = (r) => ({ row: r.row, date: r.date, shift: r.shift, machine: r.machine, time: `${r.start}–${r.end || ''}`, fault: r.fault, fixed: r.fixed });
    if (req.body.preview) {
      return res.json({ add: plan.add.length, same: plan.same.length, dupInFile: plan.dupInFile.length,
        update: plan.update.map(u => ({ id: u.id, why: u.why, ...brief(u.row) })), extra: plan.extra,
        fixed: plan.add.concat(plan.update.map(u => u.row)).filter(r => r.fixed).length,
        sample_add: plan.add.slice(0, 200).map(brief), errors: plan.errors.slice(0, 50), error_count: plan.errors.length, shutdowns: offs.length });
    }
    const removeIds = new Set((Array.isArray(req.body.remove_ids) ? req.body.remove_ids : []).map(Number));
    const removable = plan.extra.filter(x => removeIds.has(x.id));
    const shifts = await shiftMap(), machines = await db.all('SELECT * FROM machines');
    const at = now(); let offAdded = 0, offSkipped = 0;
    await db.tx(async (t) => {
      for (const r of plan.add)
        await t.run(`INSERT INTO downtime_stops (stop_date, shift, machine_id, fault_no, start_time, end_time, minutes, status,
          operator_id, operator, remarks, root_cause, action_taken, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [r.date, r.shift, r.machine_id, r.fault_no, r.start, r.end, r.end ? minsBetween(r.start, r.end) : null, 'done', r.operator_id, r.operator, r.remarks,
          r.root_cause, r.action_taken, 'import', req.user.id, at]);
      for (const u of plan.update) {
        const r = u.row;
        await t.run(`UPDATE downtime_stops SET fault_no = ?, start_time = ?, end_time = ?, minutes = ?, operator_id = COALESCE(?, operator_id),
          operator = CASE WHEN ? <> '' THEN ? ELSE operator END, remarks = CASE WHEN ? <> '' THEN ? ELSE remarks END,
          root_cause = CASE WHEN ? <> '' THEN ? ELSE root_cause END, action_taken = CASE WHEN ? <> '' THEN ? ELSE action_taken END, edited_by = ?, edited_at = ? WHERE id = ?`,
        [r.fault_no, r.start, r.end, r.end ? minsBetween(r.start, r.end) : null, r.operator_id, r.operator, r.operator, r.remarks, r.remarks,
          r.root_cause, r.root_cause, r.action_taken, r.action_taken, req.user.id, at, u.id]);
      }
      for (const x of removable) await t.run('UPDATE downtime_stops SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL', [at, req.user.id, x.id]);
      for (const z of offs) {
        const line = machines.find(m => m.name.toLowerCase() === str(z.line, 60).toLowerCase() || (m.code && m.code.toLowerCase() === str(z.line, 60).toLowerCase()));
        const sh = shifts[str(z.shift, 20)];
        if (!isDate(z.date || '') || !sh || !line) { plan.errors.push(`Shutdown on ${z.date}: unknown ${!sh ? 'shift' : !line ? 'line' : 'date'}`); continue; }
        if (await t.get('SELECT 1 AS x FROM shift_shutdowns WHERE stop_date = ? AND shift = ? AND machine_id = ? AND from_time IS NULL', [z.date, sh.name, line.id])) { offSkipped++; continue; }
        await t.run('INSERT INTO shift_shutdowns (stop_date, shift, machine_id, reason, created_by, created_at) VALUES (?,?,?,?,?,?)',
          [z.date, sh.name, line.id, str(z.reason, 120) || 'Shift shut down', req.user.id, at]);
        offAdded++;
      }
      await log(t, req.user, 'downtime_imported', `Excel: ${plan.add.length} added, ${plan.update.length} updated, ${plan.same.length} already there, ${removable.length} old copies removed`
        + (removable.length ? ` (#${removable.map(x => x.id).join(', #')})` : '') + `, ${offAdded} shutdowns`);
    });
    res.json({ added: plan.add.length, updated: plan.update.length, same: plan.same.length, removed: removable.length, dupInFile: plan.dupInFile.length,
      shutdowns: offAdded, shutdowns_skipped: offSkipped, errors: plan.errors.slice(0, 50), error_count: plan.errors.length });
  }));

  // ---------- Clean up double entries already in the app ----------
  // Same date, shift, line, start, end and fault (after 12-hour correction) more than once → keep the first, remove the rest.
  app.post('/api/downtime/duplicates', auth, need('downtime_delete'), wrap(async (req, res) => {
    const f = filters(req.body || {});
    const shifts = await shiftMap();
    const groups = new Map();
    for (const r of (await fetchStops(f)).filter(r => r.status === 'done')) {
      const n = norm12(r.start_time, r.end_time, shifts[r.shift]);
      const k = `${r.stop_date}|${r.shift}|${r.machine_id}|${n.start}|${n.end}|${r.fault_no}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const extra = [];
    for (const list of groups.values()) if (list.length > 1) {
      list.sort((a, b) => a.id - b.id);
      for (const r of list.slice(1)) extra.push({ id: r.id, stop_date: r.stop_date, shift: r.shift, machine: r.machine, time: `${r.start_time}–${r.end_time}`,
        minutes: r.minutes, fault: r.fault_no ? `${r.fault_no} · ${r.fault_name || ''}` : '—', operator: r.operator, keep: list[0].id });
    }
    extra.sort((a, b) => a.stop_date.localeCompare(b.stop_date) || a.id - b.id);
    if (!req.body.apply) return res.json({ duplicates: extra, minutes: extra.reduce((a, x) => a + (x.minutes || 0), 0) });
    await db.tx(async (t) => {
      for (const x of extra) await t.run('UPDATE downtime_stops SET deleted_at = ?, deleted_by = ? WHERE id = ? AND deleted_at IS NULL', [now(), req.user.id, x.id]);
      if (extra.length) await log(t, req.user, 'downtime_duplicates_removed', `${extra.length} double entries: #${extra.map(x => x.id).join(', #')}`);
    });
    res.json({ removed: extra.length });
  }));

  // PO module (purchase.js) is started from here, so it works without changing server.js. If server.js also starts it, it loads only once.
  try { require('./purchase').register(app, { db, auth, need, wrap, bad, log, str, isDate, now }); }
  catch (e) { if (e.code !== 'MODULE_NOT_FOUND') console.error('PO module could not start:', e.message); }
}

module.exports = { register };
