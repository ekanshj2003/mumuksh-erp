// Module 4: Production and Module 5: Finished goods.
// A production entry (PRD-) is one line + shift: A grade and B grade packed (cartons / packets / pieces of a Brand / SKU),
// Bulk (pieces not yet packed), C grade (kg) and Scrap (kg). A sorting entry (SRT-) takes bulk and turns it into
// A / B packed, C and scrap. Everything lands in finished-goods stock (fg_ledger) at a location.
// FG documents: opening stock (FOP-), dispatch (DSP-), transfer (FTR-), adjustment (FAD-).

// SORT = waiting for sorting (pcs), BLOOSE = B grade not yet packed (pcs) — from the packing report (17-12-2026).
const GRADES = { A: 'pcs', B: 'pcs', BULK: 'pcs', SORT: 'pcs', BLOOSE: 'pcs', C: 'kg', SCRAP: 'kg' };
const GRADE_LABEL = { A: 'A grade', B: 'B grade', BULK: 'Bulk', SORT: 'Sorting stock', BLOOSE: 'B grade (unpacked)', C: 'C grade', SCRAP: 'Scrap' };
const FG_KINDS = {
  opening: { prefix: 'FOP-', seq: 'fop_seq', label: 'Opening stock' },
  dispatch: { prefix: 'DSP-', seq: 'dsp_seq', label: 'Dispatch' },
  transfer: { prefix: 'FTR-', seq: 'ftr_seq', label: 'Transfer' },
  adjust: { prefix: 'FAD-', seq: 'fad_seq', label: 'Adjustment' },
};

