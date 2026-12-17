// Shop floor (17-12-2026), from the Claude Doc "Mumuksh ERP – end-to-end process flow", Steps 9–14:
//   production report window (PRR-): shift details, SKU-wise TPC / GPC / B / C + start-up waste, downtime (into the downtime log), RM consumed
//   packing report (PKR-): checks B and C, GPC split into packed cartons (packing hold), bulk and sorting (kg → pcs with the SKU weight)
//   manual packing (MPK-): bulk → A cartons, B unpacked → B cartons;  sorting (SOR-): sorting stock → A (bulk) / B / C
//   C grade check (CCK-) by a separate person;  scrap entry (SCR-) by type;  bales (BLM-) with one running number;  bale moves (BLT-)
// Finished goods and loose C grade are kept in fg_ledger; scrap by type and bales in yard_ledger. Everything can be seen as on any date.

const FLOOR = {
  prod_report: { prefix: 'PRR-', seq: 'prr_seq', label: 'Production report' },
  pack_report: { prefix: 'PKR-', seq: 'pkr_seq', label: 'Packing report' },
  manual_pack: { prefix: 'MPK-', seq: 'mpk_seq', label: 'Manual packing' },
  sort: { prefix: 'SOR-', seq: 'sor_seq', label: 'Sorting' },
  c_check: { prefix: 'CCK-', seq: 'cck_seq', label: 'C grade check' },
  scrap: { prefix: 'SCR-', seq: 'scr_seq', label: 'Scrap entry' },
  bale: { prefix: 'BLM-', seq: 'blm_seq', label: 'Bales made' },
  bale_move: { prefix: 'BLT-', seq: 'blt_seq', label: 'Bales moved' },
};
const GRADE_UNIT = { A: 'pcs', B: 'pcs', BULK: 'pcs', SORT: 'pcs', BLOOSE: 'pcs', C: 'kg', SCRAP: 'kg' };

