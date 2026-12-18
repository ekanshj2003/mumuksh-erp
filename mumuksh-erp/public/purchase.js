'use strict';
// Module: Purchase Orders (PO module). Replaces the PO screens of Purchase & Inventory with:
// PO list with filters · new / edit PO (our unit, item details per RM category, samples, last rate, delivery schedule, terms)
// · PO page (planned vs received per delivery, supplier PI, GRNs, revisions, history) · PO setup (units, terms, item columns, suppliers)
// · import of old POs from Excel. Uses the helpers of inventory.js (iv…), so it loads after it.

const PO = { meta: null, rates: new Map() };
async function poMeta(force) { if (!PO.meta || force) { PO.meta = await api('GET', '/api/po/meta'); await ivMeta(force); } return PO.meta; }
const poMoney = () => canDo('po_view') || canDo('po');
const poCur = (c) => (c && c !== 'INR' ? c + ' ' : '₹ ');
const poShort = (v) => String(v ?? '').replace(/\s*\((hydrophobic|hydrophilic)\)/i, '');
const poCatOf = (mid) => { const m = ivMat(mid); return PO.meta.categories.find(c => c.id === m.category_id) || { id: 0, name: 'Other', po_fields: [], po_cols: [], pkg_name: 'Lot' }; };
const poColsOf = (cat) => cat.po_cols.map(k => cat.po_fields.find(f => f.key === k)).filter(Boolean);
// Columns of a PO = the item columns of every RM category on it (in order, each once), plus Description / Material no. when a line has them.
function poUnionCols(list) { // list: [{ cat, desc: bool, code: bool }]
  const out = [], seen = new Set();
  const push = (f) => { if (f && !seen.has(f.key)) { seen.add(f.key); out.push(f); } };
  for (const x of list) {
    if (!x.cat) continue;
    const cols = poColsOf(x.cat);
    if (x.desc && !cols.some(f => f.key === '_desc')) push(x.cat.po_fields.find(f => f.key === '_desc'));
    cols.forEach(push);
    if (x.code && !cols.some(f => f.key === '_code')) push(x.cat.po_fields.find(f => f.key === '_code'));
  }
  // Description first, Material no. last, the category's own details in between.
  return [...out.filter(f => f.key === '_desc'), ...out.filter(f => !f.pseudo), ...out.filter(f => f.key === '_code')];
}
const poColHead = (f) => (f.key === 'treatment' ? 'HI / HO' : f.key === 'nw_type' ? 'Structure' : f.label) + (f.unit ? ` (${f.unit})` : '');
const poAttrText = (cat, attrs) => poColsOf(cat).filter(f => !f.pseudo).map(f => { const v = attrs ? attrs[f.key] : ''; if (v === undefined || v === null || v === '') return '';
  return f.key === 'gsm' ? `${v} GSM` : f.unit ? `${v} ${f.unit}` : poShort(v); }).filter(Boolean).join(' · ');
const poDays = (d) => (d === null || d === undefined || d === '' ? '' : `${d} days`);

(function poStyles() {
  const css = `
  .pofilters{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px 14px;margin-bottom:12px}
  .pobar{display:inline-block;width:80px;height:7px;border-radius:4px;background:#E4E8EF;vertical-align:middle;overflow:hidden;margin-right:6px}
  .pobar i{display:block;height:100%;background:var(--ok)}
  .podet{display:flex;flex-wrap:wrap;gap:6px 8px}
  table.ivform td.pocol input[type=number]{width:74px}table.ivform td.pocol input{width:110px}table.ivform td.pocol select{width:auto;min-width:80px;max-width:160px}
  table.ivform td.pocol input.podesc{width:200px}table.ivform td.pocol.na{color:#c3cad4;text-align:center}.pochip{margin-left:8px}table.ivform td.pomat select{width:210px;min-width:210px}.podet label{display:flex;flex-direction:column;font-size:11px;color:var(--muted);font-weight:700;gap:2px;white-space:nowrap}
  .podet input,.podet select{width:96px;padding:5px 7px}.podet input[type=number]{width:72px}.podet label.wide input{width:220px}
  .pomat select{min-width:190px}
  .polast{font-size:11px;color:var(--muted);line-height:1.3;white-space:nowrap}.polast.up{color:var(--danger)}.polast.down{color:var(--ok)}
  table.t td.poleft{font-weight:700;text-align:right}.poleft.bad{color:var(--danger)}.poleft.ok{color:var(--ok)}
  .posch th input{width:110px;padding:4px 6px;color:var(--text)}.posch td input{width:90px}
  .postat{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:16px}
  .postat .kpi b{font-size:24px}
  .pill.legacy{background:#EEF1F6;color:#5f6b7a}.pill.rev{background:#F1E7FA;color:#5b2a86}.pill.late{background:#FBE9E7;color:var(--danger)}
  .posup{font-size:12px;color:var(--muted);margin-top:4px;white-space:pre-line}
  .poterm textarea{min-height:110px}
  @media (max-width:700px){.podet input,.podet select{max-width:110px}}`;
  document.head.append(h('style', {}, css));
})();

// ================= PO list =================
async function viewPoList(tab) {
  const M = await poMeta();
  tab = ['open', 'draft', 'received', 'closed', 'all'].includes(tab) ? tab : 'open';
  const st = PO.filters || (PO.filters = { unit: '', supplier: '', category: '', from: '', to: '', q: '' });
  const unit = ivSelect(M.units.map(u => [u.id, u.name]), st.unit, 'All units');
  const sup = ivSelect(M.suppliers.map(s => [s.id, s.name]), st.supplier, 'All suppliers');
  const cat = ivSelect(M.categories.map(c => [c.id, c.name]), st.category, 'All materials');
  const from = h('input', { type: 'date', value: st.from }), to = h('input', { type: 'date', value: st.to });
  const q = h('input', { type: 'search', placeholder: 'PO no., supplier, material, PI no.', value: st.q });
  const box = h('div', {}), money = poMoney();
  const load = async () => {
    Object.assign(st, { unit: unit.value, supplier: sup.value, category: cat.value, from: from.value, to: to.value, q: q.value });
    const qs = new URLSearchParams({ state: tab === 'all' ? '' : tab, unit: unit.value, supplier: sup.value, category: cat.value, from: from.value, to: to.value, q: q.value });
    const rows = await api('GET', '/api/po/list?' + qs);
    let tq = 0, tamt = 0;
    const trs = rows.map(r => {
      tq += r.qty_total || 0; if (r.currency === 'INR') tamt += r.total || 0;
      const pct = r.qty_total ? Math.min(100, Math.round(r.received_total / r.qty_total * 100)) : (r.state === 'received' ? 100 : 0);
      return h('tr', {},
        h('td', { style: 'white-space:nowrap' }, h('a', { href: '#/po-view/' + r.id }, h('b', {}, r.doc_no)), r.revision ? h('span', { class: 'pill rev', style: 'margin-left:6px' }, 'Rev ' + r.revision) : null,
          r.legacy ? h('span', { class: 'pill legacy', style: 'margin-left:6px' }, 'Excel') : null),
        h('td', {}, dmy(r.doc_date)), h('td', {}, r.unit_name || '—'), h('td', {}, r.supplier_name), h('td', { class: 'muted' }, r.materials),
        h('td', { class: 'num' }, ivNum(r.qty_total, 0)), money ? h('td', { class: 'num', style: 'white-space:nowrap' }, poCur(r.currency) + ivNum(r.total)) : null,
        h('td', {}, r.pi_no ? `${r.pi_no}${r.pi_status === 'accepted' ? ' ✓' : r.pi_status === 'rejected' ? ' ✗' : ''}` : h('span', { class: 'muted' }, '—')),
        h('td', { style: 'white-space:nowrap' }, h('span', { class: 'pobar' }, h('i', { style: `width:${pct}%` })), pct + '%'),
        h('td', { style: 'white-space:nowrap' }, ivPill(r.state), r.late ? h('span', { class: 'pill late', style: 'margin-left:4px' }, 'Late') : null),
        h('td', { class: 'num', style: 'white-space:nowrap' }, canDo('grn') && ['issued', 'confirmed', 'part_received'].includes(r.state) ? h('a', { class: 'btn small', href: '#/grn-new/' + r.id }, 'Receive') : null));
    });
    ivSet(box, ivTable(['PO No.', 'Date', 'Unit', 'Supplier', 'Materials', 'Qty', money ? 'Amount' : null, 'Supplier PI', 'Received', 'Status', ''].filter(Boolean), trs, 'No purchase orders here.'),
      rows.length ? h('div', { class: 'ivtot', style: 'margin-top:10px' }, h('span', {}, `${rows.length} PO${rows.length > 1 ? 's' : ''}`), h('span', {}, 'Qty ', h('b', {}, ivNum(tq, 0))),
        money ? h('span', {}, 'Amount (INR POs) ', h('b', {}, '₹ ' + ivNum(tamt))) : null) : null);
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  for (const el of [unit, sup, cat, from, to]) el.addEventListener('change', load);
  render(ivHead('Purchase orders', 'Every PO for both units. Open a PO to see its deliveries, supplier PI and GRNs.',
      canDo('po') ? h('a', { class: 'btn ghost', href: '#/po-import' }, 'Import old POs') : null,
      canDo('po') || canDo('inv_masters') ? h('a', { class: 'btn ghost', href: '#/po-setup' }, 'PO setup') : null,
      canDo('po') ? h('a', { class: 'btn', href: '#/po-new' }, '+ New PO') : null),
    ivTabs([['open', 'Open', '#/po/open'], ['draft', 'Draft', '#/po/draft'], ['received', 'Received', '#/po/received'], ['closed', 'Closed', '#/po/closed'], ['all', 'All', '#/po/all']], tab),
    h('div', { class: 'card' }, h('div', { class: 'pofilters' }, h('label', { class: 'f' }, 'Unit', unit), h('label', { class: 'f' }, 'Supplier', sup), h('label', { class: 'f' }, 'RM category', cat),
      h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to), h('label', { class: 'f', style: 'grid-column:span 2' }, 'Search', q)), box));
  await load();
}

