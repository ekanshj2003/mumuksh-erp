// Module: Purchase Orders (PO module, 15-12-2026).
// Built on the PO tables of Purchase & Inventory (purchase_orders, po_lines), so indents, GRN, QC, stock and the
// purchase register keep working unchanged. This file adds:
//   - buying units (Ranala, Surat …) with their own GSTIN and address, and PO numbers per unit + financial year (RNL/26-27/132)
//   - item details per RM category on each PO line (GSM, width, HI/HO, structure …), sample lines, supplier item code
//   - price basis, payment days, currency (INR / USD), Incoterm and port, ready-made terms
//   - delivery schedule per line (by week, by truck or by date), compared with what was received
//   - revisions: editing a PO that was sent keeps the old version
//   - last rates per material, and import of old POs from the Excel sheet
// Rates are kept per material unit (per kg) in po_lines.rate, so GRN and the purchase register stay right.
// A rate typed per ton is kept as typed in rate_shown / rate_unit for the PO screen and print.

const STATES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};
const PRICE_BASIS = ['Ex Factory', 'FOR our factory', 'Door delivery', 'CIF', 'FOB', 'CFR', 'EXW'];
const CURRENCIES = ['INR', 'USD', 'EUR', 'CNY'];
const SCHEDULE_BY = { week: 'Week', truck: 'Truck', date: 'Delivery' };
// Item details shown on the PO for each RM category, when the admin has not chosen them (keys of the category's lot fields).
const DEFAULT_COLS = ['make', 'gsm', 'width', 'treatment', 'nw_type', 'breathable', 'colour', 'dtex', 'grade', 'glue_type', 'size', 'print'];
const UNITS_SEED = [
  ['RNL', 'Ranala, Nandurbar', '466/1, 466/2, Ranala Shivar, Ranale,\nNandurbar - 425411', '27ABRFM8257F1ZO', 'ABRFM8257F', 'Maharashtra', '27', 132],
  ['SRT', 'Moto Borsara, Surat', 'Block No 65 Paiki Plot No 65-A-3/2 to 65-A-3/7,\nVillage Mota Borsara, Sub Dist Mangrol, Kim, Surat - 394410', '24ABRFM8257F1ZU', 'ABRFM8257F', 'Gujarat', '24', 1],
];
const TERMS_SEED = [
  ['Ex Factory', 'Ex Factory', 60, '1. Rates are Ex Factory.\n2. Rates are exclusive of GST.\n3. Payment term: {days} days.\n4. COA must come with every lot. Please mention our PO number on your invoice.'],
  ['FOR our factory', 'FOR our factory', 60, '1. Rates are FOR our factory.\n2. Rates are exclusive of GST.\n3. Payment term: {days} days.\n4. COA must come with every lot. Please mention our PO number on your invoice.'],
  ['Import (CIF)', 'CIF', 90, '1. Price basis CIF, port of discharge as above.\n2. Payment term: {days} days.\n3. COA, packing list and certificate of origin must come with the shipment.'],
];
const NEW_TABLES = ['po_units', 'po_terms', 'po_revisions'];