function register(app, deps) {
  const { db, auth, need, wrap, bad, log, str, isDate, now, todayIST, nextNo, qty, round3, can } = deps;
  const needAny = (...perms) => (req, res, next) => (perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." }));
  const J = (txt, d) => { try { const v = JSON.parse(txt || ''); return v ?? d; } catch { return d; } };
  const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const nameOf = async (uid) => (uid ? ((await db.get('SELECT name, username FROM users WHERE id = ?', [uid])) || {}).name || '' : '');
  const ready = (async () => {
    for (const k of [...Object.values(FLOOR).map(f => f.seq), 'bale_no_seq']) await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [k, '0']);
  })();
  app.use('/api/floor', (req, res, next) => ready.then(() => next(), next));
  const dateOk = (v, user) => {
    const d = str(v, 10) || todayIST();
    if (!isDate(d) || d > todayIST()) throw bad('Choose the date (not in the future)');
    if ((Date.parse(todayIST()) - Date.parse(d)) / 864e5 > 7 && !user.is_super && !can(user, 'prr_edit')) throw bad('Entries older than 7 days need someone who can correct reports');
    return d;
  };
  const loc = async (t, v, label) => { const l = await t.get('SELECT * FROM inv_locations WHERE id = ? AND active = 1', [id(v)]); if (!l) throw bad(`Choose ${label}`); return l; };
  const skuOf = async (t, v, label) => {
    const k = await t.get('SELECT k.*, p.name AS product_name, p.size, p.std_weight_g FROM skus k LEFT JOIN products p ON p.id = k.product_id WHERE k.id = ?', [id(v)]);
    if (!k) throw bad(`${label}: choose the Brand / SKU`); return k;
  };
  const prodOf = async (t, v, label) => { const p = await t.get('SELECT * FROM products WHERE id = ?', [id(v)]); if (!p) throw bad(`${label}: choose the product`); return p; };
  const pcsOf = (k, ctn, pkt, pcs, label) => {
    if ((ctn && !(k.pcs_per_pkt && k.pkt_per_ctn)) || (pkt && !k.pcs_per_pkt)) throw bad(`${label || k.code}: set its pack size (BOM master → Brand / SKU: pcs in 1 packet, packets in 1 carton)`);
    return Math.round((ctn || 0) * (k.pkt_per_ctn || 0) * (k.pcs_per_pkt || 0) + (pkt || 0) * (k.pcs_per_pkt || 0) + (pcs || 0));
  };
  // kg → pcs with the product's standard weight (BOM master, grams per piece).
  const kgToPcs = (p, kg, label) => { if (!kg) return 0; const g = Number(p.std_weight_g); if (!(g > 0)) throw bad(`${label}: set the standard weight (g per pc) of ${p.name} ${p.size || ''} in the BOM master to turn kg into pcs`); return Math.round(kg * 1000 / g); };
  const postFg = (t, k, l, q, d) => (q ? t.run('INSERT INTO fg_ledger (grade, sku_id, product_id, location_id, qty, ref_type, ref_id, ref_no, doc_date, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [k.grade, k.sku_id || null, k.product_id || null, l, round3(q), 'floor', d.id, d.doc_no, d.doc_date, now()]) : null);
  const postYard = (t, k, l, kg, d) => (kg ? t.run('INSERT INTO yard_ledger (kind, scrap_type_id, product_id, bale_id, location_id, kg, ref_type, ref_id, ref_no, doc_date, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [k.kind, k.scrap_type_id || null, k.product_id || null, k.bale_id || null, l, round3(kg), 'floor', d.id, d.doc_no, d.doc_date, now()]) : null);
  async function checkFg(t, refType, refId) {
    for (const k of await t.all('SELECT DISTINCT grade, sku_id, product_id, location_id FROM fg_ledger WHERE ref_type = ? AND ref_id = ?', [refType, refId])) {
      const b = Number((await t.get('SELECT COALESCE(SUM(qty),0) AS b FROM fg_ledger WHERE grade = ? AND COALESCE(sku_id,0) = ? AND COALESCE(product_id,0) = ? AND location_id = ?', [k.grade, k.sku_id || 0, k.product_id || 0, k.location_id])).b) || 0;
      if (b < -1e-6) {
        const what = k.sku_id ? (await t.get('SELECT code FROM skus WHERE id = ?', [k.sku_id]) || {}).code : (await t.get("SELECT name || ' ' || size AS n FROM products WHERE id = ?", [k.product_id || 0]) || {}).n;
        const l = (await t.get('SELECT name FROM inv_locations WHERE id = ?', [k.location_id]) || {}).name;
        throw bad(`Not enough stock: ${k.grade === 'SORT' ? 'sorting stock' : k.grade === 'BLOOSE' ? 'B grade (unpacked)' : k.grade} ${what || ''} at ${l} would go to ${round3(b)} ${GRADE_UNIT[k.grade]}`);
      }
    }
  }
  async function checkYard(t, refType, refId) {
    for (const k of await t.all('SELECT DISTINCT kind, scrap_type_id, bale_id, location_id FROM yard_ledger WHERE ref_type = ? AND ref_id = ?', [refType, refId])) {
      const b = Number((await t.get('SELECT COALESCE(SUM(kg),0) AS b FROM yard_ledger WHERE kind = ? AND COALESCE(scrap_type_id,0) = ? AND COALESCE(bale_id,0) = ? AND location_id = ?', [k.kind, k.scrap_type_id || 0, k.bale_id || 0, k.location_id])).b) || 0;
      if (b < -1e-6) {
        const what = k.bale_id ? 'bale ' + ((await t.get('SELECT bale_no FROM bales WHERE id = ?', [k.bale_id])) || {}).bale_no : (await t.get('SELECT name FROM scrap_types WHERE id = ?', [k.scrap_type_id || 0]) || {}).name;
        throw bad(`Not enough ${what || 'scrap'} at this godown (would go to ${round3(b)} kg)`);
      }
    }
  }
  deps.floorChecks = { checkFg, checkYard };
  async function newDoc(t, kind, user, b, extra = {}) {
    const K = FLOOR[kind];
    const no = await nextNo(t, K.seq, K.prefix, 'floor_docs', 'doc_no');
    const r = await t.run(`INSERT INTO floor_docs (doc_no, kind, doc_date, shift, machine_id, ref_doc_id, location_id, to_location_id, person, data, remarks, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, kind, extra.date, extra.shift || '', extra.machine_id || null, extra.ref_doc_id || null, extra.location_id || null, extra.to_location_id || null,
      str(b.person, 80), JSON.stringify(extra.data || {}), str(b.remarks, 400), user.id, now()]);
    return { id: r.id, doc_no: no, doc_date: extra.date };
  }
  const addLine = (t, d, l) => t.run(`INSERT INTO floor_lines (doc_id, role, sku_id, product_id, material_id, scrap_type_id, bale_id, ctn, pkt, pcs, kg, data) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [d.id, l.role || 'out', l.sku_id || null, l.product_id || null, l.material_id || null, l.scrap_type_id || null, l.bale_id || null, l.ctn || 0, l.pkt || 0, l.pcs || 0, l.kg || 0, JSON.stringify(l.data || {})]);

  async function docFull(q, did) {
    const d = await q.get(`SELECT f.*, m.name AS machine, l.name AS location_name, tl.name AS to_location_name, r.doc_no AS ref_doc_no, r.kind AS ref_kind
      FROM floor_docs f LEFT JOIN machines m ON m.id = f.machine_id LEFT JOIN inv_locations l ON l.id = f.location_id LEFT JOIN inv_locations tl ON tl.id = f.to_location_id
      LEFT JOIN floor_docs r ON r.id = f.ref_doc_id WHERE f.id = ?`, [did]);
    if (!d) return null;
    d.data = J(d.data, {});
    d.lines = (await q.all(`SELECT fl.*, k.code AS sku_code, k.brand, k.pcs_per_pkt, k.pkt_per_ctn, p.name AS product_name, p.size, p.std_weight_g, mt.name AS material_name, mt.unit, st.name AS scrap_type, b.bale_no
      FROM floor_lines fl LEFT JOIN skus k ON k.id = fl.sku_id LEFT JOIN products p ON p.id = COALESCE(fl.product_id, k.product_id) LEFT JOIN materials mt ON mt.id = fl.material_id
      LEFT JOIN scrap_types st ON st.id = fl.scrap_type_id LEFT JOIN bales b ON b.id = fl.bale_id WHERE fl.doc_id = ? ORDER BY fl.id`, [d.id])).map(l => ({ ...l, data: J(l.data, {}) }));
    if (d.kind === 'prod_report') d.stops = await q.all(`SELECT s.*, f.name AS fault_name, f.category AS fault_category FROM downtime_stops s LEFT JOIN faults f ON f.no = s.fault_no
      WHERE s.report_id = ? AND s.deleted_at IS NULL ORDER BY s.start_time`, [d.id]);
    d.used_by = await q.all("SELECT id, doc_no, kind FROM floor_docs WHERE ref_doc_id = ? AND cancelled_at IS NULL", [d.id]);
    d.created_by_name = await nameOf(d.created_by); d.edited_by_name = await nameOf(d.edited_by); d.cancelled_by_name = await nameOf(d.cancelled_by);
    return d;
  }
  app.get('/api/floor/docs', auth, needAny('prr_view', 'prr', 'pack_view', 'pack', 'ccheck', 'yard'), wrap(async (req, res) => {
    const where = ['1=1'], p = [];
    const kinds = String(req.query.kind || '').split(',').filter(k => FLOOR[k]);
    if (kinds.length) { where.push(`f.kind IN (${kinds.map(() => '?').join(',')})`); p.push(...kinds); }
    if (isDate(str(req.query.from, 10))) { where.push('f.doc_date >= ?'); p.push(req.query.from); }
    if (isDate(str(req.query.to, 10))) { where.push('f.doc_date <= ?'); p.push(req.query.to); }
    if (id(req.query.machine_id)) { where.push('f.machine_id = ?'); p.push(id(req.query.machine_id)); }
    if (req.query.open) where.push('f.cancelled_at IS NULL');
    const rows = await db.all(`SELECT f.*, m.name AS machine, l.name AS location_name, tl.name AS to_location_name, r.doc_no AS ref_doc_no,
        (SELECT COUNT(*) FROM floor_lines x WHERE x.doc_id = f.id) AS line_count
      FROM floor_docs f LEFT JOIN machines m ON m.id = f.machine_id LEFT JOIN inv_locations l ON l.id = f.location_id LEFT JOIN inv_locations tl ON tl.id = f.to_location_id
      LEFT JOIN floor_docs r ON r.id = f.ref_doc_id WHERE ${where.join(' AND ')} ORDER BY f.doc_date DESC, f.id DESC LIMIT 400`, p);
    res.json(rows.map(r => ({ ...r, data: J(r.data, {}) })));
  }));
  app.get('/api/floor/docs/:id', auth, needAny('prr_view', 'prr', 'pack_view', 'pack', 'ccheck', 'yard'), wrap(async (req, res) => {
    const d = await docFull(db, id(req.params.id));
    if (!d) return res.status(404).json({ error: 'Not found' });
    res.json(d);
  }));
  app.post('/api/floor/docs/:id/cancel', auth, wrap(async (req, res) => {
    const d = await docFull(db, id(req.params.id));
    if (!d) return res.status(404).json({ error: 'Not found' });
    if (!can(req.user, d.kind === 'prod_report' ? 'prr_cancel' : 'floor_cancel')) throw bad("You don't have access to this. Ask the admin.", 403);
    if (d.cancelled_at) throw bad('Already cancelled');
    if (d.used_by.length) throw bad(`${d.used_by.map(x => x.doc_no).join(', ')} refer to this. Cancel them first.`);
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      if (d.kind === 'bale') for (const l of d.lines) {
        const b = await t.get('SELECT * FROM bales WHERE id = ?', [l.bale_id]);
        if (b && b.status !== 'in_stock') throw bad(`Bale ${b.bale_no} is ${b.status}; it can't be undone`);
        if (await t.get("SELECT 1 AS x FROM yard_ledger WHERE bale_id = ? AND NOT (ref_type = 'floor' AND ref_id = ?)", [l.bale_id, d.id])) throw bad(`Bale ${b.bale_no} has been moved since. Cancel the move first.`);
        await t.run("UPDATE bales SET status = 'cancelled' WHERE id = ?", [l.bale_id]);
      }
      await t.run("DELETE FROM fg_ledger WHERE ref_type = 'floor' AND ref_id = ?", [d.id]);
      await t.run("DELETE FROM yard_ledger WHERE ref_type = 'floor' AND ref_id = ?", [d.id]);
      // Taking a document's stock back out may leave something below zero (e.g. cartons already transferred).
      await recheckAfterCancel(t, d);
      if (d.kind === 'prod_report') await t.run('UPDATE downtime_stops SET deleted_at = ?, deleted_by = ? WHERE report_id = ? AND deleted_at IS NULL', [now(), req.user.id, d.id]);
      await t.run('UPDATE floor_docs SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?', [now(), req.user.id, reason, d.id]);
      await log(t, req.user, 'floor_cancelled', `${d.doc_no} · ${reason}`);
    });
    res.json({ ok: true });
  }));
  // After a cancel: every stock key the document touched must still be ≥ 0.
  async function recheckAfterCancel(t, d) {
    const fgKeys = new Map(), yKeys = new Map();
    const dl = d.lines;
    const put = (m, k) => m.set(JSON.stringify(k), k);
    for (const l of dl) {
      for (const g of ['A', 'B', 'BULK', 'SORT', 'BLOOSE', 'C']) for (const L of [d.location_id, d.to_location_id].filter(Boolean)) put(fgKeys, { grade: g, sku_id: ['A', 'B'].includes(g) ? l.sku_id : null, product_id: l.product_id || null, location_id: L });
      if (l.scrap_type_id) for (const L of [d.location_id, d.to_location_id].filter(Boolean)) put(yKeys, { kind: 'SCRAP', scrap_type_id: l.scrap_type_id, bale_id: null, location_id: L });
    }
    for (const k of fgKeys.values()) {
      const b = Number((await t.get('SELECT COALESCE(SUM(qty),0) AS b FROM fg_ledger WHERE grade = ? AND COALESCE(sku_id,0) = ? AND COALESCE(product_id,0) = ? AND location_id = ?', [k.grade, k.sku_id || 0, k.product_id || 0, k.location_id])).b) || 0;
      if (b < -1e-6) throw bad(`Some of this stock has been used since (${k.grade} would go to ${round3(b)}). Cancel those entries first.`);
    }
    for (const k of yKeys.values()) {
      const b = Number((await t.get("SELECT COALESCE(SUM(kg),0) AS b FROM yard_ledger WHERE kind = 'SCRAP' AND scrap_type_id = ? AND location_id = ?", [k.scrap_type_id, k.location_id])).b) || 0;
      if (b < -1e-6) throw bad(`Some of this scrap has been baled or sold since. Cancel those first.`);
    }
  }

  // ================= Production report window =================
  // What a line issued and got back in one shift, per material (direct issue slips of that date + line + shift, and slips of production orders on that line and shift).
  async function shiftMoves(q, date, shift, machineId) {
    const rows = await q.all(`SELECT i.material_id, l.ref_type, SUM(l.qty) AS q FROM rm_ledger l JOIN stock_items i ON i.id = l.stock_item_id
      LEFT JOIN stock_docs d ON d.id = l.ref_id AND l.ref_type IN ('issue','return')
      LEFT JOIN movements mv ON mv.id = l.ref_id AND l.ref_type IN ('rm_issue','rm_return') LEFT JOIN slips s ON s.id = mv.order_id
      WHERE l.doc_date = ? AND ((l.ref_type IN ('issue','return') AND d.machine_id = ? AND (d.shift = ? OR d.shift = '') AND d.status = 'done')
        OR (l.ref_type IN ('rm_issue','rm_return') AND s.machine_id = ? AND s.shift = ?)) GROUP BY i.material_id, l.ref_type`, [date, machineId, shift, machineId, shift]);
    const out = new Map();
    for (const r of rows) {
      const o = out.get(r.material_id) || { issue: 0, return: 0 };
      if (r.ref_type === 'issue' || r.ref_type === 'rm_issue') o.issue = round3(o.issue - Number(r.q)); else o.return = round3(o.return + Number(r.q));
      out.set(r.material_id, o);
    }
    return out;
  }
  const bomOf = async (q, productId) => q.all('SELECT b.material_id, b.qty_per_1000, b.wastage_pct, m.name, m.unit FROM bom_lines b JOIN materials m ON m.id = b.material_id WHERE b.product_id = ? ORDER BY b.sort, b.id', [productId || 0]);
  // Everything the window needs to start: allotments, issues / returns, last closing near the machine, BOM, stops already logged.
  app.get('/api/floor/prod-report/prefill', auth, needAny('prr', 'prr_edit'), wrap(async (req, res) => {
    const date = str(req.query.date, 10), shift = str(req.query.shift, 20), mid = id(req.query.machine_id);
    if (!isDate(date) || !shift || !mid) return res.json({});
    const existing = await db.get("SELECT id, doc_no FROM floor_docs WHERE kind = 'prod_report' AND doc_date = ? AND shift = ? AND machine_id = ? AND cancelled_at IS NULL", [date, shift, mid]);
    const moves = await shiftMoves(db, date, shift, mid);
    const last = await db.get("SELECT id FROM floor_docs WHERE kind = 'prod_report' AND machine_id = ? AND cancelled_at IS NULL AND (doc_date < ? OR (doc_date = ? AND shift < ?)) ORDER BY doc_date DESC, id DESC", [mid, date, date, shift]);
    const lastClose = new Map();
    if (last) for (const l of await db.all("SELECT material_id, data FROM floor_lines WHERE doc_id = ? AND role = 'rm'", [last.id])) lastClose.set(l.material_id, Number(J(l.data, {}).closing) || 0);
    const mats = new Map();
    for (const [mId, m] of moves) mats.set(mId, { material_id: mId, issue: m.issue, return: m.return, opening: lastClose.get(mId) || 0 });
    for (const [mId, c] of lastClose) if (!mats.has(mId) && c) mats.set(mId, { material_id: mId, issue: 0, return: 0, opening: c });
    for (const m of mats.values()) Object.assign(m, await db.get('SELECT name, unit FROM materials WHERE id = ?', [m.material_id]));
    const allot = await db.all(`SELECT a.id, a.pcs, k.id AS sku_id, k.code AS sku_code, p.doc_no AS plan_no FROM allotments a JOIN plans p ON p.id = a.plan_id JOIN plan_lines pl ON pl.id = a.plan_line_id
      LEFT JOIN skus k ON k.id = pl.sku_id WHERE a.alot_date = ? AND a.shift = ? AND a.machine_id = ? AND a.cancelled_at IS NULL`, [date, shift, mid]);
    const stops = await db.all(`SELECT s.id, s.start_time, s.end_time, s.minutes, s.fault_no, f.name AS fault_name, s.operator, s.remarks, s.report_id FROM downtime_stops s LEFT JOIN faults f ON f.no = s.fault_no
      WHERE s.stop_date = ? AND s.shift = ? AND s.machine_id = ? AND s.deleted_at IS NULL ORDER BY s.start_time`, [date, shift, mid]);
    res.json({ existing, materials: [...mats.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))), allotments: allot, stops });
  }));
  app.get('/api/floor/bom/:productId', auth, needAny('prr', 'prr_view', 'pack'), wrap(async (req, res) => res.json(await bomOf(db, id(req.params.productId)))));
  const minutesOf = (a, b) => { const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); return ((h2 * 60 + m2) - (h1 * 60 + m1) + 1440) % 1440; };
  async function saveProdReport(t, user, b, old) {
    const date = old ? old.doc_date : dateOk(b.doc_date, user);
    const shift = old ? old.shift : str(b.shift, 20);
    const mid = old ? old.machine_id : id(b.machine_id);
    if (!old) {
      if (!(await t.get('SELECT 1 AS x FROM shifts WHERE name = ?', [shift]))) throw bad('Choose the shift');
      if (!mid || !(await t.get('SELECT 1 AS x FROM machines WHERE id = ?', [mid]))) throw bad('Choose the line');
      const dup = await t.get("SELECT doc_no FROM floor_docs WHERE kind = 'prod_report' AND doc_date = ? AND shift = ? AND machine_id = ? AND cancelled_at IS NULL", [date, shift, mid]);
      if (dup) throw bad(`${dup.doc_no} is already the production report of this line and shift. Open it to correct it.`);
    }
    // SKU-wise output. TPC = GPC + B + C (pcs). Sorting is not part of TPC; start-up waste is separate.
    const outs = [];
    for (const [n, l] of (Array.isArray(b.lines) ? b.lines.slice(0, 20) : []).entries()) {
      const label = `SKU line ${n + 1}`;
      const nums = ['tpc', 'gpc', 'b', 'c_pcs', 'startup_pcs'].reduce((o, k) => (o[k] = qty(l[k], `${label}: ${k.toUpperCase().replace('_', ' ')}`, 1e8, true), o), {});
      const ckg = qty(l.c_kg, `${label}: C kg`), skg = qty(l.startup_kg, `${label}: start-up waste kg`);
      if (![...Object.values(nums), ckg, skg].some(v => v)) continue;
      const k = await skuOf(t, l.sku_id, label);
      let c = nums.c_pcs; if (c === null && ckg && Number(k.std_weight_g) > 0) c = Math.round(ckg * 1000 / Number(k.std_weight_g));
      const sum = (nums.gpc || 0) + (nums.b || 0) + (c || 0);
      const tpc = nums.tpc === null ? sum : nums.tpc;
      if (Math.abs(tpc - sum) > 0) throw bad(`${k.code}: TPC ${tpc} is not GPC + B + C (${nums.gpc || 0} + ${nums.b || 0} + ${c || 0} = ${sum})`);
      outs.push({ k, data: { tpc, gpc: nums.gpc || 0, b: nums.b || 0, c_pcs: c || 0, c_kg: ckg || 0, startup_pcs: nums.startup_pcs || 0, startup_kg: skg || 0, allotment_id: id(l.allotment_id) } });
    }
    if (!outs.length) throw bad('Enter the output of at least one SKU (TPC, GPC, B, C)');
    // BOM × TPC per material.
    const bom = new Map();
    for (const o of outs) for (const x of await bomOf(t, o.k.product_id)) {
      const e = bom.get(x.material_id) || { std: 0, allow: 0, name: x.name, unit: x.unit };
      e.std += o.data.tpc * (Number(x.qty_per_1000) || 0) / 1000; e.allow += o.data.tpc * (Number(x.qty_per_1000) || 0) / 1000 * (1 + (Number(x.wastage_pct) || 0) / 100);
      bom.set(x.material_id, e);
    }
    const moves = await shiftMoves(t, date, shift, mid);
    const rmIn = new Map((Array.isArray(b.rm) ? b.rm : []).map(r => [id(r.material_id), r]));
    const rm = [];
    for (const mId of new Set([...bom.keys(), ...moves.keys(), ...[...rmIn.keys()].filter(Boolean)])) {
      const m = await t.get('SELECT id, name, unit FROM materials WHERE id = ?', [mId]); if (!m) continue;
      const r = rmIn.get(mId) || {}, mv = moves.get(mId) || { issue: 0, return: 0 }, bb = bom.get(mId) || { std: 0, allow: 0 };
      const opening = qty(r.opening, `${m.name}: opening at machine`) || 0, closing = qty(r.closing, `${m.name}: left at machine`) || 0;
      const net = round3(opening + mv.issue - mv.return - closing);
      if (net < -1e-6) throw bad(`${m.name}: opening + issue − return − left at machine is below zero (${net})`);
      const diff = round3(net - bb.std);
      rm.push({ m, kg: net, data: { opening, issue: mv.issue, return: mv.return, closing, net, bom: round3(bb.std), bom_allow: round3(bb.allow), diff, diff_pct: bb.std ? round3(diff / bb.std * 100) : null, remarks: str(r.remarks, 120) } });
    }
    // Stoppages: into the downtime log (one place), with this report's number.
    const stops = [];
    for (const [n, s] of (Array.isArray(b.stops) ? b.stops.slice(0, 60) : []).entries()) {
      const st = str(s.start_time, 5), en = str(s.end_time, 5);
      if (!st && !en && !s.fault_no) continue;
      if (!/^\d{2}:\d{2}$/.test(st) || !/^\d{2}:\d{2}$/.test(en)) throw bad(`Stop ${n + 1}: write the start and end time (HH:MM)`);
      const f = await t.get('SELECT no FROM faults WHERE no = ?', [Number(s.fault_no) || 0]); if (!f) throw bad(`Stop ${n + 1}: choose the fault`);
      stops.push({ st, en, fault: f.no, minutes: minutesOf(st, en), operator: str(s.operator, 80), remarks: str(s.remarks, 300) });
    }
    const details = {};
    for (const [k, v] of Object.entries(b.details && typeof b.details === 'object' ? b.details : {}).slice(0, 40)) details[str(k, 40)] = typeof v === 'number' ? v : str(v, 200);
    const data = { details, totals: outs.reduce((a, o) => { for (const k of ['tpc', 'gpc', 'b', 'c_pcs', 'c_kg', 'startup_pcs', 'startup_kg']) a[k] = round3((a[k] || 0) + o.data[k]); return a; }, {}),
      downtime_min: stops.reduce((a, s) => a + s.minutes, 0) };
    let d;
    if (old) {
      const reason = str(b.reason, 300); if (reason.length < 3) throw bad('Write why the report is corrected');
      await t.run('UPDATE floor_docs SET data = ?, person = ?, remarks = ?, edited_by = ?, edited_at = ? WHERE id = ?', [JSON.stringify(data), str(b.person, 80), str(b.remarks, 400), user.id, now(), old.id]);
      await t.run('DELETE FROM floor_lines WHERE doc_id = ?', [old.id]);
      await t.run('UPDATE downtime_stops SET deleted_at = ?, deleted_by = ? WHERE report_id = ? AND deleted_at IS NULL', [now(), user.id, old.id]);
      d = { id: old.id, doc_no: old.doc_no, doc_date: date };
      await log(t, user, 'prod_report_corrected', `${old.doc_no} · ${reason}`);
    } else d = await newDoc(t, 'prod_report', user, b, { date, shift, machine_id: mid, data });
    for (const o of outs) await addLine(t, d, { role: 'out', sku_id: o.k.id, product_id: o.k.product_id, pcs: o.data.tpc, kg: o.data.c_kg, data: o.data });
    for (const r of rm) await addLine(t, d, { role: 'rm', material_id: r.m.id, kg: r.kg, data: r.data });
    for (const s of stops) await t.run(`INSERT INTO downtime_stops (stop_date, shift, machine_id, fault_no, start_time, end_time, minutes, status, operator, remarks, source, report_id, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [date, shift, mid, s.fault, s.st, s.en, s.minutes, 'done', s.operator, s.remarks, 'prod_report', d.id, user.id, now()]);
    if (!old) await log(t, user, 'prod_report', `${d.doc_no} · ${date} ${shift} · TPC ${data.totals.tpc} GPC ${data.totals.gpc} B ${data.totals.b} C ${data.totals.c_pcs} · ${stops.length} stop(s)`);
    return d.id;
  }
  app.post('/api/floor/prod-report', auth, need('prr'), wrap(async (req, res) => res.json({ id: await db.tx((t) => saveProdReport(t, req.user, req.body, null)) })));
  app.put('/api/floor/prod-report/:id', auth, need('prr_edit'), wrap(async (req, res) => {
    const d = await db.get("SELECT * FROM floor_docs WHERE id = ? AND kind = 'prod_report'", [id(req.params.id)]);
    if (!d) return res.status(404).json({ error: 'Not found' });
    if (d.cancelled_at) throw bad('This report is cancelled');
    res.json({ id: await db.tx((t) => saveProdReport(t, req.user, req.body, d)) });
  }));

  // ================= Packing report =================
  app.post('/api/floor/pack-report', auth, need('pack'), wrap(async (req, res) => {
    const b = req.body;
    const out = await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const rep = id(b.ref_doc_id) ? await docFull(t, id(b.ref_doc_id)) : null;
      if (id(b.ref_doc_id) && (!rep || rep.kind !== 'prod_report' || rep.cancelled_at)) throw bad('Choose an open production report');
      if (rep && rep.used_by.some(x => x.kind === 'pack_report')) throw bad(`Production report ${rep.doc_no} already has a packing report (${rep.used_by.find(x => x.kind === 'pack_report').doc_no})`);
      const shift = rep ? rep.shift : str(b.shift, 20), mid = rep ? rep.machine_id : id(b.machine_id);
      if (!rep && (!shift || !mid)) throw bad('Choose the production report (or the line and shift)');
      const hold = await loc(t, b.hold_location_id, 'the packing hold (where packed cartons wait)');
      const loose = await loc(t, b.loose_location_id, 'where bulk, sorting, B and C grade are kept');
      const lines = [];
      for (const [n, l] of (Array.isArray(b.lines) ? b.lines.slice(0, 20) : []).entries()) {
        const label = `Line ${n + 1}`;
        const ctn = qty(l.ctn, label + ': cartons', 1e6, true) || 0, pkt = qty(l.pkt, label + ': packets', 1e7, true) || 0, pcs = qty(l.pcs, label + ': loose pcs', 1e8, true) || 0;
        const bulkKg = qty(l.bulk_kg, label + ': bulk kg') || 0, sortKg = qty(l.sort_kg, label + ': sorting kg') || 0, bPcs = qty(l.b_pcs, label + ': B grade pcs', 1e8, true) || 0, cKg = qty(l.c_kg, label + ': C grade kg') || 0;
        if (!ctn && !pkt && !pcs && !bulkKg && !sortKg && !bPcs && !cKg) continue;
        const k = await skuOf(t, l.sku_id, label);
        const p = await t.get('SELECT * FROM products WHERE id = ?', [k.product_id || 0]); if (!p) throw bad(`${k.code}: link it to a product in the BOM master`);
        const packed = pcsOf(k, ctn, pkt, pcs), bulk = kgToPcs(p, bulkKg, k.code + ' bulk'), sort = kgToPcs(p, sortKg, k.code + ' sorting');
        const r = rep ? rep.lines.filter(x => x.role === 'out' && x.sku_id === k.id).reduce((a, x) => ({ gpc: a.gpc + (x.data.gpc || 0), b: a.b + (x.data.b || 0), c_kg: a.c_kg + (x.data.c_kg || 0), c_pcs: a.c_pcs + (x.data.c_pcs || 0) }), { gpc: 0, b: 0, c_kg: 0, c_pcs: 0 }) : null;
        const data = { packed_pcs: packed, bulk_kg: bulkKg, bulk_pcs: bulk, sort_kg: sortKg, sort_pcs: sort, b_pcs: bPcs, c_kg: cKg, std_weight_g: p.std_weight_g,
          report: r, diff: r ? { gpc: packed + bulk + sort - r.gpc, b: bPcs - r.b, c_kg: round3(cKg - r.c_kg) } : null };
        lines.push({ k, p, ctn, pkt, pcs, data });
      }
      if (!lines.length) throw bad('Enter at least one SKU: packed cartons, bulk, sorting, B or C');
      const d = await newDoc(t, 'pack_report', req.user, b, { date, shift, machine_id: mid, ref_doc_id: rep ? rep.id : null, location_id: hold.id, to_location_id: loose.id,
        data: { totals: lines.reduce((a, l) => { for (const x of ['packed_pcs', 'bulk_pcs', 'sort_pcs', 'b_pcs', 'c_kg']) a[x] = round3((a[x] || 0) + l.data[x]); a.ctn = (a.ctn || 0) + l.ctn; return a; }, {}) } });
      for (const l of lines) {
        await addLine(t, d, { role: 'out', sku_id: l.k.id, product_id: l.p.id, ctn: l.ctn, pkt: l.pkt, pcs: l.pcs, kg: l.data.c_kg, data: l.data });
        await postFg(t, { grade: 'A', sku_id: l.k.id, product_id: l.p.id }, hold.id, l.data.packed_pcs, d);
        await postFg(t, { grade: 'BULK', product_id: l.p.id }, loose.id, l.data.bulk_pcs, d);
        await postFg(t, { grade: 'SORT', product_id: l.p.id }, loose.id, l.data.sort_pcs, d);
        await postFg(t, { grade: 'BLOOSE', product_id: l.p.id }, loose.id, l.data.b_pcs, d);
        await postFg(t, { grade: 'C', product_id: l.p.id }, loose.id, l.data.c_kg, d);
      }
      await log(t, req.user, 'pack_report', `${d.doc_no}${rep ? ' · ' + rep.doc_no : ''} · ` + lines.map(l => `${l.k.code}: ${l.ctn} ctn, bulk ${l.data.bulk_pcs}, sorting ${l.data.sort_pcs}, B ${l.data.b_pcs}, C ${l.data.c_kg} kg`).join('; ').slice(0, 800));
      return { id: d.id, diffs: lines.filter(l => l.data.diff && (l.data.diff.gpc || l.data.diff.b || l.data.diff.c_kg)).map(l => ({ sku: l.k.code, ...l.data.diff })) };
    });
    res.json(out);
  }));

  // ================= Manual packing and sorting =================
  app.post('/api/floor/manual-pack', auth, need('pack'), wrap(async (req, res) => {
    const b = req.body;
    res.json({ id: await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const from = await loc(t, b.from_location_id, 'where the bulk / B grade is'), to = await loc(t, b.to_location_id, 'where the cartons go (FG godown)');
      const lines = [];
      for (const [n, l] of (Array.isArray(b.lines) ? b.lines.slice(0, 40) : []).entries()) {
        const src = l.source === 'BLOOSE' ? 'BLOOSE' : 'BULK';
        const ctn = qty(l.ctn, `Line ${n + 1}: cartons`, 1e6, true) || 0, pkt = qty(l.pkt, `Line ${n + 1}: packets`, 1e7, true) || 0, pcs = qty(l.pcs, `Line ${n + 1}: pcs`, 1e8, true) || 0;
        if (!ctn && !pkt && !pcs) continue;
        const k = await skuOf(t, l.sku_id, `Line ${n + 1}`);
        lines.push({ src, k, ctn, pkt, pcs, total: pcsOf(k, ctn, pkt, pcs) });
      }
      if (!lines.length) throw bad('Enter what was packed (SKU and cartons)');
      const d = await newDoc(t, 'manual_pack', req.user, b, { date, location_id: from.id, to_location_id: to.id, data: { total_ctn: lines.reduce((a, l) => a + l.ctn, 0) } });
      for (const l of lines) {
        await addLine(t, d, { role: l.src, sku_id: l.k.id, product_id: l.k.product_id, ctn: l.ctn, pkt: l.pkt, pcs: l.total, data: { source: l.src } });
        await postFg(t, { grade: l.src, product_id: l.k.product_id }, from.id, -l.total, d);
        await postFg(t, { grade: l.src === 'BLOOSE' ? 'B' : 'A', sku_id: l.k.id, product_id: l.k.product_id }, to.id, l.total, d);
      }
      await checkFg(t, 'floor', d.id);
      await log(t, req.user, 'manual_pack', `${d.doc_no} · ` + lines.map(l => `${l.k.code} ${l.ctn} ctn (${l.src === 'BLOOSE' ? 'B' : 'bulk'})`).join(', ').slice(0, 800));
      return d.id;
    }) });
  }));
  app.post('/api/floor/sort', auth, need('pack'), wrap(async (req, res) => {
    const b = req.body;
    res.json({ id: await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const at = await loc(t, b.location_id, 'where the sorting stock is');
      const p = await prodOf(t, b.product_id, 'Sorting');
      const taken = qty(b.taken_pcs, 'Pcs taken from sorting stock', 1e8, true) || 0;
      const a = qty(b.a_pcs, 'A grade pcs', 1e8, true) || 0, bb = qty(b.b_pcs, 'B grade pcs', 1e8, true) || 0, ckg = qty(b.c_kg, 'C grade kg') || 0;
      if (!taken) throw bad('Write how many pcs were taken from sorting stock');
      if (a + bb > taken) throw bad(`A + B (${a + bb}) is more than the pcs taken (${taken})`);
      const d = await newDoc(t, 'sort', req.user, b, { date, location_id: at.id, data: { taken, a, b: bb, c_kg: ckg, c_pcs_est: Number(p.std_weight_g) > 0 ? Math.round(ckg * 1000 / p.std_weight_g) : null } });
      await addLine(t, d, { role: 'out', product_id: p.id, pcs: taken, kg: ckg, data: { taken, a, b: bb, c_kg: ckg } });
      await postFg(t, { grade: 'SORT', product_id: p.id }, at.id, -taken, d);
      await postFg(t, { grade: 'BULK', product_id: p.id }, at.id, a, d);
      await postFg(t, { grade: 'BLOOSE', product_id: p.id }, at.id, bb, d);
      await postFg(t, { grade: 'C', product_id: p.id }, at.id, ckg, d);
      await checkFg(t, 'floor', d.id);
      const left = Number((await t.get("SELECT COALESCE(SUM(qty),0) AS b FROM fg_ledger WHERE grade = 'SORT' AND product_id = ? AND location_id = ?", [p.id, at.id])).b) || 0;
      await log(t, req.user, 'sorting', `${d.doc_no} · ${p.name} ${p.size || ''} · taken ${taken} → A ${a}, B ${bb}, C ${ckg} kg · left ${left}`);
      return d.id;
    }) });
  }));

  // ================= C grade check, scrap, bales =================
  app.post('/api/floor/c-check', auth, need('ccheck'), wrap(async (req, res) => {
    const b = req.body;
    res.json({ id: await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const rep = await docFull(t, id(b.ref_doc_id));
      if (!rep || !['pack_report', 'prod_report'].includes(rep.kind) || rep.cancelled_at) throw bad('Choose the packing (or production) report whose C grade you weighed');
      if (rep.created_by === req.user.id) throw bad('The C grade must be weighed and confirmed by a different person from the one who entered the report');
      if (rep.used_by.some(x => x.kind === 'c_check')) throw bad(`The C grade of ${rep.doc_no} is already checked (${rep.used_by.find(x => x.kind === 'c_check').doc_no})`);
      const at = await loc(t, rep.kind === 'pack_report' ? rep.to_location_id : b.location_id, 'where the C grade is kept');
      const lines = [];
      for (const [n, l] of (Array.isArray(b.lines) ? b.lines.slice(0, 20) : []).entries()) {
        const p = await prodOf(t, l.product_id, `Line ${n + 1}`);
        const w = qty(l.weighed_kg, `${p.name}: weighed kg`); if (w === null) continue;
        const rl = rep.lines.filter(x => x.role === 'out' && (x.product_id === p.id));
        const written = round3(rl.reduce((a, x) => a + (Number(x.data.c_kg) || 0), 0));
        const cPcs = rl.reduce((a, x) => a + (Number(x.data.c_pcs) || 0), 0);
        const std = Number(p.std_weight_g) > 0 && cPcs ? round3(cPcs * p.std_weight_g / 1000) : null;
        lines.push({ p, w, written, std, diff: round3(w - written) });
      }
      if (!lines.length) throw bad('Write the weighed kg');
      const d = await newDoc(t, 'c_check', req.user, b, { date, ref_doc_id: rep.id, location_id: at.id, data: { written: lines.reduce((a, l) => a + l.written, 0), weighed: lines.reduce((a, l) => a + l.w, 0) } });
      for (const l of lines) {
        await addLine(t, d, { role: 'out', product_id: l.p.id, kg: l.w, data: { written: l.written, weighed: l.w, std_kg: l.std, diff: l.diff } });
        // The packing report put the written kg into stock; the difference brings it to the weighed kg.
        if (rep.kind === 'pack_report') await postFg(t, { grade: 'C', product_id: l.p.id }, at.id, l.diff, d);
        else await postFg(t, { grade: 'C', product_id: l.p.id }, at.id, l.w, d);
      }
      await checkFg(t, 'floor', d.id);
      await log(t, req.user, 'c_check', `${d.doc_no} · ${rep.doc_no} · ` + lines.map(l => `${l.p.name}: written ${l.written} kg, weighed ${l.w} kg${l.std !== null ? `, std ${l.std} kg` : ''}`).join('; '));
      return d.id;
    }) });
  }));
  app.post('/api/floor/scrap', auth, need('yard'), wrap(async (req, res) => {
    const b = req.body;
    res.json({ id: await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const at = await loc(t, b.location_id, 'where the scrap is kept (scrap yard)');
      const lines = [];
      for (const [n, l] of (Array.isArray(b.lines) ? b.lines.slice(0, 40) : []).entries()) {
        const kg = qty(l.kg, `Line ${n + 1}: kg`); if (!kg) continue;
        const st = await t.get('SELECT * FROM scrap_types WHERE id = ? AND active = 1', [id(l.scrap_type_id)]); if (!st) throw bad(`Line ${n + 1}: choose the scrap type`);
        lines.push({ st, kg, form: ['loose', 'tied', 'bag'].includes(l.form) ? l.form : 'loose', remarks: str(l.remarks, 120) });
      }
      if (!lines.length) throw bad('Enter the scrap with its weight');
      const d = await newDoc(t, 'scrap', req.user, b, { date, location_id: at.id, data: { total_kg: round3(lines.reduce((a, l) => a + l.kg, 0)) } });
      for (const l of lines) {
        await addLine(t, d, { role: 'in', scrap_type_id: l.st.id, kg: l.kg, data: { form: l.form, remarks: l.remarks } });
        await postYard(t, { kind: 'SCRAP', scrap_type_id: l.st.id }, at.id, l.kg, d);
      }
      await log(t, req.user, 'scrap_entry', `${d.doc_no} · ` + lines.map(l => `${l.st.name} ${l.kg} kg`).join(', '));
      return d.id;
    }) });
  }));
  // Make bales: each line is one bale with the next number of the one running series, and its weight.
  app.post('/api/floor/bales', auth, need('yard'), wrap(async (req, res) => {
    const b = req.body;
    res.json(await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const from = await loc(t, b.from_location_id, 'where the loose C grade / scrap is'), to = await loc(t, b.to_location_id, 'where the bales go (selling area / scrap yard)');
      const lines = [];
      for (const [n, l] of (Array.isArray(b.lines) ? b.lines.slice(0, 50) : []).entries()) {
        const kg = qty(l.kg, `Bale ${n + 1}: weight`); if (!kg) continue;
        if (l.kind === 'C') lines.push({ kind: 'C', p: await prodOf(t, l.product_id, `Bale ${n + 1}`), kg, remarks: str(l.remarks, 120) });
        else { const st = await t.get('SELECT * FROM scrap_types WHERE id = ?', [id(l.scrap_type_id)]); if (!st) throw bad(`Bale ${n + 1}: choose the scrap type`); lines.push({ kind: 'SCRAP', st, kg, remarks: str(l.remarks, 120) }); }
      }
      if (!lines.length) throw bad('Enter at least one bale with its weight');
      const d = await newDoc(t, 'bale', req.user, b, { date, location_id: from.id, to_location_id: to.id, data: { count: lines.length, total_kg: round3(lines.reduce((a, l) => a + l.kg, 0)) } });
      const nos = [];
      for (const l of lines) {
        const seq = Number((await t.get("UPDATE settings SET value = value WHERE key = 'bale_no_seq' RETURNING value")).value) || 0;
        const top = Number((await t.get('SELECT MAX(bale_no) AS m FROM bales')).m) || 0;
        const no = Math.max(seq, top) + 1;
        await t.run("UPDATE settings SET value = ? WHERE key = 'bale_no_seq'", [String(no)]);
        const bl = await t.run('INSERT INTO bales (bale_no, kind, product_id, scrap_type_id, kg, made_on, doc_id, status, remarks, created_at) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id',
          [no, l.kind, l.p ? l.p.id : null, l.st ? l.st.id : null, l.kg, date, d.id, 'in_stock', l.remarks, now()]);
        await addLine(t, d, { role: l.kind, product_id: l.p ? l.p.id : null, scrap_type_id: l.st ? l.st.id : null, bale_id: bl.id, kg: l.kg, data: { bale_no: no } });
        if (l.kind === 'C') await postFg(t, { grade: 'C', product_id: l.p.id }, from.id, -l.kg, d);
        else await postYard(t, { kind: 'SCRAP', scrap_type_id: l.st.id }, from.id, -l.kg, d);
        await postYard(t, { kind: 'BALE', bale_id: bl.id, product_id: l.p ? l.p.id : null, scrap_type_id: l.st ? l.st.id : null }, to.id, l.kg, d);
        nos.push(no);
      }
      await checkFg(t, 'floor', d.id); await checkYard(t, 'floor', d.id);
      await log(t, req.user, 'bales_made', `${d.doc_no} · bale no. ${nos.join(', ')} · ${round3(lines.reduce((a, l) => a + l.kg, 0))} kg`);
      return { id: d.id, bale_nos: nos };
    }));
  }));
  // Where a bale is now (the godown holding its weight).
  const baleAt = async (q, baleId) => (await q.get('SELECT location_id, SUM(kg) AS kg FROM yard_ledger WHERE bale_id = ? GROUP BY location_id HAVING SUM(kg) > 0.0005', [baleId])) || null;
  app.post('/api/floor/bale-move', auth, need('yard'), wrap(async (req, res) => {
    const b = req.body;
    res.json({ id: await db.tx(async (t) => {
      const date = dateOk(b.doc_date, req.user);
      const to = await loc(t, b.to_location_id, 'where the bales go');
      const list = [];
      for (const bid of (Array.isArray(b.bale_ids) ? b.bale_ids : []).map(id).filter(Boolean)) {
        const bl = await t.get("SELECT * FROM bales WHERE id = ? AND status = 'in_stock'", [bid]); if (!bl) throw bad('A bale chosen is not in stock');
        const at = await baleAt(t, bl.id); if (!at) throw bad(`Bale ${bl.bale_no} is not in any godown`);
        if (at.location_id === to.id) continue;
        list.push({ bl, at });
      }
      if (!list.length) throw bad('Choose the bales to move');
      const d = await newDoc(t, 'bale_move', req.user, b, { date, to_location_id: to.id, data: { count: list.length } });
      for (const x of list) {
        await addLine(t, d, { role: 'move', bale_id: x.bl.id, kg: Number(x.at.kg), data: { from_location_id: x.at.location_id, bale_no: x.bl.bale_no } });
        await postYard(t, { kind: 'BALE', bale_id: x.bl.id, product_id: x.bl.product_id, scrap_type_id: x.bl.scrap_type_id }, x.at.location_id, -Number(x.at.kg), d);
        await postYard(t, { kind: 'BALE', bale_id: x.bl.id, product_id: x.bl.product_id, scrap_type_id: x.bl.scrap_type_id }, to.id, Number(x.at.kg), d);
      }
      await log(t, req.user, 'bales_moved', `${d.doc_no} · ${list.map(x => x.bl.bale_no).join(', ')} → ${to.name}`);
      return d.id;
    }) });
  }));
  app.get('/api/floor/bales', auth, needAny('pack_view', 'yard', 'sales_view', 'sales', 'stock_all'), wrap(async (req, res) => {
    const st = ['in_stock', 'sold', 'cancelled', 'all'].includes(req.query.status) ? req.query.status : 'in_stock';
    const rows = await db.all(`SELECT b.*, p.name AS product_name, p.size, s.name AS scrap_type, (SELECT l.location_id FROM yard_ledger l WHERE l.bale_id = b.id GROUP BY l.location_id HAVING SUM(l.kg) > 0.0005 LIMIT 1) AS location_id,
        f.doc_no AS made_doc FROM bales b LEFT JOIN products p ON p.id = b.product_id LEFT JOIN scrap_types s ON s.id = b.scrap_type_id LEFT JOIN floor_docs f ON f.id = b.doc_id
      ${st === 'all' ? '' : 'WHERE b.status = ?'} ORDER BY b.bale_no DESC LIMIT 1000`, st === 'all' ? [] : [st]);
    const locs = new Map((await db.all('SELECT id, name FROM inv_locations')).map(l => [l.id, l.name]));
    res.json(rows.map(r => ({ ...r, location_name: locs.get(r.location_id) || '', what: r.kind === 'C' ? `C grade · ${r.product_name || ''} ${r.size || ''}`.trim() : r.scrap_type })));
  }));

  // ================= Reports =================
  // RM consumption from production reports: opening at machine + issue − return − left = net consumed, against BOM × TPC.
  app.get('/api/floor/consumption', auth, needAny('cons_view', 'prr_view'), wrap(async (req, res) => {
    const from = isDate(str(req.query.from, 10)) ? req.query.from : todayIST().slice(0, 8) + '01', to = isDate(str(req.query.to, 10)) ? req.query.to : todayIST();
    const where = ["f.kind = 'prod_report'", 'f.cancelled_at IS NULL', 'f.doc_date >= ?', 'f.doc_date <= ?'], p = [from, to];
    if (id(req.query.machine_id)) { where.push('f.machine_id = ?'); p.push(id(req.query.machine_id)); }
    const rows = await db.all(`SELECT f.id, f.doc_no, f.doc_date, f.shift, m.name AS machine, fl.material_id, mt.name AS material_name, mt.unit, fl.data
      FROM floor_lines fl JOIN floor_docs f ON f.id = fl.doc_id LEFT JOIN machines m ON m.id = f.machine_id LEFT JOIN materials mt ON mt.id = fl.material_id
      WHERE ${where.join(' AND ')} AND fl.role = 'rm' ORDER BY f.doc_date, f.shift, m.name, mt.name`, p);
    const tpc = await db.all(`SELECT SUM(fl.pcs) AS tpc FROM floor_lines fl JOIN floor_docs f ON f.id = fl.doc_id WHERE ${where.join(' AND ')} AND fl.role = 'out'`, p);
    const by = new Map();
    for (const r of rows) {
      r.data = J(r.data, {});
      const o = by.get(r.material_id) || { material_id: r.material_id, name: r.material_name, unit: r.unit, issue: 0, return: 0, net: 0, bom: 0, bom_allow: 0 };
      for (const k of ['issue', 'return', 'net', 'bom', 'bom_allow']) o[k] = round3(o[k] + (Number(r.data[k]) || 0));
      by.set(r.material_id, o);
    }
    const mats = [...by.values()].map(o => ({ ...o, diff: round3(o.net - o.bom), diff_pct: o.bom ? round3((o.net - o.bom) / o.bom * 100) : null, over_allow: round3(o.net - o.bom_allow) })).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ from, to, tpc: Number((tpc[0] || {}).tpc) || 0, materials: mats, rows: rows.map(r => ({ ...r, ...r.data })) });
  }));
  // Packing material in kg and pcs: pcs used (issue − return, each lot at its own pcs per kg) against pouches / cartons packed.
  app.get('/api/floor/pm-rec', auth, needAny('cons_view', 'pack_view'), wrap(async (req, res) => {
    const from = isDate(str(req.query.from, 10)) ? req.query.from : todayIST().slice(0, 8) + '01', to = isDate(str(req.query.to, 10)) ? req.query.to : todayIST();
    const mats = await db.all("SELECT id, name, unit, pm_kind FROM materials WHERE pm_kind != '' AND active = 1 ORDER BY name");
    const packs = await db.all(`SELECT f.kind, fl.ctn, fl.pkt, fl.pcs, fl.data, k.pcs_per_pkt, k.pkt_per_ctn FROM floor_lines fl JOIN floor_docs f ON f.id = fl.doc_id LEFT JOIN skus k ON k.id = fl.sku_id
      WHERE f.kind IN ('pack_report','manual_pack') AND f.cancelled_at IS NULL AND f.doc_date >= ? AND f.doc_date <= ? AND fl.sku_id IS NOT NULL`, [from, to]);
    let cartons = 0, packets = 0;
    for (const x of packs) { cartons += Number(x.ctn) || 0; packets += (Number(x.ctn) || 0) * (Number(x.pkt_per_ctn) || 0) + (Number(x.pkt) || 0); }
    const out = [];
    for (const m of mats) {
      const rows = await db.all(`SELECT l.ref_type, l.qty, gl.pcs_per_kg FROM rm_ledger l JOIN stock_items i ON i.id = l.stock_item_id LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id
        WHERE i.material_id = ? AND l.ref_type IN ('issue','return','rm_issue','rm_return') AND l.doc_date >= ? AND l.doc_date <= ?`, [m.id, from, to]);
      let kg = 0, pcs = 0, noPpk = 0;
      for (const r of rows) { const q = -Number(r.qty); kg += q; if (Number(r.pcs_per_kg) > 0) pcs += q * Number(r.pcs_per_kg); else noPpk += q; }
      const unitPcs = m.unit === 'pcs';
      const used = unitPcs ? kg : pcs;
      const expected = m.pm_kind === 'outer' ? cartons : ['pouch', 'inner'].includes(m.pm_kind) ? packets : null;
      out.push({ ...m, net_kg: unitPcs ? null : round3(kg), used_pcs: Math.round(used), without_pcs_per_kg: round3(noPpk), expected_pcs: expected, against: m.pm_kind === 'outer' ? 'cartons packed' : ['pouch', 'inner'].includes(m.pm_kind) ? 'packets packed' : 'BOM',
        diff_pcs: expected === null ? null : Math.round(used - expected) });
    }
    res.json({ from, to, cartons, packets, materials: out });
  }));

  // Stock of every stage as on a date (from the ledgers, up to and including that date).
  app.get('/api/floor/stock-as-on', auth, need('stock_all'), wrap(async (req, res) => {
    const date = isDate(str(req.query.date, 10)) ? req.query.date : todayIST();
    const L = id(req.query.location_id);
    const locs = new Map((await db.all('SELECT id, name, kind FROM inv_locations')).map(l => [l.id, l]));
    // RM and packing material (QC hold and free; packing material also in pcs at each lot's pcs per kg).
    const rm = await db.all(`SELECT i.material_id, m.name, m.unit, m.pm_kind, c.name AS category, i.location_id, i.qc_status, gl.pcs_per_kg, SUM(l.qty) AS q
      FROM rm_ledger l JOIN stock_items i ON i.id = l.stock_item_id JOIN materials m ON m.id = i.material_id LEFT JOIN rm_categories c ON c.id = m.category_id LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id
      WHERE l.doc_date <= ? ${L ? 'AND i.location_id = ' + L : ''} AND i.qc_status IN ('accepted','pending','hold') GROUP BY i.material_id, m.name, m.unit, m.pm_kind, c.name, i.location_id, i.qc_status, gl.pcs_per_kg`, [date]);
    const rmMap = new Map();
    for (const r of rm) {
      const k = r.material_id + '|' + r.location_id, o = rmMap.get(k) || { material_id: r.material_id, name: r.name, unit: r.unit, pm_kind: r.pm_kind, category: r.category, location: (locs.get(r.location_id) || {}).name || '', free: 0, qc: 0, pcs: null };
      const q = Number(r.q) || 0;
      if (r.qc_status === 'accepted') o.free += q; else o.qc += q;
      if (r.pm_kind && Number(r.pcs_per_kg) > 0) o.pcs = (o.pcs || 0) + q * Number(r.pcs_per_kg);
      rmMap.set(k, o);
    }
    const rmOut = [...rmMap.values()].map(o => ({ ...o, free: round3(o.free), qc: round3(o.qc), pcs: o.pcs === null ? null : Math.round(o.pcs) })).filter(o => Math.abs(o.free) > 1e-6 || Math.abs(o.qc) > 1e-6).sort((a, b) => String(a.category).localeCompare(String(b.category)) || a.name.localeCompare(b.name));
    // Near the machines.
    const near = [];
    if (!L) for (const m of await db.all("SELECT DISTINCT i.material_id, mt.name, mt.unit FROM rm_ledger l JOIN stock_items i ON i.id = l.stock_item_id JOIN materials mt ON mt.id = i.material_id WHERE l.ref_type IN ('issue','return','rm_issue','rm_return') AND l.doc_date <= ?", [date])) {
      const q = await deps.nearMachine(db, m.material_id, date);
      if (Math.abs(q) > 1e-6) near.push({ ...m, qty: q });
    }
    // Finished goods by grade (A / B cartons, bulk, sorting, B unpacked, loose C …) and godown.
    const fg = await db.all(`SELECT f.grade, f.sku_id, f.product_id, f.location_id, SUM(f.qty) AS q, k.code AS sku_code, k.brand, k.pcs_per_pkt, k.pkt_per_ctn, p.category, p.name AS product_name, p.size
      FROM fg_ledger f LEFT JOIN skus k ON k.id = f.sku_id LEFT JOIN products p ON p.id = COALESCE(f.product_id, k.product_id)
      WHERE f.doc_date <= ? ${L ? 'AND f.location_id = ' + L : ''} GROUP BY f.grade, f.sku_id, f.product_id, f.location_id, k.code, k.brand, k.pcs_per_pkt, k.pkt_per_ctn, p.category, p.name, p.size`, [date]);
    const fgOut = fg.map(r => {
      const q = round3(Number(r.q) || 0), o = { ...r, qty: q, unit: GRADE_UNIT[r.grade] || '', location: (locs.get(r.location_id) || {}).name || '', location_kind: (locs.get(r.location_id) || {}).kind || '' };
      if (r.sku_id && r.pcs_per_pkt) { const per = r.pcs_per_pkt * (r.pkt_per_ctn || 0); o.ctn = per ? Math.floor(q / per) : 0; const rest = q - o.ctn * per; o.pkt = Math.floor(rest / r.pcs_per_pkt); o.pcs = round3(rest - o.pkt * r.pcs_per_pkt); }
      delete o.q; return o;
    }).filter(r => Math.abs(r.qty) > 1e-6);
    // Yard: scrap by type, and bales.
    const scrap = (await db.all(`SELECT y.scrap_type_id, s.name, y.location_id, SUM(y.kg) AS kg FROM yard_ledger y LEFT JOIN scrap_types s ON s.id = y.scrap_type_id
      WHERE y.kind = 'SCRAP' AND y.doc_date <= ? ${L ? 'AND y.location_id = ' + L : ''} GROUP BY y.scrap_type_id, s.name, y.location_id`, [date]))
      .map(r => ({ ...r, kg: round3(Number(r.kg) || 0), location: (locs.get(r.location_id) || {}).name || '' })).filter(r => Math.abs(r.kg) > 1e-6);
    const bales = (await db.all(`SELECT y.bale_id, b.bale_no, b.kind, p.name AS product_name, p.size, s.name AS scrap_type, y.location_id, SUM(y.kg) AS kg FROM yard_ledger y JOIN bales b ON b.id = y.bale_id
      LEFT JOIN products p ON p.id = b.product_id LEFT JOIN scrap_types s ON s.id = b.scrap_type_id WHERE y.kind = 'BALE' AND y.doc_date <= ? ${L ? 'AND y.location_id = ' + L : ''}
      GROUP BY y.bale_id, b.bale_no, b.kind, p.name, p.size, s.name, y.location_id HAVING SUM(y.kg) > 0.0005 ORDER BY b.bale_no`, [date]))
      .map(r => ({ ...r, kg: round3(Number(r.kg) || 0), location: (locs.get(r.location_id) || {}).name || '', what: r.kind === 'C' ? `C grade · ${r.product_name || ''} ${r.size || ''}`.trim() : r.scrap_type }));
    res.json({ date, rm: rmOut, near, fg: fgOut, scrap, bales, note: 'QC hold / free uses each roll\'s QC status today.' });
  }));
}

module.exports = { register, FLOOR };