// ================= Supplier dialog (new / edit, with state, PAN, import details) =================
function poSupplierDialog(s, onSaved) {
  const M = PO.meta; s = s || {};
  const f = {};
  const inp = (k, label, attrs = {}) => { f[k] = h('input', { value: s[k] ?? '', ...attrs }); return h('label', { class: 'f' }, label, f[k]); };
  f.address = h('textarea', { style: 'min-height:60px' }); f.address.value = s.address || '';
  f.price_basis = ivSelect(M.price_basis.map(x => [x, x]), s.price_basis || '', '—');
  const err = ivErr();
  const stateHint = h('span', { class: 'muted', style: 'font-size:12px' });
  const showState = () => { const c = f.gstin.value.trim().slice(0, 2); stateHint.textContent = M.states[c] ? `State from GSTIN: ${M.states[c]} (${c})` : ''; };
  const body = [h('div', { class: 'grid' }, inp('name', 'Supplier name *'), inp('gstin', 'GSTIN', { oninput: showState, placeholder: '24AAAAA0000A1Z5' }), inp('pan', 'PAN (from GSTIN if blank)'),
      inp('state_name', 'State (for import suppliers)'), inp('country', 'Country', { placeholder: 'India' }), inp('vat_no', 'VAT / tax no. (import)'),
      inp('contact', 'Contact person'), inp('phone', 'Phone'), inp('email', 'Email'), inp('payment_days', 'Usual payment days', { type: 'number', min: 0 }), h('label', { class: 'f' }, 'Usual price basis', f.price_basis)),
    stateHint, h('label', { class: 'f', style: 'margin-top:10px' }, 'Address (as it should print)', f.address), err];
  const save = h('button', { class: 'btn' }, 'Save supplier');
  body.push(h('div', { class: 'row', style: 'margin-top:12px' }, save));
  const dlg = ivDialog(s.id ? 'Supplier details' : 'New supplier', body);
  showState();
  save.onclick = () => ivDo(save, err, async () => {
    const b = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
    const r = s.id ? await api('PUT', '/api/po/suppliers/' + s.id, b) : await api('POST', '/api/po/suppliers', b);
    await poMeta(true); toast('Supplier saved'); dlg.close(); if (onSaved) onSaved(s.id || r.id);
  });
}