function register(app, deps) {
  // Loaded once, either from server.js or from downtime.js (so the module works without editing server.js).
  if (global.__mumukshPoModule) return;
  global.__mumukshPoModule = true;
  const { db, auth, need, wrap, bad, log, str, isDate, now } = deps;
  const todayIST = deps.todayIST || (() => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
  const round3 = deps.round3 || ((n) => Math.round((Number(n) + Math.sign(Number(n)) * 1e-9) * 1000) / 1000);
  const can = deps.can || ((u, p) => !!(u && (u.is_super || (u.perms || []).includes(p))));
  const qty = deps.qty || ((v, label, max = 1_000_000, whole = false) => {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) throw bad(`${label}: not a number`);
    if (n < 0) throw bad(`${label} can't be negative`);
    if (n > max) throw bad(`${label} is too large`);
    if (whole && !Number.isInteger(n)) throw bad(`${label} must be a whole number`);
    return whole ? n : round3(n);
  });
  const pg = db.kind === 'postgres';
  const needAny = (...perms) => (req, res, next) => (perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." }));
  const J = (txt, d) => { try { const v = JSON.parse(txt || ''); return v ?? d; } catch { return d; } };
  const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const round2 = (n) => Math.round((Number(n) || 0) * 100 + Number.EPSILON * 100) / 100;
  const dateOrNull = (v, label) => { const s = str(v, 10); if (!s) return null; if (!isDate(s)) throw bad(`${label}: wrong date`); return s; };
  const setting = async (q, k, d = '') => ((await q.get('SELECT value FROM settings WHERE key = ?', [k])) || { value: d }).value;
  const setSetting = (q, k, v) => q.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', [k, String(v)]);
  const nameOf = async (uid) => (uid ? ((await db.get('SELECT name, username FROM users WHERE id = ?', [uid])) || {}).name || '' : '');
  // Financial year of a date: April to March → '26-27'
  const fyOf = (d) => { const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)); const s = m >= 4 ? y : y - 1; return `${String(s % 100).padStart(2, '0')}-${String((s + 1) % 100).padStart(2, '0')}`; };
  const stateOfGstin = (g) => { const c = String(g || '').slice(0, 2); return STATES[c] ? { code: c, name: STATES[c] } : null; };

  // Backups include the new tables too.
  try { const { TABLES } = require('./db'); for (const t of NEW_TABLES) if (!TABLES.includes(t)) TABLES.push(t); } catch { /* not needed */ }

  // ---------- one-time setup (safe to run every start) ----------
  const add = async (table, col, type) => {
    if (pg) await db.run(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${col} ${type}`);
    else { try { await db.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch { /* already there */ } }
  };
  const ready = (async () => {
    const idc = pg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    const real = pg ? 'DOUBLE PRECISION' : 'REAL';
    await db.run(`CREATE TABLE IF NOT EXISTS po_units (id ${idc}, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '',
      gstin TEXT NOT NULL DEFAULT '', pan TEXT NOT NULL DEFAULT '', state_name TEXT NOT NULL DEFAULT '', state_code TEXT NOT NULL DEFAULT '',
      sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`);
    await db.run(`CREATE TABLE IF NOT EXISTS po_terms (id ${idc}, name TEXT NOT NULL UNIQUE, price_basis TEXT NOT NULL DEFAULT '', payment_days INTEGER,
      body TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`);
    await db.run(`CREATE TABLE IF NOT EXISTS po_revisions (id ${idc}, po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL, snapshot TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL)`);
    for (const [c, t] of [['unit_id', 'INTEGER'], ['fy', "TEXT NOT NULL DEFAULT ''"], ['revision', 'INTEGER NOT NULL DEFAULT 0'], ['price_basis', "TEXT NOT NULL DEFAULT ''"],
      ['payment_days', 'INTEGER'], ['currency', "TEXT NOT NULL DEFAULT 'INR'"], ['incoterm', "TEXT NOT NULL DEFAULT ''"], ['port', "TEXT NOT NULL DEFAULT ''"],
      ['supplier_contact', "TEXT NOT NULL DEFAULT ''"], ['special_note', "TEXT NOT NULL DEFAULT ''"], ['terms_text', "TEXT NOT NULL DEFAULT ''"],
      ['schedule', "TEXT NOT NULL DEFAULT ''"], ['legacy', 'INTEGER NOT NULL DEFAULT 0'], ['source_ref', "TEXT NOT NULL DEFAULT ''"], ['updated_at', 'TEXT']]) await add('purchase_orders', c, t);
    for (const [c, t] of [['line_no', 'INTEGER'], ['attrs', "TEXT NOT NULL DEFAULT '{}'"], ['item_text', "TEXT NOT NULL DEFAULT ''"], ['item_code', "TEXT NOT NULL DEFAULT ''"],
      ['is_sample', 'INTEGER NOT NULL DEFAULT 0'], ['sample_note', "TEXT NOT NULL DEFAULT ''"], ['rate_shown', real], ['rate_unit', "TEXT NOT NULL DEFAULT ''"]]) await add('po_lines', c, t);
    for (const [c, t] of [['state_name', "TEXT NOT NULL DEFAULT ''"], ['state_code', "TEXT NOT NULL DEFAULT ''"], ['pan', "TEXT NOT NULL DEFAULT ''"],
      ['country', "TEXT NOT NULL DEFAULT 'India'"], ['vat_no', "TEXT NOT NULL DEFAULT ''"], ['payment_days', 'INTEGER'], ['price_basis', "TEXT NOT NULL DEFAULT ''"]]) await add('suppliers', c, t);
    if (!Number((await db.get('SELECT COUNT(*) AS cnt FROM po_units')).cnt)) {
      const fy = fyOf(todayIST());
      let i = 0;
      for (const [code, name, address, gstin, pan, sn, sc, next] of UNITS_SEED) {
        await db.run('INSERT INTO po_units (code, name, address, gstin, pan, state_name, state_code, sort) VALUES (?,?,?,?,?,?,?,?)', [code, name, address, gstin, pan, sn, sc, ++i]);
        await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [`po_seq_${code}_${fy}`, String(next - 1)]);
      }
    }
    if (!Number((await db.get('SELECT COUNT(*) AS cnt FROM po_terms')).cnt)) {
      let i = 0;
      for (const [n, pb, d, body] of TERMS_SEED) await db.run('INSERT INTO po_terms (name, price_basis, payment_days, body, sort) VALUES (?,?,?,?,?)', [n, pb, d, body, ++i]);
    }
    // Non woven structures used on the POs (SMMSS, SSMS, HAT …) and short HI / HO, added once to the Non Woven type lists.
    if (!(await db.get("SELECT 1 AS x FROM settings WHERE key = 'po_nw_options'"))) {
      for (const c of await db.all('SELECT id, fields FROM rm_categories')) {
        const f = J(c.fields, []); let changed = false;
        for (const x of f) {
          if (x.key === 'nw_type' && Array.isArray(x.options)) for (const o of ['SMS', 'SSMS', 'SMMS', 'SMMSS', 'SSMMS', 'HAT', 'Spunlace']) if (!x.options.includes(o)) { x.options.push(o); changed = true; }
        }
        if (changed) await db.run('UPDATE rm_categories SET fields = ? WHERE id = ?', [JSON.stringify(f), c.id]);
      }
      await setSetting(db, 'po_nw_options', '1');
    }
    // Wait for Purchase & Inventory to put in its RM categories first (on a new database), so they are not skipped.
    for (let i = 0; i < 50 && !Number((await db.get('SELECT COUNT(*) AS cnt FROM rm_categories')).cnt); i++) await new Promise(r => setTimeout(r, 200));
    // A category for machine spares and services, so non-stock POs (a ballscrew, a service) can be written too.
    if (!(await db.get("SELECT 1 AS x FROM rm_categories WHERE name = 'Spares & services'"))) {
      await db.run(`INSERT INTO rm_categories (name, pkg_name, fields, show_mfg, show_exp, sort) VALUES ('Spares & services', 'Nos', ?, 0, 0, 99)`,
        [JSON.stringify([{ key: 'make', label: 'Make / model', type: 'text', per: 'lot' }])]);
    }
    const sp = await db.get("SELECT id FROM rm_categories WHERE name = 'Spares & services'");
    for (const n of ['Machine spare part', 'Service']) {
      if (!(await db.get('SELECT 1 AS x FROM materials WHERE lower(name) = lower(?)', [n]))) await db.run("INSERT INTO materials (name, unit, category_id) VALUES (?, 'Nos', ?)", [n, sp.id]);
    }
  })();
  ready.catch(e => console.error('PO module setup failed:', e.message));
  app.use('/api/po', (req, res, next) => ready.then(() => next(), next));

  // ---------- helpers ----------
  async function poColumns(q) {
    const saved = J(await setting(q, 'po_columns', '{}'), {});
    const cats = (await q.all('SELECT id, name, pkg_name, fields FROM rm_categories ORDER BY sort, name')).map(c => ({ ...c, fields: J(c.fields, []) }));
    for (const c of cats) {
      const lot = c.fields.filter(f => f.per === 'lot' && f.type !== 'multi' && !['supplier_product', 'our_product', 'producer'].includes(f.key));
      // Two columns every category can use: a description and the supplier's material no. / code (kept in po_lines.item_text / item_code).
      c.po_fields = [...lot, { key: '_desc', label: 'Description', type: 'text', pseudo: true }, { key: '_code', label: 'Material no. / code', type: 'text', pseudo: true }];
      const def = DEFAULT_COLS.filter(k => lot.some(f => f.key === k));
      if (['Spares & services', 'Packing material', 'Other'].includes(c.name) || !def.length) def.unshift('_desc');
      if (['Glue', 'Packing material', 'Spares & services'].includes(c.name)) def.push('_code');
      c.po_cols = Array.isArray(saved[c.id]) ? saved[c.id].filter(k => c.po_fields.some(f => f.key === k)) : def;
    }
    return cats;
  }
  // Text of the item details, e.g. "13 GSM · 240 mm · HO (hydrophobic) · SMMSS" (goes to po_lines.spec, so GRN and indents show it too).
  const specText = (fields, attrs, cols) => cols.map(k => { const f = fields.find(x => x.key === k); const v = attrs[k]; if (!f || v === undefined || v === '' || v === null) return '';
    return f.key === 'gsm' ? `${v} GSM` : f.unit ? `${v} ${f.unit}` : String(v); }).filter(Boolean).join(' · ');
  const cleanAttrs = (fields, raw) => {
    const out = {}; raw = raw && typeof raw === 'object' ? raw : {};
    for (const f of fields) {
      if (f.pseudo) continue;
      let v = raw[f.key];
      if (v === undefined || v === null || v === '') continue;
      if (f.type === 'number') { v = Number(v); if (!Number.isFinite(v) || v < 0) throw bad(`${f.label} must be a number`); } else v = str(v, 120);
      out[f.key] = v;
    }
    return out;
  };
  const receivedOn = (q, lineId) => q.get(`SELECT COALESCE(SUM(i.qty_in),0) AS r FROM stock_items i JOIN grn_lines gl ON gl.id = i.grn_line_id JOIN grns g ON g.id = gl.grn_id
    WHERE gl.po_line_id = ? AND g.cancelled_at IS NULL AND i.qc_status != 'rejected'`, [lineId]).then(x => round3(Number(x.r) || 0));
  // Received per GRN date for one line (to fill the delivery schedule in order).
  const receiptsOf = (q, lineId) => q.all(`SELECT g.doc_date, COALESCE(SUM(i.qty_in),0) AS r FROM stock_items i JOIN grn_lines gl ON gl.id = i.grn_line_id JOIN grns g ON g.id = gl.grn_id
    WHERE gl.po_line_id = ? AND g.cancelled_at IS NULL AND i.qc_status != 'rejected' GROUP BY g.doc_date ORDER BY g.doc_date`, [lineId]);

  async function poGet(q, pid, withReceipts = true) {
    const p = await q.get(`SELECT p.*, s.name AS supplier_name, s.gstin AS supplier_gstin, s.address AS supplier_address, s.phone AS supplier_phone, s.contact AS supplier_contact_name,
        s.email AS supplier_email, s.state_name AS supplier_state, s.state_code AS supplier_state_code, s.pan AS supplier_pan, s.country AS supplier_country, s.vat_no AS supplier_vat,
        u.code AS unit_code, u.name AS unit_name, u.address AS unit_address, u.gstin AS unit_gstin, u.pan AS unit_pan, u.state_name AS unit_state, u.state_code AS unit_state_code
      FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN po_units u ON u.id = p.unit_id WHERE p.id = ?`, [pid]);
    if (!p) return null;
    p.lines = await q.all(`SELECT pl.*, m.name AS material_name, m.unit AS material_unit, m.pkg_wt, m.category_id, c.name AS category_name, i.doc_no AS indent_no
      FROM po_lines pl JOIN materials m ON m.id = pl.material_id LEFT JOIN rm_categories c ON c.id = m.category_id
      LEFT JOIN indent_lines il ON il.id = pl.indent_line_id LEFT JOIN indents i ON i.id = il.indent_id WHERE pl.po_id = ? ORDER BY COALESCE(pl.line_no, pl.id), pl.id`, [pid]);
    let total = 0, anyRecv = false, allRecv = true, qtyTot = 0;
    p.lines.forEach((l, i) => {
      l.attrs = J(l.attrs, {}); l.line_no = l.line_no || i + 1;
      l.amount = round2(l.qty * (l.rate || 0)); total += l.amount; if (String(l.unit || 'kg').toLowerCase() === 'kg') qtyTot += Number(l.qty) || 0;
      if (l.rate_shown == null && l.rate != null) { l.rate_shown = l.rate; l.rate_unit = l.rate_unit || l.unit; }
    });
    if (withReceipts) for (const l of p.lines) {
      l.received = await receivedOn(q, l.id); l.pending = round3(Math.max(0, l.qty - l.received));
      if (l.received > 0) anyRecv = true;
      if (l.qty > 0 && l.received < l.qty * 0.98) allRecv = false; // within 2 % counts as received in full (same rule as GRN)
      l.receipts = await receiptsOf(q, l.id);
    }
    p.total = round2(total); p.qty_total = round3(qtyTot);
    p.state = p.cancelled_at ? 'cancelled' : p.closed_at ? 'closed' : (anyRecv && allRecv) ? 'received' : anyRecv ? 'part_received'
      : p.pi_status === 'accepted' ? 'confirmed' : p.status === 'issued' ? 'issued' : 'draft';
    p.schedule = J(p.schedule, null);
    if (p.schedule && withReceipts) {
      // Fill each delivery in date order with what came in, line by line.
      const t = todayIST();
      for (const d of p.schedule.rows) d.got = {};
      for (const l of p.lines) {
        let left = l.received;
        for (const d of p.schedule.rows) { const plan = Number(d.qty[l.line_no]) || 0; const g = Math.min(plan, Math.max(0, left)); d.got[l.line_no] = round3(g); left -= g; }
      }
      for (const d of p.schedule.rows) {
        d.plan_total = round3(Object.values(d.qty).reduce((a, x) => a + (Number(x) || 0), 0));
        d.got_total = round3(Object.values(d.got).reduce((a, x) => a + x, 0));
        d.late = !!(d.due && d.due < t && d.got_total < d.plan_total * 0.98 && !['cancelled', 'closed', 'received'].includes(p.state));
      }
    }
    p.received_total = round3(p.lines.filter(l => String(l.unit || 'kg').toLowerCase() === 'kg').reduce((a, l) => a + (l.received || 0), 0));
    return p;
  }

  async function nextPoNo(t, unit, date) {
    const fy = fyOf(date), key = `po_seq_${unit.code}_${fy}`;
    await t.run("INSERT INTO settings (key, value) VALUES (?, '0') ON CONFLICT (key) DO NOTHING", [key]);
    const prefix = `${unit.code}/${fy}/`;
    const used = new Set((await t.all('SELECT doc_no AS doc FROM purchase_orders WHERE doc_no LIKE ?', [prefix + '%'])).map(r => Number(String(r.doc).slice(prefix.length))).filter(Number.isFinite));
    let n = Number((await t.get('SELECT value FROM settings WHERE key = ?', [key])).value) || 0;
    do n++; while (used.has(n));
    await t.run('UPDATE settings SET value = ? WHERE key = ?', [String(n), key]);
    return { doc_no: prefix + String(n).padStart(3, '0'), fy };
  }

  // ================= Meta / masters =================
  app.get('/api/po/meta', auth, needAny('po_view', 'po', 'grn', 'inv_masters'), wrap(async (req, res) => {
    const fy = fyOf(todayIST());
    const units = await db.all('SELECT * FROM po_units ORDER BY active DESC, sort, name');
    for (const u of units) u.next_no = (Number(await setting(db, `po_seq_${u.code}_${fy}`, '0')) || 0) + 1;
    res.json({
      units, fy, states: STATES, price_basis: PRICE_BASIS, currencies: CURRENCIES, schedule_by: SCHEDULE_BY,
      terms: await db.all('SELECT * FROM po_terms ORDER BY active DESC, sort, name'),
      categories: await poColumns(db),
      suppliers: await db.all('SELECT id, name, gstin, contact, phone, email, address, state_name, state_code, pan, country, vat_no, payment_days, price_basis, active FROM suppliers ORDER BY active DESC, name'),
      company: { name: await setting(db, 'company_name', 'MUMUKSH IMPEX LLP') },
    });
  }));

  const unitBody = (b) => {
    const u = { code: str(b.code, 6).toUpperCase().replace(/[^A-Z0-9]/g, ''), name: str(b.name, 80), address: str(b.address, 400), gstin: str(b.gstin, 20).toUpperCase(),
      pan: str(b.pan, 12).toUpperCase(), state_name: str(b.state_name, 60), state_code: str(b.state_code, 2) };
    if (!u.code || u.code.length < 2) throw bad('Unit code: 2 to 6 letters, e.g. RNL');
    if (!u.name) throw bad('Write the unit name');
    const st = stateOfGstin(u.gstin);
    if (st) { u.state_code = u.state_code || st.code; u.state_name = u.state_name || st.name; }
    return u;
  };
  const setNextNo = async (t, code, nextNo) => {
    if (nextNo === undefined || nextNo === null || nextNo === '') return;
    const n = Number(nextNo); if (!Number.isInteger(n) || n < 1 || n > 99999) throw bad('Next PO number: a whole number');
    const fy = fyOf(todayIST());
    const prefix = `${code}/${fy}/`;
    const maxUsed = Math.max(0, ...(await t.all('SELECT doc_no AS doc FROM purchase_orders WHERE doc_no LIKE ?', [prefix + '%'])).map(r => Number(String(r.doc).slice(prefix.length))).filter(Number.isFinite));
    if (n <= maxUsed) throw bad(`Next PO number must be more than ${maxUsed} (already used this year)`);
    await setSetting(t, `po_seq_${code}_${fy}`, n - 1);
  };
  app.post('/api/po/units', auth, need('inv_masters'), wrap(async (req, res) => {
    const u = unitBody(req.body);
    if (await db.get('SELECT 1 AS x FROM po_units WHERE code = ?', [u.code])) throw bad('That unit code is already used');
    const r = await db.run('INSERT INTO po_units (code, name, address, gstin, pan, state_name, state_code, sort) VALUES (?,?,?,?,?,?,?,?) RETURNING id',
      [u.code, u.name, u.address, u.gstin, u.pan, u.state_name, u.state_code, 50]);
    await setNextNo(db, u.code, req.body.next_no || 1);
    await log(db, req.user, 'po_unit_added', `${u.code} · ${u.name}`);
    res.json({ id: r.id });
  }));
  app.put('/api/po/units/:id', auth, need('inv_masters'), wrap(async (req, res) => {
    const old = await db.get('SELECT * FROM po_units WHERE id = ?', [id(req.params.id)]);
    if (!old) return res.status(404).json({ error: 'Not found' });
    const u = unitBody({ ...old, ...req.body, code: old.code }); // the code is part of PO numbers, so it stays
    await db.run('UPDATE po_units SET name=?, address=?, gstin=?, pan=?, state_name=?, state_code=?, active=? WHERE id=?',
      [u.name, u.address, u.gstin, u.pan, u.state_name, u.state_code, req.body.active === undefined ? old.active : (req.body.active ? 1 : 0), old.id]);
    await setNextNo(db, old.code, req.body.next_no);
    await log(db, req.user, 'po_unit_edited', `${old.code} · ${u.name}${req.body.next_no ? ' · next no. ' + req.body.next_no : ''}`);
    res.json({ ok: true });
  }));

  const termBody = (b) => {
    const t = { name: str(b.name, 60), price_basis: str(b.price_basis, 40), payment_days: b.payment_days === '' || b.payment_days == null ? null : qty(b.payment_days, 'Payment days', 365, true), body: str(b.body, 2000) };
    if (!t.name) throw bad('Write a name for the terms');
    return t;
  };
  app.post('/api/po/terms', auth, needAny('po', 'inv_masters'), wrap(async (req, res) => {
    const t = termBody(req.body);
    if (await db.get('SELECT 1 AS x FROM po_terms WHERE lower(name) = lower(?)', [t.name])) throw bad('Terms with that name already exist');
    const r = await db.run('INSERT INTO po_terms (name, price_basis, payment_days, body, sort) VALUES (?,?,?,?,50) RETURNING id', [t.name, t.price_basis, t.payment_days, t.body]);
    await log(db, req.user, 'po_terms_added', t.name);
    res.json({ id: r.id });
  }));
  app.put('/api/po/terms/:id', auth, needAny('po', 'inv_masters'), wrap(async (req, res) => {
    const old = await db.get('SELECT * FROM po_terms WHERE id = ?', [id(req.params.id)]);
    if (!old) return res.status(404).json({ error: 'Not found' });
    const t = termBody({ ...old, ...req.body });
    if (await db.get('SELECT 1 AS x FROM po_terms WHERE lower(name) = lower(?) AND id != ?', [t.name, old.id])) throw bad('Terms with that name already exist');
    await db.run('UPDATE po_terms SET name=?, price_basis=?, payment_days=?, body=?, active=? WHERE id=?',
      [t.name, t.price_basis, t.payment_days, t.body, req.body.active === undefined ? old.active : (req.body.active ? 1 : 0), old.id]);
    await log(db, req.user, 'po_terms_edited', t.name);
    res.json({ ok: true });
  }));
  // Which item details print on the PO, per RM category: { [category_id]: ['gsm', 'width', …] }
  app.put('/api/po/columns', auth, need('inv_masters'), wrap(async (req, res) => {
    const cats = await poColumns(db), out = {};
    for (const c of cats) { const v = req.body[c.id]; if (Array.isArray(v)) out[c.id] = v.map(x => str(x, 40)).filter(k => c.po_fields.some(f => f.key === k)).slice(0, 8); }
    await setSetting(db, 'po_columns', JSON.stringify({ ...J(await setting(db, 'po_columns', '{}'), {}), ...out }));
    await log(db, req.user, 'po_columns', JSON.stringify(out).slice(0, 400));
    res.json({ ok: true });
  }));

  // Supplier details used on the PO (address, state, PAN, country / VAT for import suppliers, usual terms).
  const supBody = (b) => {
    const s = { name: str(b.name, 120), gstin: str(b.gstin, 20).toUpperCase(), contact: str(b.contact, 80), phone: str(b.phone, 40), email: str(b.email, 120), address: str(b.address, 400),
      state_name: str(b.state_name, 60), state_code: str(b.state_code, 2), pan: str(b.pan, 12).toUpperCase(), country: str(b.country, 40) || 'India', vat_no: str(b.vat_no, 40),
      payment_days: b.payment_days === '' || b.payment_days == null ? null : qty(b.payment_days, 'Payment days', 365, true), price_basis: str(b.price_basis, 40) };
    if (!s.name) throw bad('Write the supplier name');
    const st = stateOfGstin(s.gstin);
    if (st) { s.state_code = st.code; if (!s.state_name || s.state_name.toLowerCase() !== st.name.toLowerCase()) s.state_name = st.name; }
    if (s.gstin && !/^\d{2}[A-Z0-9]{13}$/.test(s.gstin)) throw bad('GSTIN should be 15 characters, starting with the 2-digit state code');
    if (s.gstin && !s.pan) s.pan = s.gstin.slice(2, 12);
    return s;
  };
  const SUP_COLS = ['name', 'gstin', 'contact', 'phone', 'email', 'address', 'state_name', 'state_code', 'pan', 'country', 'vat_no', 'payment_days', 'price_basis'];
  app.post('/api/po/suppliers', auth, needAny('po', 'inv_masters'), wrap(async (req, res) => {
    const s = supBody(req.body);
    if (await db.get('SELECT 1 AS x FROM suppliers WHERE lower(name) = lower(?)', [s.name])) throw bad('That supplier already exists');
    const r = await db.run(`INSERT INTO suppliers (${SUP_COLS.join(', ')}, created_at) VALUES (${SUP_COLS.map(() => '?').join(',')},?) RETURNING id`, [...SUP_COLS.map(k => s[k]), now()]);
    if (deps.vendorCodes) await deps.vendorCodes(db);
    await log(db, req.user, 'supplier_added', s.name);
    res.json({ id: r.id });
  }));
  app.put('/api/po/suppliers/:id', auth, needAny('po', 'inv_masters'), wrap(async (req, res) => {
    const old = await db.get('SELECT * FROM suppliers WHERE id = ?', [id(req.params.id)]);
    if (!old) return res.status(404).json({ error: 'Not found' });
    const s = supBody({ ...old, ...req.body });
    if (await db.get('SELECT 1 AS x FROM suppliers WHERE lower(name) = lower(?) AND id != ?', [s.name, old.id])) throw bad('That supplier name already exists');
    await db.run(`UPDATE suppliers SET ${SUP_COLS.map(k => k + '=?').join(', ')} WHERE id=?`, [...SUP_COLS.map(k => s[k]), old.id]);
    await log(db, req.user, 'supplier_edited', s.name);
    res.json({ ok: true });
  }));

  // Last rates of a material (newest first), to show next to the rate box.
  app.get('/api/po/rates', auth, needAny('po_view', 'po'), wrap(async (req, res) => {
    const mid = id(req.query.material_id); if (!mid) return res.json([]);
    const rows = await db.all(`SELECT pl.rate, pl.rate_shown, pl.rate_unit, pl.unit, pl.attrs, pl.item_text, pl.qty, p.id AS po_id, p.doc_no, p.doc_date, p.currency, p.supplier_id, s.name AS supplier_name
      FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id JOIN suppliers s ON s.id = p.supplier_id
      WHERE pl.material_id = ? AND pl.rate IS NOT NULL AND pl.rate > 0 AND p.cancelled_at IS NULL ORDER BY p.doc_date DESC, p.id DESC LIMIT 40`, [mid]);
    res.json(rows.map(r => ({ ...r, attrs: J(r.attrs, {}) })));
  }));

  // ================= List =================
  app.get('/api/po/list', auth, needAny('po_view', 'po', 'grn'), wrap(async (req, res) => {
    const w = [], p = [];
    const qs = str(req.query.q, 60).toLowerCase();
    if (qs) { w.push(`(lower(p.doc_no) LIKE ? OR lower(s.name) LIKE ? OR lower(p.pi_no) LIKE ? OR EXISTS (SELECT 1 FROM po_lines x JOIN materials m ON m.id = x.material_id
      WHERE x.po_id = p.id AND (lower(m.name) LIKE ? OR lower(x.spec) LIKE ? OR lower(x.item_text) LIKE ?)))`); p.push(...Array(6).fill(`%${qs}%`)); }
    if (id(req.query.unit)) { w.push('p.unit_id = ?'); p.push(id(req.query.unit)); }
    if (id(req.query.supplier)) { w.push('p.supplier_id = ?'); p.push(id(req.query.supplier)); }
    if (id(req.query.category)) { w.push('EXISTS (SELECT 1 FROM po_lines x JOIN materials m ON m.id = x.material_id WHERE x.po_id = p.id AND m.category_id = ?)'); p.push(id(req.query.category)); }
    if (isDate(str(req.query.from, 10))) { w.push('p.doc_date >= ?'); p.push(str(req.query.from, 10)); }
    if (isDate(str(req.query.to, 10))) { w.push('p.doc_date <= ?'); p.push(str(req.query.to, 10)); }
    const rows = await db.all(`SELECT p.id FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
      ORDER BY p.doc_date DESC, p.id DESC LIMIT 500`, p);
    const money = can(req.user, 'po_view') || can(req.user, 'po');
    const out = [];
    for (const r of rows) {
      const x = await poGet(db, r.id);
      const cats = [...new Set(x.lines.map(l => l.category_name || 'Other'))];
      out.push({ id: x.id, doc_no: x.doc_no, doc_date: x.doc_date, unit_code: x.unit_code, unit_name: x.unit_name, supplier_name: x.supplier_name, revision: x.revision,
        legacy: x.legacy, currency: x.currency, state: x.state, pi_no: x.pi_no, pi_status: x.pi_status, qty_total: x.qty_total, received_total: x.received_total,
        total: money ? x.total : undefined, line_count: x.lines.length,
        materials: cats.map(c => { const n = x.lines.filter(l => (l.category_name || 'Other') === c).length; return n > 1 ? `${c} ×${n}` : c; }).join(', '),
        late: !!(x.schedule && x.schedule.rows.some(d => d.late)) });
    }
    const st = str(req.query.state, 20);
    res.json(st === 'open' ? out.filter(x => ['issued', 'confirmed', 'part_received'].includes(x.state)) : st ? out.filter(x => x.state === st) : out);
  }));

  // ================= One PO =================
  app.get('/api/po/:id', auth, needAny('po_view', 'po', 'grn'), wrap(async (req, res, next) => {
    if (!id(req.params.id)) return next();
    const p = await poGet(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    p.grns = await db.all(`SELECT g.id, g.doc_no, g.doc_date, g.invoice_no, g.vehicle_no, g.status, g.cancelled_at,
        (SELECT COALESCE(SUM(i.qty_in),0) FROM stock_items i JOIN grn_lines gl ON gl.id = i.grn_line_id WHERE gl.grn_id = g.id) AS qty
      FROM grns g WHERE g.po_id = ? ORDER BY g.doc_date, g.id`, [p.id]);
    p.revisions = await db.all('SELECT id, revision, reason, created_by, created_at FROM po_revisions WHERE po_id = ? ORDER BY revision', [p.id]);
    for (const r of p.revisions) r.by_name = await nameOf(r.created_by);
    p.history = await db.all(`SELECT at, username, action, details FROM audit_log WHERE action LIKE 'po%' AND (details LIKE ? OR details = ?) ORDER BY id`, [p.doc_no + ' %', p.doc_no]);
    p.created_by_name = await nameOf(p.created_by); p.pi_by_name = await nameOf(p.pi_by); p.issued_by_name = await nameOf(p.issued_by);
    if (!can(req.user, 'po_view') && !can(req.user, 'po')) { for (const l of p.lines) { delete l.rate; delete l.rate_shown; delete l.amount; } delete p.total; delete p.pi_amount; }
    res.json(p);
  }));
  app.get('/api/po/:id/revision/:rev', auth, needAny('po_view', 'po'), wrap(async (req, res) => {
    const r = await db.get('SELECT * FROM po_revisions WHERE po_id = ? AND revision = ?', [id(req.params.id), Number(req.params.rev)]);
    if (!r) return res.status(404).json({ error: 'Not found' });
    res.json({ ...J(r.snapshot, {}), revision_reason: r.reason });
  }));

  // ---------- save (new or edit) ----------
  async function poBody(t, b, old) {
    const unit = await t.get('SELECT * FROM po_units WHERE id = ? AND (active = 1 OR id = ?)', [id(b.unit_id), old ? old.unit_id || 0 : 0]);
    if (!unit) throw bad('Choose our unit (Ranala / Surat)');
    const sup = await t.get('SELECT * FROM suppliers WHERE id = ? AND (active = 1 OR id = ?)', [id(b.supplier_id), old ? old.supplier_id : 0]);
    if (!sup) throw bad('Choose the supplier');
    const docDate = str(b.doc_date, 10) || todayIST();
    if (!isDate(docDate)) throw bad('PO date: wrong date');
    if (docDate > todayIST()) throw bad("PO date can't be in the future");
    const currency = CURRENCIES.includes(str(b.currency, 3)) ? str(b.currency, 3) : 'INR';
    const cats = await poColumns(t);
    const lines = [];
    const raw = Array.isArray(b.lines) ? b.lines : [];
    if (raw.length > 80) throw bad('Up to 80 lines on one PO');
    for (const [i, l] of raw.entries()) {
      const m = await t.get('SELECT id, name, unit, category_id FROM materials WHERE id = ?', [id(l.material_id)]);
      if (!m) { if (l.material_id || l.qty) throw bad(`Line ${i + 1}: choose the material`); continue; }
      const label = `Line ${i + 1} (${m.name})`;
      const cat = cats.find(c => c.id === m.category_id) || { po_fields: [], po_cols: [], name: '' };
      const attrs = cleanAttrs(cat.po_fields, l.attrs);
      const sample = !!l.is_sample;
      let q = qty(l.qty, label + ': qty');
      if (!sample && !q) throw bad(`${label}: enter the quantity`);
      if (q === null) q = 0;
      const rateUnit = str(l.rate_unit, 10) || m.unit;
      const shown = sample ? null : qty(l.rate_shown ?? l.rate, label + ': rate', 100_000_000);
      // Keep the rate per material unit: a rate per ton for a material counted in kg is divided by 1000.
      const perKg = rateUnit.toLowerCase() === 'ton' && m.unit.toLowerCase() === 'kg';
      const rate = shown === null ? null : (perKg ? Math.round(shown / 1000 * 1e6) / 1e6 : shown);
      let il = id(l.indent_line_id);
      if (il) {
        const x = await t.get('SELECT l.*, i.status FROM indent_lines l JOIN indents i ON i.id = l.indent_id WHERE l.id = ?', [il]);
        if (!x || x.material_id !== m.id) il = null;
        else {
          const other = Number((await t.get(`SELECT COALESCE(SUM(pl.qty),0) AS o FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id
            WHERE pl.indent_line_id = ? AND p.cancelled_at IS NULL AND p.id != ?`, [il, old ? old.id : 0])).o) || 0;
          if (q > (Number(x.approved_qty) || 0) - other + 1e-6 && str(l.remarks, 200).length < 3) throw bad(`${label}: more than the approved indent quantity left (${round3((x.approved_qty || 0) - other)}). Write the reason in Remarks.`);
        }
      }
      const itemText = str(l.item_text, 200);
      if (cat.name === 'Spares & services' && !itemText) throw bad(`${label}: write what the part or service is`);
      const spec = [itemText, specText(cat.po_fields, attrs, cat.po_cols.length ? cat.po_cols : Object.keys(attrs)), str(l.item_code, 60) ? 'Code ' + str(l.item_code, 60) : ''].filter(Boolean).join(' · ');
      lines.push({ id: id(l.id), line_no: lines.length + 1, material_id: m.id, unit: m.unit, qty: q, rate, rate_shown: shown, rate_unit: rateUnit, attrs, item_text: itemText,
        item_code: str(l.item_code, 60), is_sample: sample ? 1 : 0, sample_note: str(l.sample_note, 60), spec: spec.slice(0, 300), remarks: str(l.remarks, 200), indent_line_id: il });
    }
    if (!lines.length) throw bad('Add at least one material');
    // Delivery schedule: { by: 'week' | 'truck' | 'date', rows: [{ label, due, qty: { [line_no]: kg } }] }
    let schedule = null;
    const sc = b.schedule;
    if (sc && Array.isArray(sc.rows) && sc.rows.length) {
      const by = SCHEDULE_BY[sc.by] ? sc.by : 'date';
      if (sc.rows.length > 24) throw bad('Up to 24 deliveries');
      const rows = sc.rows.map((r, k) => {
        const due = dateOrNull(r.due, `Delivery ${k + 1}`);
        const qmap = {};
        for (const l of lines) { const v = qty(r.qty && r.qty[l.line_no], `Delivery ${k + 1}, line ${l.line_no}`); if (v) qmap[l.line_no] = v; }
        return { label: str(r.label, 40) || `${SCHEDULE_BY[by]} ${k + 1}`, due, qty: qmap };
      }).filter(r => Object.keys(r.qty).length || r.due);
      for (const l of lines) {
        const plan = rows.reduce((a, r) => a + (r.qty[l.line_no] || 0), 0);
        if (plan > l.qty * 1.001 + 1e-6 && !l.is_sample) throw bad(`Line ${l.line_no}: the schedule (${round3(plan)}) is more than the order (${l.qty})`);
      }
      if (rows.length) schedule = { by, rows };
    }
    const pd = b.payment_days === '' || b.payment_days == null ? null : qty(b.payment_days, 'Payment days', 365, true);
    return {
      unit, sup, doc_date: docDate, currency, price_basis: str(b.price_basis, 40), payment_days: pd, incoterm: str(b.incoterm, 40), port: str(b.port, 80),
      supplier_contact: str(b.supplier_contact, 120), special_note: str(b.special_note, 800), terms_text: str(b.terms_text, 2000), delivery_date: dateOrNull(b.delivery_date, 'Delivery by')
        || (schedule ? schedule.rows.map(r => r.due).filter(Boolean).sort().pop() || null : null),
      schedule, lines,
    };
  }
  const poCols = (b) => [b.unit.id, b.sup.id, b.doc_date, b.delivery_date, b.payment_days != null ? `${b.payment_days} days` : '', b.price_basis, b.special_note,
    b.price_basis, b.payment_days, b.currency, b.incoterm, b.port, b.supplier_contact, b.special_note, b.terms_text, b.schedule ? JSON.stringify(b.schedule) : ''];
  const PO_COLS = 'unit_id, supplier_id, doc_date, delivery_date, payment_terms, delivery_terms, remarks, price_basis, payment_days, currency, incoterm, port, supplier_contact, special_note, terms_text, schedule';
  const PO_SET = PO_COLS.split(', ').map(c => c + '=?').join(', ');
  const insertLine = (t, pid, l) => t.run(`INSERT INTO po_lines (po_id, indent_line_id, material_id, qty, unit, rate, gst_pct, spec, remarks, line_no, attrs, item_text, item_code, is_sample, sample_note, rate_shown, rate_unit)
    VALUES (?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?)`, [pid, l.indent_line_id, l.material_id, l.qty, l.unit, l.rate, l.spec, l.remarks, l.line_no, JSON.stringify(l.attrs), l.item_text, l.item_code, l.is_sample, l.sample_note, l.rate_shown, l.rate_unit]);
  const updateLine = (t, l) => t.run(`UPDATE po_lines SET indent_line_id=?, material_id=?, qty=?, unit=?, rate=?, spec=?, remarks=?, line_no=?, attrs=?, item_text=?, item_code=?, is_sample=?, sample_note=?, rate_shown=?, rate_unit=? WHERE id=?`,
    [l.indent_line_id, l.material_id, l.qty, l.unit, l.rate, l.spec, l.remarks, l.line_no, JSON.stringify(l.attrs), l.item_text, l.item_code, l.is_sample, l.sample_note, l.rate_shown, l.rate_unit, l.id]);

  app.post('/api/po', auth, need('po'), wrap(async (req, res) => {
    const out = await db.tx(async (t) => {
      const b = await poBody(t, req.body);
      const { doc_no, fy } = await nextPoNo(t, b.unit, b.doc_date);
      const issue = !!req.body.issue;
      const r = await t.run(`INSERT INTO purchase_orders (doc_no, fy, status, issued_at, issued_by, created_by, created_at, ${PO_COLS})
        VALUES (?,?,?,?,?,?,?,${Array(16).fill('?').join(',')}) RETURNING id`,
        [doc_no, fy, issue ? 'issued' : 'draft', issue ? now() : null, issue ? req.user.id : null, req.user.id, now(), ...poCols(b)]);
      for (const l of b.lines) await insertLine(t, r.id, l);
      await log(t, req.user, 'po_created', `${doc_no} · ${b.sup.name} · ${b.lines.length} line(s)${issue ? ' · sent' : ' · draft'}`);
      return { id: r.id, doc_no };
    });
    res.json(out);
  }));

  app.put('/api/po/:id', auth, need('po'), wrap(async (req, res, next) => {
    if (!id(req.params.id)) return next();
    const p = await poGet(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    if (['cancelled', 'closed'].includes(p.state)) throw bad(`This PO is ${p.state}. Reopen it first.`);
    if (p.legacy && !req.user.is_super) throw bad('Old POs brought in from Excel can be changed by the Super Admin only');
    const sent = p.state !== 'draft';
    const reason = str(req.body.reason, 300);
    if (sent && reason.length < 3) throw bad('Write the reason for changing a PO that was sent to the supplier');
    await db.tx(async (t) => {
      const b = await poBody(t, req.body, p);
      if (b.unit.id !== p.unit_id && p.unit_id) throw bad("The unit can't be changed after saving (it is part of the PO number). Cancel this PO and make a new one.");
      // Lines that already have receipts must stay (their qty can't go below what came).
      const keep = new Set(b.lines.map(l => l.id).filter(Boolean));
      for (const l of p.lines) {
        const used = await t.get('SELECT 1 AS x FROM grn_lines WHERE po_line_id = ?', [l.id]);
        const nl = b.lines.find(x => x.id === l.id);
        if (!keep.has(l.id) && used) throw bad(`Line ${l.line_no} (${l.material_name}) has GRNs. It can't be removed.`);
        if (nl && used && nl.material_id !== l.material_id) throw bad(`Line ${l.line_no} has GRNs. Its material can't be changed.`);
        if (nl && nl.qty + 1e-6 < (l.received || 0)) throw bad(`Line ${l.line_no}: ${l.received} already received, the qty can't be less`);
      }
      if (sent) {
        const snap = { ...p, history: undefined, revisions: undefined, grns: undefined };
        await t.run('INSERT INTO po_revisions (po_id, revision, snapshot, reason, created_by, created_at) VALUES (?,?,?,?,?,?)', [p.id, p.revision || 0, JSON.stringify(snap), reason, req.user.id, now()]);
      }
      await t.run(`UPDATE purchase_orders SET ${PO_SET}, revision=?, updated_at=? WHERE id=?`, [...poCols(b), sent ? (p.revision || 0) + 1 : p.revision || 0, now(), p.id]);
      for (const l of p.lines) if (!keep.has(l.id)) await t.run('DELETE FROM po_lines WHERE id = ?', [l.id]);
      for (const l of b.lines) {
        if (l.id && p.lines.some(x => x.id === l.id)) await updateLine(t, l); else await insertLine(t, p.id, l);
      }
      await log(t, req.user, 'po_edited', `${p.doc_no}${sent ? ` · revision ${(p.revision || 0) + 1} · ${reason}` : ''}`);
    });
    res.json({ ok: true });
  }));

  // ================= Import old POs (from the Excel sheet, made into "Old POs for ERP import.xlsx") =================
  // Body: { apply: bool, pos: [{ po_no, doc_date, unit_code, supplier, gstin, state_name, state_code, address, contact, currency, price_basis, payment_days, notes, revision, still_open,
  //          lines: [{ category, material, material_id?, gsm, width, treatment, structure, size, colour, code, old_code, qty, unit, rate, sample, other }] }] }
  app.post('/api/po/import', auth, need('po'), wrap(async (req, res) => {
    const list = (Array.isArray(req.body.pos) ? req.body.pos.slice(0, 1000) : []).sort((a, b) => (Number(a.revision) || 0) - (Number(b.revision) || 0));
    if (!list.length) throw bad('No POs in the file');
    const apply = !!req.body.apply;
    const cats = await poColumns(db);
    const units = await db.all('SELECT * FROM po_units');
    const mats = await db.all('SELECT id, name, unit, category_id FROM materials');
    const catByName = (n) => (/spare|service|non-stock/i.test(String(n || '')) ? cats.find(c => c.name === 'Spares & services') : null)
      || cats.find(c => c.name.toLowerCase() === String(n || '').toLowerCase().trim())
      || cats.find(c => String(n || '').toLowerCase().includes(c.name.toLowerCase())) || cats.find(c => c.name === 'Other');
    // Material for an import line: chosen id, else same name, else the material of that category named like the category, else a new one.
    const map = req.body.map && typeof req.body.map === 'object' ? req.body.map : {};
    const keyOf = (l) => `${str(l.category, 60)}|${str(l.material, 120)}`.toLowerCase();
    const guessMat = (l) => {
      const nm = str(l.material, 120);
      const byName = mats.find(m => m.name.toLowerCase() === nm.toLowerCase() || m.name.toLowerCase().replace(/\s+/g, '') === nm.toLowerCase().replace(/\s+/g, ''));
      if (byName) return { id: byName.id };
      const c = catByName(l.category);
      if (c && c.name === 'Spares & services') { const sm = mats.find(m => m.name === (/service/i.test(nm + l.category) ? 'Service' : 'Machine spare part')); if (sm) return { id: sm.id }; }
      const inCat = mats.filter(m => c && m.category_id === c.id);
      const like = inCat.find(m => m.name.toLowerCase() === (c ? c.name.toLowerCase() : '')) || (inCat.length === 1 ? inCat[0] : null);
      if (like) return { id: like.id };
      return { create: (c && c.name !== 'Other' ? c.name : nm) || 'Other material', category_id: c ? c.id : null };
    };
    const pickMat = (l) => {
      const chosen = map[keyOf(l)];
      if (id(chosen) && mats.some(m => m.id === id(chosen))) return { id: id(chosen) };
      if (chosen === 'new') { const g = guessMat(l); if (g.create) return g; const c = catByName(l.category); return { create: c && c.name !== 'Other' ? c.name : str(l.material, 120) || 'Other material', category_id: c ? c.id : null }; }
      if (id(l.material_id) && mats.some(m => m.id === id(l.material_id))) return { id: id(l.material_id) };
      return guessMat(l);
    };
    const report = { pos: 0, lines: 0, new_suppliers: [], new_materials: [], skipped: [], problems: [], mapping: [] };
    // Each different material written in the sheet (category + name), with the ERP material it will go to.
    const seenKey = new Set();
    for (const x of list) for (const l of Array.isArray(x.lines) ? x.lines : []) {
      const k = keyOf(l); if (seenKey.has(k)) continue; seenKey.add(k);
      const g = pickMat(l), c = catByName(l.category);
      report.mapping.push({ key: k, category: str(l.category, 60), material: str(l.material, 120), category_id: c ? c.id : null, material_id: g.id || null, create: g.create || null,
        count: list.reduce((a, y) => a + (Array.isArray(y.lines) ? y.lines.filter(z => keyOf(z) === k).length : 0), 0) });
    }
    const seenSup = new Set(), seenMat = new Set();
    const doIt = async (t) => {
      const supCache = new Map(), matCache = new Map();
      for (const x of list) {
        const unit = units.find(u => u.code === str(x.unit_code, 6).toUpperCase());
        const docNo = str(x.po_no, 40);
        const rev = Number(x.revision) || 0;
        if (!unit) { report.problems.push(`${docNo}: unit "${x.unit_code}" not found`); continue; }
        if (!isDate(str(x.doc_date, 10))) { report.problems.push(`${docNo}: wrong date`); continue; }
        const finalNo = rev ? `${docNo}` : docNo;
        const exists = await t.get('SELECT id, revision FROM purchase_orders WHERE doc_no = ?', [finalNo]);
        // A revised PO in the sheet: the later tab replaces the earlier one, and the earlier one is kept as revision 0.
        if (exists && !rev) { report.skipped.push(`${finalNo} (already in the ERP)`); continue; }
        const supName = str(x.supplier, 120);
        if (!supName) { report.problems.push(`${docNo}: no supplier`); continue; }
        let supId = supCache.get(supName.toLowerCase());
        if (!supId) {
          const s = await t.get('SELECT id FROM suppliers WHERE lower(name) = lower(?)', [supName]);
          if (s) supId = s.id;
          else {
            if (!seenSup.has(supName.toLowerCase())) { report.new_suppliers.push(supName); seenSup.add(supName.toLowerCase()); }
            if (apply) {
              const gst = str(x.gstin, 20).toUpperCase(), st = stateOfGstin(gst);
              const foreign = str(x.currency, 3) && str(x.currency, 3) !== 'INR';
              supId = (await t.run(`INSERT INTO suppliers (name, gstin, address, contact, state_name, state_code, pan, country, vat_no, payment_days, price_basis, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
                [supName, foreign ? '' : gst, str(x.address, 400), str(x.contact, 80), st ? st.name : str(x.state_name, 60), st ? st.code : str(x.state_code, 2), !foreign && gst.length === 15 ? gst.slice(2, 12) : '',
                  foreign ? 'Outside India' : 'India', foreign ? gst : '', Number(x.payment_days) || null, str(x.price_basis, 40), now()])).id;
            } else supId = -1;
          }
          supCache.set(supName.toLowerCase(), supId);
        }
        const lines = [];
        for (const [i, l] of (Array.isArray(x.lines) ? x.lines : []).entries()) {
          const pick = pickMat(l);
          let mid = pick.id;
          if (!mid) {
            const key = pick.create.toLowerCase();
            if (!seenMat.has(key)) { report.new_materials.push(pick.create); seenMat.add(key); }
            mid = matCache.get(key);
            if (!mid && apply) {
              const ex = await t.get('SELECT id FROM materials WHERE lower(name) = lower(?)', [pick.create]);
              mid = ex ? ex.id : (await t.run("INSERT INTO materials (name, unit, category_id) VALUES (?, 'kg', ?) RETURNING id", [pick.create, pick.category_id])).id;
              mats.push({ id: mid, name: pick.create, unit: 'kg', category_id: pick.category_id });
            }
            matCache.set(key, mid || -1);
          }
          const c = catByName(l.category) || { po_fields: [], po_cols: [] };
          const has = (k) => c.po_fields.some(f => f.key === k);
          const attrs = {};
          if (l.gsm !== '' && l.gsm != null && Number.isFinite(Number(l.gsm)) && has('gsm')) attrs.gsm = Number(l.gsm);
          if (l.width !== '' && l.width != null && Number.isFinite(Number(l.width)) && has('width')) attrs.width = Number(l.width);
          const tr = str(l.treatment, 20).toUpperCase();
          if (tr && has('treatment')) attrs.treatment = tr === 'HO' ? 'HO (hydrophobic)' : tr === 'HI' ? 'HI (hydrophilic)' : tr;
          if (str(l.structure, 30) && has('nw_type')) attrs.nw_type = str(l.structure, 30).toUpperCase();
          if (str(l.size, 60) && has('size')) attrs.size = str(l.size, 60);
          if (str(l.colour, 60)) { if (has('colour')) attrs.colour = str(l.colour, 60); else if (has('print')) attrs.print = str(l.colour, 60); }
          const unitTxt = str(l.unit, 10).toLowerCase();
          const sample = !!l.sample || /sample/i.test(str(l.material, 120));
          let q = Number(l.qty) || 0, note = '';
          if (unitTxt.startsWith('roll')) { note = `${q} Rolls`; q = 0; }
          if (unitTxt.startsWith('ton')) q = q * 1000; // kept in kg
          const shown = sample || l.rate === '' || l.rate == null || !Number.isFinite(Number(l.rate)) ? null : Number(l.rate);
          const rate = shown === null ? null : unitTxt.startsWith('ton') ? Math.round(shown / 1000 * 1e6) / 1e6 : shown;
          const code = [str(l.code, 60), str(l.old_code, 60) ? 'old ' + str(l.old_code, 60) : ''].filter(Boolean).join(' / ');
          const norm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const itemText = norm(l.material) === norm(c.name) || norm(l.material) === norm((mats.find(m => m.id === mid) || {}).name) ? '' : str(l.material, 200);
          const spec = [itemText, specText(c.po_fields, attrs, c.po_cols.length ? c.po_cols : Object.keys(attrs)), code ? 'Code ' + code : '', note].filter(Boolean).join(' · ');
          lines.push({ line_no: i + 1, material_id: mid, unit: unitTxt.startsWith('ton') ? 'kg' : (str(l.unit, 10) && !unitTxt.startsWith('roll') && !unitTxt.includes('?') ? str(l.unit, 10) : 'kg'),
            qty: round3(q), rate, rate_shown: shown, rate_unit: unitTxt.startsWith('ton') ? 'Ton' : '', attrs, item_text: itemText, item_code: code, is_sample: sample ? 1 : 0,
            sample_note: note || (sample ? 'Sample' : ''), spec: spec.slice(0, 300), remarks: str(l.other, 200), indent_line_id: null });
        }
        if (!lines.length) { report.problems.push(`${docNo}: no lines`); continue; }
        report.pos++; report.lines += lines.length;
        if (!apply) continue;
        const pd = Number(x.payment_days) || null;
        const inr = (str(x.currency, 3) || 'INR') === 'INR';
        const termsText = [str(x.price_basis, 40) ? `Rates are ${str(x.price_basis, 40)}.` : '', inr ? 'Rates are exclusive of GST.' : '', pd ? `Payment term: ${pd} days.` : '']
          .filter(Boolean).map((t, k) => `${k + 1}. ${t}`).join('\n');
        const cols = [unit.id, supId, str(x.doc_date, 10), null, pd ? `${pd} days` : '', str(x.price_basis, 40), '', str(x.price_basis, 40), pd, str(x.currency, 3) || 'INR', inr ? '' : 'CIF', '',
          str(x.contact, 120), str(x.notes, 800), termsText, ''];
        let pid;
        if (exists && rev) {
          const cur = await poGet(t, exists.id, false);
          await t.run('INSERT INTO po_revisions (po_id, revision, snapshot, reason, created_by, created_at) VALUES (?,?,?,?,?,?)', [exists.id, cur.revision || 0, JSON.stringify(cur), 'Revised PO in the Excel sheet', req.user.id, now()]);
          await t.run(`UPDATE purchase_orders SET ${PO_SET}, revision=?, updated_at=? WHERE id=?`, [...cols, rev, now(), exists.id]);
          await t.run('DELETE FROM po_lines WHERE po_id = ? AND NOT EXISTS (SELECT 1 FROM grn_lines g WHERE g.po_line_id = po_lines.id)', [exists.id]);
          pid = exists.id;
        } else {
          pid = (await t.run(`INSERT INTO purchase_orders (doc_no, fy, status, issued_at, pi_status, legacy, source_ref, created_by, created_at, closed_at, close_reason, revision, ${PO_COLS})
            VALUES (?,?,'issued',?,'accepted',1,?,?,?,?,?,?,${Array(16).fill('?').join(',')}) RETURNING id`,
            [finalNo, fyOf(str(x.doc_date, 10)), now(), str(x.sheet, 40), req.user.id, now(), x.still_open ? null : now(), x.still_open ? null : 'Old PO brought in from Excel', rev, ...cols])).id;
        }
        for (const l of lines) await insertLine(t, pid, l);
      }
      // PO numbers per unit and year continue after the highest imported number.
      if (apply) for (const u of units) {
        const fy = fyOf(todayIST()), prefix = `${u.code}/${fy}/`;
        const mx = Math.max(0, ...(await t.all('SELECT doc_no AS doc FROM purchase_orders WHERE doc_no LIKE ?', [prefix + '%'])).map(r => Number(String(r.doc).slice(prefix.length))).filter(Number.isFinite));
        const key = `po_seq_${u.code}_${fy}`;
        const cur = Number(await setting(t, key, '0')) || 0;
        if (mx > cur) await setSetting(t, key, mx);
      }
      if (apply) await log(t, req.user, 'po_import', `${report.pos} old POs, ${report.lines} lines from Excel`);
    };
    if (apply) await db.tx(doIt); else await doIt(db);
    res.json(report);
  }));
}

module.exports = { register };