function register(app, deps) {
  const { db, auth, need, wrap, bad, log, str, isDate, now, todayIST, nextNo, qty, round3, can } = deps;
  const needAny = (...perms) => (req, res, next) => (perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." }));
  const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const nameOf = async (uid) => (uid ? ((await db.get('SELECT name, username FROM users WHERE id = ?', [uid])) || {}) : {}).name || '';
  const ready = (async () => {
    for (const k of ['prd_seq', 'srt_seq', 'fop_seq', 'dsp_seq', 'ftr_seq', 'fad_seq']) await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [k, '0']);
  })();
  app.use(['/api/prod', '/api/fg'], (req, res, next) => ready.then(() => next(), next));

  const SKU_SQL = `SELECT k.id, k.code, k.brand, k.colour, k.pcs_per_pkt, k.pkt_per_ctn, k.product_id, k.active, p.category, p.name AS product_name, p.size
    FROM skus k LEFT JOIN products p ON p.id = k.product_id`;
  const skuMap = async (q) => new Map((await q.all(SKU_SQL)).map(k => [k.id, k]));
  const productMap = async (q) => new Map((await q.all('SELECT id, category, name, size FROM products')).map(p => [p.id, p]));
  const pcsOf = (k, ctn, pkt, pcs) => {
    const ppp = Number(k.pcs_per_pkt) || 0, ppc = Number(k.pkt_per_ctn) || 0;
    if ((ctn && !(ppp && ppc)) || (pkt && !ppp)) throw bad(`${k.code}: set its pack size (pcs per packet, packets per carton) under Finished Goods → Pack sizes`);
    return ctn * ppc * ppp + pkt * ppp + pcs;
  };
  // Turn input lines into ledger-ready lines: {grade, sku_id, product_id, ctn, pkt, pcs, qty}
  async function cleanLines(t, list, { productId = null, label = '' } = {}) {
    const skus = await skuMap(t), prods = await productMap(t), out = [];
    for (const [n, l] of (Array.isArray(list) ? list.slice(0, 100) : []).entries()) {
      const g = String(l.grade || '').toUpperCase();
      if (!GRADES[g]) throw bad(`Line ${n + 1}: choose the grade`);
      const where = `${label}${GRADE_LABEL[g]} line ${n + 1}`;
      if (GRADES[g] === 'kg') {
        const q = qty(l.qty, where + ': kg'); if (!q) continue;
        const pid = id(l.product_id) || productId;
        if (g === 'C' && !pid) throw bad(`${where}: choose the product`);
        if (pid && !prods.has(pid)) throw bad(`${where}: unknown product`);
        out.push({ idx: n, grade: g, sku_id: null, product_id: pid, ctn: 0, pkt: 0, pcs: 0, qty: q });
      } else if (g === 'BULK' || g === 'SORT' || g === 'BLOOSE') {
        const q = qty(l.pcs ?? l.qty, where + ': pcs', 1e8, true); if (!q) continue;
        const pid = id(l.product_id) || productId;
        if (!pid || !prods.has(pid)) throw bad(`${where}: choose the product`);
        out.push({ idx: n, grade: g, sku_id: null, product_id: pid, ctn: 0, pkt: 0, pcs: q, qty: q });
      } else {
        const k = skus.get(id(l.sku_id));
        const ctn = qty(l.ctn, where + ': cartons', 1e6, true) || 0, pkt = qty(l.pkt, where + ': packets', 1e7, true) || 0, pcs = qty(l.pcs, where + ': pcs', 1e8, true) || 0;
        if (!ctn && !pkt && !pcs) continue;
        if (!k) throw bad(`${where}: choose the Brand / SKU`);
        if (productId && k.product_id !== productId) throw bad(`${where}: ${k.code} is not a SKU of this product`);
        out.push({ idx: n, grade: g, sku_id: k.id, product_id: k.product_id, ctn, pkt, pcs, qty: pcsOf(k, ctn, pkt, pcs) });
      }
    }
    return out;
  }
  const post = (t, l, loc, sign, refType, refId, refNo, date) => t.run(
    'INSERT INTO fg_ledger (grade, sku_id, product_id, location_id, qty, ref_type, ref_id, ref_no, doc_date, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [l.grade, l.sku_id, l.product_id, loc, round3(sign * l.qty), refType, refId, refNo, date, now()]);
  // Nothing may go below zero after a change.
  async function checkNotNegative(t, refType, refId) {
    const keys = await t.all('SELECT DISTINCT grade, sku_id, product_id, location_id FROM fg_ledger WHERE ref_type = ? AND ref_id = ?', [refType, refId]);
    return checkKeys(t, keys);
  }
  async function checkKeys(t, keys) {
    const skus = await skuMap(t), prods = await productMap(t);
    for (const k of keys) {
      const b = Number((await t.get(`SELECT COALESCE(SUM(qty),0) AS b FROM fg_ledger WHERE grade = ? AND COALESCE(sku_id,0) = ? AND COALESCE(product_id,0) = ? AND location_id = ?`,
        [k.grade, k.sku_id || 0, k.product_id || 0, k.location_id])).b) || 0;
      if (b < -1e-6) {
        const loc = (await t.get('SELECT name FROM inv_locations WHERE id = ?', [k.location_id]) || {}).name || '';
        const what = k.sku_id ? (skus.get(k.sku_id) || {}).code : k.product_id ? `${(prods.get(k.product_id) || {}).name} ${(prods.get(k.product_id) || {}).size || ''}` : 'Scrap';
        throw bad(`Not enough stock: ${GRADE_LABEL[k.grade]} ${what} at ${loc} would go to ${round3(b)} ${GRADES[k.grade]}`);
      }
    }
  }
  const fgLoc = async (t, v, label) => {
    const l = await t.get("SELECT * FROM inv_locations WHERE id = ? AND active = 1", [id(v)]);
    if (!l) throw bad(`Choose ${label}`);
    return l;
  };
  const sumOf = (lines, g) => round3(lines.filter(l => l.grade === g).reduce((a, l) => a + l.qty, 0));

  // ================= Production =================
  app.get('/api/prod/meta', auth, needAny('prod_view', 'prod', 'sorting', 'fg_view', 'fg_move', 'prod_reports'), wrap(async (req, res) => {
    res.json({
      products: await db.all('SELECT id, category, name, size FROM products WHERE active = 1 ORDER BY category, name, size'),
      skus: await db.all(SKU_SQL + ' WHERE k.active = 1 ORDER BY k.brand, k.code'),
      machines: await db.all('SELECT id, name, code FROM machines WHERE active = 1 ORDER BY name'),
      shifts: await db.all('SELECT name FROM shifts WHERE active = 1 ORDER BY sort, id'),
      locations: await db.all("SELECT id, name, kind FROM inv_locations WHERE active = 1 AND kind != 'rm' ORDER BY sort, name"),
      orders: await db.all(`SELECT id, slip_no, slip_date, shift, machine_id, machine, product_id, product_name, size, planned_qty, brand_sku, sku_id, operator FROM slips
        WHERE cancelled_at IS NULL AND good_pcs IS NULL ORDER BY id DESC LIMIT 200`),
    });
  }));
  // Pieces already produced on a production order (A + B + bulk), to compare with the plan.
  app.get('/api/prod/produced', auth, needAny('prod_view', 'prod'), wrap(async (req, res) => {
    const r = await db.all(`SELECT l.grade, SUM(l.qty) AS q FROM prod_lines l JOIN prod_entries e ON e.id = l.entry_id WHERE e.order_id = ? AND e.cancelled_at IS NULL AND e.kind = 'production' GROUP BY l.grade`, [id(req.query.order_id)]);
    res.json(Object.fromEntries(r.map(x => [x.grade, round3(Number(x.q))])));
  }));
  async function entryFull(q, eid) {
    const e = await q.get(`SELECT e.*, p.category, p.name AS product_name, p.size, m.name AS machine, l.name AS location_name, s.slip_no AS order_no
      FROM prod_entries e LEFT JOIN products p ON p.id = e.product_id LEFT JOIN machines m ON m.id = e.machine_id LEFT JOIN inv_locations l ON l.id = e.location_id
      LEFT JOIN slips s ON s.id = e.order_id WHERE e.id = ?`, [eid]);
    if (!e) return null;
    e.lines = await q.all(`SELECT pl.*, k.code AS sku_code, k.brand, k.pcs_per_pkt, k.pkt_per_ctn FROM prod_lines pl LEFT JOIN skus k ON k.id = pl.sku_id WHERE pl.entry_id = ? ORDER BY pl.id`, [eid]);
    return e;
  }
  app.get('/api/prod/entries', auth, needAny('prod_view', 'prod', 'sorting'), wrap(async (req, res) => {
    const where = ['1=1'], p = [];
    if (isDate(str(req.query.from, 10))) { where.push('e.doc_date >= ?'); p.push(req.query.from); }
    if (isDate(str(req.query.to, 10))) { where.push('e.doc_date <= ?'); p.push(req.query.to); }
    if (['production', 'sorting'].includes(req.query.kind)) { where.push('e.kind = ?'); p.push(req.query.kind); }
    if (id(req.query.machine_id)) { where.push('e.machine_id = ?'); p.push(id(req.query.machine_id)); }
    if (id(req.query.product_id)) { where.push('e.product_id = ?'); p.push(id(req.query.product_id)); }
    const rows = await db.all(`SELECT e.*, p.name AS product_name, p.size, m.name AS machine, s.slip_no AS order_no,
        ${['A', 'B', 'BULK', 'C', 'SCRAP', 'BULK_IN'].map(g => `(SELECT COALESCE(SUM(l.qty),0) FROM prod_lines l WHERE l.entry_id = e.id AND l.grade = '${g}') AS g_${g.toLowerCase()}`).join(', ')}
      FROM prod_entries e LEFT JOIN products p ON p.id = e.product_id LEFT JOIN machines m ON m.id = e.machine_id LEFT JOIN slips s ON s.id = e.order_id
      WHERE ${where.join(' AND ')} ORDER BY e.doc_date DESC, e.id DESC LIMIT 500`, p);
    res.json(rows);
  }));
  app.get('/api/prod/entries/:id', auth, needAny('prod_view', 'prod', 'sorting'), wrap(async (req, res) => {
    const e = await entryFull(db, id(req.params.id));
    if (!e) return res.status(404).json({ error: 'Not found' });
    e.created_by_name = await nameOf(e.created_by); e.cancelled_by_name = await nameOf(e.cancelled_by);
    res.json(e);
  }));
  app.post('/api/prod/entries', auth, wrap(async (req, res) => {
    const b = req.body, sorting = b.kind === 'sorting';
    if (!can(req.user, sorting ? 'sorting' : 'prod')) throw bad("You don't have access to this. Ask the admin.");
    const date = str(b.doc_date, 10) || todayIST();
    if (!isDate(date) || date > todayIST()) throw bad('Choose the date (not in the future)');
    const newId = await db.tx(async (t) => {
      const loc = await fgLoc(t, b.location_id, 'where the goods are kept');
      let order = null, productId = id(b.product_id), machineId = id(b.machine_id), shift = str(b.shift, 20);
      if (!sorting && id(b.order_id)) {
        order = await t.get('SELECT * FROM slips WHERE id = ? AND cancelled_at IS NULL', [id(b.order_id)]);
        if (!order) throw bad('That production order is not open');
        productId = order.product_id; machineId = machineId || order.machine_id; shift = shift || order.shift;
      }
      const prod = productId && await t.get('SELECT * FROM products WHERE id = ?', [productId]);
      if (!prod) throw bad('Choose the product');
      if (!sorting) {
        if (!machineId) throw bad('Choose the line / machine');
        if (!shift) throw bad('Choose the shift');
      }
      const lines = await cleanLines(t, b.lines, { productId });
      if (sorting && lines.some(l => l.grade === 'BULK')) throw bad('A sorting entry turns bulk into A / B / C / scrap; it cannot make bulk');
      let bulkIn = 0;
      if (sorting) {
        bulkIn = qty(b.bulk_in, 'Bulk taken (pcs)', 1e8, true) || 0;
        if (!bulkIn) throw bad('Write how many bulk pieces were taken for sorting');
        const packed = sumOf(lines, 'A') + sumOf(lines, 'B');
        if (packed > bulkIn) throw bad(`A + B packed (${packed} pcs) is more than the bulk taken (${bulkIn} pcs)`);
      }
      if (!lines.length) throw bad('Enter the production (A / B / bulk / C / scrap)');
      const no = sorting ? await nextNo(t, 'srt_seq', 'SRT-', 'prod_entries', 'doc_no') : await nextNo(t, 'prd_seq', 'PRD-', 'prod_entries', 'doc_no');
      const e = await t.run(`INSERT INTO prod_entries (doc_no, kind, doc_date, shift, machine_id, order_id, product_id, operator, location_id, remarks, created_by, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, sorting ? 'sorting' : 'production', date, shift, machineId, order ? order.id : null, prod.id, str(b.operator, 80), loc.id, str(b.remarks, 400), req.user.id, now()]);
      if (sorting) {
        const bl = { grade: 'BULK', sku_id: null, product_id: prod.id, qty: bulkIn };
        await t.run('INSERT INTO prod_lines (entry_id, grade, product_id, pcs, qty) VALUES (?,?,?,?,?)', [e.id, 'BULK_IN', prod.id, bulkIn, bulkIn]);
        await post(t, bl, loc.id, -1, 'prod', e.id, no, date);
      }
      for (const l of lines) {
        await t.run('INSERT INTO prod_lines (entry_id, grade, sku_id, product_id, ctn, pkt, pcs, qty) VALUES (?,?,?,?,?,?,?,?)', [e.id, l.grade, l.sku_id, l.product_id, l.ctn, l.pkt, l.pcs, l.qty]);
        await post(t, l, loc.id, 1, 'prod', e.id, no, date);
      }
      await checkNotNegative(t, 'prod', e.id);
      await log(t, req.user, sorting ? 'sorting_entry' : 'production_entry', `${no} · ${prod.name} ${prod.size || ''}` + (sorting ? ` · bulk ${bulkIn} pcs` : '') +
        ` · A ${sumOf(lines, 'A')} B ${sumOf(lines, 'B')} pcs${sorting ? '' : ` bulk ${sumOf(lines, 'BULK')} pcs`} C ${sumOf(lines, 'C')} kg scrap ${sumOf(lines, 'SCRAP')} kg`);
      return e.id;
    });
    res.json({ id: newId });
  }));
  app.post('/api/prod/entries/:id/cancel', auth, need('prod_cancel'), wrap(async (req, res) => {
    const e = await db.get('SELECT * FROM prod_entries WHERE id = ?', [id(req.params.id)]);
    if (!e) return res.status(404).json({ error: 'Not found' });
    if (e.cancelled_at) throw bad('Already cancelled');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      const keys = await t.all("SELECT DISTINCT grade, sku_id, product_id, location_id FROM fg_ledger WHERE ref_type = 'prod' AND ref_id = ?", [e.id]);
      await t.run("DELETE FROM fg_ledger WHERE ref_type = 'prod' AND ref_id = ?", [e.id]);
      await checkKeys(t, keys);
      await t.run('UPDATE prod_entries SET cancelled_at=?, cancelled_by=?, cancel_reason=? WHERE id=?', [now(), req.user.id, reason, e.id]);
      await log(t, req.user, 'production_cancelled', `${e.doc_no} · ${reason}`);
    });
    res.json({ ok: true });
  }));
  // Report: per line / product / day, and totals.
  app.get('/api/prod/report', auth, need('prod_reports'), wrap(async (req, res) => {
    const from = isDate(str(req.query.from, 10)) ? req.query.from : todayIST().slice(0, 8) + '01';
    const to = isDate(str(req.query.to, 10)) ? req.query.to : todayIST();
    const where = ['e.cancelled_at IS NULL', 'e.doc_date >= ?', 'e.doc_date <= ?'], p = [from, to];
    if (id(req.query.machine_id)) { where.push('e.machine_id = ?'); p.push(id(req.query.machine_id)); }
    if (id(req.query.product_id)) { where.push('e.product_id = ?'); p.push(id(req.query.product_id)); }
    const rows = await db.all(`SELECT e.kind, e.doc_date, e.shift, e.machine_id, m.name AS machine, e.product_id, p.name AS product_name, p.size, l.grade, SUM(l.qty) AS q
      FROM prod_entries e JOIN prod_lines l ON l.entry_id = e.id LEFT JOIN machines m ON m.id = e.machine_id LEFT JOIN products p ON p.id = e.product_id
      WHERE ${where.join(' AND ')} GROUP BY e.kind, e.doc_date, e.shift, e.machine_id, m.name, e.product_id, p.name, p.size, l.grade`, p);
    const blank = () => ({ A: 0, B: 0, BULK: 0, C: 0, SCRAP: 0, BULK_IN: 0, S_A: 0, S_B: 0, S_C: 0, S_SCRAP: 0 });
    const add = (o, r) => { const k = (r.kind === 'sorting' && r.grade !== 'BULK_IN' ? 'S_' : '') + r.grade; o[k] = round3((o[k] || 0) + Number(r.q)); };
    const group = (keyFn, labelFn) => { const m = new Map(); for (const r of rows) { const k = keyFn(r); if (!m.has(k)) m.set(k, { key: k, ...labelFn(r), ...blank() }); add(m.get(k), r); } return [...m.values()]; };
    const total = blank(); for (const r of rows) add(total, r);
    res.json({ from, to, total,
      by_product: group(r => r.product_id, r => ({ product_name: r.product_name, size: r.size })).sort((a, b) => (a.product_name || '').localeCompare(b.product_name || '')),
      by_line: group(r => r.machine_id || 0, r => ({ machine: r.kind === 'sorting' ? 'Sorting & packing' : r.machine })).sort((a, b) => String(a.machine).localeCompare(String(b.machine))),
      by_day: group(r => r.doc_date, r => ({ date: r.doc_date })).sort((a, b) => a.date.localeCompare(b.date)),
      by_shift: group(r => `${r.doc_date}|${r.shift}|${r.machine_id}|${r.product_id}`, r => ({ date: r.doc_date, shift: r.shift, machine: r.kind === 'sorting' ? 'Sorting' : r.machine, product_name: r.product_name, size: r.size }))
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.machine).localeCompare(String(b.machine))) });
  }));

  // ================= Finished goods =================
  app.get('/api/fg/skus', auth, needAny('fg_view', 'fg_masters', 'prod'), wrap(async (req, res) => res.json(await db.all(SKU_SQL + ' ORDER BY k.active DESC, p.category, k.brand, k.code'))));
  app.put('/api/fg/skus/:id', auth, need('fg_masters'), wrap(async (req, res) => {
    const k = await db.get('SELECT * FROM skus WHERE id = ?', [id(req.params.id)]);
    if (!k) return res.status(404).json({ error: 'Not found' });
    const ppp = qty(req.body.pcs_per_pkt, 'Pcs per packet', 10000, true), ppc = qty(req.body.pkt_per_ctn, 'Packets per carton', 10000, true);
    await db.run('UPDATE skus SET pcs_per_pkt = ?, pkt_per_ctn = ?, colour = ? WHERE id = ?', [ppp || null, ppc || null, str(req.body.colour, 40), k.id]);
    await log(db, req.user, 'pack_size_changed', `${k.code}: ${ppp || '—'} pcs/pkt, ${ppc || '—'} pkt/ctn`);
    res.json({ ok: true });
  }));
  // Stock: one row per grade + SKU / product (+ location when asked).
  app.get('/api/fg/stock', auth, needAny('fg_view', 'fg_move', 'prod', 'sorting'), wrap(async (req, res) => {
    const loc = id(req.query.location_id), byLoc = req.query.by === 'location';
    const rows = await db.all(`SELECT f.grade, f.sku_id, f.product_id, ${byLoc ? 'f.location_id, l.name AS location_name,' : ''} SUM(f.qty) AS qty
      FROM fg_ledger f ${byLoc ? 'LEFT JOIN inv_locations l ON l.id = f.location_id' : ''} ${loc ? 'WHERE f.location_id = ' + loc : ''}
      GROUP BY f.grade, f.sku_id, f.product_id${byLoc ? ', f.location_id, l.name' : ''}`);
    const skus = await skuMap(db), prods = await productMap(db);
    res.json(rows.map(r => {
      const q = round3(Number(r.qty) || 0), k = r.sku_id ? skus.get(r.sku_id) : null, p = prods.get(r.product_id) || {};
      const o = { ...r, qty: q, unit: GRADES[r.grade], category: (k && k.category) || p.category || '', product_name: (k && k.product_name) || p.name || '', size: (k && k.size) || p.size || '',
        sku_code: k ? k.code : '', brand: k ? k.brand : '', colour: k ? k.colour : '', pcs_per_pkt: k ? k.pcs_per_pkt : null, pkt_per_ctn: k ? k.pkt_per_ctn : null };
      if (k && k.pcs_per_pkt) {
        const per = k.pcs_per_pkt * (k.pkt_per_ctn || 0);
        o.ctn = per ? Math.floor(q / per) : 0; let rest = q - o.ctn * per;
        o.pkt = Math.floor(rest / k.pcs_per_pkt); o.pcs = round3(rest - o.pkt * k.pcs_per_pkt);
      }
      return o;
    }).filter(r => Math.abs(r.qty) > 1e-6));
  }));
  app.get('/api/fg/ledger', auth, needAny('fg_view', 'fg_move'), wrap(async (req, res) => {
    const g = String(req.query.grade || '').toUpperCase(); if (!GRADES[g]) throw bad('Choose the grade');
    const where = ['f.grade = ?', 'COALESCE(f.sku_id,0) = ?', 'COALESCE(f.product_id,0) = ?'], p = [g, id(req.query.sku_id) || 0, id(req.query.product_id) || 0];
    if (id(req.query.location_id)) { where.push('f.location_id = ?'); p.push(id(req.query.location_id)); }
    const rows = await db.all(`SELECT f.*, l.name AS location_name FROM fg_ledger f LEFT JOIN inv_locations l ON l.id = f.location_id WHERE ${where.join(' AND ')} ORDER BY f.doc_date, f.id`, p);
    const FLOOR = { pack_report: 'Packing report', manual_pack: 'Manual packing', sort: 'Sorting', c_check: 'C grade check', bale: 'Bale made' };
    for (const r of rows) {
      const d = r.ref_type === 'prod' ? await db.get('SELECT kind FROM prod_entries WHERE id = ?', [r.ref_id]) : r.ref_type === 'floor' ? await db.get('SELECT kind FROM floor_docs WHERE id = ?', [r.ref_id]) : null;
      r.link = r.ref_type === 'prod' ? `prd-view/${r.ref_id}` : r.ref_type === 'floor' ? `floor/${r.ref_id}` : r.ref_type === 'sale' ? `so-view/${r.ref_id}` : `fgdoc/${r.ref_id}`;
      r.what = r.ref_type === 'prod' ? (d && d.kind === 'sorting' ? 'Sorting & packing' : 'Production') : r.ref_type === 'floor' ? (FLOOR[(d || {}).kind] || 'Shop floor') : r.ref_type === 'sale' ? 'Sale dispatch' : (FG_KINDS[r.ref_type.replace('fg_', '')] || {}).label || r.ref_type;
    }
    res.json(rows);
  }));
  async function docFull(q, did) {
    const d = await q.get('SELECT d.*, fl.name AS from_name, tl.name AS to_name FROM fg_docs d LEFT JOIN inv_locations fl ON fl.id = d.from_location_id LEFT JOIN inv_locations tl ON tl.id = d.to_location_id WHERE d.id = ?', [did]);
    if (!d) return null;
    d.lines = await q.all(`SELECT x.*, k.code AS sku_code, k.brand, k.colour, k.pcs_per_pkt, k.pkt_per_ctn, p.category, p.name AS product_name, p.size FROM fg_doc_lines x
      LEFT JOIN skus k ON k.id = x.sku_id LEFT JOIN products p ON p.id = x.product_id WHERE x.doc_id = ? ORDER BY x.id`, [did]);
    return d;
  }
  app.get('/api/fg/docs', auth, needAny('fg_view', 'fg_move'), wrap(async (req, res) => {
    const kind = FG_KINDS[req.query.kind] ? req.query.kind : null, q = `%${str(req.query.q, 60).toLowerCase()}%`;
    res.json(await db.all(`SELECT d.*, fl.name AS from_name, tl.name AS to_name, (SELECT COUNT(*) FROM fg_doc_lines x WHERE x.doc_id = d.id) AS line_count,
        (SELECT COALESCE(SUM(x.ctn),0) FROM fg_doc_lines x WHERE x.doc_id = d.id) AS cartons
      FROM fg_docs d LEFT JOIN inv_locations fl ON fl.id = d.from_location_id LEFT JOIN inv_locations tl ON tl.id = d.to_location_id
      WHERE (lower(d.doc_no) LIKE ? OR lower(d.party) LIKE ? OR lower(d.invoice_no) LIKE ?) ${kind ? 'AND d.kind = ?' : ''} ORDER BY d.id DESC LIMIT 300`, kind ? [q, q, q, kind] : [q, q, q]));
  }));
  app.get('/api/fg/docs/:id', auth, needAny('fg_view', 'fg_move'), wrap(async (req, res) => {
    const d = await docFull(db, id(req.params.id));
    if (!d) return res.status(404).json({ error: 'Not found' });
    d.created_by_name = await nameOf(d.created_by); d.cancelled_by_name = await nameOf(d.cancelled_by);
    res.json(d);
  }));
  app.post('/api/fg/docs', auth, wrap(async (req, res) => {
    const b = req.body, K = FG_KINDS[b.kind];
    if (!K) throw bad('Choose what you are entering');
    if (!can(req.user, b.kind === 'adjust' ? 'fg_adjust' : 'fg_move')) throw bad("You don't have access to this. Ask the admin.");
    const date = b.kind === 'opening' ? (str(b.doc_date, 10) || todayIST()) : todayIST();
    if (!isDate(date)) throw bad('Wrong date');
    const newId = await db.tx(async (t) => {
      const from = ['dispatch', 'transfer'].includes(b.kind) ? await fgLoc(t, b.from_location_id, 'where the goods go from') : null;
      const to = ['opening', 'transfer'].includes(b.kind) ? await fgLoc(t, b.to_location_id, 'where the goods go to') : null;
      const at = b.kind === 'adjust' ? await fgLoc(t, b.location_id, 'the location') : null;
      if (from && to && from.id === to.id) throw bad('From and To are the same place');
      if (b.kind === 'dispatch' && str(b.party, 120).length < 2) throw bad('Write the party / customer name');
      if (b.kind === 'adjust' && str(b.remarks, 400).length < 3) throw bad('Write the reason for the adjustment');
      const raw = Array.isArray(b.lines) ? b.lines : [];
      const lines = await cleanLines(t, raw);
      if (!lines.length) throw bad('Add at least one line with a quantity');
      const no = await nextNo(t, K.seq, K.prefix, 'fg_docs', 'doc_no');
      const d = await t.run(`INSERT INTO fg_docs (doc_no, kind, doc_date, from_location_id, to_location_id, party, invoice_no, vehicle_no, remarks, created_by, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, b.kind, date, from ? from.id : at ? at.id : null, to ? to.id : null, str(b.party, 120), str(b.invoice_no, 60), str(b.vehicle_no, 30).toUpperCase(), str(b.remarks, 400), req.user.id, now()]);
      const ref = 'fg_' + b.kind;
      for (const l of lines) {
        const src = raw[l.idx] || {}, sign = b.kind === 'adjust' && Number(src.sign) < 0 ? -1 : 1;
        await t.run('INSERT INTO fg_doc_lines (doc_id, grade, sku_id, product_id, ctn, pkt, pcs, qty, remarks) VALUES (?,?,?,?,?,?,?,?,?)', [d.id, l.grade, l.sku_id, l.product_id, l.ctn, l.pkt, l.pcs, sign * l.qty, str(src.remarks, 120)]);
        if (from) await post(t, l, from.id, -1, ref, d.id, no, date);
        if (to) await post(t, l, to.id, 1, ref, d.id, no, date);
        if (at) await post(t, l, at.id, sign, ref, d.id, no, date);
      }
      await checkNotNegative(t, ref, d.id);
      await log(t, req.user, ref, `${no}${b.party ? ' · ' + str(b.party, 120) : ''} · ${lines.length} line(s)`);
      return d.id;
    });
    res.json({ id: newId });
  }));
  app.post('/api/fg/docs/:id/cancel', auth, need('fg_cancel'), wrap(async (req, res) => {
    const d = await db.get('SELECT * FROM fg_docs WHERE id = ?', [id(req.params.id)]);
    if (!d) return res.status(404).json({ error: 'Not found' });
    if (d.cancelled_at) throw bad('Already cancelled');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      const ref = 'fg_' + d.kind;
      const keys = await t.all('SELECT DISTINCT grade, sku_id, product_id, location_id FROM fg_ledger WHERE ref_type = ? AND ref_id = ?', [ref, d.id]);
      await t.run('DELETE FROM fg_ledger WHERE ref_type = ? AND ref_id = ?', [ref, d.id]);
      await checkKeys(t, keys);
      await t.run('UPDATE fg_docs SET cancelled_at=?, cancelled_by=?, cancel_reason=? WHERE id=?', [now(), req.user.id, reason, d.id]);
      await log(t, req.user, ref + '_cancelled', `${d.doc_no} · ${reason}`);
    });
    res.json({ ok: true });
  }));
}

module.exports = { register };