// ================= New / edit PO =================
async function viewPoForm(arg) {
  const M = await poMeta(true);
  const editId = arg && /^\d+$/.test(arg) ? Number(arg) : null;
  const copyId = arg && /^copy-\d+$/.test(arg) ? Number(arg.slice(5)) : null;
  const fromInd = arg && /^ind-\d+$/.test(arg) ? Number(arg.slice(4)) : null;
  const old = editId ? await api('GET', '/api/po/' + editId) : copyId ? await api('GET', '/api/po/' + copyId) : null;
  const editing = !!editId;
  if (editing && ['cancelled', 'closed'].includes(old.state)) throw new Error(`This PO is ${old.state}. Reopen it first to change it.`);
  const openLines = await api('GET', '/api/inv/indent-open').catch(() => []);
  const units = M.units.filter(u => u.active || (old && u.id === old.unit_id));
  const unit = ivSelect(units.map(u => [u.id, `${u.name} · ${u.gstin}`]), old ? old.unit_id || '' : (units[0] || {}).id);
  if (editing && old.unit_id) unit.disabled = true;
  const noHint = h('span', { class: 'muted' });
  const showNo = () => { const u = M.units.find(x => x.id === Number(unit.value)); noHint.textContent = editing ? old.doc_no : u ? `Number given on save: ${u.code}/${M.fy}/${String(u.next_no).padStart(3, '0')}` : ''; };
  unit.addEventListener('change', showNo);
  const date = h('input', { type: 'date', value: editing ? old.doc_date : today(), max: today() });
  const supList = () => M.suppliers.filter(s => s.active || (old && s.id === old.supplier_id)).map(s => [s.id, s.name]);
  const sup = ivSelect(supList(), old ? old.supplier_id : '', '— choose supplier —');
  const supInfo = h('div', { class: 'posup' });
  const contact = h('input', { value: old ? old.supplier_contact || '' : '', placeholder: 'Name · phone' });
  const basis = ivSelect(M.price_basis.map(x => [x, x]), old ? old.price_basis : '', '—');
  const days = h('input', { type: 'number', min: 0, value: old ? old.payment_days ?? '' : '', style: 'max-width:110px' });
  const cur = ivSelect(M.currencies.map(x => [x, x]), old ? old.currency || 'INR' : 'INR');
  const inco = h('input', { value: old ? old.incoterm || '' : '', placeholder: 'CIF / FOB …' }), port = h('input', { value: old ? old.port || '' : '', placeholder: 'e.g. Nhava Sheva' });
  const importBox = h('div', { class: 'grid', style: 'margin-top:10px' }, h('label', { class: 'f' }, 'Incoterm', inco), h('label', { class: 'f' }, 'Port of discharge', port));
  const showImport = () => { importBox.hidden = cur.value === 'INR'; calc(); };
  cur.addEventListener('change', showImport);
  const showSup = () => {
    const s = M.suppliers.find(x => x.id === Number(sup.value));
    if (!s) { supInfo.textContent = ''; return; }
    supInfo.textContent = [s.address, [s.gstin ? 'GSTIN ' + s.gstin : s.vat_no ? 'VAT ' + s.vat_no : 'No GSTIN', s.state_name ? `${s.state_name}${s.state_code ? ' (' + s.state_code + ')' : ''}` : s.country].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
    if (!editing) {
      if (!contact.value && (s.contact || s.phone)) contact.value = [s.contact, s.phone].filter(Boolean).join(' · ');
      if (s.payment_days != null && days.value === '') days.value = s.payment_days;
      if (s.price_basis && !basis.value) basis.value = s.price_basis;
      if (s.country && s.country !== 'India' && cur.value === 'INR') { cur.value = 'USD'; showImport(); }
    }
    for (const r of rows) r.showLast();
  };
  sup.addEventListener('change', showSup);
  const supBtns = h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' },
    h('button', { class: 'btn small ghost', type: 'button', onclick: () => poSupplierDialog(null, (nid) => { ivSet(sup, h('option', { value: '' }, '— choose supplier —'), supList().map(([v, l]) => h('option', { value: v }, l))); sup.value = nid; showSup(); }) }, '+ New'),
    h('button', { class: 'btn small ghost', type: 'button', onclick: () => { const s = M.suppliers.find(x => x.id === Number(sup.value)); if (!s) { toast('Choose the supplier first', true); return; } poSupplierDialog(s, () => showSup()); } }, 'Details'));

  // ---------- item lines ----------
  const body = h('tbody', {}), totals = h('div', { class: 'ivtot' }), err = ivErr();
  const rows = [];
  let sched = null;
  const calc = () => {
    let t = 0, qt = 0;
    rows.forEach((r, i) => { r.no.textContent = i + 1; const a = r.amount(); r.amt.textContent = r.sample.checked ? 'Free' : a ? ivNum(a) : ''; t += a; qt += r.sample.checked ? 0 : Number(r.qn.value) || 0; });
    ivSet(totals, h('span', {}, 'Lines ', h('b', {}, rows.length)), h('span', {}, 'Qty ', h('b', {}, ivNum(qt, 3))), poMoney() ? h('span', {}, 'Basic amount ', h('b', {}, poCur(cur.value) + ivNum(t))) : null,
      h('span', {}, 'GST ', h('b', {}, 'As Applicable')));
    if (sched) sched.draw();
  };
  // The item columns follow the materials on the PO: a Non Woven PO shows GSM / Width / HI-HO / Structure, a Glue PO shows Grade / Type / Material no.
  const headRow = h('tr', {}), colChip = h('span', { class: 'pill pochip' });
  const relayout = () => {
    const cols = poUnionCols(rows.map(r => ({ cat: r.cat(), desc: !!r.itemText.value, code: !!r.code.value })));
    ivSet(headRow, ['#', 'Material', ...cols.map(poColHead), 'Qty', 'Rate', 'Amount', 'Sample', 'Remarks', ''].map(x => h('th', {}, x)));
    for (const r of rows) { if (r.cat() && r.itemText.value && !r.fieldEls._desc) r.fieldEls._desc = r.itemText; if (r.cat() && r.code.value && !r.fieldEls._code) r.fieldEls._code = r.code; r.place(cols); }
    const names = [...new Set(rows.map(r => r.cat()).filter(Boolean).map(c => c.name))];
    colChip.textContent = names.length ? `Columns for ${names.join(' + ')}` : 'Choose a material — the columns follow it';
  };
  const ratesFor = async (mid) => { if (!PO.rates.has(mid)) PO.rates.set(mid, await api('GET', '/api/po/rates?material_id=' + mid).catch(() => [])); return PO.rates.get(mid); };
  const addRow = (l = {}) => {
    const r = { id: l.id || null, indent_line_id: l.indent_line_id || null, inputs: {} };
    const last = h('div', { class: 'polast' }), unitCell = h('div', { class: 'muted', style: 'font-size:12px' });
    const itemText = h('input', { class: 'podesc', value: l.item_text || '', placeholder: 'Part / service / product name', onchange: () => { r.showLast(); relayout(); } });
    const code = h('input', { value: l.item_code || '', placeholder: 'optional', onchange: () => relayout() });
    r.detTds = [];
    const mat = ivMatSelect(l.material_id, () => { r.drawDet(r.attrs()); r.showUnit(); r.showLast(); relayout(); });
    const qn = h('input', { type: 'number', step: 'any', min: 0, value: l.qty || '', style: 'width:100px', oninput: () => { calc(); r.showUnit(); } });
    const rate = h('input', { type: 'number', step: 'any', min: 0, value: l.rate_shown ?? l.rate ?? '', style: 'width:95px', oninput: () => { calc(); r.showLast(); } });
    const rateUnit = h('select', { style: 'width:72px;padding:5px', onchange: () => { calc(); r.showLast(); } });
    const sample = h('input', { type: 'checkbox', checked: !!l.is_sample, onchange: () => { rate.disabled = sample.checked; if (sample.checked) rate.value = ''; snote.hidden = !sample.checked; calc(); } });
    const snote = h('input', { value: l.sample_note || '', placeholder: 'e.g. 2 Rolls', style: 'width:90px', hidden: !l.is_sample });
    rate.disabled = sample.checked;
    const rk = h('input', { value: l.remarks || '', placeholder: 'Remarks' });
    const amt = h('td', { class: 'calc' }), no = h('td', { class: 'muted' });
    Object.assign(r, { mat, qn, rate, rateUnit, sample, snote, rk, amt, no, itemText, code });
    r.cat = () => (mat.value ? poCatOf(Number(mat.value)) : null);
    r.amount = () => { if (sample.checked) return 0; const q = Number(qn.value) || 0, x = Number(rate.value) || 0; return Math.round(q * x / (rateUnit.value === 'Ton' && (ivMat(Number(mat.value)).unit || '').toLowerCase() === 'kg' ? 1000 : 1) * 100) / 100; };
    // Inputs for this row's own category; placed into the PO's columns by place().
    r.drawDet = (attrs) => {
      const c = r.cat(); r.inputs = {}; r.fieldEls = {};
      if (!c) return;
      for (const f of poColsOf(c)) {
        if (f.key === '_desc') { r.fieldEls._desc = itemText; continue; }
        if (f.key === '_code') { r.fieldEls._code = code; continue; }
        const x = ivField(f, attrs[f.key]); r.inputs[f.key] = x; r.fieldEls[f.key] = x.el;
        x.el.addEventListener('change', () => { r.showLast(); if (sched) sched.draw(); });
      }
      if (itemText.value && !r.fieldEls._desc) r.fieldEls._desc = itemText;
      if (code.value && !r.fieldEls._code) r.fieldEls._code = code;
      const u = ivMat(Number(mat.value)).unit || 'kg';
      const prev = rateUnit.value;
      ivSet(rateUnit, h('option', { value: u }, '/ ' + u), u.toLowerCase() === 'kg' ? h('option', { value: 'Ton' }, '/ ton') : null);
      rateUnit.value = prev === 'Ton' && u.toLowerCase() === 'kg' ? 'Ton' : u;
    };
    r.attrs = () => Object.fromEntries(Object.entries(r.inputs || {}).map(([k, x]) => [k, x.get()]));
    r.place = (cols) => {
      for (const t of r.detTds) t.remove();
      r.detTds = cols.map(f => { const el = r.fieldEls && r.fieldEls[f.key]; return el ? h('td', { class: 'pocol' }, el) : h('td', { class: 'pocol na', title: 'Not used for this material' }, '—'); });
      matTd.after(...r.detTds);
    };
    r.showUnit = () => { const mid = Number(mat.value); ivSet(unitCell, mid ? ivMat(mid).unit : '', mid ? ivApproxEl(mid, qn.value) : null); };
    r.label = () => { const c = r.cat(); const m = ivMat(Number(mat.value)); return [c && c.name !== 'Other' ? c.name : m.name, poAttrText(c || { po_cols: [], po_fields: [] }, r.attrs()), itemText.value].filter(Boolean).join(' · ') || `Line ${rows.indexOf(r) + 1}`; };
    r.showLast = async () => {
      const mid = Number(mat.value);
      if (!mid || !poMoney()) { ivSet(last); return; }
      const list = await ratesFor(mid), a = r.attrs(), sid = Number(sup.value);
      const spare = (r.cat() || {}).name === 'Spares & services';
      const same = (x) => (spare ? String(x.item_text || '').trim().toLowerCase() === itemText.value.trim().toLowerCase() && !!itemText.value.trim() : true)
        && ['gsm', 'width', 'nw_type', 'dtex', 'grade'].every(k => a[k] === undefined || a[k] === '' || x.attrs[k] === undefined || String(x.attrs[k]) === String(a[k]));
      const pick = list.find(x => x.supplier_id === sid && same(x) && (!old || x.po_id !== old.id)) || list.find(x => same(x) && (!old || x.po_id !== old.id));
      if (!pick) { ivSet(last, h('span', {}, 'No earlier rate')); return; }
      const shownNow = Number(rate.value), lastShown = pick.rate_shown ?? pick.rate, sameUnit = (pick.rate_unit || pick.unit) === rateUnit.value;
      const diff = shownNow && sameUnit && lastShown ? (shownNow - lastShown) / lastShown * 100 : 0;
      last.className = 'polast' + (diff > 0.05 ? ' up' : diff < -0.05 ? ' down' : '');
      ivSet(last, h('div', {}, `Last ${poCur(pick.currency)}${ivNum(lastShown)}${pick.rate_unit === 'Ton' ? '/ton' : ''}${diff ? ` ${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1)}%` : ''}`),
        h('div', {}, `${pick.doc_no} · ${dmy(pick.doc_date)}`), pick.supplier_id !== sid ? h('div', {}, pick.supplier_name) : null);
    };
    const matTd = h('td', { class: 'pomat' }, mat, l.indent_no ? h('div', { class: 'muted', style: 'font-size:11px' }, 'from ' + l.indent_no) : null);
    const tr = h('tr', {}, no, matTd,
      h('td', {}, qn, unitCell), h('td', { style: 'white-space:nowrap' }, rate, ' ', rateUnit, last), amt,
      h('td', { style: 'text-align:center' }, sample, snote), h('td', {}, rk),
      h('td', {}, h('button', { class: 'btn small ghost', type: 'button', title: 'Remove line', onclick: () => { rows.splice(rows.indexOf(r), 1); tr.remove(); relayout(); calc(); } }, '✕')));
    rows.push(r); body.append(tr);
    r.drawDet(l.attrs || {}); if (l.rate_unit) rateUnit.value = l.rate_unit === 'Ton' ? 'Ton' : rateUnit.value;
    relayout(); r.showUnit(); r.showLast(); calc();
  };
  const fromIndentLine = (l) => addRow({ material_id: l.material_id, qty: l.open_qty, indent_line_id: l.id, indent_no: l.doc_no, remarks: l.spec || '', attrs: l.attrs || {} });
  if (old) old.lines.forEach(l => addRow({ ...l, id: editing ? l.id : null, indent_line_id: editing ? l.indent_line_id : null, indent_no: editing ? l.indent_no : '' }));
  else if (fromInd) openLines.filter(l => l.indent_id === fromInd).forEach(fromIndentLine);
  if (!rows.length) addRow();
  const pickInd = openLines.length ? h('button', { class: 'btn small ghost', type: 'button', onclick: () => {
    const chosen = new Set(rows.map(r => r.indent_line_id).filter(Boolean));
    const ticks = openLines.filter(l => !chosen.has(l.id)).map(l => ({ l, cb: h('input', { type: 'checkbox' }) }));
    const dlg = ivDialog('Approved indents waiting for a PO', [ivTable(['', 'Indent', 'Needed by', 'Material', 'Qty open', 'Specification'], ticks.map(({ l, cb }) => h('tr', {},
      h('td', {}, cb), h('td', {}, l.doc_no), h('td', {}, dmy(l.needed_by)), h('td', {}, l.material_name), h('td', { class: 'num' }, ivQ(l.open_qty, ivMat(l.material_id).unit)), h('td', {}, l.spec))), 'All approved indents are on a PO.'),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => {
        if (rows.length === 1 && !rows[0].mat.value) { rows[0].mat.closest('tr').remove(); rows.length = 0; }
        ticks.filter(t => t.cb.checked).forEach(t => fromIndentLine(t.l)); dlg.close();
      } }, 'Add ticked lines'))]);
  } }, `+ From approved indents (${openLines.length})`) : null;
  // Paste lines from Excel: Material | GSM | Width | Qty | Rate  (other columns follow the item columns of the category)
  const pasteBtn = h('button', { class: 'btn small ghost', type: 'button', onclick: () => {
    const ta = h('textarea', { style: 'min-height:160px', placeholder: 'Material\tGSM\tWidth\tQty\tRate\nInner Panel Nonwoven (Hydrophobic)\t13\t240\t5000\t123.5' }), perr = ivErr();
    const dlg = ivDialog('Paste lines from Excel', [h('p', { class: 'muted' }, 'Copy the rows from Excel and paste here. Columns: Material name, then the PO columns of its category in the same order (Non Woven: GSM, Width, HI/HO, Structure · Glue: Grade, Type, Material no.), then Qty and Rate.'), ta, perr,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => {
        const lines = ta.value.split(/\r?\n/).map(x => x.split('\t').map(c => c.trim())).filter(x => x.some(Boolean));
        const bad = [];
        const add = [];
        for (const c of lines) {
          const m = IV.meta.materials.find(x => x.name.toLowerCase() === (c[0] || '').toLowerCase());
          if (!m) { bad.push(c[0]); continue; }
          const cat = poCatOf(m.id), cols = poColsOf(cat), attrs = {}; let item_text = '', item_code = '';
          cols.forEach((f, i) => { const v = c[i + 1]; if (!v) return; if (f.key === '_desc') item_text = v; else if (f.key === '_code') item_code = v; else attrs[f.key] = v; });
          add.push({ material_id: m.id, attrs, item_text, item_code, qty: c[cols.length + 1], rate_shown: c[cols.length + 2] });
        }
        if (bad.length) { perr.textContent = 'Not in the material list: ' + bad.slice(0, 5).join(', '); return; }
        if (rows.length === 1 && !rows[0].mat.value) { rows[0].mat.closest('tr').remove(); rows.length = 0; }
        add.forEach(addRow); dlg.close();
      } }, 'Add lines'))]);
    ta.focus();
  } }, 'Paste from Excel');

  // ---------- delivery schedule ----------
  const sc0 = old && old.schedule ? old.schedule : null;
  sched = {
    by: h('select', {}, Object.entries(M.schedule_by).map(([k, v]) => h('option', { value: k }, v))),
    on: h('input', { type: 'checkbox', checked: !!sc0 }),
    // deliveries: [{ label, due, qty: Map(row → qty) }]
    dels: (sc0 ? sc0.rows : []).map(d => ({ label: d.label, due: d.due || '', qty: new Map() })),
    box: h('div', {}),
  };
  if (sc0) { sched.by.value = sc0.by; if (old) old.lines.forEach((l, i) => { if (rows[i]) sc0.rows.forEach((d, k) => { if (d.qty[l.line_no]) sched.dels[k].qty.set(rows[i], d.qty[l.line_no]); }); }); }
  const addDel = () => { const n = sched.dels.length + 1, by = M.schedule_by[sched.by.value]; const last = sched.dels[sched.dels.length - 1];
    let due = ''; if (last && last.due && sched.by.value === 'week') { const d = new Date(last.due + 'T00:00:00'); d.setDate(d.getDate() + 7); due = d.toISOString().slice(0, 10); }
    sched.dels.push({ label: `${by} ${n}`, due, qty: new Map() }); };
  sched.draw = () => {
    if (!sched.on.checked) { ivSet(sched.box, h('p', { class: 'muted', style: 'margin:0' }, 'One delivery (by the date the supplier gives). Tick to split it by week, truck or date.')); return; }
    if (!sched.dels.length) { addDel(); addDel(); }
    const live = rows.filter(r => r.mat.value && !r.sample.checked);
    const head = h('tr', {}, h('th', {}, '#'), h('th', {}, 'Item'), h('th', { class: 'num' }, 'Order'),
      sched.dels.map((d, k) => h('th', {}, h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, h('input', { value: d.label, oninput: (e) => { d.label = e.target.value; } }),
        h('button', { class: 'btn small ghost', type: 'button', title: 'Remove delivery', onclick: () => { sched.dels.splice(k, 1); sched.draw(); } }, '✕')),
        h('input', { type: 'date', value: d.due, style: 'margin-top:4px', onchange: (e) => { d.due = e.target.value; } }))), h('th', { class: 'num' }, 'Left'));
    const foot = sched.dels.map(() => h('td', { class: 'num' }));
    const footLeft = h('td', { class: 'num' });
    const sums = () => {
      let leftAll = 0;
      sched.dels.forEach((d, k) => { foot[k].textContent = ivNum(live.reduce((a, r) => a + (Number(d.qty.get(r)) || 0), 0), 3); });
      live.forEach(r => { const o = Number(r.qn.value) || 0, p = sched.dels.reduce((a, d) => a + (Number(d.qty.get(r)) || 0), 0); const left = Math.round((o - p) * 1000) / 1000;
        r.leftCell.textContent = ivNum(left, 3); r.leftCell.className = 'poleft ' + (Math.abs(left) < 1e-6 ? 'ok' : 'bad'); leftAll += left; });
      footLeft.textContent = ivNum(leftAll, 3);
    };
    const trs = live.map(r => { r.leftCell = h('td', { class: 'poleft' });
      return h('tr', {}, h('td', { class: 'muted' }, rows.indexOf(r) + 1), h('td', {}, r.label()), h('td', { class: 'num' }, ivNum(r.qn.value, 3)),
        sched.dels.map(d => h('td', {}, h('input', { type: 'number', step: 'any', min: 0, value: d.qty.get(r) ?? '', oninput: (e) => { d.qty.set(r, e.target.value); sums(); } }))), r.leftCell); });
    ivSet(sched.box, h('div', { class: 'tablewrap' }, h('table', { class: 't posch' }, h('thead', {}, head), h('tbody', {}, trs.length ? trs : h('tr', {}, h('td', { colspan: 4 + sched.dels.length, class: 'empty' }, 'Add the items first.'))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 3 }, 'Per delivery'), foot, footLeft)))),
      h('div', { class: 'row', style: 'margin-top:10px;gap:8px' }, h('button', { class: 'btn small', type: 'button', onclick: () => { addDel(); sched.draw(); } }, '+ Add delivery'),
        h('button', { class: 'btn small ghost', type: 'button', onclick: () => { const n = sched.dels.length || 1; for (const r of live) { const o = Number(r.qn.value) || 0; let left = o;
          sched.dels.forEach((d, k) => { const v = k === n - 1 ? left : Math.round(o / n); d.qty.set(r, Math.round(v * 1000) / 1000); left -= v; }); } sched.draw(); } }, 'Split equally')));
    sums();
  };
  sched.on.addEventListener('change', sched.draw); sched.by.addEventListener('change', () => { sched.dels.forEach((d, k) => { if (/^(Week|Truck|Delivery) \d+$/.test(d.label)) d.label = `${M.schedule_by[sched.by.value]} ${k + 1}`; }); sched.draw(); });

  // ---------- terms ----------
  const terms = M.terms.filter(t => t.active);
  const tpl = ivSelect(terms.map(t => [t.id, t.name]), '', '— fill from ready-made terms —');
  const termsText = h('textarea', {}); termsText.value = old ? old.terms_text || '' : '';
  const note = h('textarea', { style: 'min-height:70px', placeholder: 'e.g. Please load the SMMSS rolls first.' }); note.value = old ? old.special_note || '' : '';
  tpl.addEventListener('change', () => {
    const t = terms.find(x => x.id === Number(tpl.value)); if (!t) return;
    if (t.price_basis) basis.value = t.price_basis;
    if (days.value === '' && t.payment_days != null) days.value = t.payment_days;
    termsText.value = t.body.replace(/\{days\}/g, days.value || t.payment_days || '__');
  });
  if (!old && terms[0]) { tpl.value = terms[0].id; tpl.dispatchEvent(new Event('change')); }

  // ---------- save ----------
  const send = async (issue) => {
    let reason = '';
    if (editing && old.state !== 'draft') { reason = await ivAsk(`Change ${old.doc_no}`, 'This PO was sent to the supplier. Why is it being changed? (The old version is kept as a revision.)'); if (!reason) return; }
    const b = { unit_id: unit.value, doc_date: date.value, supplier_id: sup.value, supplier_contact: contact.value, price_basis: basis.value, payment_days: days.value, currency: cur.value,
      incoterm: cur.value === 'INR' ? '' : inco.value, port: cur.value === 'INR' ? '' : port.value, terms_text: termsText.value, special_note: note.value, issue, reason,
      lines: rows.filter(r => r.mat.value || r.qn.value).map(r => ({ id: r.id, material_id: r.mat.value, attrs: r.attrs(), item_text: r.itemText.value, item_code: r.code.value, qty: r.qn.value,
        rate_shown: r.rate.value, rate_unit: r.rateUnit.value, is_sample: r.sample.checked, sample_note: r.snote.value, remarks: r.rk.value, indent_line_id: r.indent_line_id })),
      schedule: null };
    if (sched.on.checked) {
      const kept = rows.filter(r => r.mat.value || r.qn.value);
      b.schedule = { by: sched.by.value, rows: sched.dels.map(d => ({ label: d.label, due: d.due, qty: Object.fromEntries(kept.map((r, i) => [i + 1, d.qty.get(r) || ''])) })) };
    }
    const r = editing ? await api('PUT', '/api/po/' + old.id, b) : await api('POST', '/api/po', b);
    toast(editing ? 'PO saved' : `PO ${r.doc_no} saved`); location.hash = '#/po-view/' + (editing ? old.id : r.id);
  };
  const b1 = h('button', { class: 'btn' }, editing ? 'Save changes' : 'Save & send to supplier'), b2 = editing ? null : h('button', { class: 'btn ghost' }, 'Save as draft');
  b1.onclick = () => ivDo(b1, err, () => send(true));
  if (b2) b2.onclick = () => ivDo(b2, err, () => send(false));

  render(ivBack(editing ? '#/po-view/' + old.id : '#/po', editing ? old.doc_no : 'Purchase orders'),
    h('h1', {}, editing ? `Edit ${old.doc_no}` : copyId ? `New PO (copy of ${old.doc_no})` : 'New purchase order'), h('p', { class: 'sub' }, noHint),
    h('div', { class: 'card' }, h('h2', {}, '1 · Order details'), h('div', { class: 'grid' },
      h('label', { class: 'f' }, 'Our unit (bill & deliver to) *', unit), h('label', { class: 'f' }, 'PO date', date),
      h('label', { class: 'f', style: 'grid-column:span 2' }, 'Supplier *', h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, sup, canDo('po') ? supBtns : null), supInfo),
      h('label', { class: 'f' }, 'Contact at supplier', contact), h('label', { class: 'f' }, 'Price basis', basis), h('label', { class: 'f' }, 'Payment (days)', days), h('label', { class: 'f' }, 'Currency', cur)),
    importBox, h('p', { class: 'muted', style: 'font-size:12px;margin:10px 0 0' }, 'GST prints as "As Applicable". The supplier\'s address, GSTIN and state come from the supplier details.')),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h2', { style: 'margin:0' }, '2 · Items'), colChip, h('span', { class: 'spacer' }), pickInd, pasteBtn),
      h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, headRow), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', type: 'button', onclick: () => addRow() }, '+ Add line'), h('span', { class: 'spacer' }), totals),
      h('p', { class: 'muted', style: 'font-size:12px;margin:8px 0 0' }, 'The columns follow the RM category of the materials on this PO (choose them under PO setup → Item columns). A sample line has no rate and prints as "Free sample".')),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h2', { style: 'margin:0' }, '3 · Delivery schedule'), h('span', { class: 'spacer' }),
      h('label', { class: 'row', style: 'gap:6px;font-weight:700;font-size:13px' }, sched.on, 'Split deliveries by'), sched.by), sched.box),
    h('div', { class: 'card poterm' }, h('h2', {}, '4 · Terms'), h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(280px,1fr))' },
      h('label', { class: 'f' }, 'Terms (print on the PO)', tpl, termsText), h('label', { class: 'f' }, 'Special note for this PO', note))),
    err, h('div', { class: 'row' }, b1, b2, h('a', { class: 'btn ghost', href: editing ? '#/po-view/' + old.id : '#/po' }, 'Back')));
  showNo(); showSup(); showImport(); sched.draw();
}

