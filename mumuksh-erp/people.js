// Module: People — shift roster. Who works which shift, on which line, on each day.
// One row per person per day: status 'work' (with shift and line), 'off' (weekly off) or 'leave'.
// Uses the shared masters: employees, shifts, machines (lines).

function register(app, { db, auth, need, wrap, bad, log, str, isDate, now }) {
  const needAny = (...perms) => (req, res, next) =>
    (req.user.is_super || perms.some(p => (req.user.perms || []).includes(p))) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." });
  const days = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5) + 1;

  app.get('/api/roster', auth, needAny('roster_view', 'roster'), wrap(async (req, res) => {
    const from = str(req.query.from, 10), to = str(req.query.to, 10);
    if (!isDate(from) || !isDate(to) || to < from) throw bad('Choose the dates');
    if (days(from, to) > 62) throw bad('Up to 62 days at a time');
    const rows = await db.all('SELECT roster_date, employee_id, status, shift, machine_id FROM shift_roster WHERE roster_date BETWEEN ? AND ? ORDER BY roster_date', [from, to]);
    // People who are working now, plus anyone who left but is on this roster.
    const ids = [...new Set(rows.map(r => r.employee_id))];
    const employees = await db.all(`SELECT e.id, e.code, e.name, e.plant_role, e.line_ids, e.all_lines, e.work_area, e.active, e.left_on, d.name AS department
      FROM employees e LEFT JOIN departments d ON d.id = e.department_id
      WHERE e.active = 1${ids.length ? ` OR e.id IN (${ids.map(Number).join(',')})` : ''} ORDER BY e.name`);
    res.json({ rows, employees });
  }));

  // Who is rostered on one date + shift (fills the operator dropdown first in the Downtime Log and RM orders).
  app.get('/api/roster/on', auth, wrap(async (req, res) => {
    const date = str(req.query.date, 10), shift = str(req.query.shift, 20);
    if (!isDate(date)) return res.json([]);
    res.json(await db.all("SELECT employee_id, machine_id FROM shift_roster WHERE roster_date = ? AND status = 'work' AND shift = ?", [date, shift]));
  }));

  // Save changes: [{date, employee_id, status: 'work'|'off'|'leave'|'' (clear), shift, machine_id}]
  app.post('/api/roster', auth, need('roster'), wrap(async (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) throw bad('Nothing to save');
    if (items.length > 5000) throw bad('Too many changes at once');
    const shifts = new Set((await db.all('SELECT name FROM shifts')).map(s => s.name));
    const machines = new Set((await db.all('SELECT id FROM machines')).map(m => m.id));
    const emps = new Map((await db.all('SELECT id, name FROM employees')).map(e => [e.id, e.name]));
    let set = 0, cleared = 0; const dates = new Set();
    await db.tx(async (t) => {
      for (const x of items) {
        const date = str(x.date, 10), eid = Number(x.employee_id), status = str(x.status, 10);
        if (!isDate(date)) throw bad('Bad date');
        if (!emps.has(eid)) throw bad('Unknown employee');
        if (!['work', 'off', 'leave', ''].includes(status)) throw bad('Bad status');
        let shift = '', mid = null;
        if (status === 'work') {
          shift = str(x.shift, 20); if (!shifts.has(shift)) throw bad(`Unknown shift ${shift}`);
          mid = x.machine_id === '' || x.machine_id == null ? null : Number(x.machine_id);
          if (mid !== null && !machines.has(mid)) throw bad('Unknown line');
        }
        await t.run('DELETE FROM shift_roster WHERE roster_date = ? AND employee_id = ?', [date, eid]);
        if (status) {
          await t.run('INSERT INTO shift_roster (roster_date, employee_id, status, shift, machine_id, created_by, created_at) VALUES (?,?,?,?,?,?,?)',
            [date, eid, status, shift, mid, req.user.id, now()]);
          set++;
        } else cleared++;
        dates.add(date);
      }
      const ds = [...dates].sort();
      await log(t, req.user, 'roster_saved', `${ds[0]}${ds.length > 1 ? ' to ' + ds[ds.length - 1] : ''}: ${set} set${cleared ? `, ${cleared} cleared` : ''}`);
    });
    res.json({ set, cleared });
  }));
}

module.exports = { register };
