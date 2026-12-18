// Module 3: Purchase & Inventory — raw material and packing material.
// Indent → Purchase order (PUR-) → supplier PI accepted → GRN (inward, roll by roll) → QC → stock.
// Stock is kept roll / bag / box at a time (stock_items, code RM26-00001); the balance of each is the sum of rm_ledger.
// Issue and return slips of the RM Issue module take material out of (and back into) these rolls.

// GRN fields per RM category, as in "Raw Material Fields.xlsx" (17-12-2026). per 'lot' = once per lot, 'pkg' = per roll / bag / box.
// source: 'sku' (Brand / SKU list), 'producer' (producer master), 'material' (our product name = a material of this category).
const NW = [
  { key: 'nw_kind', label: 'Non Woven category', type: 'select', options: ['Spunbond', 'HAT', 'ADL', 'PPF'], per: 'lot' },
  { key: 'quality', label: 'Quality', type: 'select', options: ['Soft', 'Super Soft'], per: 'lot' },
  { key: 'uses', label: 'Uses', type: 'multi', source: 'sku', per: 'lot' },
  { key: 'nw_type', label: 'Type', type: 'select', options: ['SSS', 'SSMMS'], per: 'lot' },
  { key: 'treatment', label: 'HO / HI / Laminated', type: 'select', options: ['HO', 'HI', 'Laminated'], per: 'lot' },
  { key: 'gsm', label: 'GSM', type: 'number', per: 'lot', req: true },
  { key: 'width', label: 'Width', unit: 'mm', type: 'number', per: 'lot', req: true },
  { key: 'supplier_product', label: "Supplier's product name", type: 'text', per: 'lot' },
  { key: 'our_product', label: 'Our product name', type: 'select', source: 'material', per: 'lot' },
  { key: 'surface', label: 'Design', type: 'select', options: ['Plain', 'Bubble'], per: 'lot' },
  { key: 'length', label: 'Length', unit: 'm', type: 'number', per: 'pkg' },
];
const TAPE = [
  { key: 'tape_name', label: 'Tape name', type: 'select', options: ['Hook', 'Magic Tape', 'PP Tape'], per: 'lot' },
  { key: 'uses', label: 'Uses', type: 'multi', source: 'sku', per: 'lot' },
  { key: 'gsm', label: 'GSM', type: 'number', per: 'lot' },
  { key: 'width', label: 'Width', unit: 'mm', type: 'number', per: 'lot' },
  { key: 'supplier_product', label: "Supplier's product name", type: 'text', per: 'lot' },
  { key: 'our_product', label: 'Our product name', type: 'select', source: 'material', per: 'lot' },
  { key: 'length', label: 'Length', unit: 'm', type: 'number', per: 'pkg' },
];
const PE = [
  { key: 'uses', label: 'Uses in SKU / size', type: 'multi', source: 'sku', per: 'lot' },
  { key: 'breathable', label: 'Breathable', type: 'select', options: ['Yes', 'No'], per: 'lot' },
  { key: 'colour', label: 'Colour', type: 'select', options: ['1', '2', '3', '4'], per: 'lot' },
  { key: 'gsm', label: 'GSM', type: 'number', per: 'lot', req: true },
  { key: 'width', label: 'Width', unit: 'mm', type: 'number', per: 'lot', req: true },
  { key: 'supplier_product', label: "Supplier's product name", type: 'text', per: 'lot' },
  { key: 'our_product', label: 'Our product name', type: 'select', source: 'material', per: 'lot' },
  { key: 'length', label: 'Length', unit: 'm', type: 'number', per: 'pkg' },
];
const PULP = [
  { key: 'producer', label: 'Producer', type: 'select', source: 'producer', per: 'lot' },
  { key: 'grade', label: 'Grade', type: 'text', per: 'lot' },
  { key: 'brand', label: 'Brand name', type: 'text', per: 'lot' },
  { key: 'gsm', label: 'GSM', type: 'number', per: 'lot' },
  { key: 'width', label: 'Width', unit: 'mm', type: 'number', per: 'lot' },
  { key: 'length', label: 'Length', unit: 'm', type: 'number', per: 'pkg' },
  { key: 'gross_wt', label: 'Gross weight', unit: 'kg', type: 'number', per: 'pkg' },
  { key: 'admt_wt', label: 'ADMT weight', unit: 'kg', type: 'number', per: 'pkg' },
];
const SAP = [
  { key: 'producer', label: 'Producer name', type: 'select', source: 'producer', per: 'lot' },
  { key: 'brand', label: 'Brand name', type: 'text', per: 'lot' },
  { key: 'grade', label: 'Grade', type: 'text', per: 'lot' },
];
const SPANDEX = [
  { key: 'producer', label: 'Producer', type: 'select', source: 'producer', per: 'lot' },
  { key: 'brand', label: 'Brand name', type: 'text', per: 'lot' },
  { key: 'grade', label: 'Grade', type: 'text', per: 'lot' },
  { key: 'dtex', label: 'Dtex', type: 'select', options: ['470', '620', '680', '780', '940', '1120'], per: 'lot' },
  { key: 'length', label: 'Length', unit: 'm', type: 'number', per: 'pkg' },
  { key: 'spool_wt', label: 'Weight / spool', unit: 'kg', type: 'number', per: 'pkg' },
  { key: 'spools', label: 'No. of spools', type: 'number', per: 'pkg' },
];
const GLUE = [
  { key: 'producer', label: 'Producer', type: 'select', source: 'producer', per: 'lot' },
  { key: 'brand', label: 'Brand', type: 'text', per: 'lot' },
  { key: 'grade', label: 'Grade', type: 'text', per: 'lot' },
  { key: 'glue_type', label: 'Type', type: 'select', options: ['Construction', 'Elastic', 'Wetness', 'Core'], per: 'lot', req: true },
  { key: 'pkts', label: 'No. of packets / box', type: 'number', per: 'pkg' },
  { key: 'pkt_wt', label: 'Weight / packet', unit: 'kg', type: 'number', per: 'pkg' },
];
const PACKING = [
  { key: 'size', label: 'Size', type: 'text', per: 'lot' },
  { key: 'print', label: 'Print / brand', type: 'text', per: 'lot' },
];
// [name, pkg name, show mfg date, show expiry date, fields]
const SEED_CATEGORIES = [
  ['Non Woven', 'Roll', 1, 0, NW],
  ['PE Back Sheet', 'Roll', 1, 0, PE],
  ['Pulp', 'Roll', 1, 1, PULP],
  ['SAP', 'Bag', 1, 1, SAP],
  ['PPF', 'Roll', 1, 0, NW],
  ['ADL Non Woven', 'Roll', 1, 0, NW],
  ['Spandex', 'Box', 0, 0, SPANDEX],
  ['Glue', 'Box', 1, 1, GLUE],
  ['S-Cut Side Tape Non Woven', 'Roll', 1, 0, NW],
  ['Hook', 'Roll', 1, 0, TAPE],
  ['Magic Tape', 'Roll', 1, 0, TAPE],
  ['PP Tape', 'Roll', 1, 0, TAPE],
  ['Frontal Tape', 'Roll', 1, 0, NW],
  ['Packing material', 'Bundle', 0, 0, PACKING],
  ['Other', 'Lot', 0, 0, []],
];
// Old choice → new choice, for GRNs entered before the fields changed (17-12-2026).
const OPTION_MAP = {
  nw_kind: { 'SAT / ADL': 'ADL', 'SAT': 'HAT' }, quality: { 'Super soft': 'Super Soft' },
  treatment: { 'HO (hydrophobic)': 'HO', 'HI (hydrophilic)': 'HI' },
  breathable: { 'Breathable': 'Yes', 'Non-breathable': 'No' },
  colour: { '1 colour': '1', '2 colour': '2', '3 colour': '3', '4 colour': '4' },
  glue_type: { 'Wetness indicator': 'Wetness' },
};
// Which category an existing material most likely belongs to (checked in this order).
const GUESS = [[/magic/i, 'Magic Tape'], [/hook/i, 'Hook'], [/hot ?melt|glue|adhesive|wetness/i, 'Glue'], [/\badl\b|acquisition/i, 'ADL Non Woven'],
  [/s[\s-]?cut|side tape/i, 'S-Cut Side Tape Non Woven'], [/frontal|landing/i, 'Frontal Tape'], [/\bppf\b/i, 'PPF'],
  [/pp tape|disposal|rear tape/i, 'PP Tape'], [/non ?-?woven|tissue/i, 'Non Woven'], [/\bpe\b|back ?sheet|film/i, 'PE Back Sheet'],
  [/pulp/i, 'Pulp'], [/\bsap\b|super absorbent/i, 'SAP'], [/spandex|elastic|lycra/i, 'Spandex'],
  [/poly ?bag|carton|master bag|release paper|label|box/i, 'Packing material']];
const SEED_LOCATIONS = [['RM Store', 'rm', 1], ['Production floor', 'rm', 2], ['FG Store', 'fg', 3], ['Godown No. 14', 'fg', 4]];
// Godown kinds: RM store, FG godown, both; packing hold, bale area, selling area, scrap yard (17-12-2026).
const LOC_KINDS = ['rm', 'fg', 'both', 'hold', 'bale', 'sell', 'yard'];
const PM_KINDS = ['', 'pouch', 'inner', 'outer', 'tape', 'other'];
const FIELD_TYPES = ['text', 'number', 'date', 'select', 'multi', 'yesno'];
// Units a material can be counted in. Blank = the unit of its RM category.
const STOCK_UNITS = ['Roll', 'Bag', 'Box', 'Bundle', 'Carton', 'Drum', 'Spool', 'Pcs', 'Kg'];
// The unit a material is counted in, in SQL (m = materials, c = rm_categories).
const PU = "COALESCE(NULLIF(m.stock_unit, ''), c.pkg_name, 'Lot')";