// ================= One PO =================
async function viewPoPage(pid) {
  await poMeta();
  const p = await api('GET', '/api/po/' + pid);
  const err = ivErr(), money = p.total !== undefined;
  const act = (label, cls, fn) => { const b = h('button', { class: 'btn ' + cls }, label); b.onclick = () => ivDo(b, err, fn); return b; };
  const post = async (a, body) => { await api('POST', `/api/inv/pos/${p.id}/${a}`, body || {}); toast('Saved'); route(); };
  const sc = p.schedule;
  const pct = p.qty_total ? Math.min(100, Math.round(p.received_total / p.qty_total * 100)) : 0;
  const lateRows = sc ? sc.rows.filter(d => d.late) : [];
  const nextDue = sc ? sc.rows.find(d => d.got_total < d.plan_total * 0.98) : null;
  const stat = (label, val, small, cls = '') => h('div', { class: 'kpi ' + cls }, h('span', {}, label), h('b', {}, val), h('small', {}, small || ''));
  const unitOf = (l) => l.unit || 'kg';

  // Supplier PI
  let piCard = null;
  if (canDo('pi_accept') && ['issued', 'confirmed', 'part_received'].includes(p.state)) {
    const no = h('input', { value: p.pi_no || '' }), dt = h('input', { type: 'date', value: p.pi_date || '' });
    const amt = h('input', { type: 'number', step: 'any', value: p.pi_amount ?? '' }), rk = h('input', { value: p.pi_remarks || '', placeholder: 'Differences in rate, qty, terms …' });
    const pe = ivErr();
    const go = (decision) => { const b = h('button', { class: 'btn ' + (decision === 'accept' ? '' : 'danger') }, decision === 'accept' ? 'Accept PI' : 'PI not OK'); b.onclick = () => ivDo(b, pe, () => post('pi', { pi_no: no.value, pi_date: dt.value, pi_amount: amt.value, pi_remarks: rk.value, decision })); return b; };
    piCard = h('div', { class: 'card' }, h('h2', {}, "Supplier's PI (proforma invoice)"),
      p.pi_status ? h('p', {}, p.pi_status === 'accepted' ? '✔ Accepted' : '✖ Not accepted', ` by ${p.pi_by_name || ''}`, p.pi_remarks ? ` · ${p.pi_remarks}` : '') : h('p', { class: 'muted' }, 'Check the PI against this PO (rate, quantity, delivery) and accept it.'),
      h('div', { class: 'grid' }, h('label', { class: 'f' }, 'PI number *', no), h('label', { class: 'f' }, 'PI date', dt), h('label', { class: 'f' }, 'PI basic amount', amt), h('label', { class: 'f' }, 'Remarks', rk)),
      money ? h('p', { class: 'muted', style: 'font-size:12px' }, `PO basic amount: ${poCur(p.currency)}${ivNum(p.total)}${p.pi_amount != null && Math.abs(p.pi_amount - p.total) > 1 ? ` · PI differs by ${poCur(p.currency)}${ivNum(p.pi_amount - p.total)}` : ''}`) : null,
      pe, h('div', { class: 'row', style: 'margin-top:10px' }, go('accept'), go('reject')));
  } else if (p.pi_no) piCard = h('div', { class: 'card' }, h('h2', {}, "Supplier's PI"), ivKv([['PI no.', p.pi_no], ['Date', dmy(p.pi_date)], ['Amount', p.pi_amount != null && money ? poCur(p.currency) + ivNum(p.pi_amount) : ''], ['Status', p.pi_status === 'accepted' ? 'Accepted' : 'Not accepted'], ['By', p.pi_by_name], ['Remarks', p.pi_remarks]]));

  const btns = [
    p.state === 'draft' && canDo('po') ? act('Send to supplier', '', () => post('issue')) : null,
    canDo('grn') && ['issued', 'confirmed', 'part_received'].includes(p.state) ? h('a', { class: 'btn', href: '#/grn-new/' + p.id }, '+ GRN against this PO') : null,
    h('button', { class: 'btn ghost', onclick: () => printDoc('/print-po.html?id=' + p.id) }, 'Print PO'),
    canDo('po') && !['cancelled', 'closed'].includes(p.state) && (!p.legacy || isAdmin()) ? h('a', { class: 'btn ghost', href: '#/po-new/' + p.id }, p.state === 'draft' ? 'Edit' : 'Revise PO') : null,
    canDo('po') ? h('a', { class: 'btn ghost', href: '#/po-new/copy-' + p.id }, 'Copy as new PO') : null,
    canDo('po') && ['issued', 'confirmed', 'part_received', 'received'].includes(p.state) ? act('Close balance', 'ghost', async () => { const n = await ivAsk('Close purchase order', 'Why is the rest not coming?'); if (n) await post('close', { reason: n }); }) : null,
    canDo('po') && p.state === 'closed' ? act('Reopen', 'ghost', () => post('reopen')) : null,
    canDo('po_cancel') && ['draft', 'issued', 'confirmed'].includes(p.state) ? act('Cancel PO', 'danger', async () => { const n = await ivAsk('Cancel purchase order', 'Reason'); if (n) await post('cancel', { reason: n }); }) : null,
  ];
  const detCols = sc ? sc.rows : [];
  const catOfLine = (l) => PO.meta.categories.find(c => c.id === l.category_id) || { po_cols: [], po_fields: [], name: '' };
  const itemCols = poUnionCols(p.lines.map(l => ({ cat: catOfLine(l), desc: !!l.item_text, code: !!l.item_code })));
  const colVal = (l, f) => { const c = catOfLine(l); const own = c.po_cols.includes(f.key) || (f.key === '_desc' && l.item_text) || (f.key === '_code' && l.item_code);
    if (!own) return '—'; const v = f.key === '_desc' ? l.item_text : f.key === '_code' ? l.item_code : l.attrs ? l.attrs[f.key] : '';
    return v === undefined || v === null || v === '' ? '' : f.type === 'number' ? ivNum(v, 3) : poShort(v); };
  const lineRows = p.lines.map(l => {
    const cat = catOfLine(l);
    return h('tr', {}, h('td', { class: 'muted' }, l.line_no),
      h('td', {}, h('b', {}, cat.po_fields.some(f => f.key === 'gsm') ? cat.name : l.material_name), h('div', { class: 'muted', style: 'font-size:12px' }, [cat.po_fields.some(f => f.key === 'gsm') ? l.material_name : cat.name, l.indent_no ? 'Indent ' + l.indent_no : ''].filter(Boolean).join(' · '))),
      itemCols.map(f => h('td', { class: f.type === 'number' ? 'num' : '', style: colVal(l, f) === '—' ? 'color:#c3cad4;text-align:center' : '' }, colVal(l, f))),
      h('td', { class: 'num' }, l.is_sample ? (l.sample_note || 'Sample') : ivQ(l.qty, unitOf(l)), l.is_sample ? null : ivApproxEl(l.material_id, l.qty)),
      money ? h('td', { class: 'num' }, l.is_sample ? 'Free' : `${ivNum(l.rate_shown)}${l.rate_unit === 'Ton' ? ' /ton' : ''}`) : null,
      money ? h('td', { class: 'num' }, l.is_sample ? '' : ivNum(l.amount)) : null,
      detCols.map(d => h('td', { class: 'num' + (d.late && (d.qty[l.line_no] || 0) > (d.got[l.line_no] || 0) ? ' ivwarn' : '') }, d.qty[l.line_no] ? `${ivNum(d.qty[l.line_no], 0)} / ${ivNum(d.got[l.line_no], 0)}` : '')),
      h('td', { class: 'num' }, ivQ(l.received, unitOf(l))), h('td', { class: 'num' + (l.pending > 0 ? ' ivwarn' : '') }, l.is_sample ? '' : ivQ(l.pending, unitOf(l))));
  });
  const heads = ['#', 'Material', ...itemCols.map(poColHead), 'Order', money ? 'Rate' : null, money ? 'Amount' : null, ...detCols.map(d => `${d.label}${d.due ? ' · ' + dmy(d.due).slice(0, 5) : ''} plan / got`), 'Received', 'Pending'].filter(Boolean);
  render(ivBack('#/po', 'Purchase orders'),
    ivHead(`${p.doc_no} · ${p.supplier_name}`, `${dmy(p.doc_date)} · ${p.unit_name || 'No unit'}${p.price_basis ? ' · ' + p.price_basis : ''}${p.payment_days != null ? ' · ' + poDays(p.payment_days) : ''}${p.currency !== 'INR' ? ' · ' + p.currency : ''}`,
      ivPill(p.state), p.revision ? h('span', { class: 'pill rev' }, 'Revision ' + p.revision) : null, p.legacy ? h('span', { class: 'pill legacy' }, 'Old PO from Excel') : null),
    h('div', { class: 'postat' },
      stat('Ordered', `${ivNum(p.qty_total, 0)} kg`, money ? `${poCur(p.currency)}${ivNum(p.total)} basic` : `${p.lines.length} lines`),
      stat('Received (QC not rejected)', `${ivNum(p.received_total, 0)} kg`, `${pct}% · ${p.grns.filter(g => !g.cancelled_at).length} GRN${p.grns.length === 1 ? '' : 's'}`),
      stat('Pending', `${ivNum(Math.max(0, p.qty_total - p.received_total), 0)} kg`, lateRows.length ? `${lateRows.map(d => d.label).join(', ')} late` : nextDue && nextDue.due ? `${nextDue.label} due ${dmy(nextDue.due)}` : '', lateRows.length ? 'bad' : ''),
      stat('Supplier PI', p.pi_no || '—', p.pi_status ? `${p.pi_status === 'accepted' ? 'Accepted' : 'Not accepted'}${p.pi_amount != null && money ? ' · ' + poCur(p.currency) + ivNum(p.pi_amount) : ''}` : 'Not received yet')),
    h('div', { class: 'card', style: 'padding:0;overflow:hidden' }, ivTable(heads, lineRows)),
    h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(320px,1fr));align-items:start' },
      h('div', { class: 'card' }, h('h2', {}, 'Supplier and terms'), ivKv([['Supplier', p.supplier_name], ['GSTIN / VAT', p.supplier_gstin || p.supplier_vat], ['State', p.supplier_state ? `${p.supplier_state} (${p.supplier_state_code})` : p.supplier_country],
        ['Contact', p.supplier_contact], ['Deliver to', p.unit_name], ['Incoterm / port', [p.incoterm, p.port].filter(Boolean).join(' · ')], ['Made by', p.created_by_name], ['Cancelled', p.cancel_reason || ''], ['Closed', p.close_reason || '']]),
        p.terms_text ? h('p', { style: 'white-space:pre-line;font-size:13px;margin:12px 0 0' }, p.terms_text) : null, p.special_note ? h('p', { style: 'white-space:pre-line;font-size:13px' }, h('b', {}, 'Note: '), p.special_note) : null),
      h('div', { class: 'card' }, h('h2', {}, 'GRNs against this PO'), ivTable(['GRN', 'Date', 'Invoice', 'Vehicle', 'Kg', 'Status'], p.grns.map(g => h('tr', {},
        h('td', {}, h('a', { href: '#/grn-view/' + g.id }, g.doc_no)), h('td', {}, dmy(g.doc_date)), h('td', {}, g.invoice_no), h('td', {}, g.vehicle_no), h('td', { class: 'num' }, ivNum(g.qty, 0)),
        h('td', {}, ivPill(g.cancelled_at ? 'cancelled' : g.status)))), 'Nothing received yet.'))),
    piCard,
    p.revisions.length ? h('div', { class: 'card' }, h('h2', {}, 'Earlier versions'), ivTable(['Version', 'Changed on', 'By', 'Why', ''], p.revisions.map(r => h('tr', {},
      h('td', {}, r.revision ? 'Revision ' + r.revision : 'First version'), h('td', {}, dmy(String(r.created_at).slice(0, 10))), h('td', {}, r.by_name), h('td', {}, r.reason),
      h('td', { class: 'num' }, h('button', { class: 'btn small ghost', onclick: () => printDoc(`/print-po.html?id=${p.id}&rev=${r.revision}`) }, 'Print that version')))))) : null,
    p.history.length ? h('div', { class: 'card' }, h('h2', {}, 'History'), ivTable(['When', 'Who', 'What'], p.history.map(x => h('tr', {}, h('td', { style: 'white-space:nowrap' }, String(x.at).slice(0, 16).replace('T', ' ')),
      h('td', {}, x.username), h('td', {}, `${x.action.replace(/^po_/, '').replace(/_/g, ' ')} · ${String(x.details).replace(p.doc_no + ' · ', '')}`))))) : null,
    err, h('div', { class: 'row' }, btns));
}

