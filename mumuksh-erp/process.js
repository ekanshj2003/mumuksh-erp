// Process modules (17-12-2026), from the Claude Doc "Mumuksh ERP – end-to-end process flow".
// This file: approvals and who may approve, process setup (producers, scrap types, QC checklists), gate entry (GTE-),
// bill entry and match (BIL-), QC report (QCR-), planning: tentative plan (PLN-), confirmed plan (CPL-) and shift allotment.

const APPROVAL_KINDS = {
  qc_hold_issue: 'Issue before QC (emergency)',
  over_limit_issue: 'Issue above the extra limit',
  gate_no_po: 'Unloading without a purchase order',
  bill_rate: 'Bill rate different from the PO',
  bill_qty: 'Bill quantity different from the GRN',
  plan: 'Approve confirmed production plans',
};
const SEED_SCRAP = [['Paper cores', 'tie'], ['Gatta / cardboard', 'bale'], ['Packing material from unpacking rolls / pulp', 'bale'], ['Empty SAP bags', 'bale'],
  ['Cut packing material after pouch sealing', 'bale'], ['Nonwoven scrap', 'bale'], ['Plastic / PE scrap', 'bale']];

function register(app, deps) {
  const { db, auth, need, wrap, bad, log, str, isDate, now, todayIST, nextNo, qty, round3, can, inv, vendorCodes, timeIST } = deps;
  const needAny = (...perms) => (req, res, next) => (perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." }));
  const J = (txt, d) => { try { const v = JSON.parse(txt || ''); return v ?? d; } catch { return d; } };
  const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const nameOf = async (uid) => (uid ? ((await db.get('SELECT name, username FROM users WHERE id = ?', [uid])) || {}).name || '' : '');
  const dateOrNull = (v, label) => { const s = str(v, 10); if (!s) return null; if (!isDate(s)) throw bad(`${label}: wrong date`); return s; };
  const canApprove = async (q, user, kind) => !!(user && (user.is_super || await q.get('SELECT 1 AS x FROM approvers WHERE kind = ? AND user_id = ?', [kind, user.id])));
  const ready = (async () => {
    for (const k of ['gte_seq', 'bil_seq', 'qcr_seq', 'pln_seq', 'cpl_seq']) await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [k, '0']);
    if (!Number((await db.get('SELECT COUNT(*) AS cnt FROM scrap_types')).cnt)) { let i = 0; for (const [n, how] of SEED_SCRAP) await db.run('INSERT INTO scrap_types (name, how, sort) VALUES (?,?,?)', [n, how, ++i]); }
    // Godown kinds for the new stages, if none exist yet.
    for (const [n, k] of [['Packing hold', 'hold'], ['Bale area', 'bale'], ['Selling area', 'sell'], ['Scrap yard', 'yard']]) {
      if (!(await db.get('SELECT 1 AS x FROM inv_locations WHERE kind = ?', [k])) && !(await db.get('SELECT 1 AS x FROM inv_locations WHERE lower(name) = lower(?)', [n]))) await db.run('INSERT INTO inv_locations (name, kind, sort) VALUES (?,?,?)', [n, k, 50]);
    }
  })();
  app.use('/api/proc', (req, res, next) => ready.then(() => next(), next));

  // ================= Setup and approvals =================
  app.get('/api/proc/meta', auth, wrap(async (req, res) => {
    await vendorCodes(db);
    const approvers = await db.all('SELECT a.kind, a.user_id, u.name, u.username FROM approvers a JOIN users u ON u.id = a.user_id');
    const mine = [];
    for (const k of Object.keys(APPROVAL_KINDS)) if (await canApprove(db, req.user, k)) mine.push(k);
    res.json({
      approval_kinds: APPROVAL_KINDS, approvers, my_approvals: mine,
      users: can(req.user, 'proc_setup') ? await db.all('SELECT id, name, username FROM users WHERE active = 1 ORDER BY name') : [],
      producers: await db.all('SELECT * FROM producers ORDER BY active DESC, name'),
      scrap_types: await db.all('SELECT * FROM scrap_types ORDER BY active DESC, sort, name'),
      machines: await db.all('SELECT id, name, code FROM machines WHERE active = 1 ORDER BY name'),
      shifts: await db.all('SELECT name FROM shifts WHERE active = 1 ORDER BY sort, id'),
      skus: await db.all(`SELECT k.id, k.code, k.brand, k.product_id, k.pcs_per_pkt, k.pkt_per_ctn, p.category, p.name AS product_name, p.size, p.std_weight_g
        FROM skus k LEFT JOIN products p ON p.id = k.product_id WHERE k.active = 1 ORDER BY p.category, p.name, k.code`),
      products: await db.all('SELECT id, category, name, size, std_weight_g FROM products WHERE active = 1 ORDER BY category, name, size'),
      locations: await db.all('SELECT id, name, kind FROM inv_locations WHERE active = 1 ORDER BY sort, name'),
    });
  }));
  app.put('/api/proc/approvers/:kind', auth, need('proc_setup'), wrap(async (req, res) => {
    const kind = req.params.kind; if (!APPROVAL_KINDS[kind]) throw bad('Unknown kind of approval');
    const ids = [...new Set((Array.isArray(req.body.user_ids) ? req.body.user_ids : []).map(id).filter(Boolean))];
    await db.tx(async (t) => {
      await t.run('DELETE FROM approvers WHERE kind = ?', [kind]);
      for (const u of ids) await t.run('INSERT INTO approvers (kind, user_id) VALUES (?,?)', [kind, u]);
      const names = (await t.all(`SELECT name FROM users WHERE id IN (${ids.length ? ids.join(',') : 0})`)).map(r => r.name).join(', ');
      await log(t, req.user, 'approvers_set', `${APPROVAL_KINDS[kind]}: ${names || 'Super Admin only'}`);
    });
    res.json({ ok: true });
  }));
  const simpleMaster = (path, table, label, cols) => {
    app.post(`/api/proc/${path}`, auth, needAny('proc_setup', 'inv_masters'), wrap(async (req, res) => {
      const name = str(req.body.name, 120); if (name.length < 2) throw bad(`Write the ${label} name`);
      if (await db.get(`SELECT 1 AS x FROM ${table} WHERE lower(name) = lower(?)`, [name])) throw bad(`That ${label} already exists`);
      const extra = cols.map(c => str(req.body[c[0]], 60) || c[1]);
      const r = await db.run(`INSERT INTO ${table} (name, ${cols.map(c => c[0]).join(', ')}${table === 'producers' ? ', created_at' : ''}) VALUES (?, ${cols.map(() => '?').join(', ')}${table === 'producers' ? ', ?' : ''}) RETURNING id`,
        [name, ...extra, ...(table === 'producers' ? [now()] : [])]);
      await log(db, req.user, `${path}_added`, name);
      res.json({ id: r.id });
    }));
    app.put(`/api/proc/${path}/:id`, auth, needAny('proc_setup', 'inv_masters'), wrap(async (req, res) => {
      const o = await db.get(`SELECT * FROM ${table} WHERE id = ?`, [id(req.params.id)]);
      if (!o) return res.status(404).json({ error: 'Not found' });
      const name = 'name' in req.body ? str(req.body.name, 120) : o.name; if (name.length < 2) throw bad(`Write the ${label} name`);
      if (await db.get(`SELECT 1 AS x FROM ${table} WHERE lower(name) = lower(?) AND id != ?`, [name, o.id])) throw bad(`That ${label} already exists`);
      const extra = cols.map(c => (c[0] in req.body ? str(req.body[c[0]], 60) : o[c[0]]));
      await db.run(`UPDATE ${table} SET name = ?, ${cols.map(c => c[0] + ' = ?').join(', ')}, active = ? WHERE id = ?`, [name, ...extra, 'active' in req.body ? (req.body.active ? 1 : 0) : o.active, o.id]);
      await log(db, req.user, `${path}_changed`, name);
      res.json({ ok: true });
    }));
  };
  simpleMaster('producers', 'producers', 'producer', [['country', '']]);
  simpleMaster('scrap-types', 'scrap_types', 'scrap type', [['how', 'bale']]);

  // Approvals waiting for me (or all, for the admin), and deciding one.
  app.get('/api/proc/approvals', auth, wrap(async (req, res) => {
    const st = ['pending', 'approved', 'rejected', 'cancelled', 'all'].includes(req.query.status) ? req.query.status : 'pending';
    const rows = await db.all(`SELECT a.*, u.name AS requested_by_name, d.name AS decided_by_name FROM approvals a LEFT JOIN users u ON u.id = a.requested_by LEFT JOIN users d ON d.id = a.decided_by
      ${st === 'all' ? '' : 'WHERE a.status = ?'} ORDER BY a.id DESC LIMIT 300`, st === 'all' ? [] : [st]);
    const mine = new Set(); for (const k of Object.keys(APPROVAL_KINDS)) if (await canApprove(db, req.user, k)) mine.add(k);
    res.json(rows.filter(r => mine.has(r.kind) || r.requested_by === req.user.id).map(r => ({ ...r, kind_label: APPROVAL_KINDS[r.kind] || r.kind, can_decide: mine.has(r.kind) && r.status === 'pending' })));
  }));
  app.get('/api/proc/approvals/count', auth, wrap(async (req, res) => {
    const mine = []; for (const k of Object.keys(APPROVAL_KINDS)) if (await canApprove(db, req.user, k)) mine.push(k);
    if (!mine.length) return res.json({ n: 0 });
    res.json({ n: Number((await db.get(`SELECT COUNT(*) AS cnt FROM approvals WHERE status = 'pending' AND kind IN (${mine.map(() => '?').join(',')})`, mine)).cnt) });
  }));
  app.post('/api/proc/approvals/:id/decide', auth, wrap(async (req, res) => {
    const a = await db.get('SELECT * FROM approvals WHERE id = ?', [id(req.params.id)]);
    if (!a) return res.status(404).json({ error: 'Not found' });
    if (a.status !== 'pending') throw bad('Already decided');
    if (!(await canApprove(db, req.user, a.kind))) throw bad("You are not set to approve this. The admin sets who approves under Process setup.", 403);
    const action = req.body.action === 'reject' ? 'rejected' : req.body.action === 'approve' ? 'approved' : null;
    if (!action) throw bad('Approve or reject');
    const note = str(req.body.note, 300);
    if (action === 'rejected' && note.length < 3) throw bad('Write why it is rejected');
    await db.tx(async (t) => {
      await t.run('UPDATE approvals SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', [action, req.user.id, now(), note, a.id]);
      const ap = { ...a, status: action };
      if (a.ref_type === 'stock_doc') await inv.approvalDecided(t, req.user, ap);
      if (a.ref_type === 'gate') await t.run('UPDATE gate_entries SET status = ? WHERE id = ? AND status = ?', [action === 'approved' ? 'open' : 'rejected', a.ref_id, 'awaiting']);
      if (a.ref_type === 'bill') await billDecided(t, req.user, a.ref_id);
      await log(t, req.user, 'approval_' + action, `${APPROVAL_KINDS[a.kind]} · ${a.ref_no}${note ? ' · ' + note : ''}`);
    });
    res.json({ ok: true });
  }));

  // ================= QC checklist and QC report =================
  const paramsFor = async (q, materialId) => {
    const m = await q.get('SELECT id, category_id FROM materials WHERE id = ?', [materialId]);
    if (!m) return [];
    const own = await q.all('SELECT * FROM qc_params WHERE material_id = ? AND active = 1 ORDER BY sort, id', [m.id]);
    return own.length ? own : await q.all('SELECT * FROM qc_params WHERE category_id = ? AND material_id IS NULL AND active = 1 ORDER BY sort, id', [m.category_id || 0]);
  };
  app.get('/api/proc/qc-params', auth, needAny('qc_setup', 'qc'), wrap(async (req, res) => {
    const cat = id(req.query.category_id), mat = id(req.query.material_id);
    res.json(mat ? await db.all('SELECT * FROM qc_params WHERE material_id = ? ORDER BY sort, id', [mat]) : await db.all('SELECT * FROM qc_params WHERE category_id = ? AND material_id IS NULL ORDER BY sort, id', [cat || 0]));
  }));
  // Replace the checklist of a category (or of one material).
  app.put('/api/proc/qc-params', auth, need('qc_setup'), wrap(async (req, res) => {
    const cat = id(req.body.category_id), mat = id(req.body.material_id);
    if (!cat && !mat) throw bad('Choose the RM category or the material');
    const list = (Array.isArray(req.body.params) ? req.body.params : []).slice(0, 40).map((p, i) => {
      const name = str(p.name, 80); if (!name) throw bad(`Parameter ${i + 1}: write its name`);
      const type = ['number', 'yesno', 'text'].includes(p.type) ? p.type : 'number';
      const mn = p.min_val === '' || p.min_val == null ? null : Number(p.min_val), mx = p.max_val === '' || p.max_val == null ? null : Number(p.max_val);
      if ((mn !== null && !Number.isFinite(mn)) || (mx !== null && !Number.isFinite(mx))) throw bad(`${name}: min / max must be numbers`);
      if (mn !== null && mx !== null && mn > mx) throw bad(`${name}: min is more than max`);
      return { name, type, unit: str(p.unit, 20), min_val: type === 'number' ? mn : null, max_val: type === 'number' ? mx : null, req: p.req ? 1 : 0, sort: i + 1 };
    });
    await db.tx(async (t) => {
      if (mat) await t.run('DELETE FROM qc_params WHERE material_id = ?', [mat]); else await t.run('DELETE FROM qc_params WHERE category_id = ? AND material_id IS NULL', [cat]);
      for (const p of list) await t.run('INSERT INTO qc_params (category_id, material_id, name, type, unit, min_val, max_val, req, sort) VALUES (?,?,?,?,?,?,?,?,?)', [mat ? null : cat, mat, p.name, p.type, p.unit, p.min_val, p.max_val, p.req, p.sort]);
      await log(t, req.user, 'qc_checklist_set', `${mat ? 'material ' + mat : 'category ' + cat}: ${list.map(p => p.name).join(', ')}`.slice(0, 600));
    });
    res.json({ ok: true });
  }));
  // The checklist of a GRN (one per material line) with its earlier reports.
  app.get('/api/proc/qc/:grnId', auth, needAny('qc', 'grn_view'), wrap(async (req, res) => {
    const g = await db.get('SELECT id, doc_no, status FROM grns WHERE id = ?', [id(req.params.grnId)]);
    if (!g) return res.status(404).json({ error: 'Not found' });
    const lines = await db.all('SELECT gl.id, gl.material_id, m.name AS material_name FROM grn_lines gl JOIN materials m ON m.id = gl.material_id WHERE gl.grn_id = ? ORDER BY gl.id', [g.id]);
    for (const l of lines) l.params = await paramsFor(db, l.material_id);
    const reports = await db.all('SELECT r.*, u.name AS by_name FROM qc_reports r LEFT JOIN users u ON u.id = r.created_by WHERE r.grn_id = ? ORDER BY r.id DESC', [g.id]);
    res.json({ grn: g, lines, reports: reports.map(r => ({ ...r, results: J(r.results, []) })) });
  }));
  // Submit the QC report; with approve_all the whole GRN is accepted in one go (rolls still pending / on hold become accepted).
  app.post('/api/proc/qc/:grnId', auth, need('qc'), wrap(async (req, res) => {
    const g = await db.get('SELECT * FROM grns WHERE id = ?', [id(req.params.grnId)]);
    if (!g || g.cancelled_at) throw bad('This GRN is not open');
    if (g.kind === 'opening') throw bad('Opening stock has no QC');
    const lines = await db.all('SELECT gl.id, gl.material_id, m.name AS material_name FROM grn_lines gl JOIN materials m ON m.id = gl.material_id WHERE gl.grn_id = ?', [g.id]);
    const given = Array.isArray(req.body.results) ? req.body.results : [];
    const results = [], out = [];
    for (const l of lines) for (const p of await paramsFor(db, l.material_id)) {
      const r = given.find(x => Number(x.grn_line_id) === l.id && Number(x.param_id) === p.id) || {};
      let v = r.value;
      if (v === '' || v === null || v === undefined) { if (p.req) throw bad(`${l.material_name}: fill ${p.name}`); continue; }
      let ok = true;
      if (p.type === 'number') { v = Number(v); if (!Number.isFinite(v)) throw bad(`${l.material_name}: ${p.name} must be a number`); if ((p.min_val !== null && v < p.min_val) || (p.max_val !== null && v > p.max_val)) ok = false; }
      else if (p.type === 'yesno') { v = v === true || v === 'yes' || v === 'Yes' ? 'Yes' : 'No'; ok = v === 'Yes'; }
      else v = str(v, 200);
      if (!ok) out.push(`${l.material_name}: ${p.name} ${v}${p.unit ? ' ' + p.unit : ''}`);
      results.push({ grn_line_id: l.id, material: l.material_name, param_id: p.id, name: p.name, unit: p.unit, min: p.min_val, max: p.max_val, value: v, ok, sample: str(r.sample, 40) });
    }
    const verdict = ['pass', 'fail', 'hold'].includes(req.body.verdict) ? req.body.verdict : (out.length ? 'fail' : 'pass');
    if (req.body.approve_all && verdict !== 'pass') throw bad('Only a passed QC report can approve the whole GRN');
    if (out.length && verdict === 'pass' && str(req.body.remarks, 400).length < 3) throw bad(`Out of limits: ${out.join('; ')}. Write why it still passes in Remarks.`);
    const rid = await db.tx(async (t) => {
      const no = await nextNo(t, 'qcr_seq', 'QCR-', 'qc_reports', 'doc_no');
      const r = await t.run('INSERT INTO qc_reports (doc_no, grn_id, results, verdict, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?) RETURNING id', [no, g.id, JSON.stringify(results), verdict, str(req.body.remarks, 400), req.user.id, now()]);
      await t.run('UPDATE grns SET qc_report_id = ? WHERE id = ?', [r.id, g.id]);
      let accepted = 0;
      if (req.body.approve_all) {
        const items = await t.all("SELECT id FROM stock_items WHERE grn_id = ? AND qc_status IN ('pending','hold')", [g.id]);
        for (const it of items) await t.run("UPDATE stock_items SET qc_status = 'accepted', qc_note = ?, qc_by = ?, qc_at = ? WHERE id = ?", ['QC report ' + no, req.user.id, now(), it.id]);
        accepted = items.length;
        await t.run("UPDATE grns SET status = 'qc_done', qc_by = ?, qc_at = ?, qc_remarks = ? WHERE id = ?", [req.user.id, now(), str(req.body.remarks, 400) || `QC report ${no}`, g.id]);
      }
      await log(t, req.user, 'qc_report', `${no} · ${g.doc_no} · ${verdict}${accepted ? ` · ${accepted} item(s) accepted` : ''}${out.length ? ' · out of limits: ' + out.join('; ') : ''}`.slice(0, 900));
      return r.id;
    });
    res.json({ id: rid, out_of_limits: out });
  }));
  // Rolls issued in an emergency before QC that QC later rejected.
  app.get('/api/proc/qc-flags', auth, needAny('qc', 'stock_view', 'issue'), wrap(async (req, res) => {
    res.json(await db.all(`SELECT d.id AS doc_id, d.doc_no, d.doc_date, i.id AS item_id, i.code, i.qc_note, m.name AS material_name, dl.qty, mc.name AS machine
      FROM stock_docs d JOIN stock_doc_lines dl ON dl.doc_id = d.id JOIN stock_items i ON i.id = dl.stock_item_id JOIN materials m ON m.id = i.material_id LEFT JOIN machines mc ON mc.id = d.machine_id
      WHERE d.status = 'done' AND d.payload LIKE '%"emergency":true%' AND i.qc_status = 'rejected' ORDER BY d.id DESC LIMIT 200`));
  }));

  // ================= Gate entry =================
  app.get('/api/proc/gate', auth, needAny('gate_view', 'gate', 'grn'), wrap(async (req, res) => {
    const st = str(req.query.status, 20);
    res.json(await db.all(`SELECT g.*, s.name AS supplier_name, p.doc_no AS po_no, r.doc_no AS grn_no FROM gate_entries g LEFT JOIN suppliers s ON s.id = g.supplier_id
      LEFT JOIN purchase_orders p ON p.id = g.po_id LEFT JOIN grns r ON r.id = g.grn_id ${st === 'open' ? "WHERE g.status = 'open' AND g.cancelled_at IS NULL" : ''} ORDER BY g.id DESC LIMIT 300`));
  }));
  app.post('/api/proc/gate', auth, need('gate'), wrap(async (req, res) => {
    const b = req.body;
    const veh = str(b.vehicle_no, 30).toUpperCase(); if (veh.length < 4) throw bad('Write the vehicle number');
    let po = null, supplierId = id(b.supplier_id);
    if (id(b.po_id)) {
      po = await db.get('SELECT * FROM purchase_orders WHERE id = ?', [id(b.po_id)]);
      if (!po || po.cancelled_at || po.closed_at || po.status !== 'issued') throw bad('That purchase order is not open for receiving (it must be sent to the supplier)');
      supplierId = po.supplier_id;
    }
    if (!supplierId) throw bad('Choose the supplier');
    if (!str(b.invoice_no, 60)) throw bad("Write the supplier's invoice / challan number");
    if (!po && str(b.reason, 300).length < 3) throw bad('No open purchase order: write why it should be unloaded (needs approval)');
    const out = await db.tx(async (t) => {
      const no = await nextNo(t, 'gte_seq', 'GTE-', 'gate_entries', 'doc_no');
      const self = !po && await canApprove(t, req.user, 'gate_no_po');
      const r = await t.run(`INSERT INTO gate_entries (doc_no, doc_date, doc_time, vehicle_no, driver, supplier_id, po_id, invoice_no, packages, remarks, status, created_by, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, todayIST(), timeIST(), veh, str(b.driver, 80), supplierId, po ? po.id : null, str(b.invoice_no, 60), str(b.packages, 120), str(b.remarks || b.reason, 300),
        po || self ? 'open' : 'awaiting', req.user.id, now()]);
      if (!po) {
        const a = await t.run(`INSERT INTO approvals (kind, ref_type, ref_id, ref_no, details, reason, status, requested_by, requested_at, decided_by, decided_at, decision_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
          ['gate_no_po', 'gate', r.id, no, `${veh} · invoice ${str(b.invoice_no, 60)}`, str(b.reason, 300), self ? 'approved' : 'pending', req.user.id, now(), self ? req.user.id : null, self ? now() : null, self ? 'Entered by an authoriser' : '']);
        await t.run('UPDATE gate_entries SET approval_id = ? WHERE id = ?', [a.id, r.id]);
      }
      await log(t, req.user, 'gate_entry', `${no} · ${veh}${po ? ' · ' + po.doc_no : ' · no PO'}`);
      return { id: r.id, waiting: !po && !self };
    });
    res.json(out);
  }));
  app.post('/api/proc/gate/:id/cancel', auth, need('gate_cancel'), wrap(async (req, res) => {
    const g = await db.get('SELECT * FROM gate_entries WHERE id = ?', [id(req.params.id)]);
    if (!g) return res.status(404).json({ error: 'Not found' });
    if (g.cancelled_at) throw bad('Already cancelled');
    if (g.grn_id) throw bad('A GRN was made from this gate entry. Cancel the GRN first.');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.run("UPDATE gate_entries SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, status = 'cancelled' WHERE id = ?", [now(), req.user.id, reason, g.id]);
    await db.run("UPDATE approvals SET status = 'cancelled' WHERE ref_type = 'gate' AND ref_id = ? AND status = 'pending'", [g.id]);
    await log(db, req.user, 'gate_cancelled', `${g.doc_no} · ${reason}`);
    res.json({ ok: true });
  }));

  // ================= Bill entry and match =================
  // GRN lines of a PO (or a supplier) and how much of each is already billed.
  async function billable(q, poId, supplierId, notBill = 0) {
    const rows = await q.all(`SELECT gl.id AS grn_line_id, gl.material_id, m.name AS material_name, m.unit, g.doc_no AS grn_no, g.doc_date AS grn_date, g.po_id, pl.rate AS po_rate, pl.gst_pct AS po_gst,
        (SELECT COALESCE(SUM(i.qty_in),0) FROM stock_items i WHERE i.grn_line_id = gl.id AND i.parent_id IS NULL AND i.qc_status NOT IN ('rejected','cancelled')) AS grn_qty,
        (SELECT COALESCE(SUM(bl.qty),0) FROM bill_lines bl JOIN bills b ON b.id = bl.bill_id WHERE bl.grn_line_id = gl.id AND b.cancelled_at IS NULL AND b.id != ?) AS billed
      FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id JOIN materials m ON m.id = gl.material_id LEFT JOIN po_lines pl ON pl.id = gl.po_line_id
      WHERE g.cancelled_at IS NULL AND g.kind = 'grn' AND ${poId ? 'g.po_id = ?' : 'g.supplier_id = ?'} ORDER BY g.id, gl.id`, [notBill, poId || supplierId]);
    return rows.map(r => ({ ...r, grn_qty: round3(Number(r.grn_qty) || 0), billed: round3(Number(r.billed) || 0), open: round3((Number(r.grn_qty) || 0) - (Number(r.billed) || 0)) }));
  }
  app.get('/api/proc/billable', auth, needAny('bill', 'bill_view'), wrap(async (req, res) => {
    if (!id(req.query.po_id) && !id(req.query.supplier_id)) return res.json([]);
    res.json((await billable(db, id(req.query.po_id), id(req.query.supplier_id))).filter(r => r.open > 1e-6 || req.query.all));
  }));
  app.get('/api/proc/bills', auth, needAny('bill', 'bill_view'), wrap(async (req, res) => {
    const st = str(req.query.status, 20);
    res.json(await db.all(`SELECT b.*, s.name AS supplier_name, p.doc_no AS po_no, (SELECT COUNT(*) FROM bill_lines x WHERE x.bill_id = b.id) AS line_count
      FROM bills b LEFT JOIN suppliers s ON s.id = b.supplier_id LEFT JOIN purchase_orders p ON p.id = b.po_id ${st ? 'WHERE b.status = ?' : ''} ORDER BY b.id DESC LIMIT 300`, st ? [st] : []));
  }));
  app.get('/api/proc/bills/:id', auth, needAny('bill', 'bill_view'), wrap(async (req, res) => {
    const b = await db.get('SELECT b.*, s.name AS supplier_name, p.doc_no AS po_no FROM bills b LEFT JOIN suppliers s ON s.id = b.supplier_id LEFT JOIN purchase_orders p ON p.id = b.po_id WHERE b.id = ?', [id(req.params.id)]);
    if (!b) return res.status(404).json({ error: 'Not found' });
    b.lines = await db.all(`SELECT bl.*, m.name AS material_name, m.unit, g.doc_no AS grn_no FROM bill_lines bl LEFT JOIN materials m ON m.id = bl.material_id
      LEFT JOIN grn_lines gl ON gl.id = bl.grn_line_id LEFT JOIN grns g ON g.id = gl.grn_id WHERE bl.bill_id = ? ORDER BY bl.id`, [b.id]);
    b.approvals = await db.all("SELECT a.*, u.name AS decided_by_name FROM approvals a LEFT JOIN users u ON u.id = a.decided_by WHERE a.ref_type = 'bill' AND a.ref_id = ?", [b.id]);
    b.created_by_name = await nameOf(b.created_by);
    res.json(b);
  }));
  app.post('/api/proc/bills', auth, need('bill'), wrap(async (req, res) => {
    const b = req.body;
    const billNo = str(b.bill_no, 60); if (!billNo) throw bad("Write the supplier's bill number");
    const po = id(b.po_id) ? await db.get('SELECT * FROM purchase_orders WHERE id = ?', [id(b.po_id)]) : null;
    const supplierId = po ? po.supplier_id : id(b.supplier_id); if (!supplierId) throw bad('Choose the purchase order or the supplier');
    if (await db.get('SELECT 1 AS x FROM bills WHERE supplier_id = ? AND lower(bill_no) = lower(?) AND cancelled_at IS NULL', [supplierId, billNo])) throw bad('This bill number of this supplier is already entered');
    const open = await billable(db, po ? po.id : null, supplierId);
    const lines = [];
    for (const [n, l] of (Array.isArray(b.lines) ? b.lines : []).entries()) {
      const g = open.find(x => x.grn_line_id === id(l.grn_line_id)); if (!g) continue;
      const q = qty(l.qty, `Line ${n + 1}: qty`); if (!q) continue;
      const rate = qty(l.rate, `Line ${n + 1}: rate`, 1e7); if (rate === null) throw bad(`${g.material_name} (${g.grn_no}): write the bill rate`);
      const rateDiff = g.po_rate !== null && g.po_rate !== undefined ? round3(rate - Number(g.po_rate)) : null;
      const qtyDiff = round3(q - g.open);
      lines.push({ g, q, rate, gst: qty(l.gst_pct, 'GST %', 100), rateDiff, qtyDiff });
    }
    if (!lines.length) throw bad('Enter at least one line of the bill');
    const needs = new Set();
    if (lines.some(l => l.rateDiff !== null && Math.abs(l.rateDiff) > 0.005)) needs.add('bill_rate');
    if (lines.some(l => Math.abs(l.qtyDiff) > 0.001)) needs.add('bill_qty');
    const notes = lines.filter(l => (l.rateDiff && Math.abs(l.rateDiff) > 0.005) || Math.abs(l.qtyDiff) > 0.001).map(l => `${l.g.material_name} ${l.g.grn_no}: bill ${l.q} @ ${l.rate} vs GRN ${l.g.open} @ PO ${l.g.po_rate ?? '—'}`);
    const out = await db.tx(async (t) => {
      const no = await nextNo(t, 'bil_seq', 'BIL-', 'bills', 'doc_no');
      const r = await t.run(`INSERT INTO bills (doc_no, supplier_id, po_id, bill_no, bill_date, amount, status, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`,
        [no, supplierId, po ? po.id : null, billNo, dateOrNull(b.bill_date, 'Bill date'), qty(b.amount, 'Bill amount', 1e10), needs.size ? 'waiting' : 'passed', str(b.remarks, 400), req.user.id, now()]);
      for (const l of lines) await t.run('INSERT INTO bill_lines (bill_id, grn_line_id, material_id, qty, rate, gst_pct, po_rate, grn_qty, rate_diff, qty_diff) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [r.id, l.g.grn_line_id, l.g.material_id, l.q, l.rate, l.gst, l.g.po_rate, l.g.open, l.rateDiff, l.qtyDiff]);
      for (const k of needs) await t.run('INSERT INTO approvals (kind, ref_type, ref_id, ref_no, details, reason, status, requested_by, requested_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [k, 'bill', r.id, `${no} (${billNo})`, notes.join('; ').slice(0, 900), str(b.remarks, 300), 'pending', req.user.id, now()]);
      await log(t, req.user, 'bill_entered', `${no} · bill ${billNo} · ${needs.size ? 'waiting: ' + [...needs].map(k => APPROVAL_KINDS[k]).join(', ') : 'matched, passed'}`);
      return { id: r.id, status: needs.size ? 'waiting' : 'passed', notes };
    });
    res.json(out);
  }));
  async function billDecided(t, user, billId) {
    const all = await t.all("SELECT status FROM approvals WHERE ref_type = 'bill' AND ref_id = ?", [billId]);
    const st = all.some(a => a.status === 'rejected') ? 'rejected' : all.every(a => a.status === 'approved') ? 'approved' : 'waiting';
    await t.run('UPDATE bills SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?', [st, st === 'waiting' ? null : user.id, st === 'waiting' ? null : now(), billId]);
  }
  app.post('/api/proc/bills/:id/cancel', auth, need('bill_cancel'), wrap(async (req, res) => {
    const b = await db.get('SELECT * FROM bills WHERE id = ?', [id(req.params.id)]);
    if (!b) return res.status(404).json({ error: 'Not found' });
    if (b.cancelled_at) throw bad('Already cancelled');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.run("UPDATE bills SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, status = 'cancelled' WHERE id = ?", [now(), req.user.id, reason, b.id]);
    await db.run("UPDATE approvals SET status = 'cancelled' WHERE ref_type = 'bill' AND ref_id = ? AND status = 'pending'", [b.id]);
    await log(db, req.user, 'bill_cancelled', `${b.doc_no} · ${reason}`);
    res.json({ ok: true });
  }));

  // ================= Planning =================
  const skuRow = async (q, skuId) => q.get('SELECT k.*, p.name AS product_name, p.size FROM skus k LEFT JOIN products p ON p.id = k.product_id WHERE k.id = ?', [skuId]);
  // Cartons → pcs with the SKU's pack size; pcs can also be written directly.
  async function cleanPlanLines(q, list) {
    const out = [];
    for (const [n, l] of (Array.isArray(list) ? list.slice(0, 300) : []).entries()) {
      const k = await skuRow(q, id(l.sku_id));
      const ctn = qty(l.ctn, `Line ${n + 1}: cartons`, 1e7) || 0, pcsIn = qty(l.pcs, `Line ${n + 1}: pcs`, 1e9, true) || 0;
      if (!ctn && !pcsIn) continue;
      if (!k) throw bad(`Line ${n + 1}: choose the Brand / SKU`);
      if (ctn && !(k.pcs_per_pkt && k.pkt_per_ctn)) throw bad(`${k.code}: set its pack size (BOM master → Brand / SKU: pcs in 1 packet, packets in 1 carton) to plan in cartons, or write pcs`);
      const pcs = Math.round(ctn * (k.pcs_per_pkt || 0) * (k.pkt_per_ctn || 0) + pcsIn);
      out.push({ sku_id: k.id, product_id: k.product_id, ctn, pcs, parent_line_id: id(l.parent_line_id), remarks: str(l.remarks, 120) });
    }
    return out;
  }
  async function planFull(q, pid) {
    const p = await q.get('SELECT p.*, pp.doc_no AS parent_no, pp.month AS parent_month FROM plans p LEFT JOIN plans pp ON pp.id = p.parent_id WHERE p.id = ?', [pid]);
    if (!p) return null;
    p.lines = await q.all(`SELECT pl.*, k.code AS sku_code, k.brand, k.pcs_per_pkt, k.pkt_per_ctn, pr.name AS product_name, pr.size, pr.category FROM plan_lines pl
      LEFT JOIN skus k ON k.id = pl.sku_id LEFT JOIN products pr ON pr.id = pl.product_id WHERE pl.plan_id = ? ORDER BY pl.id`, [p.id]);
    if (p.kind === 'tentative') {
      // How much of each line has been taken into confirmed plans (by line, or by SKU for lines added while confirming).
      const conf = await q.all(`SELECT cl.parent_line_id, cl.sku_id, SUM(cl.pcs) AS pcs FROM plan_lines cl JOIN plans c ON c.id = cl.plan_id
        WHERE c.parent_id = ? AND c.cancelled_at IS NULL AND c.status != 'returned' GROUP BY cl.parent_line_id, cl.sku_id`, [p.id]);
      for (const l of p.lines) l.confirmed = round3(conf.filter(c => c.parent_line_id === l.id || (!c.parent_line_id && c.sku_id === l.sku_id)).reduce((a, c) => a + Number(c.pcs), 0));
      p.confirmed_plans = await q.all("SELECT id, doc_no, period_from, period_to, status, (SELECT COALESCE(SUM(pcs),0) FROM plan_lines WHERE plan_id = plans.id) AS pcs FROM plans WHERE parent_id = ? AND cancelled_at IS NULL ORDER BY id", [p.id]);
    } else {
      p.allotments = await q.all(`SELECT a.*, m.name AS machine, k.code AS sku_code, (SELECT COUNT(*) FROM stock_docs d WHERE d.allotment_id = a.id AND d.status != 'cancelled') AS issues
        FROM allotments a JOIN plan_lines pl ON pl.id = a.plan_line_id LEFT JOIN skus k ON k.id = pl.sku_id LEFT JOIN machines m ON m.id = a.machine_id
        WHERE a.plan_id = ? AND a.cancelled_at IS NULL ORDER BY a.alot_date, a.shift, m.name`, [p.id]);
      for (const l of p.lines) l.allotted = round3(p.allotments.filter(a => a.plan_line_id === l.id).reduce((x, a) => x + Number(a.pcs), 0));
    }
    p.total_pcs = round3(p.lines.reduce((a, l) => a + Number(l.pcs), 0));
    p.created_by_name = await nameOf(p.created_by); p.decided_by_name = await nameOf(p.decided_by);
    return p;
  }
  app.get('/api/proc/plans', auth, needAny('plan_view', 'plan_make', 'plan_approve'), wrap(async (req, res) => {
    const kind = req.query.kind === 'confirmed' ? 'confirmed' : 'tentative';
    res.json(await db.all(`SELECT p.*, pp.doc_no AS parent_no, (SELECT COALESCE(SUM(pcs),0) FROM plan_lines WHERE plan_id = p.id) AS total_pcs,
        (SELECT COUNT(*) FROM plan_lines WHERE plan_id = p.id) AS line_count,
        (SELECT COALESCE(SUM(a.pcs),0) FROM allotments a WHERE a.plan_id = p.id AND a.cancelled_at IS NULL) AS allotted
      FROM plans p LEFT JOIN plans pp ON pp.id = p.parent_id WHERE p.kind = ? ${req.query.status ? 'AND p.status = ?' : ''} ORDER BY p.id DESC LIMIT 200`, req.query.status ? [kind, str(req.query.status, 20)] : [kind]));
  }));
  app.get('/api/proc/plans/:id', auth, needAny('plan_view', 'plan_make', 'plan_approve', 'issue'), wrap(async (req, res) => {
    const p = await planFull(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    res.json(p);
  }));
  async function savePlan(t, user, b, old) {
    const kind = old ? old.kind : b.kind === 'confirmed' ? 'confirmed' : 'tentative';
    const lines = await cleanPlanLines(t, b.lines);
    if (!lines.length) throw bad('Add at least one SKU with cartons or pcs');
    let month = '', parent = null, from = null, to = null;
    if (kind === 'tentative') {
      month = str(b.month, 7); if (!/^\d{4}-\d{2}$/.test(month)) throw bad('Choose the month');
    } else {
      parent = await t.get("SELECT * FROM plans WHERE id = ? AND kind = 'tentative' AND cancelled_at IS NULL", [id(b.parent_id) || (old && old.parent_id)]);
      if (!parent) throw bad('Choose the tentative monthly plan this is taken from');
      from = dateOrNull(b.period_from, 'From date'); to = dateOrNull(b.period_to, 'To date');
      if (!from || !to || to < from) throw bad('Choose the period (from – to)');
      const pl = await t.all('SELECT id FROM plan_lines WHERE plan_id = ?', [parent.id]);
      for (const l of lines) if (l.parent_line_id && !pl.some(x => x.id === l.parent_line_id)) l.parent_line_id = null;
      month = parent.month;
    }
    if (old) {
      await t.run('UPDATE plans SET month = ?, parent_id = ?, period_from = ?, period_to = ?, remarks = ?, status = ? WHERE id = ?', [month, parent ? parent.id : null, from, to, str(b.remarks, 400),
        kind === 'confirmed' ? 'draft' : old.status, old.id]);
      await t.run('DELETE FROM plan_lines WHERE plan_id = ?', [old.id]);
    }
    const pid = old ? old.id : (await t.run(`INSERT INTO plans (doc_no, kind, month, parent_id, period_from, period_to, status, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      [kind === 'tentative' ? await nextNo(t, 'pln_seq', 'PLN-', 'plans', 'doc_no') : await nextNo(t, 'cpl_seq', 'CPL-', 'plans', 'doc_no'), kind, month, parent ? parent.id : null, from, to,
        kind === 'tentative' ? 'active' : 'draft', str(b.remarks, 400), user.id, now()])).id;
    for (const l of lines) await t.run('INSERT INTO plan_lines (plan_id, parent_line_id, sku_id, product_id, ctn, pcs, remarks) VALUES (?,?,?,?,?,?,?)', [pid, l.parent_line_id, l.sku_id, l.product_id, l.ctn, l.pcs, l.remarks]);
    const p = await t.get('SELECT doc_no FROM plans WHERE id = ?', [pid]);
    await log(t, user, old ? 'plan_changed' : 'plan_made', `${p.doc_no} · ${kind} · ${month}${from ? ` · ${from} to ${to}` : ''} · ${lines.length} SKU(s), ${lines.reduce((a, l) => a + l.pcs, 0)} pcs`);
    return pid;
  }
  app.post('/api/proc/plans', auth, need('plan_make'), wrap(async (req, res) => res.json({ id: await db.tx((t) => savePlan(t, req.user, req.body, null)) })));
  app.put('/api/proc/plans/:id', auth, need('plan_make'), wrap(async (req, res) => {
    const p = await db.get('SELECT * FROM plans WHERE id = ?', [id(req.params.id)]);
    if (!p) return res.status(404).json({ error: 'Not found' });
    if (p.cancelled_at) throw bad('This plan is cancelled');
    if (p.kind === 'confirmed' && !['draft', 'returned'].includes(p.status)) throw bad('A confirmed plan can be changed only before it is sent, or after it is sent back');
    res.json({ id: await db.tx((t) => savePlan(t, req.user, req.body, p)) });
  }));
  app.post('/api/proc/plans/:id/:action', auth, wrap(async (req, res, next) => {
    const action = req.params.action;
    if (!['send', 'approve', 'return', 'cancel', 'close'].includes(action)) return next();
    const p = await db.get('SELECT * FROM plans WHERE id = ?', [id(req.params.id)]);
    if (!p) return res.status(404).json({ error: 'Not found' });
    if (p.cancelled_at) throw bad('This plan is cancelled');
    const note = str(req.body.note, 300);
    await db.tx(async (t) => {
      if (action === 'send') {
        if (!can(req.user, 'plan_make')) throw bad('Only the Super Admins make plans', 403);
        if (p.kind !== 'confirmed' || !['draft', 'returned'].includes(p.status)) throw bad('Only a confirmed plan in draft can be sent');
        await t.run("UPDATE plans SET status = 'sent', sent_at = ? WHERE id = ?", [now(), p.id]);
      } else if (action === 'approve' || action === 'return') {
        if (!can(req.user, 'plan_approve') && !(await canApprove(t, req.user, 'plan'))) throw bad('Only the GM Operations approves plans', 403);
        if (p.status !== 'sent') throw bad('This plan has not been sent for approval');
        if (action === 'return' && note.length < 3) throw bad('Write why it is sent back');
        await t.run('UPDATE plans SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?', [action === 'approve' ? 'approved' : 'returned', req.user.id, now(), note, p.id]);
      } else if (action === 'close') {
        if (!can(req.user, 'plan_make')) throw bad('Only the Super Admins close plans', 403);
        await t.run("UPDATE plans SET status = 'closed' WHERE id = ?", [p.id]);
      } else {
        if (!can(req.user, 'plan_make')) throw bad('Only the Super Admins cancel plans', 403);
        if (note.length < 3) throw bad('Write the reason');
        if (await t.get("SELECT 1 AS x FROM stock_docs d JOIN allotments a ON a.id = d.allotment_id WHERE a.plan_id = ? AND d.status != 'cancelled'", [p.id])) throw bad('Material has been issued against this plan. Cancel those issue slips first.');
        if (p.kind === 'tentative' && await t.get("SELECT 1 AS x FROM plans WHERE parent_id = ? AND cancelled_at IS NULL AND status IN ('sent','approved')", [p.id])) throw bad('Confirmed plans taken from this plan are sent or approved. Cancel them first.');
        await t.run('UPDATE plans SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, status = ? WHERE id = ?', [now(), req.user.id, note, 'cancelled', p.id]);
        await t.run('UPDATE allotments SET cancelled_at = ? WHERE plan_id = ? AND cancelled_at IS NULL', [now(), p.id]);
      }
      await log(t, req.user, 'plan_' + action, `${p.doc_no}${note ? ' · ' + note : ''}`);
    });
    res.json({ ok: true });
  }));
  // Shift allotment of an approved confirmed plan: date + shift + line + pcs, never more than the plan line.
  app.post('/api/proc/plans/:id/allot', auth, wrap(async (req, res) => {
    if (!can(req.user, 'plan_approve') && !(await canApprove(db, req.user, 'plan'))) throw bad('Only the GM Operations allots shifts', 403);
    const p = await planFull(db, id(req.params.id));
    if (!p || p.kind !== 'confirmed') return res.status(404).json({ error: 'Not found' });
    if (p.status !== 'approved') throw bad('Approve the plan first, then allot it to shifts');
    const shifts = (await db.all('SELECT name FROM shifts WHERE active = 1')).map(s => s.name);
    const add = [];
    for (const [n, a] of (Array.isArray(req.body.lines) ? req.body.lines.slice(0, 200) : []).entries()) {
      const l = p.lines.find(x => x.id === id(a.plan_line_id)); if (!l) throw bad(`Row ${n + 1}: choose the SKU of this plan`);
      const pcs = qty(a.pcs, `Row ${n + 1}: pcs`, 1e9, true); if (!pcs) continue;
      const d = dateOrNull(a.date, `Row ${n + 1}: date`); if (!d) throw bad(`Row ${n + 1}: choose the date`);
      if (!shifts.includes(str(a.shift, 20))) throw bad(`Row ${n + 1}: choose the shift`);
      const m = await db.get('SELECT id FROM machines WHERE id = ? AND active = 1', [id(a.machine_id)]); if (!m) throw bad(`Row ${n + 1}: choose the line`);
      add.push({ l, pcs, d, shift: str(a.shift, 20), machine_id: m.id, remarks: str(a.remarks, 120) });
    }
    if (!add.length) throw bad('Enter at least one shift with pcs');
    for (const l of p.lines) {
      const more = add.filter(a => a.l.id === l.id).reduce((x, a) => x + a.pcs, 0);
      if (l.allotted + more > l.pcs + 1e-6) throw bad(`${l.sku_code}: allotted ${l.allotted + more} pcs is more than the confirmed ${l.pcs} pcs`);
    }
    await db.tx(async (t) => {
      for (const a of add) await t.run('INSERT INTO allotments (plan_id, plan_line_id, alot_date, shift, machine_id, pcs, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [p.id, a.l.id, a.d, a.shift, a.machine_id, a.pcs, a.remarks, req.user.id, now()]);
      await log(t, req.user, 'shift_allotted', `${p.doc_no} · ${add.map(a => `${a.l.sku_code} ${a.d} ${a.shift} ${a.pcs}`).join(', ')}`.slice(0, 900));
    });
    res.json({ ok: true });
  }));
  app.post('/api/proc/allotments/:id/cancel', auth, wrap(async (req, res) => {
    if (!can(req.user, 'plan_approve') && !(await canApprove(db, req.user, 'plan'))) throw bad('Only the GM Operations changes shift allotments', 403);
    const a = await db.get('SELECT a.*, p.doc_no FROM allotments a JOIN plans p ON p.id = a.plan_id WHERE a.id = ?', [id(req.params.id)]);
    if (!a || a.cancelled_at) return res.status(404).json({ error: 'Not found' });
    if (await db.get("SELECT 1 AS x FROM stock_docs WHERE allotment_id = ? AND status != 'cancelled'", [a.id])) throw bad('Material was issued against this shift. Cancel those issue slips first.');
    await db.run('UPDATE allotments SET cancelled_at = ? WHERE id = ?', [now(), a.id]);
    await log(db, req.user, 'allotment_removed', `${a.doc_no} · ${a.alot_date} ${a.shift} ${a.pcs} pcs`);
    res.json({ ok: true });
  }));
  // Open shift allotments (for the issue slip): by date / line.
  app.get('/api/proc/allotments', auth, needAny('issue', 'stock_move', 'plan_view', 'plan_approve', 'prr'), wrap(async (req, res) => {
    const where = ['a.cancelled_at IS NULL', "p.status = 'approved'"], prm = [];
    if (isDate(str(req.query.from, 10))) { where.push('a.alot_date >= ?'); prm.push(req.query.from); }
    if (isDate(str(req.query.to, 10))) { where.push('a.alot_date <= ?'); prm.push(req.query.to); }
    if (id(req.query.machine_id)) { where.push('a.machine_id = ?'); prm.push(id(req.query.machine_id)); }
    res.json(await db.all(`SELECT a.*, p.doc_no AS plan_no, m.name AS machine, k.code AS sku_code, k.brand, pr.name AS product_name, pr.size
      FROM allotments a JOIN plans p ON p.id = a.plan_id JOIN plan_lines pl ON pl.id = a.plan_line_id LEFT JOIN skus k ON k.id = pl.sku_id
      LEFT JOIN products pr ON pr.id = pl.product_id LEFT JOIN machines m ON m.id = a.machine_id WHERE ${where.join(' AND ')} ORDER BY a.alot_date DESC, a.shift, m.name LIMIT 300`, prm));
  }));
  // Indent from a tentative plan: what is still to be made × BOM, less stock in hand and near the machines.
  // Size of a roll material = GSM × width (mm), from the BOM line or a lot / PO / indent line's details.
  const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
  const sizeOf = (a) => ({ gsm: num(a && a.gsm), width: num(a && a.width) });
  const sizeText = (z) => (z.gsm || z.width ? `${z.gsm ? z.gsm + ' GSM' : ''}${z.gsm && z.width ? ' × ' : ''}${z.width ? z.width + ' mm' : ''}` : '');
  // Does a lot / line of size b count for a need of size z? A need without size takes every size; details without size count only when the material has one size.
  const fits = (z, b, oneSize) => (!z.gsm && !z.width) || (!b.gsm && !b.width ? oneSize : (!z.gsm || z.gsm === b.gsm) && (!z.width || z.width === b.width));
  app.get('/api/proc/plans/:id/indent-suggest', auth, needAny('indent', 'plan_view', 'plan_make'), wrap(async (req, res) => {
    const p = await planFull(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    // Need per material and size: each SKU's pcs × its product's BOM line (with wastage).
    const need = new Map();
    for (const l of p.lines) {
      const left = Number(l.pcs) || 0;
      for (const b of await db.all('SELECT b.material_id, b.qty_per_1000, b.wastage_pct, b.gsm, b.width_mm, b.width_m, m.name, m.unit FROM bom_lines b JOIN materials m ON m.id = b.material_id WHERE b.product_id = ?', [l.product_id || 0])) {
        const q = left * (Number(b.qty_per_1000) || 0) / 1000 * (1 + (Number(b.wastage_pct) || 0) / 100);
        const z = { gsm: num(b.gsm), width: Number(b.width_m) > 0 ? Math.round(Number(b.width_m) * 1000) : num(b.width_mm) }, key = `${b.material_id}|${z.gsm || ''}|${z.width || ''}`;
        const o = need.get(key) || { material_id: b.material_id, name: b.name, unit: b.unit, size: z, size_text: sizeText(z), need: 0, by_sku: [] };
        o.need += q; o.by_sku.push({ sku_code: l.sku_code, pcs: left, qty: round3(q) }); need.set(key, o);
      }
    }
    const mats = [...new Set([...need.values()].map(o => o.material_id))];
    const cache = new Map();
    for (const mid of mats) {
      const items = await db.all(`SELECT i.id, i.qc_status, gl.attrs AS lot_attrs, i.attrs, s.name AS supplier, (SELECT COALESCE(SUM(qty),0) FROM rm_ledger WHERE stock_item_id = i.id) AS bal,
          (SELECT COALESCE(SUM(-qty),0) FROM rm_ledger WHERE stock_item_id = i.id AND ref_type IN ('issue','return','rm_issue','rm_return')) AS out_net
        FROM stock_items i LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id LEFT JOIN grns g ON g.id = i.grn_id LEFT JOIN suppliers s ON s.id = g.supplier_id WHERE i.material_id = ? AND i.qc_status IN ('accepted','pending','hold')`, [mid]);
      for (const it of items) it.z = sizeOf({ ...J(it.attrs, {}), ...J(it.lot_attrs, {}) });
      const pos = await db.all(`SELECT pl.id, pl.qty, pl.attrs, (SELECT COALESCE(SUM(i.qty_in),0) FROM stock_items i JOIN grn_lines gl ON gl.id = i.grn_line_id WHERE gl.po_line_id = pl.id AND i.parent_id IS NULL AND i.qc_status != 'cancelled') AS recd
        FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id WHERE pl.material_id = ? AND p.cancelled_at IS NULL AND p.closed_at IS NULL AND p.status IN ('draft','issued','confirmed','part_received')`, [mid]);
      for (const x of pos) { x.z = sizeOf(J(x.attrs, {})); x.open = Math.max(0, Number(x.qty) - Number(x.recd)); }
      // Already indented and not yet on a PO: pending indents + the approved part not ordered.
      const inds = await db.all(`SELECT l.attrs, CASE WHEN i.status = 'pending' THEN l.qty ELSE COALESCE(l.approved_qty, l.qty) -
          (SELECT COALESCE(SUM(pl.qty),0) FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id WHERE pl.indent_line_id = l.id AND p.cancelled_at IS NULL) END AS q
        FROM indent_lines l JOIN indents i ON i.id = l.indent_id WHERE l.material_id = ? AND i.status IN ('pending','approved','part_ordered')`, [mid]);
      for (const x of inds) x.z = sizeOf(J(x.attrs, {}));
      cache.set(mid, { items, pos, inds, near: await nearMachine(db, mid, todayIST()), oneSize: [...need.values()].filter(o => o.material_id === mid).length === 1 });
    }
    const out = [];
    for (const o of need.values()) {
      const C = cache.get(o.material_id), ok = (b) => fits(o.size, b, C.oneSize);
      const mine = C.items.filter(it => ok(it.z));
      const free = mine.filter(it => it.qc_status === 'accepted').reduce((a, it) => a + Number(it.bal), 0), qc = mine.filter(it => it.qc_status !== 'accepted').reduce((a, it) => a + Number(it.bal), 0);
      // Stock by vendor (supplier) for this size.
      const bySup = new Map(); for (const it of mine) if (it.qc_status === 'accepted' && Number(it.bal) > 0.0005) bySup.set(it.supplier || 'Opening / no supplier', (bySup.get(it.supplier || 'Opening / no supplier') || 0) + Number(it.bal));
      // Near the machine: the material's figure shared out by what each size has out at the machines.
      const outAll = C.items.reduce((a, it) => a + Math.max(0, Number(it.out_net)), 0), outMine = mine.reduce((a, it) => a + Math.max(0, Number(it.out_net)), 0);
      const near = C.oneSize || (!o.size.gsm && !o.size.width) ? C.near : outAll > 0 ? round3(C.near * outMine / outAll) : 0;
      const onOrder = C.pos.filter(x => ok(x.z)).reduce((a, x) => a + x.open, 0);
      const indented = round3(Math.max(0, C.inds.filter(x => ok(x.z)).reduce((a, x) => a + Number(x.q), 0)));
      const short = Math.max(0, o.need - free - qc - near - onOrder);
      out.push({ ...o, need: round3(o.need), stock: round3(free), in_qc: round3(qc), near_machine: round3(near), on_order: round3(onOrder), short: round3(short), indented,
        suggest: round3(Math.max(0, short - indented)), stock_by_supplier: [...bySup].map(([name, q]) => ({ name, qty: round3(q) })).sort((a, b) => b.qty - a.qty),
        attrs: { ...(o.size.gsm ? { gsm: o.size.gsm } : {}), ...(o.size.width ? { width: o.size.width } : {}) } });
    }
    const noBom = p.lines.filter(l => !l.product_id).map(l => l.sku_code);
    res.json({ plan: { id: p.id, doc_no: p.doc_no, kind: p.kind, month: p.month, total_pcs: p.total_pcs, period_from: p.period_from }, no_bom: noBom,
      lines: out.sort((a, b) => a.name.localeCompare(b.name) || (a.size.gsm || 0) - (b.size.gsm || 0) || (a.size.width || 0) - (b.size.width || 0)) });
  }));
  // Material near a machine on a date: issued − returned (direct slips and production-order slips) − consumed in production reports.
  async function nearMachine(q, materialId, date, machineId = null) {
    const iss = Number((await q.get(`SELECT COALESCE(SUM(-l.qty),0) AS q FROM rm_ledger l JOIN stock_items i ON i.id = l.stock_item_id
      ${machineId ? "LEFT JOIN stock_docs d ON d.id = l.ref_id AND l.ref_type IN ('issue','return') LEFT JOIN movements mv ON mv.id = l.ref_id AND l.ref_type IN ('rm_issue','rm_return') LEFT JOIN slips s ON s.id = mv.order_id" : ''}
      WHERE i.material_id = ? AND l.ref_type IN ('issue','return','rm_issue','rm_return') AND l.doc_date <= ? ${machineId ? 'AND COALESCE(d.machine_id, s.machine_id) = ' + Number(machineId) : ''}`, [materialId, date])).q) || 0;
    const used = Number((await q.get(`SELECT COALESCE(SUM(fl.kg),0) AS q FROM floor_lines fl JOIN floor_docs f ON f.id = fl.doc_id
      WHERE f.kind = 'prod_report' AND f.cancelled_at IS NULL AND fl.role = 'rm' AND fl.material_id = ? AND f.doc_date <= ? ${machineId ? 'AND f.machine_id = ' + Number(machineId) : ''}`, [materialId, date])).q) || 0;
    return round3(iss - used);
  }
  deps.nearMachine = nearMachine;
}

module.exports = { register, APPROVAL_KINDS };