function register(app, deps) {
  const { db, auth, need, wrap, bad, log, str, isDate, now, todayIST, nextNo, qty, round3, can } = deps;
  const needAny = (...perms) => (req, res, next) => (perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." }));
  const J = (txt, d) => { try { const v = JSON.parse(txt || ''); return v ?? d; } catch { return d; } };
  const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const setting = async (k, d = '') => ((await db.get('SELECT value FROM settings WHERE key = ?', [k])) || { value: d }).value;
  const nameOf = async (uid) => (uid ? ((await db.get('SELECT name, username FROM users WHERE id = ?', [uid])) || {}) : {}).name || '';
  const dateOrNull = (v, label) => { const s = str(v, 10); if (!s) return null; if (!isDate(s)) throw bad(`${label}: wrong date`); return s; };

  // ---------- one-time setup ----------
  const ready = (async () => {
    for (const k of ['ind_seq', 'pur_seq', 'grn_seq', 'opn_seq', 'trf_seq', 'adj_seq', 'isu_seq', 'rtn_seq']) await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [k, '0']);
    await db.run("INSERT INTO settings (key, value) VALUES ('inv_issue_from_stock', '0') ON CONFLICT (key) DO NOTHING");
    await db.run("INSERT INTO settings (key, value) VALUES ('inv_po_terms', 'Material as per specification. COA must come with every lot. Our PO number on the invoice.') ON CONFLICT (key) DO NOTHING");
    if (!Number((await db.get('SELECT COUNT(*) AS cnt FROM inv_locations')).cnt)) for (const [n, k, s] of SEED_LOCATIONS) await db.run('INSERT INTO inv_locations (name, kind, sort) VALUES (?,?,?)', [n, k, s]);
    if (!Number((await db.get('SELECT COUNT(*) AS cnt FROM rm_categories')).cnt)) {
      let i = 0;
      for (const [n, p, mfg, exp, f] of SEED_CATEGORIES) await db.run('INSERT INTO rm_categories (name, pkg_name, show_mfg, show_exp, fields, sort) VALUES (?,?,?,?,?,?)', [n, p, mfg, exp, JSON.stringify(f), ++i]);
      await db.run("INSERT INTO settings (key, value) VALUES ('grn_fields_v2', 'fresh') ON CONFLICT (key) DO NOTHING");
    }
    // Once: bring the categories made before 17-12-2026 to the fields of "Raw Material Fields.xlsx".
    if (!(await db.get("SELECT 1 AS x FROM settings WHERE key = 'grn_fields_v2'"))) await db.tx(async (t) => {
      const report = [];
      for (const [n, , mfg, exp, f] of SEED_CATEGORIES) {
        const c = await t.get('SELECT * FROM rm_categories WHERE name = ?', [n]); if (!c) continue;
        const old = J(c.fields, []), fields = JSON.parse(JSON.stringify(f));
        const lines = await t.all('SELECT gl.id, gl.attrs FROM grn_lines gl JOIN materials m ON m.id = gl.material_id WHERE m.category_id = ?', [c.id]);
        const items = await t.all('SELECT i.id, i.attrs FROM stock_items i JOIN materials m ON m.id = i.material_id WHERE m.category_id = ?', [c.id]);
        const used = new Map(); // key → Set of values already entered
        for (const r of [...lines, ...items]) for (const [k, v] of Object.entries(J(r.attrs, {}))) { if (!used.has(k)) used.set(k, new Set()); (Array.isArray(v) ? v : [v]).forEach(x => used.get(k).add(String(x))); }
        // Map old choices to the new ones; a choice already used that has no new match stays in the list.
        const remap = (k, v) => (OPTION_MAP[k] && OPTION_MAP[k][v] !== undefined ? OPTION_MAP[k][v] : v);
        for (const fl of fields) if (fl.options && used.has(fl.key)) for (const v of used.get(fl.key)) { const nv = remap(fl.key, v); if (nv && !fl.options.includes(nv)) fl.options.push(nv); }
        // A field of the old list that was filled on some GRN and is not in the new list is kept at the end, marked (old).
        for (const of of old) if (!fields.some(x => x.key === of.key) && used.has(of.key)) fields.push({ ...of, label: of.label + ' (old)' });
        for (const [tbl, rows] of [['grn_lines', lines], ['stock_items', items]]) for (const r of rows) {
          const a = J(r.attrs, {}); let ch = false;
          for (const k of Object.keys(a)) { if (!OPTION_MAP[k]) continue; const nv = Array.isArray(a[k]) ? a[k].map(v => remap(k, v)) : remap(k, a[k]); if (JSON.stringify(nv) !== JSON.stringify(a[k])) { a[k] = nv; ch = true; } }
          if (ch) await t.run(`UPDATE ${tbl} SET attrs = ? WHERE id = ?`, [JSON.stringify(a), r.id]);
        }
        await t.run('UPDATE rm_categories SET fields = ?, show_mfg = ?, show_exp = ? WHERE id = ?', [JSON.stringify(fields), mfg, exp, c.id]);
        report.push(`${n}: ${fields.length} fields`);
      }
      await t.run("INSERT INTO settings (key, value) VALUES ('grn_fields_v2', ?) ON CONFLICT (key) DO NOTHING", [report.join('; ').slice(0, 900)]);
    });
    const cats = await db.all('SELECT id, name FROM rm_categories');
    const byName = new Map(cats.map(c => [c.name, c.id]));
    for (const m of await db.all('SELECT id, name FROM materials WHERE category_id IS NULL')) {
      const g = GUESS.find(([re]) => re.test(m.name));
      await db.run('UPDATE materials SET category_id = ? WHERE id = ?', [byName.get(g ? g[1] : 'Other') || null, m.id]);
    }
  })();
  app.use('/api/inv', (req, res, next) => ready.then(() => next(), next));

  // ---------- helpers ----------
  async function categoryOf(q, materialId) {
    const m = await q.get(`SELECT m.*, c.name AS category, ${PU} AS pkg_name, c.fields, c.show_mfg, c.show_exp FROM materials m LEFT JOIN rm_categories c ON c.id = m.category_id WHERE m.id = ?`, [materialId]);
    if (!m) throw bad('Unknown material');
    m.fieldList = J(m.fields, []);
    return m;
  }
  // Keep only the fields of this category, each in its right form. Required ones must be filled.
  function cleanAttrs(fields, raw, per, label) {
    const out = {};
    raw = raw && typeof raw === 'object' ? raw : {};
    for (const f of fields.filter(x => x.per === per)) {
      let v = raw[f.key];
      if (f.type === 'number') {
        if (v === '' || v === null || v === undefined) v = null;
        else { v = Number(v); if (!Number.isFinite(v) || v < 0) throw bad(`${label}: ${f.label} must be a number`); }
      } else if (f.type === 'multi') v = (Array.isArray(v) ? v : String(v || '').split(',')).map(x => str(x, 60)).filter(Boolean).slice(0, 60);
      else if (f.type === 'date') { v = str(v, 10); if (v && !isDate(v)) throw bad(`${label}: ${f.label} wrong date`); }
      else v = str(v, 120);
      const empty = v === null || v === '' || (Array.isArray(v) && !v.length);
      if (empty && f.req) throw bad(`${label}: fill ${f.label}`);
      if (!empty) out[f.key] = v;
    }
    return out;
  }
  async function newItemCode(t) {
    const yy = todayIST().slice(2, 4), key = 'rm_item_seq_' + yy;
    await t.run("INSERT INTO settings (key, value) VALUES (?, '0') ON CONFLICT (key) DO NOTHING", [key]);
    const n = Number((await t.get('UPDATE settings SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = ? RETURNING value', [key])).value);
    return `RM${yy}-${String(n).padStart(5, '0')}`;
  }
  const post = (t, item, q, type, refId, refNo, date, user, note = '') => t.run(
    'INSERT INTO rm_ledger (stock_item_id, qty, ref_type, ref_id, ref_no, doc_date, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [item, round3(q), type, refId, refNo, date, note, user ? user.id : null, now()]);
  const balanceOf = async (q, itemId) => round3(Number((await q.get('SELECT COALESCE(SUM(qty), 0) AS b FROM rm_ledger WHERE stock_item_id = ?', [itemId])).b) || 0);
  const BAL = '(SELECT COALESCE(SUM(l.qty), 0) FROM rm_ledger l WHERE l.stock_item_id = i.id)';
  // Rolls / bags / boxes left in one stock item: its count × the share of its weight still there (e.g. 40 bags, 925 of 1000 kg → 37).
  // A count of 0 means the rolls were not counted (a lot brought in from a stock sheet).
  const pkgsLeft = (it, bal) => { const n = it.pkg_count === null || it.pkg_count === undefined ? 1 : Number(it.pkg_count), q = Number(it.qty_in) || 0; return q > 0 && n > 0 ? Math.round(n * Math.max(bal, 0) / q * 100) / 100 : 0; };

  // ================= Masters =================
  app.get('/api/inv/meta', auth, wrap(async (req, res) => {
    res.json({
      categories: (await db.all('SELECT * FROM rm_categories ORDER BY sort, name')).map(c => ({ ...c, fields: J(c.fields, []) })),
      locations: await db.all('SELECT * FROM inv_locations ORDER BY active DESC, sort, name'),
      suppliers: await db.all('SELECT id, name, gstin, vendor_code, active FROM suppliers ORDER BY active DESC, name'),
      materials: await db.all('SELECT id, name, unit, category_id, min_stock, stock_unit, pkg_wt, extra_limit, pm_kind, active FROM materials ORDER BY active DESC, name'),
      producers: await db.all('SELECT id, name FROM producers WHERE active = 1 ORDER BY name'),
      stock_units: STOCK_UNITS,
      skus: await db.all(`SELECT k.id, k.code, k.brand, p.name AS product_name, p.size FROM skus k LEFT JOIN products p ON p.id = k.product_id WHERE k.active = 1 ORDER BY k.code`),
      settings: { issue_from_stock: await setting('inv_issue_from_stock', '0'), po_terms: await setting('inv_po_terms'), issue_against_allotment: await setting('inv_issue_allot', '0') },
      loc_kinds: LOC_KINDS, pm_kinds: PM_KINDS,
    });
  }));
  app.put('/api/inv/settings', auth, need('inv_masters'), wrap(async (req, res) => {
    const b = req.body;
    if ('issue_from_stock' in b) await db.run("UPDATE settings SET value = ? WHERE key = 'inv_issue_from_stock'", [b.issue_from_stock ? '1' : '0']);
    if ('issue_against_allotment' in b) await db.run("INSERT INTO settings (key, value) VALUES ('inv_issue_allot', ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [b.issue_against_allotment ? '1' : '0']);
    if ('po_terms' in b) await db.run("UPDATE settings SET value = ? WHERE key = 'inv_po_terms'", [str(b.po_terms, 1500)]);
    await log(db, req.user, 'inv_settings', JSON.stringify(b).slice(0, 500));
    res.json({ ok: true });
  }));

  // Suppliers
  const supplierBody = (b) => ({ name: str(b.name, 120), gstin: str(b.gstin, 20).toUpperCase(), contact: str(b.contact, 80), phone: str(b.phone, 40), email: str(b.email, 120), address: str(b.address, 400) });
  app.get('/api/inv/suppliers', auth, wrap(async (req, res) => res.json(await db.all('SELECT * FROM suppliers ORDER BY active DESC, name'))));
  app.post('/api/inv/suppliers', auth, needAny('inv_masters', 'po'), wrap(async (req, res) => {
    const s = supplierBody(req.body);
    if (s.name.length < 2) throw bad('Write the supplier name');
    if (await db.get('SELECT 1 AS x FROM suppliers WHERE lower(name) = lower(?)', [s.name])) throw bad('That supplier already exists');
    const r = await db.run('INSERT INTO suppliers (name, gstin, contact, phone, email, address, created_at) VALUES (?,?,?,?,?,?,?) RETURNING id', [s.name, s.gstin, s.contact, s.phone, s.email, s.address, now()]);
    if (deps.vendorCodes) await deps.vendorCodes(db);
    await log(db, req.user, 'supplier_added', s.name);
    res.json({ id: r.id });
  }));
  app.put('/api/inv/suppliers/:id', auth, need('inv_masters'), wrap(async (req, res) => {
    const old = await db.get('SELECT * FROM suppliers WHERE id = ?', [id(req.params.id)]);
    if (!old) return res.status(404).json({ error: 'Not found' });
    const s = { ...old, ...supplierBody({ ...old, ...req.body }) };
    if (s.name.length < 2) throw bad('Write the supplier name');
    if (await db.get('SELECT 1 AS x FROM suppliers WHERE lower(name) = lower(?) AND id != ?', [s.name, old.id])) throw bad('That supplier name already exists');
    const active = 'active' in req.body ? (req.body.active ? 1 : 0) : old.active;
    await db.run('UPDATE suppliers SET name=?, gstin=?, contact=?, phone=?, email=?, address=?, active=? WHERE id=?', [s.name, s.gstin, s.contact, s.phone, s.email, s.address, active, old.id]);
    await log(db, req.user, 'supplier_changed', s.name);
    res.json({ ok: true });
  }));

  // Locations (godowns, stores)
  app.post('/api/inv/locations', auth, need('inv_masters'), wrap(async (req, res) => {
    const name = str(req.body.name, 60), kind = LOC_KINDS.includes(req.body.kind) ? req.body.kind : 'rm';
    if (!name) throw bad('Write the location name');
    if (await db.get('SELECT 1 AS x FROM inv_locations WHERE lower(name) = lower(?)', [name])) throw bad('That location already exists');
    const r = await db.run('INSERT INTO inv_locations (name, kind, sort) VALUES (?,?,?) RETURNING id', [name, kind, 99]);
    await log(db, req.user, 'location_added', name);
    res.json({ id: r.id });
  }));
  app.put('/api/inv/locations/:id', auth, need('inv_masters'), wrap(async (req, res) => {
    const l = await db.get('SELECT * FROM inv_locations WHERE id = ?', [id(req.params.id)]);
    if (!l) return res.status(404).json({ error: 'Not found' });
    const name = 'name' in req.body ? str(req.body.name, 60) : l.name;
    if (!name) throw bad('Write the location name');
    if (await db.get('SELECT 1 AS x FROM inv_locations WHERE lower(name) = lower(?) AND id != ?', [name, l.id])) throw bad('That location already exists');
    const kind = LOC_KINDS.includes(req.body.kind) ? req.body.kind : l.kind;
    const active = 'active' in req.body ? (req.body.active ? 1 : 0) : l.active;
    await db.run('UPDATE inv_locations SET name=?, kind=?, active=? WHERE id=?', [name, kind, active, l.id]);
    await log(db, req.user, 'location_changed', name);
    res.json({ ok: true });
  }));

  // RM categories and their fields
  function cleanFields(list) {
    if (!Array.isArray(list)) throw bad('Fields missing');
    const keys = new Set();
    return list.slice(0, 40).map((f, i) => {
      const label = str(f.label, 60); if (!label) throw bad(`Field ${i + 1}: write its name`);
      let key = str(f.key, 30).toLowerCase() || label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'f' + (i + 1);
      if (!/^[a-z0-9_]+$/.test(key)) key = 'f' + (i + 1);
      if (['qty', 'lot_no', 'pkg_no', 'mfg_date', 'exp_date', 'supplier'].includes(key)) key += '_x';
      while (keys.has(key)) key += '_2';
      keys.add(key);
      const type = FIELD_TYPES.includes(f.type) ? f.type : 'text';
      const o = { key, label, type, per: f.per === 'pkg' ? 'pkg' : 'lot' };
      if (type === 'select' || type === 'multi') {
        if (['sku', 'producer', 'material'].includes(f.source)) o.source = f.source;
        else { o.options = (Array.isArray(f.options) ? f.options : String(f.options || '').split(',')).map(x => str(x, 60)).filter(Boolean).slice(0, 50); if (!o.options.length) throw bad(`${label}: write the choices`); }
      }
      if (str(f.unit, 10)) o.unit = str(f.unit, 10);
      if (f.req) o.req = true;
      return o;
    });
  }
  app.post('/api/inv/categories', auth, need('inv_masters'), wrap(async (req, res) => {
    const name = str(req.body.name, 60);
    if (!name) throw bad('Write the category name');
    if (await db.get('SELECT 1 AS x FROM rm_categories WHERE lower(name) = lower(?)', [name])) throw bad('That category already exists');
    const r = await db.run('INSERT INTO rm_categories (name, pkg_name, fields, show_mfg, show_exp, sort) VALUES (?,?,?,?,?,?) RETURNING id',
      [name, str(req.body.pkg_name, 20) || 'Roll', JSON.stringify(cleanFields(req.body.fields || [])), req.body.show_mfg ? 1 : 0, req.body.show_exp ? 1 : 0, 99]);
    await log(db, req.user, 'rm_category_added', name);
    res.json({ id: r.id });
  }));
  app.put('/api/inv/categories/:id', auth, need('inv_masters'), wrap(async (req, res) => {
    const c = await db.get('SELECT * FROM rm_categories WHERE id = ?', [id(req.params.id)]);
    if (!c) return res.status(404).json({ error: 'Not found' });
    const b = req.body;
    const name = 'name' in b ? str(b.name, 60) : c.name;
    if (!name) throw bad('Write the category name');
    if (await db.get('SELECT 1 AS x FROM rm_categories WHERE lower(name) = lower(?) AND id != ?', [name, c.id])) throw bad('That category already exists');
    const fields = 'fields' in b ? JSON.stringify(cleanFields(b.fields)) : c.fields;
    await db.run('UPDATE rm_categories SET name=?, pkg_name=?, fields=?, show_mfg=?, show_exp=?, active=? WHERE id=?', [name, 'pkg_name' in b ? (str(b.pkg_name, 20) || 'Roll') : c.pkg_name, fields,
      'show_mfg' in b ? (b.show_mfg ? 1 : 0) : c.show_mfg, 'show_exp' in b ? (b.show_exp ? 1 : 0) : c.show_exp, 'active' in b ? (b.active ? 1 : 0) : c.active, c.id]);
    await log(db, req.user, 'rm_category_changed', name);
    res.json({ ok: true });
  }));
  // Materials: category and minimum stock (name and unit are kept under Masters → Materials too)
  app.post('/api/inv/materials', auth, need('inv_masters'), wrap(async (req, res) => {
    const name = str(req.body.name, 120), unit = ['kg', 'pcs', 'mtr', 'roll'].includes(req.body.unit) ? req.body.unit : 'kg';
    if (!name) throw bad('Write the material name');
    if (await db.get('SELECT 1 AS x FROM materials WHERE lower(name) = lower(?)', [name])) throw bad('That material already exists');
    const r = await db.run('INSERT INTO materials (name, unit, category_id, min_stock) VALUES (?,?,?,?) RETURNING id', [name, unit, id(req.body.category_id), qty(req.body.min_stock, 'Minimum stock')]);
    await log(db, req.user, 'material_added', name);
    res.json({ id: r.id });
  }));
  app.put('/api/inv/materials/:id', auth, need('inv_masters'), wrap(async (req, res) => {
    const m = await db.get('SELECT * FROM materials WHERE id = ?', [id(req.params.id)]);
    if (!m) return res.status(404).json({ error: 'Not found' });
    const cat = 'category_id' in req.body ? id(req.body.category_id) : m.category_id;
    const min = 'min_stock' in req.body ? qty(req.body.min_stock, 'Minimum stock') : m.min_stock;
    const su = 'stock_unit' in req.body ? str(req.body.stock_unit, 20) : m.stock_unit;
    if (su && !STOCK_UNITS.includes(su)) throw bad('Counted in: choose from the list');
    const wt = 'pkg_wt' in req.body ? qty(req.body.pkg_wt, 'Weight of one') : m.pkg_wt;
    const lim = 'extra_limit' in req.body ? qty(req.body.extra_limit, 'Extra issue limit') : m.extra_limit;
    const pmk = 'pm_kind' in req.body ? str(req.body.pm_kind, 10) : m.pm_kind;
    if (!PM_KINDS.includes(pmk || '')) throw bad('Packing material kind: choose from the list');
    await db.run('UPDATE materials SET category_id = ?, min_stock = ?, stock_unit = ?, pkg_wt = ?, extra_limit = ?, pm_kind = ? WHERE id = ?', [cat, min, su || '', wt, lim, pmk || '', m.id]);
    await log(db, req.user, 'material_changed', `${m.name}: category, counted in ${su || 'category unit'}${wt ? `, ${wt} ${m.unit} each` : ''}, minimum stock ${min ?? '—'}`);
    res.json({ ok: true });
  }));

  // ================= Indents =================
  const indentStatus = async (q, ind) => {
    if (['pending', 'rejected', 'cancelled', 'closed'].includes(ind.status)) return ind.status;
    const lines = await q.all(`SELECT l.approved_qty, (SELECT COALESCE(SUM(pl.qty),0) FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id
      WHERE pl.indent_line_id = l.id AND p.cancelled_at IS NULL) AS ordered FROM indent_lines l WHERE l.indent_id = ?`, [ind.id]);
    const open = lines.filter(l => (Number(l.approved_qty) || 0) > (Number(l.ordered) || 0) + 1e-9);
    if (!open.length) return 'ordered';
    return lines.some(l => Number(l.ordered) > 0) ? 'part_ordered' : 'approved';
  };
  app.get('/api/inv/indents', auth, needAny('indent_view', 'indent', 'indent_approve', 'po'), wrap(async (req, res) => {
    const q = `%${str(req.query.q, 60).toLowerCase()}%`;
    const rows = await db.all(`SELECT i.*, (SELECT COUNT(*) FROM indent_lines l WHERE l.indent_id = i.id) AS line_count,
        (SELECT GROUP_CONCAT_X FROM indent_lines l JOIN materials m ON m.id = l.material_id WHERE l.indent_id = i.id) AS mats
      FROM indents i WHERE lower(i.doc_no) LIKE ? OR lower(i.requested_by) LIKE ? OR lower(i.department) LIKE ? ORDER BY i.id DESC LIMIT 300`
      .replace('GROUP_CONCAT_X', db.kind === 'postgres' ? "string_agg(m.name, ', ')" : "group_concat(m.name, ', ')"), [q, q, q]);
    for (const r of rows) r.status = await indentStatus(db, r);
    const st = str(req.query.status, 20);
    res.json(st ? rows.filter(r => r.status === st || (st === 'open' && ['approved', 'part_ordered'].includes(r.status))) : rows);
  }));
  const getIndent = async (iid) => {
    const i = await db.get('SELECT * FROM indents WHERE id = ?', [iid]);
    if (!i) return null;
    i.status = await indentStatus(db, i);
    i.lines = await db.all(`SELECT l.*, m.name AS material_name, (SELECT COALESCE(SUM(pl.qty),0) FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id
      WHERE pl.indent_line_id = l.id AND p.cancelled_at IS NULL) AS ordered FROM indent_lines l JOIN materials m ON m.id = l.material_id WHERE l.indent_id = ? ORDER BY l.id`, [iid]);
    i.pos = await db.all(`SELECT DISTINCT p.id, p.doc_no FROM purchase_orders p JOIN po_lines pl ON pl.po_id = p.id JOIN indent_lines l ON l.id = pl.indent_line_id WHERE l.indent_id = ?`, [iid]);
    i.created_by_name = await nameOf(i.created_by); i.decided_by_name = await nameOf(i.decided_by);
    return i;
  };
  app.get('/api/inv/indents/:id', auth, needAny('indent_view', 'indent', 'indent_approve', 'po'), wrap(async (req, res) => {
    const i = await getIndent(id(req.params.id));
    if (!i) return res.status(404).json({ error: 'Not found' });
    res.json(i);
  }));
  async function indentLines(b) {
    const out = [];
    for (const l of Array.isArray(b.lines) ? b.lines.slice(0, 60) : []) {
      const mid = id(l.material_id); if (!mid) continue;
      const m = await db.get('SELECT id, name, unit FROM materials WHERE id = ?', [mid]);
      if (!m) throw bad('Unknown material');
      const q = qty(l.qty, m.name + ': qty');
      if (!q) throw bad(`${m.name}: enter the quantity`);
      // Size details (GSM, width …) as simple values; the specification text is made from them when not written.
      const attrs = {};
      if (l.attrs && typeof l.attrs === 'object') for (const [k, v] of Object.entries(l.attrs).slice(0, 12)) if (/^[a-z_]{1,30}$/.test(k) && v !== '' && v !== null && v !== undefined && typeof v !== 'object') attrs[k] = typeof v === 'number' ? v : str(v, 60);
      const auto = [attrs.gsm ? attrs.gsm + ' GSM' : '', attrs.width ? attrs.width + ' mm' : ''].filter(Boolean).join(' × ');
      out.push({ material_id: m.id, qty: q, unit: m.unit, spec: str(l.spec, 200) || auto, remarks: str(l.remarks, 200), attrs: JSON.stringify(attrs) });
    }
    if (!out.length) throw bad('Add at least one material');
    return out;
  }
  app.post('/api/inv/indents', auth, need('indent'), wrap(async (req, res) => {
    const b = req.body, lines = await indentLines(b);
    const requested = str(b.requested_by, 80) || req.user.name || req.user.username;
    const newId = await db.tx(async (t) => {
      const no = await nextNo(t, 'ind_seq', 'IND-', 'indents', 'doc_no');
      const r = await t.run(`INSERT INTO indents (doc_no, doc_date, needed_by, department, requested_by, priority, remarks, created_by, created_at)
        VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`, [no, todayIST(), dateOrNull(b.needed_by, 'Needed by'), str(b.department, 60), requested,
        ['Urgent', 'Normal'].includes(b.priority) ? b.priority : 'Normal', str(b.remarks, 400), req.user.id, now()]);
      for (const l of lines) await t.run('INSERT INTO indent_lines (indent_id, material_id, qty, unit, spec, remarks, attrs) VALUES (?,?,?,?,?,?,?)', [r.id, l.material_id, l.qty, l.unit, l.spec, l.remarks, l.attrs]);
      await log(t, req.user, 'indent_created', `${no} · ${lines.length} material(s)`);
      return r.id;
    });
    res.json({ id: newId });
  }));
  app.put('/api/inv/indents/:id', auth, need('indent'), wrap(async (req, res) => {
    const i = await db.get('SELECT * FROM indents WHERE id = ?', [id(req.params.id)]);
    if (!i) return res.status(404).json({ error: 'Not found' });
    if (i.status !== 'pending') throw bad('Only an indent waiting for approval can be changed');
    if (i.created_by !== req.user.id && !can(req.user, 'indent_approve')) throw bad('Only the person who made it can change it');
    const b = req.body, lines = await indentLines(b);
    await db.tx(async (t) => {
      await t.run('UPDATE indents SET needed_by=?, department=?, requested_by=?, priority=?, remarks=? WHERE id=?', [dateOrNull(b.needed_by, 'Needed by'), str(b.department, 60),
        str(b.requested_by, 80) || i.requested_by, ['Urgent', 'Normal'].includes(b.priority) ? b.priority : 'Normal', str(b.remarks, 400), i.id]);
      await t.run('DELETE FROM indent_lines WHERE indent_id = ?', [i.id]);
      for (const l of lines) await t.run('INSERT INTO indent_lines (indent_id, material_id, qty, unit, spec, remarks, attrs) VALUES (?,?,?,?,?,?,?)', [i.id, l.material_id, l.qty, l.unit, l.spec, l.remarks, l.attrs]);
      await log(t, req.user, 'indent_edited', i.doc_no);
    });
    res.json({ ok: true });
  }));
  // Approve (quantities can be lowered), reject, cancel (by its maker while pending) or close (no more POs needed).
  app.post('/api/inv/indents/:id/decide', auth, wrap(async (req, res) => {
    const i = await db.get('SELECT * FROM indents WHERE id = ?', [id(req.params.id)]);
    if (!i) return res.status(404).json({ error: 'Not found' });
    const action = req.body.action, note = str(req.body.note, 300);
    await db.tx(async (t) => {
      if (action === 'approve' || action === 'reject') {
        if (!can(req.user, 'indent_approve')) throw bad("You can't approve indents");
        if (i.status !== 'pending') throw bad('This indent is already decided');
        if (action === 'reject' && note.length < 3) throw bad('Write the reason for rejecting');
        if (action === 'approve') {
          const given = new Map((Array.isArray(req.body.lines) ? req.body.lines : []).map(l => [Number(l.id), l.approved_qty]));
          for (const l of await t.all('SELECT * FROM indent_lines WHERE indent_id = ?', [i.id])) {
            const q = given.has(l.id) ? qty(given.get(l.id), 'Approved qty') : l.qty;
            await t.run('UPDATE indent_lines SET approved_qty = ? WHERE id = ?', [q ?? 0, l.id]);
          }
        }
        await t.run('UPDATE indents SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?', [action === 'approve' ? 'approved' : 'rejected', req.user.id, now(), note, i.id]);
      } else if (action === 'cancel') {
        if (i.status !== 'pending') throw bad('Only an indent waiting for approval can be cancelled');
        if (i.created_by !== req.user.id && !can(req.user, 'indent_approve')) throw bad('Only the person who made it can cancel it');
        await t.run("UPDATE indents SET status='cancelled', decided_by=?, decided_at=?, decision_note=? WHERE id=?", [req.user.id, now(), note, i.id]);
      } else if (action === 'close') {
        if (!can(req.user, 'indent_approve') && !can(req.user, 'po')) throw bad("You can't close indents");
        if (i.status !== 'approved') throw bad('Only an approved indent can be closed');
        if (note.length < 3) throw bad('Write why no more is needed');
        await t.run("UPDATE indents SET status='closed', decision_note=? WHERE id=?", [note, i.id]);
      } else throw bad('Unknown action');
      await log(t, req.user, 'indent_' + action, `${i.doc_no}${note ? ' · ' + note : ''}`);
    });
    res.json({ ok: true });
  }));
  // Approved indent quantities not yet on a purchase order (to start a PO from).
  app.get('/api/inv/indent-open', auth, need('po'), wrap(async (req, res) => {
    const rows = await db.all(`SELECT l.*, i.doc_no, i.doc_date, i.needed_by, i.priority, i.department, m.name AS material_name,
        (SELECT COALESCE(SUM(pl.qty),0) FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id WHERE pl.indent_line_id = l.id AND p.cancelled_at IS NULL) AS ordered
      FROM indent_lines l JOIN indents i ON i.id = l.indent_id JOIN materials m ON m.id = l.material_id
      WHERE i.status = 'approved' ORDER BY i.id, l.id`);
    res.json(rows.map(r => ({ ...r, attrs: J(r.attrs, {}), open_qty: round3((Number(r.approved_qty) || 0) - (Number(r.ordered) || 0)) })).filter(r => r.open_qty > 1e-9));
  }));

  // ================= Purchase orders =================
  const receivedOn = (q, poLineId) => q.get(`SELECT COALESCE(SUM(i.qty_in),0) AS r FROM stock_items i JOIN grn_lines gl ON gl.id = i.grn_line_id JOIN grns g ON g.id = gl.grn_id
    WHERE gl.po_line_id = ? AND g.cancelled_at IS NULL AND i.qc_status != 'rejected'`, [poLineId]).then(x => round3(Number(x.r) || 0));
  async function poFull(q, pid) {
    const p = await q.get('SELECT p.*, s.name AS supplier_name, s.gstin AS supplier_gstin, s.address AS supplier_address, s.phone AS supplier_phone, s.contact AS supplier_contact FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE p.id = ?', [pid]);
    if (!p) return null;
    p.lines = await q.all(`SELECT pl.*, m.name AS material_name, m.pkg_wt, ${PU} AS pkg_name, i.doc_no AS indent_no FROM po_lines pl JOIN materials m ON m.id = pl.material_id LEFT JOIN rm_categories c ON c.id = m.category_id
      LEFT JOIN indent_lines il ON il.id = pl.indent_line_id LEFT JOIN indents i ON i.id = il.indent_id WHERE pl.po_id = ? ORDER BY pl.id`, [pid]);
    let total = 0, gst = 0, anyRecv = false, allRecv = true;
    for (const l of p.lines) {
      l.received = await receivedOn(q, l.id);
      l.pending = round3(Math.max(0, l.qty - l.received));
      l.amount = Math.round((l.qty * (l.rate || 0)) * 100) / 100;
      total += l.amount; gst += l.amount * (l.gst_pct || 0) / 100;
      if (l.received > 0) anyRecv = true;
      if (l.received < l.qty * 0.98) allRecv = false; // within 2 % counts as received in full
    }
    p.total = Math.round(total * 100) / 100; p.gst = Math.round(gst * 100) / 100; p.grand = Math.round((total + gst) * 100) / 100;
    p.state = p.cancelled_at ? 'cancelled' : p.closed_at ? 'closed' : (anyRecv && allRecv) ? 'received' : anyRecv ? 'part_received'
      : p.pi_status === 'accepted' ? 'confirmed' : p.status === 'issued' ? 'issued' : 'draft';
    return p;
  }
  app.get('/api/inv/pos', auth, needAny('po_view', 'po', 'grn'), wrap(async (req, res) => {
    const q = `%${str(req.query.q, 60).toLowerCase()}%`;
    const rows = await db.all(`SELECT p.id FROM purchase_orders p JOIN suppliers s ON s.id = p.supplier_id WHERE lower(p.doc_no) LIKE ? OR lower(s.name) LIKE ? OR lower(p.pi_no) LIKE ?
      ORDER BY p.id DESC LIMIT 300`, [q, q, q]);
    const out = [];
    for (const r of rows) { const p = await poFull(db, r.id); out.push({ ...p, lines: undefined, line_count: p.lines.length, materials: p.lines.map(l => l.material_name).join(', ') }); }
    const st = str(req.query.state, 20);
    res.json(st === 'open' ? out.filter(p => ['issued', 'confirmed', 'part_received'].includes(p.state)) : st ? out.filter(p => p.state === st) : out);
  }));
  app.get('/api/inv/pos/:id', auth, needAny('po_view', 'po', 'grn'), wrap(async (req, res) => {
    const p = await poFull(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    p.grns = await db.all('SELECT id, doc_no, doc_date, invoice_no, status, cancelled_at FROM grns WHERE po_id = ? ORDER BY id', [p.id]);
    p.created_by_name = await nameOf(p.created_by); p.pi_by_name = await nameOf(p.pi_by);
    p.terms = await setting('inv_po_terms');
    if (!can(req.user, 'po_view') && !can(req.user, 'po')) { for (const l of p.lines) { delete l.rate; delete l.amount; } delete p.total; delete p.gst; delete p.grand; delete p.pi_amount; }
    res.json(p);
  }));
  async function poBody(t, b, oldId) {
    const sup = await t.get('SELECT id FROM suppliers WHERE id = ? AND active = 1', [id(b.supplier_id)]);
    if (!sup) throw bad('Choose the supplier');
    const lines = [];
    for (const l of Array.isArray(b.lines) ? b.lines.slice(0, 60) : []) {
      const m = await t.get('SELECT id, name, unit FROM materials WHERE id = ?', [id(l.material_id)]);
      if (!m) continue;
      const q = qty(l.qty, m.name + ': qty'); if (!q) throw bad(`${m.name}: enter the quantity`);
      const rate = qty(l.rate, m.name + ': rate', 10_000_000), g = qty(l.gst_pct, m.name + ': GST %', 100);
      let il = id(l.indent_line_id);
      if (il) {
        const x = await t.get(`SELECT l.*, i.status FROM indent_lines l JOIN indents i ON i.id = l.indent_id WHERE l.id = ?`, [il]);
        if (!x || x.material_id !== m.id) il = null;
        else {
          const other = Number((await t.get(`SELECT COALESCE(SUM(pl.qty),0) AS o FROM po_lines pl JOIN purchase_orders p ON p.id = pl.po_id
            WHERE pl.indent_line_id = ? AND p.cancelled_at IS NULL AND p.id != ?`, [il, oldId || 0])).o) || 0;
          if (q > (Number(x.approved_qty) || 0) - other + 1e-6 && str(l.remarks, 200).length < 3) throw bad(`${m.name}: more than the approved indent quantity left (${round3((x.approved_qty || 0) - other)}). Write the reason in Remarks.`);
        }
      }
      lines.push({ material_id: m.id, unit: m.unit, qty: q, rate, gst_pct: g, spec: str(l.spec, 300), remarks: str(l.remarks, 200), indent_line_id: il });
    }
    if (!lines.length) throw bad('Add at least one material');
    return { supplier_id: sup.id, delivery_date: dateOrNull(b.delivery_date, 'Delivery date'), payment_terms: str(b.payment_terms, 200), delivery_terms: str(b.delivery_terms, 200), remarks: str(b.remarks, 600), lines };
  }
  const insertPoLines = async (t, pid, lines) => { for (const l of lines) await t.run('INSERT INTO po_lines (po_id, indent_line_id, material_id, qty, unit, rate, gst_pct, spec, remarks) VALUES (?,?,?,?,?,?,?,?,?)', [pid, l.indent_line_id, l.material_id, l.qty, l.unit, l.rate, l.gst_pct, l.spec, l.remarks]); };
  app.post('/api/inv/pos', auth, need('po'), wrap(async (req, res) => {
    const newId = await db.tx(async (t) => {
      const b = await poBody(t, req.body);
      const no = await nextNo(t, 'pur_seq', 'PUR-', 'purchase_orders', 'doc_no');
      const issue = !!req.body.issue;
      const r = await t.run(`INSERT INTO purchase_orders (doc_no, doc_date, supplier_id, delivery_date, payment_terms, delivery_terms, remarks, status, issued_at, issued_by, created_by, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, todayIST(), b.supplier_id, b.delivery_date, b.payment_terms, b.delivery_terms, b.remarks, issue ? 'issued' : 'draft', issue ? now() : null, issue ? req.user.id : null, req.user.id, now()]);
      await insertPoLines(t, r.id, b.lines);
      await log(t, req.user, 'po_created', `${no}${issue ? ' (issued)' : ' (draft)'} · ${b.lines.length} line(s)`);
      return r.id;
    });
    res.json({ id: newId });
  }));
  app.put('/api/inv/pos/:id', auth, need('po'), wrap(async (req, res) => {
    const p = await poFull(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    if (!['draft', 'issued', 'confirmed'].includes(p.state)) throw bad('This purchase order can no longer be changed');
    if (p.state !== 'draft' && str(req.body.reason, 200).length < 3) throw bad('Write the reason for changing an issued PO');
    await db.tx(async (t) => {
      const b = await poBody(t, req.body, p.id);
      await t.run('UPDATE purchase_orders SET supplier_id=?, delivery_date=?, payment_terms=?, delivery_terms=?, remarks=? WHERE id=?', [b.supplier_id, b.delivery_date, b.payment_terms, b.delivery_terms, b.remarks, p.id]);
      await t.run('DELETE FROM po_lines WHERE po_id = ?', [p.id]);
      await insertPoLines(t, p.id, b.lines);
      await log(t, req.user, 'po_edited', `${p.doc_no}${req.body.reason ? ' · ' + str(req.body.reason, 200) : ''}`);
    });
    res.json({ ok: true });
  }));
  // issue (send to supplier), pi (record supplier PI, accept or reject), cancel, close (short close), reopen
  app.post('/api/inv/pos/:id/:action', auth, wrap(async (req, res) => {
    const p = await poFull(db, id(req.params.id));
    if (!p) return res.status(404).json({ error: 'Not found' });
    const a = req.params.action, b = req.body;
    if (a === 'issue') {
      if (!can(req.user, 'po')) throw bad("You can't issue purchase orders");
      if (p.state !== 'draft') throw bad('Already issued');
      await db.run("UPDATE purchase_orders SET status='issued', issued_at=?, issued_by=? WHERE id=?", [now(), req.user.id, p.id]);
      await log(db, req.user, 'po_issued', p.doc_no);
    } else if (a === 'pi') {
      if (!can(req.user, 'pi_accept')) throw bad("You can't record supplier PIs");
      if (!['issued', 'confirmed', 'part_received'].includes(p.state)) throw bad('Issue the PO to the supplier first');
      const decision = b.decision === 'reject' ? 'rejected' : 'accepted';
      const piNo = str(b.pi_no, 60); if (!piNo) throw bad("Write the supplier's PI number");
      const note = str(b.pi_remarks, 400);
      if (decision === 'rejected' && note.length < 3) throw bad('Write what is wrong in the PI');
      await db.run('UPDATE purchase_orders SET pi_no=?, pi_date=?, pi_amount=?, pi_remarks=?, pi_status=?, pi_by=?, pi_at=? WHERE id=?',
        [piNo, dateOrNull(b.pi_date, 'PI date'), qty(b.pi_amount, 'PI amount', 1e10), note, decision, req.user.id, now(), p.id]);
      await log(db, req.user, 'po_pi_' + decision, `${p.doc_no} · PI ${piNo}${note ? ' · ' + note : ''}`);
    } else if (a === 'cancel') {
      if (!can(req.user, 'po_cancel')) throw bad("You can't cancel purchase orders");
      if (['cancelled', 'part_received', 'received'].includes(p.state)) throw bad(p.state === 'cancelled' ? 'Already cancelled' : 'Material has been received on this PO. Close it instead.');
      const reason = str(b.reason, 300); if (reason.length < 3) throw bad('Write the reason');
      await db.run('UPDATE purchase_orders SET cancelled_at=?, cancelled_by=?, cancel_reason=? WHERE id=?', [now(), req.user.id, reason, p.id]);
      await log(db, req.user, 'po_cancelled', `${p.doc_no} · ${reason}`);
    } else if (a === 'close' || a === 'reopen') {
      if (!can(req.user, 'po')) throw bad("You can't close purchase orders");
      if (a === 'close') {
        if (['cancelled', 'closed', 'draft'].includes(p.state)) throw bad('This PO is not open');
        const reason = str(b.reason, 300); if (reason.length < 3) throw bad('Write why the rest is not coming');
        await db.run('UPDATE purchase_orders SET closed_at=?, close_reason=? WHERE id=?', [now(), reason, p.id]);
      } else {
        if (p.state !== 'closed') throw bad('Not closed');
        await db.run('UPDATE purchase_orders SET closed_at=NULL, close_reason=NULL WHERE id=?', [p.id]);
      }
      await log(db, req.user, 'po_' + a, p.doc_no);
    } else throw bad('Unknown action');
    res.json({ ok: true });
  }));

  // ================= GRN (inward) and opening stock =================
  async function grnFull(q, gid) {
    const g = await q.get(`SELECT g.*, s.name AS supplier_name, p.doc_no AS po_no, l.name AS location_name FROM grns g LEFT JOIN suppliers s ON s.id = g.supplier_id
      LEFT JOIN purchase_orders p ON p.id = g.po_id LEFT JOIN inv_locations l ON l.id = g.location_id WHERE g.id = ?`, [gid]);
    if (!g) return null;
    g.lines = await q.all(`SELECT gl.*, m.name AS material_name, m.unit AS m_unit, m.pm_kind, c.id AS category_id, c.name AS category, ${PU} AS pkg_name, c.fields, c.show_mfg, c.show_exp, f.name AS coa_name, rf.name AS rolls_file_name
      FROM grn_lines gl JOIN materials m ON m.id = gl.material_id LEFT JOIN rm_categories c ON c.id = m.category_id LEFT JOIN inv_files f ON f.id = gl.coa_file_id LEFT JOIN inv_files rf ON rf.id = gl.rolls_file_id WHERE gl.grn_id = ? ORDER BY gl.id`, [gid]);
    for (const l of g.lines) {
      l.attrs = J(l.attrs, {}); l.fields = J(l.fields, []);
      l.items = await q.all(`SELECT i.*, ${BAL} AS balance, (SELECT COUNT(*) FROM rm_ledger x WHERE x.stock_item_id = i.id AND x.ref_type NOT IN ('grn','opening','qc_reject')) AS moves
        FROM stock_items i WHERE i.grn_line_id = ? AND i.parent_id IS NULL ORDER BY i.id`, [l.id]);
      for (const it of l.items) it.attrs = J(it.attrs, {});
      l.total = round3(l.items.reduce((a, x) => a + x.qty_in, 0));
      l.pkgs = l.items.reduce((a, x) => a + (Number(x.pkg_count) || 1), 0);
    }
    g.pending_items = g.lines.reduce((a, l) => a + l.items.filter(i => i.qc_status === 'pending' || i.qc_status === 'hold').length, 0);
    return g;
  }
  app.get('/api/inv/grns', auth, needAny('grn_view', 'grn', 'qc', 'stock_view'), wrap(async (req, res) => {
    const q = `%${str(req.query.q, 60).toLowerCase()}%`, kind = req.query.kind === 'opening' ? 'opening' : 'grn';
    const st = str(req.query.status, 20);
    res.json(await db.all(`SELECT g.id, g.doc_no, g.kind, g.doc_date, g.invoice_no, g.vehicle_no, g.status, g.cancelled_at, s.name AS supplier_name, p.doc_no AS po_no,
        (SELECT COUNT(*) FROM stock_items i WHERE i.grn_id = g.id AND i.parent_id IS NULL) AS item_count,
        (SELECT COALESCE(SUM(i.qty_in),0) FROM stock_items i WHERE i.grn_id = g.id AND i.parent_id IS NULL) AS total_qty,
        (SELECT COUNT(*) FROM stock_items i WHERE i.grn_id = g.id AND i.qc_status IN ('pending','hold')) AS pending_items,
        (SELECT ${db.kind === 'postgres' ? "string_agg(DISTINCT m.name, ', ')" : "group_concat(DISTINCT m.name)"} FROM grn_lines gl JOIN materials m ON m.id = gl.material_id WHERE gl.grn_id = g.id) AS materials
      FROM grns g LEFT JOIN suppliers s ON s.id = g.supplier_id LEFT JOIN purchase_orders p ON p.id = g.po_id
      WHERE g.kind = ? AND (lower(g.doc_no) LIKE ? OR lower(COALESCE(s.name,'')) LIKE ? OR lower(g.invoice_no) LIKE ? OR lower(COALESCE(p.doc_no,'')) LIKE ?)
      ${st === 'qc' ? "AND g.cancelled_at IS NULL AND g.status != 'qc_done'" : ''} ORDER BY g.id DESC LIMIT 300`, [kind, q, q, q, q]));
  }));
  app.get('/api/inv/grns/:id', auth, needAny('grn_view', 'grn', 'qc', 'stock_view'), wrap(async (req, res) => {
    const g = await grnFull(db, id(req.params.id));
    if (!g) return res.status(404).json({ error: 'Not found' });
    g.created_by_name = await nameOf(g.created_by); g.qc_by_name = await nameOf(g.qc_by);
    if (g.po_id) g.po = await poFull(db, g.po_id);
    res.json(g);
  }));
  // Details of the last lot of a material, to fill a new GRN line.
  app.get('/api/inv/last-lot', auth, needAny('grn', 'stock_move'), wrap(async (req, res) => {
    const l = await db.get('SELECT gl.attrs, g.supplier_id FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id WHERE gl.material_id = ? AND g.cancelled_at IS NULL ORDER BY gl.id DESC', [id(req.query.material_id)]);
    res.json(l ? { attrs: J(l.attrs, {}), supplier_id: l.supplier_id } : { attrs: {} });
  }));
  app.post('/api/inv/grns', auth, wrap(async (req, res) => {
    const b = req.body, opening = b.kind === 'opening';
    if (!can(req.user, opening ? 'stock_move' : 'grn')) throw bad("You don't have access to this. Ask the admin.");
    const loc = await db.get('SELECT id FROM inv_locations WHERE id = ? AND active = 1', [id(b.location_id)]);
    if (!loc) throw bad('Choose where the material is kept');
    let supplierId = id(b.supplier_id), po = null, gate = null;
    if (!opening && id(b.gate_id)) {
      gate = await db.get('SELECT * FROM gate_entries WHERE id = ?', [id(b.gate_id)]);
      if (!gate || gate.cancelled_at) throw bad('That gate entry is not open');
      if (gate.status === 'awaiting') throw bad(`Gate entry ${gate.doc_no} is waiting for approval (no PO)`);
      if (gate.status === 'grn') throw bad(`Gate entry ${gate.doc_no} already has a GRN`);
      if (gate.status === 'rejected') throw bad(`Unloading on gate entry ${gate.doc_no} was not approved`);
      if (!id(b.po_id) && gate.po_id) b.po_id = gate.po_id;
      if (!supplierId) supplierId = gate.supplier_id;
      if (!str(b.vehicle_no, 30)) b.vehicle_no = gate.vehicle_no;
      if (!str(b.invoice_no, 60)) b.invoice_no = gate.invoice_no;
      if (!id(b.po_id) && str(b.remarks, 400).length < 3) b.remarks = `Unloading without PO approved on gate entry ${gate.doc_no}`;
    }
    if (!opening) {
      if (id(b.po_id)) {
        po = await poFull(db, id(b.po_id));
        if (!po || !['issued', 'confirmed', 'part_received', 'received'].includes(po.state)) throw bad('This purchase order is not open for receiving');
        supplierId = po.supplier_id;
      } else if (str(b.remarks, 400).length < 3) throw bad('Material without a purchase order: write the reason in Remarks');
      if (!supplierId) throw bad('Choose the supplier');
      if (!str(b.invoice_no, 60)) throw bad("Write the supplier's invoice / challan number");
    }
    const docDate = opening ? (dateOrNull(b.doc_date, 'Date') || todayIST()) : todayIST();
    const inLines = Array.isArray(b.lines) ? b.lines.slice(0, 40) : [];
    const newId = await db.tx(async (t) => {
      const lines = [];
      for (const [n, l] of inLines.entries()) {
        const m = await categoryOf(t, id(l.material_id));
        const label = `Line ${n + 1} (${m.name})`;
        let poLine = null;
        if (po) { poLine = po.lines.find(x => x.id === id(l.po_line_id) && x.material_id === m.id); if (!poLine) throw bad(`${label}: not on the purchase order`); }
        const attrs = cleanAttrs(m.fieldList, l.attrs, 'lot', label);
        const items = [];
        for (const [k, it] of (Array.isArray(l.items) ? l.items.slice(0, 500) : []).entries()) {
          const q = qty(it.qty, `${label}, ${m.pkg_name || 'item'} ${k + 1}: qty`);
          if (!q) continue;
          const cnt = qty(it.pkg_count, `${label}, ${m.pkg_name || 'item'} ${k + 1}: count`, 100000) || 1;
          items.push({ pkg_no: str(it.pkg_no, 40), pkg_count: cnt, qty: q, attrs: cleanAttrs(m.fieldList, it.attrs, 'pkg', `${label}, ${m.pkg_name || 'item'} ${it.pkg_no || k + 1}`) });
        }
        if (!items.length) throw bad(`${label}: enter at least one ${(m.pkg_name || 'item').toLowerCase()} with its quantity`);
        const tot = items.reduce((a, x) => a + x.qty, 0);
        if (poLine && tot > (poLine.pending * 1.1) + 1e-6 && str(l.remarks, 200).length < 3) throw bad(`${label}: ${round3(tot)} is more than 10 % above what is pending on the PO (${poLine.pending}). Write the reason in the line remarks.`);
        const ppk = qty(l.pcs_per_kg, label + ': pcs in 1 kg', 1e7);
        if (m.pm_kind && ['pouch', 'inner', 'outer'].includes(m.pm_kind) && !ppk) throw bad(`${label}: write how many pcs are in 1 kg (packing material is kept in kg and pcs)`);
        lines.push({ m, poLine, attrs, items, lot_no: str(l.lot_no, 60), mfg: dateOrNull(l.mfg_date, label + ': Mfg date'), exp: dateOrNull(l.exp_date, label + ': Expiry date'), rate: qty(l.rate, label + ': rate', 1e7), remarks: str(l.remarks, 200), coa: id(l.coa_file_id), ppk, rolls_file: id(l.rolls_file_id) });
      }
      if (!lines.length) throw bad('Add at least one material');
      const no = opening ? await nextNo(t, 'opn_seq', 'OPN-', 'grns', 'doc_no') : await nextNo(t, 'grn_seq', 'GRN-', 'grns', 'doc_no');
      const g = await t.run(`INSERT INTO grns (doc_no, kind, doc_date, supplier_id, po_id, invoice_no, invoice_date, vehicle_no, transporter, location_id, remarks, status, created_by, created_at, qc_by, qc_at, gate_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, opening ? 'opening' : 'grn', docDate, supplierId, po ? po.id : null, str(b.invoice_no, 60), dateOrNull(b.invoice_date, 'Invoice date'),
        str(b.vehicle_no, 30).toUpperCase(), str(b.transporter, 80), loc.id, str(b.remarks, 400), opening ? 'qc_done' : 'qc_pending', req.user.id, now(), opening ? req.user.id : null, opening ? now() : null, gate ? gate.id : null]);
      if (gate) await t.run("UPDATE gate_entries SET status = 'grn', grn_id = ? WHERE id = ?", [g.id, gate.id]);
      let count = 0;
      for (const l of lines) {
        const gl = await t.run(`INSERT INTO grn_lines (grn_id, po_line_id, material_id, unit, lot_no, mfg_date, exp_date, attrs, rate, coa_file_id, coa_ok, remarks, pcs_per_kg, rolls_file_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
          [g.id, l.poLine ? l.poLine.id : null, l.m.id, l.m.unit, l.lot_no, l.mfg, l.exp, JSON.stringify(l.attrs), l.rate ?? (l.poLine ? l.poLine.rate : null), l.coa, l.coa ? 1 : 0, l.remarks, l.ppk, l.rolls_file]);
        for (const it of l.items) {
          const code = await newItemCode(t);
          const si = await t.run(`INSERT INTO stock_items (code, material_id, grn_id, grn_line_id, supplier_id, location_id, pkg_no, pkg_count, qty_in, attrs, qc_status, qc_by, qc_at, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [code, l.m.id, g.id, gl.id, supplierId, loc.id, it.pkg_no, it.pkg_count, it.qty, JSON.stringify(it.attrs),
            opening ? 'accepted' : 'pending', opening ? req.user.id : null, opening ? now() : null, now()]);
          await post(t, si.id, it.qty, opening ? 'opening' : 'grn', g.id, no, docDate, req.user);
          count++;
        }
      }
      await log(t, req.user, opening ? 'opening_stock' : 'grn_created', `${no}${po ? ' · ' + po.doc_no : ''} · ${count} item(s) · ` + lines.map(l => `${l.m.name} ${round3(l.items.reduce((a, x) => a + x.qty, 0))} ${l.m.unit}`).join(', ').slice(0, 800));
      return g.id;
    });
    res.json({ id: newId });
  }));
  app.post('/api/inv/grns/:id/cancel', auth, needAny('grn_cancel'), wrap(async (req, res) => {
    const g = await grnFull(db, id(req.params.id));
    if (!g) return res.status(404).json({ error: 'Not found' });
    if (g.cancelled_at) throw bad('Already cancelled');
    if (g.lines.some(l => l.items.some(i => i.moves > 0))) throw bad('Some of this material has already been issued or moved. Cancel those slips first.');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      await t.run("DELETE FROM rm_ledger WHERE stock_item_id IN (SELECT id FROM stock_items WHERE grn_id = ?)", [g.id]);
      await t.run("UPDATE stock_items SET qc_status = 'cancelled' WHERE grn_id = ?", [g.id]);
      await t.run("UPDATE grns SET cancelled_at=?, cancelled_by=?, cancel_reason=?, status='cancelled' WHERE id=?", [now(), req.user.id, reason, g.id]);
      if (g.gate_id) await t.run("UPDATE gate_entries SET status = 'open', grn_id = NULL WHERE id = ? AND grn_id = ?", [g.gate_id, g.id]);
      await log(t, req.user, 'grn_cancelled', `${g.doc_no} · ${reason}`);
    });
    res.json({ ok: true });
  }));

  // COA copies (PDF or photo, up to 5 MB, kept in the database)
  app.post('/api/inv/files', auth, needAny('grn', 'qc', 'stock_move'), wrap(async (req, res) => {
    const name = str(req.body.name, 120) || 'file', mime = str(req.body.mime, 80) || 'application/octet-stream', data = String(req.body.data || '');
    if (!/^(application\/pdf|image\/(png|jpe?g|webp|heic)|application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|application\/vnd\.ms-excel|text\/csv)$/.test(mime)) throw bad('Only PDF, photo or Excel files');
    const size = Math.floor(data.length * 3 / 4);
    if (!data || size > 5 * 1024 * 1024) throw bad('The file must be under 5 MB');
    if (!/^[A-Za-z0-9+/=]+$/.test(data)) throw bad('Bad file');
    const r = await db.run('INSERT INTO inv_files (name, mime, size, data, created_by, created_at) VALUES (?,?,?,?,?,?) RETURNING id', [name, mime, size, data, req.user.id, now()]);
    res.json({ id: r.id, name });
  }));
  app.get('/api/inv/files/:id', auth, wrap(async (req, res) => {
    const f = await db.get('SELECT * FROM inv_files WHERE id = ?', [id(req.params.id)]);
    if (!f) return res.status(404).json({ error: 'Not found' });
    res.set('Content-Type', f.mime);
    res.set('Content-Disposition', `inline; filename="${f.name.replace(/[^\w. -]/g, '_')}"`);
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(Buffer.from(f.data, 'base64'));
  }));
  app.put('/api/inv/grn-lines/:id/coa', auth, needAny('grn', 'qc'), wrap(async (req, res) => {
    const l = await db.get('SELECT gl.*, g.doc_no FROM grn_lines gl JOIN grns g ON g.id = gl.grn_id WHERE gl.id = ?', [id(req.params.id)]);
    if (!l) return res.status(404).json({ error: 'Not found' });
    const fid = req.body.file_id === null ? null : id(req.body.file_id);
    await db.run('UPDATE grn_lines SET coa_file_id = ?, coa_ok = ? WHERE id = ?', [fid, fid ? 1 : 0, l.id]);
    await log(db, req.user, 'coa_' + (fid ? 'attached' : 'removed'), l.doc_no);
    res.json({ ok: true });
  }));

  // ================= QC =================
  // Each roll / bag / box: accepted (usable), rejected (out of stock, back to supplier) or on hold. Can be changed until it is used.
  app.post('/api/inv/grns/:id/qc', auth, need('qc'), wrap(async (req, res) => {
    const g = await grnFull(db, id(req.params.id));
    if (!g) return res.status(404).json({ error: 'Not found' });
    if (g.cancelled_at) throw bad('This GRN is cancelled');
    if (g.kind === 'opening') throw bad('Opening stock has no QC');
    const items = new Map(g.lines.flatMap(l => l.items).map(i => [i.id, i]));
    const changes = [];
    await db.tx(async (t) => {
      for (const x of Array.isArray(req.body.items) ? req.body.items : []) {
        const it = items.get(Number(x.id)); if (!it) continue;
        const st = ['accepted', 'rejected', 'hold', 'pending'].includes(x.status) ? x.status : it.qc_status;
        const note = str(x.note, 200);
        if (st === it.qc_status && note === it.qc_note) continue;
        if (st !== it.qc_status && it.moves > 0) throw bad(`${it.code} has already been used or moved; its QC can't change now`);
        if (st === 'rejected' && note.length < 3) throw bad(`${it.code}: write why it is rejected`);
        await t.run('UPDATE stock_items SET qc_status=?, qc_note=?, qc_by=?, qc_at=? WHERE id=?', [st, note, req.user.id, now(), it.id]);
        await t.run("DELETE FROM rm_ledger WHERE stock_item_id = ? AND ref_type = 'qc_reject'", [it.id]);
        if (st === 'rejected') await post(t, it.id, -it.qty_in, 'qc_reject', g.id, g.doc_no, todayIST(), req.user, note);
        if (st !== it.qc_status) changes.push(`${it.code} ${st}`);
      }
      for (const x of Array.isArray(req.body.lines) ? req.body.lines : []) {
        const l = g.lines.find(y => y.id === Number(x.id)); if (!l) continue;
        if ('coa_ok' in x) await t.run('UPDATE grn_lines SET coa_ok = ? WHERE id = ?', [x.coa_ok ? 1 : 0, l.id]);
      }
      const left = Number((await t.get("SELECT COUNT(*) AS cnt FROM stock_items WHERE grn_id = ? AND qc_status IN ('pending','hold')", [g.id])).cnt);
      await t.run('UPDATE grns SET status=?, qc_by=?, qc_at=?, qc_remarks=? WHERE id=?', [left ? 'qc_partial' : 'qc_done', req.user.id, now(), 'qc_remarks' in req.body ? str(req.body.qc_remarks, 400) : g.qc_remarks, g.id]);
      const counts = {}; for (const c of changes) { const s = c.split(' ')[1]; counts[s] = (counts[s] || 0) + 1; }
      await log(t, req.user, 'qc_done', `${g.doc_no} · ` + (Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'remarks / COA'));
    });
    res.json({ ok: true });
  }));

  // ================= Stock =================
  app.get('/api/inv/stock', auth, needAny('stock_view', 'stock_move'), wrap(async (req, res) => {
    const loc = id(req.query.location_id);
    const rows = await db.all(`SELECT m.id AS material_id, m.name, m.unit, m.min_stock, m.pkg_wt, m.category_id, c.name AS category, ${PU} AS pkg_name,
        COALESCE(SUM(CASE WHEN i.qc_status = 'accepted' THEN b.bal ELSE 0 END), 0) AS available,
        COALESCE(SUM(CASE WHEN i.qc_status IN ('pending','hold') THEN b.bal ELSE 0 END), 0) AS in_qc,
        COUNT(CASE WHEN i.qc_status = 'accepted' AND b.bal > 0.0005 THEN 1 END) AS item_count
      FROM materials m LEFT JOIN rm_categories c ON c.id = m.category_id
      LEFT JOIN stock_items i ON i.material_id = m.id ${loc ? 'AND i.location_id = ' + loc : ''}
      LEFT JOIN (SELECT stock_item_id, SUM(qty) AS bal FROM rm_ledger GROUP BY stock_item_id) b ON b.stock_item_id = i.id
      WHERE m.active = 1 GROUP BY m.id, m.name, m.unit, m.min_stock, m.pkg_wt, m.stock_unit, m.category_id, c.name, c.pkg_name, c.sort ORDER BY c.sort, m.name`);
    // How many rolls / bags / boxes are left: a part-used roll counts as one, and is also counted as "part".
    const cnt = new Map();
    for (const it of await db.all(`SELECT i.material_id, i.pkg_count, i.qty_in, ${BAL} AS bal FROM stock_items i
        WHERE i.qc_status = 'accepted' ${loc ? 'AND i.location_id = ' + loc : ''} AND ${BAL} > 0.0005`)) {
      const c = cnt.get(it.material_id) || { units: 0, part: 0, uncounted: 0, uncounted_kg: 0 };
      if (Number(it.pkg_count) === 0) { c.uncounted += 1; c.uncounted_kg += Number(it.bal); cnt.set(it.material_id, c); continue; }
      const left = pkgsLeft(it, Number(it.bal));
      c.units += Math.ceil(left - 1e-6); if (Math.abs(left - Math.round(left)) > 0.01) c.part += 1;
      cnt.set(it.material_id, c);
    }
    res.json(rows.map(r => ({ ...r, available: round3(Number(r.available) || 0), in_qc: round3(Number(r.in_qc) || 0), item_count: Number(r.item_count) || 0,
      units: (cnt.get(r.material_id) || {}).units || 0, part_units: (cnt.get(r.material_id) || {}).part || 0,
      uncounted: (cnt.get(r.material_id) || {}).uncounted || 0, uncounted_kg: round3((cnt.get(r.material_id) || {}).uncounted_kg || 0),
      low: r.min_stock != null && (Number(r.available) || 0) < r.min_stock })));
  }));
  // RM stock size-wise (GSM × width, or the material's key details) and vendor-wise: one row per material + size + supplier.
  app.get('/api/inv/stock-sizes', auth, needAny('stock_view', 'stock_move'), wrap(async (req, res) => {
    const loc = id(req.query.location_id);
    const rows = await db.all(`SELECT i.id, i.material_id, i.qc_status, i.pkg_count, i.qty_in, i.attrs, gl.attrs AS lot_attrs, m.name, m.unit, m.category_id, c.name AS category, c.sort AS csort, ${PU} AS pkg_name,
        COALESCE(s.name, '') AS supplier, ${BAL} AS bal
      FROM stock_items i JOIN materials m ON m.id = i.material_id LEFT JOIN rm_categories c ON c.id = m.category_id LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id
      LEFT JOIN grns g ON g.id = i.grn_id LEFT JOIN suppliers s ON s.id = g.supplier_id
      WHERE i.qc_status IN ('accepted','pending','hold') ${loc ? 'AND i.location_id = ' + loc : ''} AND ${BAL} > 0.0005`);
    const SIZE_KEYS = ['gsm', 'width', 'nw_type', 'treatment', 'colour', 'dtex', 'grade', 'glue_type', 'tape_name', 'size'];
    const g = new Map();
    for (const r of rows) {
      const a = { ...J(r.attrs, {}), ...J(r.lot_attrs, {}) };
      const gsm = Number(a.gsm) || null, width = Number(a.width) || null;
      const size = [gsm ? gsm + ' GSM' : '', width ? width + ' mm' : ''].filter(Boolean).join(' × ');
      const other = SIZE_KEYS.slice(2).map(k => (a[k] !== undefined && a[k] !== '' ? String(a[k]) : '')).filter(Boolean).join(' · ');
      const key = [r.material_id, gsm || '', width || '', other, r.supplier].join('|');
      const o = g.get(key) || { material_id: r.material_id, name: r.name, unit: r.unit, category: r.category || 'No category', csort: r.csort || 0, pkg_name: r.pkg_name, gsm, width, size, details: other,
        supplier: r.supplier || 'Opening / no supplier', available: 0, in_qc: 0, units: 0, uncounted: 0 };
      const b = Number(r.bal);
      if (r.qc_status === 'accepted') { o.available += b; if (Number(r.pkg_count) === 0) o.uncounted += 1; else o.units += Math.ceil(pkgsLeft(r, b) - 1e-6); } else o.in_qc += b;
      g.set(key, o);
    }
    res.json([...g.values()].map(o => ({ ...o, available: round3(o.available), in_qc: round3(o.in_qc) }))
      .sort((a, b) => a.csort - b.csort || a.name.localeCompare(b.name) || (a.gsm || 0) - (b.gsm || 0) || (a.width || 0) - (b.width || 0) || a.details.localeCompare(b.details) || a.supplier.localeCompare(b.supplier)));
  }));
  // Rolls / bags / boxes with their balance.
  app.get('/api/inv/items', auth, needAny('stock_view', 'stock_move', 'issue', 'qc'), wrap(async (req, res) => {
    const where = ['1=1'], p = [];
    if (id(req.query.material_id)) { where.push('i.material_id = ?'); p.push(id(req.query.material_id)); }
    if (id(req.query.location_id)) { where.push('i.location_id = ?'); p.push(id(req.query.location_id)); }
    if (id(req.query.category_id)) { where.push('m.category_id = ?'); p.push(id(req.query.category_id)); }
    const st = str(req.query.status, 20);
    if (st === 'available') where.push(`i.qc_status = 'accepted' AND ${BAL} > 0.0005`);
    else if (st === 'in_stock') where.push(`${BAL} > 0.0005`);
    else if (st === 'qc') where.push("i.qc_status IN ('pending','hold')");
    if (str(req.query.q, 60)) { const q = `%${str(req.query.q, 60).toLowerCase()}%`; where.push('(lower(i.code) LIKE ? OR lower(i.pkg_no) LIKE ? OR lower(gl.lot_no) LIKE ? OR lower(m.name) LIKE ?)'); p.push(q, q, q, q); }
    const rows = await db.all(`SELECT i.*, ${BAL} AS balance, m.name AS material_name, m.unit, gl.lot_no, gl.attrs AS lot_attrs, gl.mfg_date, gl.exp_date,
        g.doc_no AS grn_no, g.doc_date AS grn_date, s.name AS supplier_name, l.name AS location_name
      FROM stock_items i JOIN materials m ON m.id = i.material_id LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id LEFT JOIN grns g ON g.id = i.grn_id
      LEFT JOIN suppliers s ON s.id = i.supplier_id LEFT JOIN inv_locations l ON l.id = i.location_id
      WHERE ${where.join(' AND ')} AND i.qc_status != 'cancelled' ORDER BY i.id LIMIT 2000`, p);
    res.json(rows.map(r => ({ ...r, balance: round3(Number(r.balance) || 0), pkgs_left: pkgsLeft(r, Number(r.balance) || 0), attrs: J(r.attrs, {}), lot_attrs: J(r.lot_attrs, {}) })));
  }));
  app.get('/api/inv/items/:id', auth, needAny('stock_view', 'stock_move', 'issue', 'qc'), wrap(async (req, res) => {
    const i = await db.get(`SELECT i.*, ${BAL} AS balance, m.name AS material_name, m.unit, c.name AS category, ${PU} AS pkg_name, c.fields, gl.lot_no, gl.attrs AS lot_attrs, gl.mfg_date, gl.exp_date,
        gl.coa_file_id, g.doc_no AS grn_no, g.kind AS grn_kind, g.doc_date AS grn_date, g.invoice_no, s.name AS supplier_name, l.name AS location_name, pi.code AS parent_code
      FROM stock_items i JOIN materials m ON m.id = i.material_id LEFT JOIN rm_categories c ON c.id = m.category_id LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id
      LEFT JOIN grns g ON g.id = i.grn_id LEFT JOIN suppliers s ON s.id = i.supplier_id LEFT JOIN inv_locations l ON l.id = i.location_id
      LEFT JOIN stock_items pi ON pi.id = i.parent_id WHERE i.id = ?`, [id(req.params.id)]);
    if (!i) return res.status(404).json({ error: 'Not found' });
    i.balance = round3(Number(i.balance) || 0); i.pkgs_left = pkgsLeft(i, i.balance); i.attrs = J(i.attrs, {}); i.lot_attrs = J(i.lot_attrs, {}); i.fields = J(i.fields, []);
    i.ledger = await db.all('SELECT * FROM rm_ledger WHERE stock_item_id = ? ORDER BY id', [i.id]);
    // Issue / return slips: show the production order too.
    for (const l of i.ledger) if (l.ref_type === 'rm_issue' || l.ref_type === 'rm_return') {
      const o = await db.get('SELECT s.id, s.slip_no, s.machine, s.product_name, s.size FROM movements mv JOIN slips s ON s.id = mv.order_id WHERE mv.id = ?', [l.ref_id]);
      if (o) l.order = o;
    }
    i.children = await db.all(`SELECT id, code FROM stock_items WHERE parent_id = ?`, [i.id]);
    i.qc_by_name = await nameOf(i.qc_by);
    res.json(i);
  }));
  // Find a roll by its code (search box, scanning)
  app.get('/api/inv/find', auth, wrap(async (req, res) => {
    const code = str(req.query.code, 40).toUpperCase();
    const i = await db.get('SELECT id FROM stock_items WHERE upper(code) = ?', [code]);
    res.json(i || {});
  }));

  // Purchase register: QC-accepted (and rejected) material, roll by roll or one row per lot.
  app.get('/api/inv/register', auth, needAny('stock_view', 'po_view'), wrap(async (req, res) => {
    const from = str(req.query.from, 10), to = str(req.query.to, 10);
    const where = ["g.cancelled_at IS NULL", "g.kind = 'grn'"], p = [];
    if (isDate(from)) { where.push('g.doc_date >= ?'); p.push(from); }
    if (isDate(to)) { where.push('g.doc_date <= ?'); p.push(to); }
    if (id(req.query.category_id)) { where.push('m.category_id = ?'); p.push(id(req.query.category_id)); }
    if (id(req.query.material_id)) { where.push('m.id = ?'); p.push(id(req.query.material_id)); }
    if (id(req.query.supplier_id)) { where.push('g.supplier_id = ?'); p.push(id(req.query.supplier_id)); }
    const qcf = str(req.query.qc, 20);
    if (qcf === 'accepted') where.push("i.qc_status = 'accepted'");
    else if (qcf === 'rejected') where.push("i.qc_status = 'rejected'");
    else if (qcf === 'pending') where.push("i.qc_status IN ('pending','hold')");
    const rows = await db.all(`SELECT i.id, i.code, i.pkg_no, i.pkg_count, i.qty_in, i.attrs, i.qc_status, i.qc_note, ${BAL} AS balance,
        gl.id AS grn_line_id, gl.lot_no, gl.attrs AS lot_attrs, gl.mfg_date, gl.exp_date, gl.rate, gl.coa_ok, gl.coa_file_id,
        g.doc_no AS grn_no, g.doc_date AS grn_date, g.invoice_no, g.invoice_date, p.doc_no AS po_no, s.name AS supplier_name,
        m.name AS material_name, m.unit, m.category_id, c.name AS category, ${PU} AS pkg_name
      FROM stock_items i JOIN grns g ON g.id = i.grn_id JOIN grn_lines gl ON gl.id = i.grn_line_id JOIN materials m ON m.id = i.material_id
      LEFT JOIN rm_categories c ON c.id = m.category_id LEFT JOIN suppliers s ON s.id = g.supplier_id LEFT JOIN purchase_orders p ON p.id = g.po_id
      WHERE ${where.join(' AND ')} AND i.parent_id IS NULL ORDER BY g.doc_date, g.id, gl.id, i.id LIMIT 5000`, p);
    res.json(rows.map(r => ({ ...r, balance: round3(Number(r.balance) || 0), pkgs_left: pkgsLeft(r, Number(r.balance) || 0), attrs: J(r.attrs, {}), lot_attrs: J(r.lot_attrs, {}) })));
  }));

  // ================= Transfers and adjustments =================
  app.get('/api/inv/docs', auth, needAny('stock_view', 'stock_move'), wrap(async (req, res) => {
    const kinds = String(req.query.kind || '').split(',').filter(k => ['transfer', 'adjust', 'issue', 'return'].includes(k));
    const rows = await db.all(`SELECT d.*, fl.name AS from_name, tl.name AS to_name, mc.name AS machine, (SELECT COUNT(*) FROM stock_doc_lines x WHERE x.doc_id = d.id) AS line_count,
        (SELECT COALESCE(SUM(x.qty),0) FROM stock_doc_lines x WHERE x.doc_id = d.id) AS total_qty
      FROM stock_docs d LEFT JOIN inv_locations fl ON fl.id = d.from_location_id LEFT JOIN inv_locations tl ON tl.id = d.to_location_id LEFT JOIN machines mc ON mc.id = d.machine_id
      ${kinds.length ? `WHERE d.kind IN (${kinds.map(k => `'${k}'`).join(',')})` : ''} ORDER BY d.doc_date DESC, d.id DESC LIMIT 400`);
    for (const r of rows) r.created_by_name = await nameOf(r.created_by);
    res.json(rows);
  }));
  app.get('/api/inv/docs/:id', auth, needAny('stock_view', 'stock_move'), wrap(async (req, res) => {
    const d = await db.get(`SELECT d.*, fl.name AS from_name, tl.name AS to_name, mc.name AS machine FROM stock_docs d LEFT JOIN inv_locations fl ON fl.id = d.from_location_id LEFT JOIN inv_locations tl ON tl.id = d.to_location_id LEFT JOIN machines mc ON mc.id = d.machine_id WHERE d.id = ?`, [id(req.params.id)]);
    if (!d) return res.status(404).json({ error: 'Not found' });
    d.lines = await db.all(`SELECT x.*, i.code, i.pkg_no, m.name AS material_name, m.unit, n.code AS new_code FROM stock_doc_lines x JOIN stock_items i ON i.id = x.stock_item_id
      JOIN materials m ON m.id = i.material_id LEFT JOIN stock_items n ON n.id = x.new_item_id WHERE x.doc_id = ? ORDER BY x.id`, [d.id]);
    d.created_by_name = await nameOf(d.created_by); d.decided_by_name = await nameOf(d.decided_by);
    d.payload = J(d.payload, null);
    d.approvals = await db.all("SELECT a.*, u.name AS decided_by_name FROM approvals a LEFT JOIN users u ON u.id = a.decided_by WHERE a.ref_type = 'stock_doc' AND a.ref_id = ? ORDER BY a.id", [d.id]);
    if (d.allotment_id) d.allotment = await db.get(`SELECT a.*, p.doc_no AS plan_no, k.code AS sku_code FROM allotments a JOIN plans p ON p.id = a.plan_id JOIN plan_lines pl ON pl.id = a.plan_line_id LEFT JOIN skus k ON k.id = pl.sku_id WHERE a.id = ?`, [d.allotment_id]);
    res.json(d);
  }));
  // Transfer: whole rolls move; part of a lot (e.g. 10 of 40 bags) becomes a new item at the new place.
  app.post('/api/inv/transfer', auth, need('stock_move'), wrap(async (req, res) => {
    const to = await db.get('SELECT * FROM inv_locations WHERE id = ? AND active = 1', [id(req.body.to_location_id)]);
    if (!to) throw bad('Choose where the material goes');
    const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 300) : [];
    const newId = await db.tx(async (t) => {
      const rows = [];
      for (const x of items) {
        const it = await t.get('SELECT * FROM stock_items WHERE id = ?', [id(x.id)]); if (!it) continue;
        if (it.location_id === to.id) throw bad(`${it.code} is already at ${to.name}`);
        if (it.qc_status === 'rejected' || it.qc_status === 'cancelled') throw bad(`${it.code} is ${it.qc_status}`);
        const bal = await balanceOf(t, it.id);
        if (bal <= 0) throw bad(`${it.code} has no balance`);
        const q = x.qty === '' || x.qty == null ? bal : qty(x.qty, it.code + ': qty');
        if (!q) continue;
        if (q > bal + 1e-6) throw bad(`${it.code}: only ${bal} left`);
        rows.push({ it, q, whole: Math.abs(q - bal) < 1e-6, bal });
      }
      if (!rows.length) throw bad('Choose at least one roll / lot to move');
      const fromIds = [...new Set(rows.map(r => r.it.location_id))];
      const no = await nextNo(t, 'trf_seq', 'TRF-', 'stock_docs', 'doc_no');
      const d = await t.run(`INSERT INTO stock_docs (doc_no, kind, doc_date, from_location_id, to_location_id, reason, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`,
        [no, 'transfer', todayIST(), fromIds.length === 1 ? fromIds[0] : null, to.id, str(req.body.reason, 300), 'done', req.user.id, now()]);
      for (const r of rows) {
        let newItem = null;
        if (r.whole) await t.run('UPDATE stock_items SET location_id = ? WHERE id = ?', [to.id, r.it.id]);
        else {
          const code = await newItemCode(t);
          const per = r.it.qty_in ? (Number(r.it.pkg_count) || 1) / r.it.qty_in : 0;
          newItem = (await t.run(`INSERT INTO stock_items (code, parent_id, material_id, grn_id, grn_line_id, supplier_id, location_id, pkg_no, pkg_count, qty_in, attrs, qc_status, qc_note, qc_by, qc_at, created_at)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [code, r.it.id, r.it.material_id, r.it.grn_id, r.it.grn_line_id, r.it.supplier_id, to.id, r.it.pkg_no,
            Number(r.it.pkg_count) === 0 ? 0 : Math.max(1, Math.round(r.q * per)), r.q, r.it.attrs, r.it.qc_status, r.it.qc_note, r.it.qc_by, r.it.qc_at, now()])).id;
          await post(t, r.it.id, -r.q, 'split_out', d.id, no, todayIST(), req.user, 'to ' + code);
          await post(t, newItem, r.q, 'split_in', d.id, no, todayIST(), req.user, 'from ' + r.it.code);
        }
        await t.run('INSERT INTO stock_doc_lines (doc_id, stock_item_id, qty, new_item_id) VALUES (?,?,?,?)', [d.id, r.it.id, r.q, newItem]);
      }
      await log(t, req.user, 'stock_transfer', `${no} → ${to.name} · ${rows.map(r => `${r.it.code} ${r.q}`).join(', ')}`.slice(0, 900));
      return d.id;
    });
    res.json({ id: newId });
  }));
  // Adjustment after a physical count: new balance per roll, with a reason. Applied at once by someone who can approve; otherwise it waits.
  app.post('/api/inv/adjust', auth, need('stock_move'), wrap(async (req, res) => {
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason (e.g. physical count on …)');
    const newId = await db.tx(async (t) => {
      const rows = [];
      for (const x of Array.isArray(req.body.items) ? req.body.items.slice(0, 300) : []) {
        const it = await t.get('SELECT * FROM stock_items WHERE id = ?', [id(x.id)]); if (!it) continue;
        const counted = qty(x.counted, it.code + ': counted qty');
        if (counted === null) continue;
        const bal = await balanceOf(t, it.id);
        const diff = round3(counted - bal);
        if (Math.abs(diff) < 1e-6) continue;
        rows.push({ it, diff, remarks: str(x.remarks, 120) });
      }
      if (!rows.length) throw bad('No difference to adjust');
      const approve = can(req.user, 'stock_approve');
      const no = await nextNo(t, 'adj_seq', 'ADJ-', 'stock_docs', 'doc_no');
      const d = await t.run(`INSERT INTO stock_docs (doc_no, kind, doc_date, reason, status, created_by, created_at, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?,?) RETURNING id`,
        [no, 'adjust', todayIST(), reason, approve ? 'done' : 'pending', req.user.id, now(), approve ? req.user.id : null, approve ? now() : null]);
      for (const r of rows) {
        await t.run('INSERT INTO stock_doc_lines (doc_id, stock_item_id, qty, remarks) VALUES (?,?,?,?)', [d.id, r.it.id, r.diff, r.remarks]);
        if (approve) await post(t, r.it.id, r.diff, 'adjust', d.id, no, todayIST(), req.user, reason);
      }
      await log(t, req.user, 'stock_adjust', `${no}${approve ? '' : ' (waiting for approval)'} · ${reason} · ${rows.map(r => `${r.it.code} ${r.diff > 0 ? '+' : ''}${r.diff}`).join(', ')}`.slice(0, 900));
      return d.id;
    });
    res.json({ id: newId });
  }));
  app.post('/api/inv/docs/:id/decide', auth, need('stock_approve'), wrap(async (req, res) => {
    const d = await db.get('SELECT * FROM stock_docs WHERE id = ?', [id(req.params.id)]);
    if (!d) return res.status(404).json({ error: 'Not found' });
    if (d.status !== 'pending') throw bad('Already decided');
    const ok = req.body.action === 'approve', note = str(req.body.note, 300);
    if (!ok && note.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      if (ok) for (const l of await t.all('SELECT * FROM stock_doc_lines WHERE doc_id = ?', [d.id])) {
        if (l.qty < 0 && (await balanceOf(t, l.stock_item_id)) + l.qty < -1e-6) throw bad('The balance changed since; this would go below zero. Reject it and count again.');
        await post(t, l.stock_item_id, l.qty, 'adjust', d.id, d.doc_no, todayIST(), req.user, d.reason);
      }
      await t.run('UPDATE stock_docs SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?', [ok ? 'done' : 'rejected', req.user.id, now(), note, d.id]);
      await log(t, req.user, ok ? 'adjust_approved' : 'adjust_rejected', `${d.doc_no}${note ? ' · ' + note : ''}`);
    });
    res.json({ ok: true });
  }));

  // ================= Link with RM Issue: issue and return slips =================
  // A slip line's Roll / Lot box can hold stock codes: "RM26-00012" (whole line qty from that roll) or
  // "RM26-00012:250, RM26-00013:300" (qty from each). Other text is kept as it is (not from stock), unless the
  // setting "issue only from stock" is on.
  const CODE = /^RM\d{2}-\d{4,}$/i;
  function parseRolls(txt, lineQty, label) {
    const parts = String(txt || '').split(/[,;\n]+/).map(s => s.trim()).filter(Boolean);
    const rolls = parts.map(p => { const [c, q] = p.split(/\s*[:=×x]\s*/); return { code: c.toUpperCase(), q: q === undefined ? null : Number(q) }; });
    if (!rolls.length || !rolls.some(r => CODE.test(r.code))) return null;
    if (rolls.some(r => !CODE.test(r.code))) throw bad(`${label}: "${rolls.find(r => !CODE.test(r.code)).code}" is not a stock code (like RM26-00012)`);
    if (rolls.length === 1 && rolls[0].q === null) rolls[0].q = lineQty;
    if (rolls.some(r => !(r.q > 0))) throw bad(`${label}: write the qty for each roll (RM26-00012:250, RM26-00013:300)`);
    const sum = round3(rolls.reduce((a, r) => a + r.q, 0));
    if (Math.abs(sum - lineQty) > 0.011) throw bad(`${label}: roll quantities add up to ${sum}, but the line qty is ${lineQty}`);
    return rolls;
  }
  async function syncMove(t, movementId, user) {
    await t.run("DELETE FROM rm_ledger WHERE ref_type IN ('rm_issue','rm_return') AND ref_id = ?", [movementId]);
    const m = await t.get('SELECT * FROM movements WHERE id = ?', [movementId]);
    if (!m || m.cancelled_at) return;
    const strict = (await t.get("SELECT value FROM settings WHERE key = 'inv_issue_from_stock'") || {}).value === '1';
    const type = m.type === 'issue' ? 'rm_issue' : 'rm_return';
    for (const ml of await t.all('SELECT ml.*, sl.material_id FROM movement_lines ml LEFT JOIN slip_lines sl ON sl.id = ml.order_line_id WHERE ml.movement_id = ?', [m.id])) {
      const label = ml.material_name;
      const rolls = parseRolls(ml.roll_lot, Number(ml.qty), label);
      if (!rolls) { if (strict && m.type === 'issue') throw bad(`${label}: choose the roll(s) from stock`); continue; }
      for (const r of rolls) {
        const it = await t.get('SELECT * FROM stock_items WHERE upper(code) = ?', [r.code]);
        if (!it) throw bad(`${label}: ${r.code} is not in stock`);
        const mat = await t.get('SELECT name FROM materials WHERE id = ?', [it.material_id]);
        if (ml.material_id ? it.material_id !== ml.material_id : mat.name !== ml.material_name) throw bad(`${label}: ${r.code} is ${mat.name}, not this material`);
        if (m.type === 'issue') {
          if (it.qc_status !== 'accepted') throw bad(`${r.code} is not QC accepted (${it.qc_status})`);
          const bal = await balanceOf(t, it.id);
          if (r.q > bal + 1e-6) throw bad(`${r.code}: only ${bal} ${ml.unit} left on this ${'roll'}`);
        } else {
          // Can return to a roll only what this order took from it and has not yet returned.
          const tk = Number((await t.get(`SELECT COALESCE(SUM(-l.qty),0) AS q FROM rm_ledger l JOIN movements mv ON mv.id = l.ref_id
            WHERE l.ref_type IN ('rm_issue','rm_return') AND l.stock_item_id = ? AND mv.order_id = ?`, [it.id, m.order_id])).q) || 0;
          if (r.q > tk + 1e-6) throw bad(`${r.code}: this order has ${round3(Math.max(tk, 0))} of it to return`);
        }
        await post(t, it.id, m.type === 'issue' ? -r.q : r.q, type, m.id, m.doc_no, m.doc_date, user, `order ${m.order_id}`);
      }
    }
  }
  // Rolls to pick on an issue slip (available) or a return slip (taken by this order, not yet returned).
  app.get('/api/inv/pick', auth, need('issue'), wrap(async (req, res) => {
    const mid = id(req.query.material_id), oid = id(req.query.order_id);
    if (req.query.type === 'return') {
      if (!oid) return res.json([]);
      const rows = await db.all(`SELECT i.id, i.code, i.pkg_no, gl.lot_no, SUM(-l.qty) AS balance FROM rm_ledger l JOIN movements mv ON mv.id = l.ref_id JOIN stock_items i ON i.id = l.stock_item_id
        LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id WHERE l.ref_type IN ('rm_issue','rm_return') AND mv.order_id = ? ${mid ? 'AND i.material_id = ' + mid : ''}
        GROUP BY i.id, i.code, i.pkg_no, gl.lot_no HAVING SUM(-l.qty) > 0.0005 ORDER BY i.code`, [oid]);
      return res.json(rows.map(r => ({ ...r, balance: round3(Number(r.balance)) })));
    }
    if (!mid) return res.json([]);
    const rows = await db.all(`SELECT i.id, i.code, i.pkg_no, i.pkg_count, i.qty_in, i.attrs, gl.lot_no, gl.attrs AS lot_attrs, g.doc_date AS grn_date, l.name AS location_name, ${BAL} AS balance
      FROM stock_items i LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id LEFT JOIN grns g ON g.id = i.grn_id LEFT JOIN inv_locations l ON l.id = i.location_id
      WHERE i.material_id = ? AND i.qc_status = 'accepted' AND ${BAL} > 0.0005 ORDER BY g.doc_date, i.id`, [mid]);
    res.json(rows.map(r => ({ ...r, balance: round3(Number(r.balance)), pkgs_left: pkgsLeft(r, Number(r.balance)), attrs: J(r.attrs, {}), lot_attrs: J(r.lot_attrs, {}) })));
  }));

  // Dashboard numbers
  app.get('/api/inv/summary', auth, wrap(async (req, res) => {
    const out = {};
    if (can(req.user, 'indent_approve')) out.indents_pending = Number((await db.get("SELECT COUNT(*) AS cnt FROM indents WHERE status = 'pending'")).cnt);
    if (can(req.user, 'qc')) out.qc_pending = Number((await db.get("SELECT COUNT(*) AS cnt FROM grns WHERE cancelled_at IS NULL AND kind = 'grn' AND status != 'qc_done'")).cnt);
    if (can(req.user, 'pi_accept')) out.pi_pending = Number((await db.get("SELECT COUNT(*) AS cnt FROM purchase_orders WHERE status = 'issued' AND pi_status != 'accepted' AND cancelled_at IS NULL AND closed_at IS NULL")).cnt);
    if (can(req.user, 'stock_approve')) out.adjust_pending = Number((await db.get("SELECT COUNT(*) AS cnt FROM stock_docs WHERE status = 'pending'")).cnt);
    if (can(req.user, 'stock_view')) {
      const low = await db.all(`SELECT m.id, m.min_stock, (SELECT COALESCE(SUM(l.qty),0) FROM rm_ledger l JOIN stock_items i ON i.id = l.stock_item_id WHERE i.material_id = m.id AND i.qc_status = 'accepted') AS bal
        FROM materials m WHERE m.active = 1 AND m.min_stock IS NOT NULL`);
      out.low_stock = low.filter(r => Number(r.bal) < r.min_stock).length;
    }
    res.json(out);
  }));

  // ================= Issue to machine (no production order) =================
  // A store issue slip (ISU-) or return slip (RTN-) by date and line: material out of (or back onto) a roll.
  // Used for the daily store entries and for stock sheets brought in from Excel.
  const DIRECT = { issue: { prefix: 'ISU-', seq: 'isu_seq', label: 'Issue to machine' }, return: { prefix: 'RTN-', seq: 'rtn_seq', label: 'Return from machine' } };
  const docDateOk = (user, v) => {
    const d = str(v, 10) || todayIST();
    if (!isDate(d) || d > todayIST()) throw bad('Choose the date (not in the future)');
    const days = Math.round((Date.parse(todayIST()) - Date.parse(d)) / 864e5);
    if (days > 7 && !can(user, 'stock_approve')) throw bad('Entries older than 7 days need someone who can approve stock adjustments');
    return d;
  };
  // Taken by direct issues and not yet brought back, for one roll.
  const directOut = async (q, itemId, notDoc = 0) => -round3(Number((await q.get(`SELECT COALESCE(SUM(qty),0) AS q FROM rm_ledger WHERE stock_item_id = ? AND ref_type IN ('issue','return') AND ref_id != ?`, [itemId, notDoc])).q) || 0);
  // BOM need of a shift allotment per material (allotted pcs × BOM per 1000 × (1 + wastage %)), and what was issued against it.
  async function allotmentNeed(q, allotId, notDoc = 0) {
    const a = await q.get(`SELECT a.*, k.product_id, k.code AS sku_code, m.name AS machine FROM allotments a JOIN plan_lines pl ON pl.id = a.plan_line_id
      LEFT JOIN skus k ON k.id = pl.sku_id LEFT JOIN machines m ON m.id = a.machine_id WHERE a.id = ?`, [allotId]);
    if (!a) return null;
    const bom = a.product_id ? await q.all('SELECT b.material_id, b.qty_per_1000, b.wastage_pct, mt.name, mt.unit, mt.extra_limit FROM bom_lines b JOIN materials mt ON mt.id = b.material_id WHERE b.product_id = ?', [a.product_id]) : [];
    const issued = await q.all(`SELECT i.material_id, SUM(-l.qty) AS q FROM rm_ledger l JOIN stock_docs d ON d.id = l.ref_id AND l.ref_type IN ('issue','return')
      JOIN stock_items i ON i.id = l.stock_item_id WHERE d.allotment_id = ? AND d.status = 'done' AND d.id != ? GROUP BY i.material_id`, [allotId, notDoc]);
    const iss = new Map(issued.map(r => [r.material_id, round3(Number(r.q) || 0)]));
    a.materials = bom.map(b => ({ material_id: b.material_id, name: b.name, unit: b.unit, extra_limit: b.extra_limit,
      need: round3(Number(a.pcs) * (Number(b.qty_per_1000) || 0) / 1000 * (1 + (Number(b.wastage_pct) || 0) / 100)), issued: iss.get(b.material_id) || 0 }));
    return a;
  }
  const APPROVAL_LABEL = { qc_hold_issue: 'Issue before QC (emergency)', over_limit_issue: 'Issue above the extra limit' };
  const canApprove = async (q, user, kind) => !!(user && (user.is_super || await q.get('SELECT 1 AS x FROM approvers WHERE kind = ? AND user_id = ?', [kind, user.id])));
  // Check an issue / return slip. Returns the rows and the approvals it needs (emergency issue before QC, issue above the limit).
  async function directCheck(t, user, b, importId, notDoc = 0) {
    const K = DIRECT[b.kind]; if (!K) throw bad('Choose issue or return');
    const date = importId ? b.doc_date : docDateOk(user, b.doc_date);
    let allot = null;
    if (id(b.allotment_id)) {
      allot = await allotmentNeed(t, id(b.allotment_id), notDoc);
      if (!allot || allot.cancelled_at) throw bad('That shift allotment is not open');
      b.machine_id = b.machine_id || allot.machine_id; b.shift = b.shift || allot.shift;
    } else if (!importId && b.kind === 'issue' && (await setting('inv_issue_allot', '0')) === '1') throw bad('Choose the shift allotment this material is issued for');
    const machine = b.machine_id ? await t.get('SELECT id, name FROM machines WHERE id = ?', [id(b.machine_id)]) : null;
    if (b.machine_id && !machine) throw bad('Unknown line');
    if (allot && machine && machine.id !== allot.machine_id) throw bad(`This allotment is for ${allot.machine}, not ${machine.name}`);
    const rows = [], needs = new Set(), notes = [];
    for (const x of Array.isArray(b.items) ? b.items.slice(0, 400) : []) {
      const it = await t.get('SELECT i.*, m.name AS material_name, m.unit, m.extra_limit FROM stock_items i JOIN materials m ON m.id = i.material_id WHERE i.id = ?', [id(x.id)]); if (!it) continue;
      const q = qty(x.qty, it.code + ': qty'); if (!q) continue;
      if (!importId) {
        if (b.kind === 'issue') {
          if (it.qc_status === 'pending' || it.qc_status === 'hold') { needs.add('qc_hold_issue'); notes.push(`${it.code} on QC ${it.qc_status}`); }
          else if (it.qc_status !== 'accepted') throw bad(`${it.code} is not QC accepted (${it.qc_status})`);
          const bal = await balanceOf(t, it.id);
          if (q > bal + 1e-6) throw bad(`${it.code}: only ${bal} left`);
        } else {
          const out = await directOut(t, it.id, notDoc);
          if (q > out + 1e-6) throw bad(`${it.code}: ${round3(Math.max(out, 0))} was issued to machine and not yet returned`);
        }
      }
      rows.push({ it, q, remarks: str(x.remarks, 120) });
    }
    if (!rows.length) throw bad('Enter the quantity for at least one roll');
    // Above the BOM need of the allotment by more than the material's limit → approval.
    if (allot && b.kind === 'issue' && !importId) for (const mt of allot.materials) {
      const now_ = round3(rows.filter(r => r.it.material_id === mt.material_id).reduce((a, r) => a + r.q, 0)); if (!now_) continue;
      const over = round3(mt.issued + now_ - mt.need);
      if (mt.extra_limit !== null && mt.extra_limit !== undefined && over > Number(mt.extra_limit) + 1e-6) { needs.add('over_limit_issue'); notes.push(`${mt.name}: ${round3(mt.issued + now_)} ${mt.unit} vs need ${mt.need} (limit +${mt.extra_limit})`); }
    }
    if (needs.size && str(b.reason, 300).length < 3) throw bad(`This issue needs approval (${[...needs].map(k => APPROVAL_LABEL[k]).join(', ')}): write the reason`);
    return { K, date, machine, allot, rows, needs: [...needs], notes };
  }
  async function directPost(t, user, d, rows, kind, date, machine) {
    for (const r of rows) {
      await t.run('INSERT INTO stock_doc_lines (doc_id, stock_item_id, qty, remarks) VALUES (?,?,?,?)', [d.id, r.it.id, r.q, r.remarks]);
      await post(t, r.it.id, kind === 'issue' ? -r.q : r.q, kind, d.id, d.doc_no, date, user, machine ? machine.name : '');
    }
  }
  async function directDoc(t, user, b, importId = null) {
    const c = await directCheck(t, user, b, importId);
    // Someone who may approve every approval needed issues at once (recorded as approved by them); otherwise the slip waits.
    let selfOk = true; for (const k of c.needs) if (!(await canApprove(t, user, k))) selfOk = false;
    const waiting = c.needs.length && !selfOk;
    const no = await nextNo(t, c.K.seq, c.K.prefix, 'stock_docs', 'doc_no');
    const payload = c.needs.length ? JSON.stringify({ emergency: c.needs.includes('qc_hold_issue'), needs: c.needs, notes: c.notes, items: c.rows.map(r => ({ id: r.it.id, qty: r.q, remarks: r.remarks })) }) : null;
    const d = await t.run(`INSERT INTO stock_docs (doc_no, kind, doc_date, reason, status, machine_id, person, import_id, shift, allotment_id, payload, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
      [no, b.kind, c.date, str(b.remarks, 300), waiting ? 'awaiting' : 'done', c.machine ? c.machine.id : null, str(b.person, 80), importId, str(b.shift, 20), c.allot ? c.allot.id : null, payload, user.id, now()]);
    d.doc_no = no;
    for (const k of c.needs) await t.run(`INSERT INTO approvals (kind, ref_type, ref_id, ref_no, details, reason, status, requested_by, requested_at, decided_by, decided_at, decision_note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [k, 'stock_doc', d.id, no, c.notes.join('; ').slice(0, 900), str(b.reason, 300), waiting ? 'pending' : 'approved', user.id, now(), waiting ? null : user.id, waiting ? null : now(), waiting ? '' : 'Issued by an authoriser']);
    if (!waiting) await directPost(t, user, d, c.rows, b.kind, c.date, c.machine);
    else for (const r of c.rows) await t.run('INSERT INTO stock_doc_lines (doc_id, stock_item_id, qty, remarks) VALUES (?,?,?,?)', [d.id, r.it.id, r.q, r.remarks]);
    if (!importId) await log(t, user, 'direct_' + b.kind, `${no}${waiting ? ' (waiting for approval)' : ''} · ${c.date}${c.machine ? ' · ' + c.machine.name : ''} · ${c.rows.map(r => `${r.it.code} ${r.q}`).join(', ')}`.slice(0, 900));
    return d.id;
  }
  // An approval of a waiting issue slip was decided: when all are approved the stock moves (checked again now).
  async function approvalDecided(t, user, ap) {
    if (ap.ref_type !== 'stock_doc') return;
    const d = await t.get('SELECT * FROM stock_docs WHERE id = ?', [ap.ref_id]);
    if (!d || d.status !== 'awaiting') return;
    const all = await t.all("SELECT status FROM approvals WHERE ref_type = 'stock_doc' AND ref_id = ?", [d.id]);
    if (all.some(a => a.status === 'rejected')) { await t.run("UPDATE stock_docs SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ?", [user.id, now(), d.id]); return; }
    if (all.some(a => a.status !== 'approved')) return;
    const pl = J(d.payload, {});
    const b = { kind: d.kind, doc_date: d.doc_date, machine_id: d.machine_id, shift: d.shift, allotment_id: d.allotment_id, items: pl.items || [], reason: ap.reason || 'approved' };
    const c = await directCheck(t, { ...user, perms: [...(user.perms || []), 'stock_approve'] }, b, null, d.id);
    await t.run('DELETE FROM stock_doc_lines WHERE doc_id = ?', [d.id]);
    await directPost(t, user, d, c.rows, d.kind, d.doc_date, c.machine);
    await t.run("UPDATE stock_docs SET status = 'done', decided_by = ?, decided_at = ? WHERE id = ?", [user.id, now(), d.id]);
  }
  app.get('/api/inv/allotment-need/:id', auth, needAny('issue', 'stock_move', 'plan_view'), wrap(async (req, res) => {
    const a = await allotmentNeed(db, id(req.params.id));
    if (!a) return res.status(404).json({ error: 'Not found' });
    res.json(a);
  }));
  app.post('/api/inv/issue', auth, needAny('issue', 'stock_move'), wrap(async (req, res) => {
    res.json({ id: await db.tx((t) => directDoc(t, req.user, req.body)) });
  }));
  app.post('/api/inv/docs/:id/cancel', auth, needAny('issue', 'stock_move'), wrap(async (req, res) => {
    const d = await db.get('SELECT * FROM stock_docs WHERE id = ?', [id(req.params.id)]);
    if (!d) return res.status(404).json({ error: 'Not found' });
    if (!DIRECT[d.kind]) throw bad('Only issue / return slips are cancelled here');
    if (d.status === 'cancelled') throw bad('Already cancelled');
    if (d.doc_date !== todayIST() && !can(req.user, 'stock_approve')) throw bad('Only slips of today can be cancelled here. Ask someone who can approve adjustments.');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      const mine = await t.all('SELECT stock_item_id, MIN(id) AS first FROM rm_ledger WHERE ref_type = ? AND ref_id = ? GROUP BY stock_item_id', [d.kind, d.id]);
      await t.run('DELETE FROM rm_ledger WHERE ref_type = ? AND ref_id = ?', [d.kind, d.id]);
      // A returned roll that was issued again afterwards can't lose its return (it would go below zero).
      for (const m of mine) {
        if ((await balanceOf(t, m.stock_item_id)) >= -1e-6) continue;
        if (await t.get('SELECT 1 AS x FROM rm_ledger WHERE stock_item_id = ? AND id > ? AND qty < 0', [m.stock_item_id, m.first])) throw bad('Some of these rolls have been issued again since. Cancel those slips first.');
      }
      await t.run("UPDATE stock_docs SET status = 'cancelled', decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?", [req.user.id, now(), reason, d.id]);
      await t.run("UPDATE approvals SET status = 'cancelled' WHERE ref_type = 'stock_doc' AND ref_id = ? AND status = 'pending'", [d.id]);
      await log(t, req.user, 'direct_cancelled', `${d.doc_no} · ${reason}`);
    });
    res.json({ ok: true });
  }));

  // ================= Stock register: opening, inward and issue date by date, closing =================
  // Rows are one material + supplier + specification (the lot details that are numbers or choices, e.g. GSM, width,
  // SSS / SSMMS, HO / HI, sizes). A day's columns show what came in and went out that day.
  const IN_TYPES = new Set(['grn', 'opening']), OUT_TYPES = new Set(['rm_issue', 'issue']), RET_TYPES = new Set(['rm_return', 'return']);
  app.get('/api/inv/stock-register', auth, needAny('stock_view', 'stock_move'), wrap(async (req, res) => {
    const to = isDate(str(req.query.to, 10)) ? req.query.to : todayIST();
    const from = isDate(str(req.query.from, 10)) ? req.query.from : to.slice(0, 8) + '01';
    if (from > to) throw bad('"From" is after "To"');
    const where = ["i.qc_status != 'cancelled'"], p = [];
    if (id(req.query.category_id)) { where.push('m.category_id = ?'); p.push(id(req.query.category_id)); }
    if (id(req.query.material_id)) { where.push('m.id = ?'); p.push(id(req.query.material_id)); }
    if (id(req.query.supplier_id)) { where.push('i.supplier_id = ?'); p.push(id(req.query.supplier_id)); }
    const items = await db.all(`SELECT i.id, i.material_id, i.supplier_id, i.location_id, i.attrs, gl.attrs AS lot_attrs, gl.remarks AS lot_remarks, m.name AS material_name, m.unit,
        m.category_id, c.fields, ${PU} AS pkg_name, s.name AS supplier_name, l.name AS location_name
      FROM stock_items i JOIN materials m ON m.id = i.material_id LEFT JOIN rm_categories c ON c.id = m.category_id LEFT JOIN grn_lines gl ON gl.id = i.grn_line_id
      LEFT JOIN suppliers s ON s.id = i.supplier_id LEFT JOIN inv_locations l ON l.id = i.location_id WHERE ${where.join(' AND ')}`, p);
    const byItem = new Map(items.map(i => [i.id, i]));
    const groups = new Map();
    const keyOf = (i) => {
      const f = J(i.fields, []).filter(x => x.per === 'lot' && ['number', 'select', 'multi', 'yesno'].includes(x.type)), a = J(i.lot_attrs, {});
      const spec = {}; for (const x of f) if (a[x.key] !== undefined && a[x.key] !== '') spec[x.key] = Array.isArray(a[x.key]) ? [...a[x.key]].sort() : a[x.key];
      return { key: `${i.material_id}|${i.supplier_id || 0}|${JSON.stringify(spec)}`, spec };
    };
    for (const i of items) {
      const { key, spec } = keyOf(i);
      if (!groups.has(key)) groups.set(key, { material_id: i.material_id, material_name: i.material_name, unit: i.unit, pkg_name: i.pkg_name, category_id: i.category_id,
        supplier_name: i.supplier_name || '', attrs: spec, notes: new Set(), opening: 0, in: {}, out: {}, ret: {}, other: 0, closing: 0, now: {}, now_total: 0, items: 0 });
      const g = groups.get(key); g.items++; if (i.lot_remarks) g.notes.add(i.lot_remarks); i.g = g;
    }
    if (items.length) {
      const led = await db.all(`SELECT stock_item_id, qty, ref_type, doc_date FROM rm_ledger WHERE stock_item_id IN (${items.map(i => Number(i.id)).join(',')})`);
      const today = todayIST();
      for (const l of led) {
        const i = byItem.get(l.stock_item_id); if (!i) continue;
        const g = i.g, q = Number(l.qty) || 0, d = l.doc_date;
        g.now_total += q; g.now[i.location_name || '—'] = (g.now[i.location_name || '—'] || 0) + q;
        if (d > to) continue;
        if (d < from || (l.ref_type === 'opening' && d === from)) g.opening += q;
        else if (IN_TYPES.has(l.ref_type)) g.in[d] = (g.in[d] || 0) + q;
        else if (OUT_TYPES.has(l.ref_type)) g.out[d] = (g.out[d] || 0) - q;
        else if (RET_TYPES.has(l.ref_type)) g.ret[d] = (g.ret[d] || 0) + q;
        else g.other += q;
        g.closing += q;
      }
      void today;
    }
    const r3 = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round3(v)]).filter(([, v]) => Math.abs(v) > 1e-9));
    const rows = [...groups.values()].map(g => ({ ...g, notes: [...g.notes].join(', '), opening: round3(g.opening), in: r3(g.in), out: r3(g.out), ret: r3(g.ret), other: round3(g.other),
      closing: round3(g.closing), now: r3(g.now), now_total: round3(g.now_total) }))
      .filter(g => Math.abs(g.opening) > 1e-9 || Math.abs(g.closing) > 1e-9 || Object.keys(g.in).length || Object.keys(g.out).length || Object.keys(g.ret).length || Math.abs(g.other) > 1e-9)
      .sort((a, b) => a.material_name.localeCompare(b.material_name) || a.supplier_name.localeCompare(b.supplier_name) || JSON.stringify(a.attrs).localeCompare(JSON.stringify(b.attrs), undefined, { numeric: true }));
    const dates = (k) => [...new Set(rows.flatMap(r => Object.keys(r[k])))].sort();
    res.json({ from, to, today: todayIST(), in_dates: dates('in'), out_dates: dates('out'), ret_dates: dates('ret'), rows });
  }));

  // ================= Import a stock sheet (Excel) =================
  // The screen reads the Excel and sends one row per line of the sheet: where used (→ material), supplier, lot details,
  // opening on the first date, near-machine opening, and inward / issue / return quantities by date.
  // Opening goes in as opening stock (OPN-), inward as GRNs (QC accepted), issues and returns as issue / return slips.
  app.post('/api/inv/import-sheet', auth, need('stock_approve'), wrap(async (req, res) => {
    const b = req.body;
    const cat = await db.get('SELECT * FROM rm_categories WHERE id = ?', [id(b.category_id)]);
    if (!cat) throw bad('Choose the RM category');
    const fields = J(cat.fields, []);
    const open = str(b.opening_date, 10);
    if (!isDate(open) || open > todayIST()) throw bad('Choose the opening date');
    const store = await db.get('SELECT id FROM inv_locations WHERE id = ?', [id(b.store_location_id)]);
    if (!store) throw bad('Choose the store location');
    const near = await db.get('SELECT id FROM inv_locations WHERE id = ?', [id(b.near_location_id)]) || store;
    const rows = Array.isArray(b.rows) ? b.rows.slice(0, 2000) : [];
    if (!rows.length) throw bad('Nothing to import');
    const fileName = str(b.file_name, 160);
    const before = await db.get('SELECT file_name FROM inv_imports WHERE category_id = ? AND opening_date = ? AND undone_at IS NULL', [cat.id, open]);
    if (before) throw bad(`${cat.name} for this month is already imported (${before.file_name}). To bring in an updated sheet, undo that import first (Earlier imports, below).`);
    const user = req.user;
    const out = await db.tx(async (t) => {
      const imp = (await t.run('INSERT INTO inv_imports (file_name, category_id, opening_date, created_by, created_at) VALUES (?,?,?,?,?) RETURNING id', [fileName, cat.id, open, user.id, now()])).id;
      const supCache = new Map(), matCache = new Map();
      const supplierId = async (name) => {
        const n = str(name, 120); if (!n) return null;
        const k = n.toLowerCase(); if (supCache.has(k)) return supCache.get(k);
        let s = await t.get('SELECT id FROM suppliers WHERE lower(name) = ?', [k]);
        if (!s) s = { id: (await t.run('INSERT INTO suppliers (name, created_at) VALUES (?,?) RETURNING id', [n, now()])).id };
        supCache.set(k, s.id); return s.id;
      };
      const materialId = async (r) => {
        if (id(r.material_id)) { const m = await t.get('SELECT id, unit FROM materials WHERE id = ?', [id(r.material_id)]); if (m) return m; }
        const n = str(r.new_material, 120); if (!n) throw bad(`Sheet row ${r.sheet_row}: choose the material for "${r.used_in}"`);
        if (matCache.has(n.toLowerCase())) return matCache.get(n.toLowerCase());
        let m = await t.get('SELECT id, unit FROM materials WHERE lower(name) = lower(?)', [n]);
        if (!m) { m = { id: (await t.run('INSERT INTO materials (name, unit, category_id) VALUES (?,?,?) RETURNING id', [n, 'kg', cat.id])).id, unit: 'kg' }; await log(t, user, 'material_added', n + ' (stock sheet import)'); }
        matCache.set(n.toLowerCase(), m); return m;
      };
      const dated = (list, label, r) => (Array.isArray(list) ? list : []).map(x => {
        const d = str(x.date, 10), q = Number(x.qty);
        if (!isDate(d) || d < open || d > todayIST()) throw bad(`Sheet row ${r.sheet_row}: ${label} date ${d} is outside ${open} – today`);
        if (!Number.isFinite(q)) throw bad(`Sheet row ${r.sheet_row}: ${label} on ${d} is not a number`);
        return { d, q: round3(q) };
      }).filter(x => Math.abs(x.q) > 1e-9);
      // 1) Each sheet row: material, supplier, lot details.
      const work = [];
      for (const r of rows) {
        const m = await materialId(r);
        let attrs;
        try { attrs = cleanAttrs(fields.map(f => ({ ...f, req: false })), r.attrs, 'lot', `Sheet row ${r.sheet_row}`); } catch (e) { throw bad(e.message); }
        work.push({ r, m, attrs, sup: await supplierId(r.supplier), opening: round3(Number(r.opening) || 0), near: round3(Number(r.near) || 0),
          inward: dated(r.inward, 'inward', r), issue: dated(r.issue, 'issue', r), ret: dated(r.ret, 'return', r), items: [] });
      }
      // 2) Opening stock (one OPN- entry): an item per sheet row in the store (even at 0, so issues have a roll to come from), plus near machine.
      const opnNo = await nextNo(t, 'opn_seq', 'OPN-', 'grns', 'doc_no');
      const opn = (await t.run(`INSERT INTO grns (doc_no, kind, doc_date, location_id, remarks, status, created_by, created_at, qc_by, qc_at, import_id) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
        [opnNo, 'opening', open, store.id, `Opening from stock sheet ${fileName}`.slice(0, 400), 'qc_done', user.id, now(), user.id, now(), imp])).id;
      const newItem = async (grnId, glId, w, loc, q, date, ref, refNo) => {
        const code = await newItemCode(t);
        const iid = (await t.run(`INSERT INTO stock_items (code, material_id, grn_id, grn_line_id, supplier_id, location_id, pkg_no, pkg_count, qty_in, attrs, qc_status, qc_by, qc_at, created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [code, w.m.id, grnId, glId, w.sup, loc, 'Stock sheet', 0, Math.max(q, 0), '{}', 'accepted', user.id, now(), now()])).id;
        if (Math.abs(q) > 1e-9) await post(t, iid, q, ref, grnId, refNo, date, user, 'stock sheet');
        const it = { id: iid, date, loc, bal: q }; w.items.push(it); return it;
      };
      for (const w of work) {
        const gl = (await t.run(`INSERT INTO grn_lines (grn_id, material_id, unit, attrs, remarks) VALUES (?,?,?,?,?) RETURNING id`, [opn, w.m.id, w.m.unit, JSON.stringify(w.attrs), str(w.r.section, 120)])).id;
        w.gl = gl;
        await newItem(opn, gl, w, store.id, w.opening, open, 'opening', opnNo);
        if (w.near) await newItem(opn, gl, w, near.id, w.near, open, 'opening', opnNo);
      }
      // 3) Inward: one GRN per date and supplier, accepted.
      const inKeys = new Map();
      for (const w of work) for (const x of w.inward) { const k = `${x.d}|${w.sup || 0}`; if (!inKeys.has(k)) inKeys.set(k, []); inKeys.get(k).push({ w, x }); }
      let grnCount = 0;
      for (const [k, list] of [...inKeys].sort()) {
        const [d, sup] = k.split('|');
        const no = await nextNo(t, 'grn_seq', 'GRN-', 'grns', 'doc_no');
        const g = (await t.run(`INSERT INTO grns (doc_no, kind, doc_date, supplier_id, invoice_no, location_id, remarks, status, created_by, created_at, qc_by, qc_at, qc_remarks, import_id)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [no, 'grn', d, Number(sup) || null, 'As per stock sheet', store.id, `From stock sheet ${fileName}`.slice(0, 400), 'qc_done', user.id, now(), user.id, now(), 'Entered from stock sheet', imp])).id;
        grnCount++;
        for (const { w, x } of list) {
          const gl = (await t.run(`INSERT INTO grn_lines (grn_id, material_id, unit, attrs, remarks) VALUES (?,?,?,?,?) RETURNING id`, [g, w.m.id, w.m.unit, JSON.stringify(w.attrs), str(w.r.section, 120)])).id;
          await newItem(g, gl, w, store.id, x.q, d, 'grn', no);
        }
      }
      // 4) Issues and returns by date: first in, first out from the rolls of that sheet row that were there on that day.
      const byDate = new Map();
      for (const w of work) {
        for (const x of w.issue) { if (!byDate.has('issue|' + x.d)) byDate.set('issue|' + x.d, []); byDate.get('issue|' + x.d).push({ w, x }); }
        for (const x of w.ret) { if (!byDate.has('return|' + x.d)) byDate.set('return|' + x.d, []); byDate.get('return|' + x.d).push({ w, x }); }
      }
      const negatives = [];
      const keys = [...byDate.keys()].sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1]) || (a.startsWith('return') ? 1 : -1));
      for (const k of keys) {
        const [kind, d] = k.split('|');
        const lines = [];
        for (const { w, x } of byDate.get(k)) {
          const avail = w.items.filter(i => i.date <= d).sort((a, c) => a.date.localeCompare(c.date) || a.id - c.id);
          if (kind === 'return' || x.q < 0) {
            const tgt = avail.find(i => i.loc === store.id) || avail[0] || w.items[0];
            const q = Math.abs(x.q); tgt.bal += q;
            lines.push({ id: tgt.id, qty: q, kind: kind === 'return' ? 'return' : 'return' });
            continue;
          }
          let left = x.q;
          for (const i of avail) { if (left <= 1e-9) break; const take = Math.min(left, Math.max(i.bal, 0)); if (take > 1e-9) { i.bal -= take; left = round3(left - take); lines.push({ id: i.id, qty: round3(take), kind: 'issue' }); } }
          if (left > 1e-9) { // more issued than the sheet had: take it from the last roll (balance goes below zero, as in the sheet)
            const i = avail[avail.length - 1] || w.items[0]; i.bal -= left; lines.push({ id: i.id, qty: round3(left), kind: 'issue' });
            negatives.push(`Sheet row ${w.r.sheet_row} (${w.r.used_in} ${w.r.supplier}): issued ${round3(left)} more than in stock on ${d}`);
          }
        }
        for (const kk of ['issue', 'return']) {
          const ls = lines.filter(l => l.kind === kk); if (!ls.length) continue;
          await directDoc(t, user, { kind: kk, doc_date: d, remarks: `From stock sheet ${fileName}`.slice(0, 300), items: ls }, imp);
        }
      }
      // 5) Check: closing per sheet row against the sheet's own closing column.
      const checks = [];
      for (const w of work) {
        const cl = round3(w.items.reduce((a, i) => a + i.bal, 0));
        const sheet = w.r.sheet_closing === null || w.r.sheet_closing === undefined || w.r.sheet_closing === '' ? null : round3(Number(w.r.sheet_closing));
        if (sheet === null || Math.abs(sheet - cl) > 0.011) checks.push({ sheet_row: w.r.sheet_row, used_in: w.r.used_in, supplier: w.r.supplier, closing: cl, sheet_closing: sheet });
      }
      const summary = { rows: work.length, items: work.reduce((a, w) => a + w.items.length, 0), grns: grnCount, issue_days: keys.filter(k => k.startsWith('issue')).length,
        closing: round3(work.reduce((a, w) => a + w.items.reduce((x, i) => x + i.bal, 0), 0)), checks, negatives };
      await t.run('UPDATE inv_imports SET summary = ? WHERE id = ?', [JSON.stringify(summary), imp]);
      await log(t, user, 'stock_sheet_import', `${fileName} · ${cat.name} · opening ${open} · ${work.length} rows · closing ${summary.closing}`);
      return { id: imp, ...summary };
    });
    res.json(out);
  }));
  app.get('/api/inv/imports', auth, needAny('stock_approve', 'stock_view'), wrap(async (req, res) => {
    const rows = await db.all('SELECT i.*, c.name AS category FROM inv_imports i LEFT JOIN rm_categories c ON c.id = i.category_id ORDER BY i.id DESC LIMIT 50');
    for (const r of rows) { r.summary = J(r.summary, {}); r.created_by_name = await nameOf(r.created_by); }
    res.json(rows);
  }));
  // Undo: removes everything the import made, if none of its rolls has been used by anything else since.
  app.post('/api/inv/imports/:id/undo', auth, need('stock_approve'), wrap(async (req, res) => {
    const imp = await db.get('SELECT * FROM inv_imports WHERE id = ?', [id(req.params.id)]);
    if (!imp) return res.status(404).json({ error: 'Not found' });
    if (imp.undone_at) throw bad('Already undone');
    await db.tx(async (t) => {
      const grnIds = (await t.all('SELECT id FROM grns WHERE import_id = ?', [imp.id])).map(r => r.id);
      const docIds = (await t.all('SELECT id FROM stock_docs WHERE import_id = ?', [imp.id])).map(r => r.id);
      const itemIds = grnIds.length ? (await t.all(`SELECT id FROM stock_items WHERE grn_id IN (${grnIds.join(',')})`)).map(r => r.id) : [];
      if (itemIds.length) {
        const ours = `(ref_type IN ('opening','grn') AND ref_id IN (${grnIds.join(',') || 0})) OR (ref_type IN ('issue','return') AND ref_id IN (${docIds.join(',') || 0}))`;
        const other = await t.get(`SELECT COUNT(*) AS cnt FROM rm_ledger WHERE stock_item_id IN (${itemIds.join(',')}) AND NOT (${ours})`);
        if (Number(other.cnt)) throw bad('Some of this stock has been used since (issue slips, transfers or adjustments). Cancel those first.');
        if (await t.get(`SELECT 1 AS x FROM stock_items WHERE parent_id IN (${itemIds.join(',')})`)) throw bad('Some rolls were split by a transfer. Undo is not possible.');
        await t.run(`DELETE FROM rm_ledger WHERE stock_item_id IN (${itemIds.join(',')})`);
        await t.run(`DELETE FROM stock_items WHERE id IN (${itemIds.join(',')})`);
      }
      if (docIds.length) { await t.run(`DELETE FROM stock_doc_lines WHERE doc_id IN (${docIds.join(',')})`); await t.run(`DELETE FROM stock_docs WHERE id IN (${docIds.join(',')})`); }
      if (grnIds.length) { await t.run(`DELETE FROM grn_lines WHERE grn_id IN (${grnIds.join(',')})`); await t.run(`DELETE FROM grns WHERE id IN (${grnIds.join(',')})`); }
      await t.run('UPDATE inv_imports SET undone_at = ?, undone_by = ? WHERE id = ?', [now(), req.user.id, imp.id]);
      await log(t, req.user, 'stock_sheet_undone', `${imp.file_name} · ${grnIds.length} entries, ${docIds.length} slips, ${itemIds.length} items removed`);
    });
    res.json({ ok: true });
  }));

  return { syncMove, approvalDecided, allotmentNeed, canApprove, post, balanceOf };
}

module.exports = { register };