// ================= PO setup =================
async function viewPoSetup(tab) {
  const M = await poMeta(true);
  tab = ['units', 'terms', 'columns', 'suppliers'].includes(tab) ? tab : 'units';
  const err = ivErr();
  let body;
  if (tab === 'units') {
    body = [h('p', { class: 'muted' }, `PO numbers run per unit and financial year (now ${M.fy}): code/year/number, e.g. RNL/${M.fy}/132. The number starts again at 001 on 1 April.`),
      ...M.units.map(u => {
        const f = { name: h('input', { value: u.name }), gstin: h('input', { value: u.gstin }), pan: h('input', { value: u.pan }), state_name: h('input', { value: u.state_name }),
          state_code: h('input', { value: u.state_code, style: 'max-width:70px' }), next_no: h('input', { type: 'number', min: 1, value: u.next_no, style: 'max-width:110px' }), address: h('textarea', { style: 'min-height:60px' }) };
        f.address.value = u.address;
        const e = ivErr(), save = h('button', { class: 'btn small' }, 'Save');
        save.onclick = () => ivDo(save, e, async () => { await api('PUT', '/api/po/units/' + u.id, Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]))); toast('Saved'); route(); });
        return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, `${u.code} · ${u.name}`), h('span', { class: 'spacer' }), u.active ? null : h('span', { class: 'pill off' }, 'Hidden')),
          h('div', { class: 'grid', style: 'margin-top:10px' }, h('label', { class: 'f' }, 'Name', f.name), h('label', { class: 'f' }, 'GSTIN', f.gstin), h('label', { class: 'f' }, 'PAN', f.pan),
            h('label', { class: 'f' }, 'State', f.state_name), h('label', { class: 'f' }, 'State code', f.state_code), h('label', { class: 'f' }, `Next PO no. (${M.fy})`, f.next_no)),
          h('label', { class: 'f', style: 'margin-top:10px' }, 'Address (bill & deliver to, as it prints)', f.address), e,
          canDo('inv_masters') ? h('div', { class: 'row', style: 'margin-top:8px' }, save, h('button', { class: 'btn small ghost', onclick: async () => { await api('PUT', '/api/po/units/' + u.id, { active: !u.active }); route(); } }, u.active ? 'Hide' : 'Show')) : null);
      }),
      canDo('inv_masters') ? h('div', { class: 'card' }, h('h2', {}, 'Add a unit'), (() => {
        const c = h('input', { placeholder: 'e.g. GDN' }), n = h('input', {}), g = h('input', {}), a = h('textarea', { style: 'min-height:50px' }), b = h('button', { class: 'btn small' }, 'Add unit'), e = ivErr();
        b.onclick = () => ivDo(b, e, async () => { await api('POST', '/api/po/units', { code: c.value, name: n.value, gstin: g.value, address: a.value }); toast('Unit added'); route(); });
        return [h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Code (2–6 letters)', c), h('label', { class: 'f' }, 'Name', n), h('label', { class: 'f' }, 'GSTIN', g)), h('label', { class: 'f', style: 'margin-top:8px' }, 'Address', a), e, h('div', { class: 'row', style: 'margin-top:8px' }, b)];
      })()) : null];
  } else if (tab === 'terms') {
    const card = (t) => {
      const n = h('input', { value: t.name || '' }), pb = ivSelect(M.price_basis.map(x => [x, x]), t.price_basis || '', '—'), d = h('input', { type: 'number', min: 0, value: t.payment_days ?? '' });
      const bd = h('textarea', { style: 'min-height:110px' }); bd.value = t.body || '';
      const e = ivErr(), save = h('button', { class: 'btn small' }, t.id ? 'Save' : 'Add terms');
      save.onclick = () => ivDo(save, e, async () => { const b = { name: n.value, price_basis: pb.value, payment_days: d.value, body: bd.value }; if (t.id) await api('PUT', '/api/po/terms/' + t.id, b); else await api('POST', '/api/po/terms', b); toast('Saved'); route(); });
      return h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Name', n), h('label', { class: 'f' }, 'Price basis', pb), h('label', { class: 'f' }, 'Payment days', d)),
        h('label', { class: 'f', style: 'margin-top:8px' }, 'Terms text ({days} is replaced by the payment days)', bd), e,
        h('div', { class: 'row', style: 'margin-top:8px' }, save, t.id ? h('button', { class: 'btn small ghost', onclick: async () => { await api('PUT', '/api/po/terms/' + t.id, { active: !t.active }); route(); } }, t.active ? 'Hide' : 'Show') : null, t.id && !t.active ? h('span', { class: 'pill off' }, 'Hidden') : null));
    };
    body = [h('p', { class: 'muted' }, 'Ready-made terms fill the price basis, payment days and terms text on a new PO. They can still be changed on each PO.'), ...M.terms.map(card), h('h2', { class: 'sect' }, 'New terms'), card({})];
  } else if (tab === 'columns') {
    const ticks = new Map();
    body = [h('p', { class: 'muted' }, 'Which item details are asked and printed on a PO line, per RM category (up to 6). The fields themselves are set in Suppliers & setup → RM categories.'),
      h('div', { class: 'card' }, ivTable(['RM category', 'Item details on the PO'], M.categories.filter(c => c.po_fields.length).map(c => {
        const set = new Set(c.po_cols); ticks.set(c.id, set);
        return h('tr', {}, h('td', {}, h('b', {}, c.name)), h('td', {}, h('div', { class: 'row', style: 'gap:14px' }, c.po_fields.map(f => h('label', { class: 'row', style: 'gap:4px;font-size:13px' },
          h('input', { type: 'checkbox', checked: set.has(f.key), disabled: !canDo('inv_masters'), onchange: (e) => { e.target.checked ? set.add(f.key) : set.delete(f.key); } }), f.label)))));
      })), err, canDo('inv_masters') ? h('div', { class: 'row', style: 'margin-top:10px' }, (() => { const b = h('button', { class: 'btn' }, 'Save item columns');
        b.onclick = () => ivDo(b, err, async () => { const cats = M.categories.filter(c => c.po_fields.length);
          const out = Object.fromEntries([...ticks].map(([id, s]) => [id, cats.find(c => c.id === id).po_fields.map(f => f.key).filter(k => s.has(k))])); await api('PUT', '/api/po/columns', out); toast('Saved'); route(); }); return b; })()) : null)];
  } else {
    body = [h('div', { class: 'row', style: 'margin-bottom:10px' }, h('p', { class: 'muted', style: 'margin:0' }, 'Address, GSTIN, state and usual terms print on the PO. State comes from the GSTIN.'), h('span', { class: 'spacer' }),
      canDo('po') ? h('button', { class: 'btn', onclick: () => poSupplierDialog(null, () => route()) }, '+ New supplier') : null),
      h('div', { class: 'card', style: 'padding:0;overflow:hidden' }, ivTable(['Supplier', 'GSTIN / VAT', 'State', 'Contact', 'Usual terms', ''], M.suppliers.map(s => h('tr', {},
        h('td', {}, h('b', {}, s.name), s.active ? null : h('span', { class: 'pill off', style: 'margin-left:6px' }, 'Hidden'), h('div', { class: 'muted', style: 'font-size:12px;white-space:pre-line' }, s.address)),
        h('td', {}, s.gstin || s.vat_no || h('span', { class: 'ivwarn' }, 'missing')), h('td', {}, s.state_name ? `${s.state_name}${s.state_code ? ' (' + s.state_code + ')' : ''}` : s.country),
        h('td', {}, [s.contact, s.phone].filter(Boolean).join(' · ')), h('td', {}, [s.price_basis, poDays(s.payment_days)].filter(Boolean).join(' · ')),
        h('td', { class: 'num' }, canDo('po') ? h('button', { class: 'btn small ghost', onclick: () => poSupplierDialog(s, () => route()) }, 'Edit') : null))), 'No suppliers yet.'))];
  }
  render(ivBack('#/po', 'Purchase orders'), ivHead('PO setup', 'Our units and PO numbers, ready-made terms, item columns and supplier details.'),
    ivTabs([['units', 'Units & PO numbers', '#/po-setup/units'], ['terms', 'Terms', '#/po-setup/terms'], ['columns', 'Item columns', '#/po-setup/columns'], ['suppliers', 'Suppliers', '#/po-setup/suppliers']], tab),
    body.flat().filter(Boolean));
}

// ================= Import old POs =================
async function viewPoImport() {
  const M = await poMeta(true);
  const file = h('input', { type: 'file', accept: '.xlsx,.xls' }), err = ivErr(), box = h('div', {});
  let pos = [];
  const num = (v) => (v === '' || v === null || v === undefined ? '' : Number(String(v).replace(/,/g, '')));
  const d10 = (v) => { if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); const s = String(v || '').trim();
    const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.slice(0, 10); };
  const preview = async () => {
    const r = await api('POST', '/api/po/import', { apply: false, pos, map: PO.importMap || {} });
    PO.importMap = PO.importMap || {};
    const mapRows = r.mapping.map(m => {
      const sel = ivMatSelect(m.material_id || '', () => { PO.importMap[m.key] = sel.value || 'new'; });
      sel.prepend(h('option', { value: 'new' }, `+ make new material "${m.create || m.material}"`));
      sel.value = PO.importMap[m.key] || (m.material_id ? String(m.material_id) : 'new');
      if (!PO.importMap[m.key]) PO.importMap[m.key] = sel.value;
      return h('tr', {}, h('td', {}, m.category), h('td', {}, m.material), h('td', { class: 'num' }, m.count), h('td', {}, sel));
    });
    const recheck = h('button', { class: 'btn small ghost' }, 'Check again with these materials');
    recheck.onclick = () => ivDo(recheck, err, preview);
    const ticks = pos.map(p => ({ p, cb: h('input', { type: 'checkbox', checked: !!p.still_open, onchange: (e) => { p.still_open = e.target.checked; } }) }));
    const go = h('button', { class: 'btn' }, `Import ${r.pos} POs`);
    go.onclick = () => ivDo(go, err, async () => {
      if (!confirm(`Bring ${r.pos} old POs into the ERP? POs not ticked as "still pending" are saved as closed.`)) return;
      const x = await api('POST', '/api/po/import', { apply: true, pos, map: PO.importMap });
      PO.importMap = null; PO.rates.clear();
      toast(`${x.pos} POs imported`); location.hash = '#/po/all';
    });
    ivSet(box, h('div', { class: 'card' }, h('h2', {}, 'Check before importing'),
      ivKv([['POs', r.pos], ['Lines', r.lines], ['New suppliers', r.new_suppliers.length], ['New materials', r.new_materials.length], ['Already in the ERP (skipped)', r.skipped.length]]),
      r.new_materials.length ? h('p', { class: 'muted', style: 'font-size:13px' }, 'New materials to be made: ' + r.new_materials.join(', ') + '. You can set their RM category in Materials later.') : null,
      r.new_suppliers.length ? h('p', { class: 'muted', style: 'font-size:13px' }, 'New suppliers: ' + r.new_suppliers.join(', ')) : null,
      r.problems.length ? h('p', { class: 'err' }, 'Not imported: ' + r.problems.join(' · ')) : null,
      r.skipped.length ? h('p', { class: 'muted', style: 'font-size:13px' }, 'Skipped: ' + r.skipped.join(', ')) : null),
      h('div', { class: 'card' }, h('h2', {}, 'Materials in the sheet → ERP material'), h('p', { class: 'muted' }, 'Each material written in the old POs goes to one material of the ERP (used for last rates and GRNs). Change any that are wrong.'),
        ivTable(['RM category', 'Written in the sheet', 'Lines', 'ERP material'], mapRows), h('div', { class: 'row', style: 'margin-top:10px' }, recheck)),
      h('div', { class: 'card' }, h('h2', {}, 'Which old POs are still pending delivery?'), h('p', { class: 'muted' }, 'Tick the POs where material is still to come. They stay open, so GRNs can be made against them. The rest are saved as closed (history and last rates only).'),
        h('div', { class: 'row', style: 'gap:8px;margin-bottom:8px' }, h('button', { class: 'btn small ghost', onclick: () => ticks.forEach(t => { t.cb.checked = true; t.p.still_open = true; }) }, 'Tick all'),
          h('button', { class: 'btn small ghost', onclick: () => ticks.forEach(t => { t.cb.checked = false; t.p.still_open = false; }) }, 'Untick all')),
        ivTable(['Still pending', 'PO No.', 'Date', 'Supplier', 'Lines', 'Basic amount'], ticks.map(({ p, cb }) => h('tr', {}, h('td', {}, cb), h('td', {}, p.po_no, p.revision ? h('span', { class: 'pill rev', style: 'margin-left:6px' }, 'Rev ' + p.revision) : null),
          h('td', {}, dmy(p.doc_date)), h('td', {}, p.supplier), h('td', { class: 'num' }, p.lines.length), h('td', { class: 'num' }, poCur(p.currency) + ivNum(p.lines.reduce((a, l) => a + (Number(l.amount) || 0), 0))))))),
      err, h('div', { class: 'row' }, go));
  };
  file.addEventListener('change', () => ivDo(file, err, async () => {
    const f = file.files[0]; if (!f) return;
    await ivXlsx();
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
    const sh = (n) => { const s = wb.Sheets[n]; if (!s) throw new Error(`The file has no "${n}" sheet. Use the file "Old POs for ERP import.xlsx".`); return XLSX.utils.sheet_to_json(s, { defval: '' }); };
    const H = sh('POs'), L = sh('PO lines');
    const key = (o, ...names) => { for (const n of names) { const k = Object.keys(o).find(x => x.trim().toLowerCase() === n.toLowerCase()); if (k) return o[k]; } return ''; };
    pos = H.filter(r => key(r, 'PO No.')).map(r => ({
      po_no: String(key(r, 'PO No.')).trim(), revision: Number(key(r, 'Revision')) || 0, doc_date: d10(key(r, 'PO date')), unit_code: key(r, 'Unit'), supplier: String(key(r, 'Supplier')).trim(),
      gstin: key(r, 'Supplier GSTIN / VAT'), state_name: key(r, 'Supplier state'), state_code: String(key(r, 'State code')), address: key(r, 'Supplier address'), contact: key(r, 'Contact'),
      currency: key(r, 'Currency') || 'INR', price_basis: key(r, 'Price basis'), payment_days: num(key(r, 'Payment (days)')), notes: key(r, 'Other notes'), sheet: key(r, 'Sheet tab'), still_open: false, lines: [] }));
    for (const l of L) {
      const no = String(key(l, 'PO No.')).trim();
      // A revised PO has the same number as the first one: its lines go to the PO with the highest revision that has no lines yet in this order of rows.
      const cands = pos.filter(p => p.po_no === no);
      if (!cands.length) continue;
      const lineNo = Number(key(l, 'Line')) || 1;
      const target = cands.find(p => !p.lines.some(x => x.line === lineNo)) || cands[cands.length - 1];
      const unit = String(key(l, 'Unit'));
      target.lines.push({ line: lineNo, category: key(l, 'RM category'), material: key(l, 'Material'), gsm: num(key(l, 'GSM')), width: num(key(l, 'Width (mm)')), treatment: key(l, 'HI / HO'),
        structure: key(l, 'Structure'), size: key(l, 'Size'), colour: key(l, 'Colour / print'), code: key(l, 'Material code'), old_code: key(l, 'Old code'), qty: num(key(l, 'Qty')), unit,
        rate: num(key(l, 'Rate')), amount: num(key(l, 'Amount')), sample: /yes/i.test(String(key(l, 'Sample (free)'))), other: key(l, 'Other details') });
    }
    pos = pos.filter(p => p.lines.length);
    if (!pos.length) throw new Error('No POs with lines found in the file');
    await preview();
  }));
  render(ivBack('#/po', 'Purchase orders'), ivHead('Import old POs', 'Bring the POs from the Excel PO sheet into the ERP, for history, last rates and the POs still pending.'),
    h('div', { class: 'card' }, h('h2', {}, '1 · Choose the file'), h('p', { class: 'muted' }, 'Use "Old POs for ERP import.xlsx" (sheets "POs" and "PO lines"). Units: ' + M.units.map(u => `${u.code} = ${u.name}`).join(', ') + '. Nothing is saved until you press Import.'), file, err),
    box);
}

// Take over the PO screens of Purchase & Inventory.
Object.assign(routes, { po: viewPoList, 'po-new': viewPoForm, 'po-view': viewPoPage, 'po-setup': viewPoSetup, 'po-import': viewPoImport });
Object.assign(ROUTE_PERMS, { 'po-setup': ['po', 'inv_masters'], 'po-import': ['po'] });
Object.assign(NAV_PARENT, { 'po-setup': 'po', 'po-import': 'po' });
if (MODULES.inv && Array.isArray(MODULES.inv.routes)) for (const r of ['po-setup', 'po-import']) if (!MODULES.inv.routes.includes(r)) MODULES.inv.routes.push(r);
// If a PO screen was opened before this file loaded, show it again with the new screens.
if (window.__poModuleLoaded) { /* already set up */ } else {
  window.__poModuleLoaded = true;
  const k = (location.hash.split('/')[1] || '');
  if (state.me && ['po', 'po-new', 'po-view', 'po-setup', 'po-import'].includes(k)) route();
}
