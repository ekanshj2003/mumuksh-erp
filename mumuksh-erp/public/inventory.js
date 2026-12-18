'use strict';
// ================= Purchase & Inventory module =================
// Indent → Purchase order → supplier PI → GRN (inward, roll by roll) → QC → RM stock → issue / return slips.

const IV = { meta: null, stock: null };
async function ivMeta(force) { if (!IV.meta || force) IV.meta = await api('GET', '/api/inv/meta'); return IV.meta; }
const ivSet = (el, ...k) => { el.replaceChildren(...k.flat().filter(x => x !== null && x !== undefined && x !== false)); return el; };
const ivNum = (n, d = 2) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: d }));
const ivQ = (n, u) => (n === null || n === undefined || n === '' ? '' : ivNum(n, u === 'kg' ? 3 : 2) + (u ? ' ' + u : ''));
const ivMat = (id) => (IV.meta.materials.find(m => m.id === id) || {});
const ivCat = (id) => (IV.meta.categories.find(c => c.id === id) || { fields: [], pkg_name: 'Lot', show_mfg: 0, show_exp: 0, name: 'Other' });
const ivCatOfMat = (mid) => ivCat(ivMat(mid).category_id);
// What a material is counted in (Roll, Bag, Box …): its own setting, else its category's.
const ivUnit = (mid) => ivMat(mid).stock_unit || ivCatOfMat(mid).pkg_name || 'Lot';
// True when that unit is a package (roll, bag …) and not just the weight unit itself.
const ivIsPack = (mid) => { const u = ivUnit(mid).toLowerCase(); return u !== 'kg' && u !== 'lot' && u !== String(ivMat(mid).unit || '').toLowerCase(); };
const ivPlural = (unit, n) => { const u = String(unit || 'item').toLowerCase(); if (n === 1 || ['pcs', 'kg'].includes(u)) return u; return /(x|s|ch|sh)$/.test(u) ? u + 'es' : u + 's'; };
const ivCount = (n, unit) => `${ivNum(n, 2)} ${ivPlural(unit, Number(n))}`;
// "≈ 8.5 rolls" for a weight, using the usual weight of one roll / bag set on the material.
const ivApprox = (mid, q) => { const m = ivMat(mid); return ivIsPack(mid) && m.pkg_wt && Number(q) > 0 ? `≈ ${ivCount(Math.round(q / m.pkg_wt * 10) / 10, ivUnit(mid))}` : ''; };
const ivApproxEl = (mid, q) => { const t = ivApprox(mid, q); return t ? h('div', { class: 'muted', style: 'font-size:11px;font-weight:400' }, t) : null; };
const ivLocName = (id) => (IV.meta.locations.find(l => l.id === id) || {}).name || '';
const IV_STATE = {
  pending: ['Waiting for approval', 'st-issued'], approved: ['Approved', 'st-planned'], part_ordered: ['Part ordered', 'st-issued'], ordered: ['Ordered', 'st-completed'],
  rejected: ['Rejected', 'st-cancelled'], cancelled: ['Cancelled', 'st-cancelled'], closed: ['Closed', 'off'],
  draft: ['Draft', 'off'], issued: ['Sent to supplier', 'st-planned'], confirmed: ['PI accepted', 'ty-issue'], part_received: ['Part received', 'st-issued'], received: ['Received', 'st-completed'],
  qc_pending: ['QC pending', 'st-issued'], qc_partial: ['QC part done', 'st-issued'], qc_done: ['QC done', 'st-completed'],
  accepted: ['Accepted', 'st-completed'], hold: ['On hold', 'st-issued'], done: ['Done', 'st-completed'], awaiting: ['Waiting for approval', 'st-issued'],
  open: ['Open', 'st-planned'], grn: ['GRN made', 'st-completed'], passed: ['Matched', 'st-completed'], waiting: ['Waiting for approval', 'st-issued'],
};
const ivPill = (st) => h('span', { class: 'pill ' + ((IV_STATE[st] || [])[1] || '') }, (IV_STATE[st] || [st])[0]);
const ivBack = (href, label) => h('p', { class: 'ivback' }, h('a', { href }, '← ' + label));
const ivHead = (title, sub, ...btns) => h('div', { class: 'row', style: 'align-items:flex-start' }, h('div', {}, h('h1', {}, title), sub ? h('p', { class: 'sub' }, sub) : null),
  h('span', { class: 'spacer' }), h('div', { class: 'row', style: 'gap:8px' }, btns));
const ivTable = (heads, rows, empty) => h('div', { class: 'tablewrap' }, h('table', { class: 't' },
  h('thead', {}, h('tr', {}, heads.map(x => h('th', { class: /^(Qty|Rate|Amount|Balance|Available|Ordered|Received|Pending|Approved|In QC|Min|Total|Kg|Count|GST)/.test(x) ? 'num' : '' }, x)))),
  h('tbody', {}, rows.length ? rows : [h('tr', {}, h('td', { colspan: heads.length, class: 'empty' }, empty || 'Nothing yet.'))])));
const ivTabs = (list, cur) => h('div', { class: 'tabs' }, list.map(([k, l, href]) => h('a', { href, class: cur === k ? 'on' : '' }, l)));
const ivKv = (pairs) => h('div', { class: 'ivkv' }, pairs.filter(p => p && p[1] !== '' && p[1] !== null && p[1] !== undefined).map(([k, v]) => h('div', {}, h('span', {}, k), h('b', {}, v))));
const ivErr = () => h('div', { class: 'err' });
async function ivDo(btn, err, fn) {
  err.textContent = ''; btn.disabled = true;
  try { await fn(); } catch (e) { err.textContent = e.message; toast(e.message, true); } finally { btn.disabled = false; }
}
function ivAsk(title, label, { required = true, placeholder = '' } = {}) {
  return new Promise((ok) => {
    const ta = h('textarea', { placeholder, style: 'min-height:70px' }), err = ivErr();
    const dlg = h('dialog', { class: 'dtdialog' }, h('div', { class: 'card' }, h('h2', {}, title), h('label', { class: 'f' }, label, ta), err,
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => { if (required && ta.value.trim().length < 3) { err.textContent = 'Please write it'; return; } dlg.close(); ok(ta.value.trim()); } }, 'OK'),
        h('button', { class: 'btn ghost', onclick: () => { dlg.close(); ok(null); } }, 'Back'))));
    dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 50));
    document.body.append(dlg); dlg.showModal(); ta.focus();
  });
}
function ivDialog(title, body, wide = true) {
  const dlg = h('dialog', { class: 'dtdialog' + (wide ? ' wide' : '') }, h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, title), h('span', { class: 'spacer' }),
    h('button', { class: 'btn small ghost', onclick: () => dlg.close() }, '✕')), [body].flat(4)));
  dlg.addEventListener('close', () => setTimeout(() => dlg.remove(), 50));
  document.body.append(dlg); dlg.showModal();
  return dlg;
}
// Material dropdown, grouped by RM category.
function ivMatSelect(value, onchange) {
  const groups = IV.meta.categories.map(c => [c.name, IV.meta.materials.filter(m => m.category_id === c.id && (m.active || m.id === value))])
    .concat([['No category', IV.meta.materials.filter(m => !IV.meta.categories.some(c => c.id === m.category_id) && (m.active || m.id === value))]]);
  const s = h('select', { onchange }, h('option', { value: '' }, '— choose material —'),
    groups.filter(g => g[1].length).map(([n, ms]) => h('optgroup', { label: n }, ms.map(m => h('option', { value: m.id }, m.name)))));
  s.value = value || '';
  return s;
}
function ivSelect(list, value, first, onchange) {
  const s = h('select', { onchange }, first ? h('option', { value: '' }, first) : null, list.map(([v, l]) => h('option', { value: v }, l)));
  s.value = value ?? '';
  return s;
}
// One input for a category field. Returns { el, get }.
function ivField(f, v) {
  let el, get;
  if (f.type === 'select' || f.type === 'yesno') {
    // Choices from a master: producers, or our product names (materials of the category being entered).
    const opts = f.type === 'yesno' ? ['Yes', 'No'] : f.source === 'producer' ? (IV.meta.producers || []).map(p => p.name)
      : f.source === 'material' ? IV.meta.materials.filter(m => m.active && (!IV.fieldCat || m.category_id === IV.fieldCat)).map(m => m.name) : (f.options || []);
    el = h('select', {}, h('option', { value: '' }, '—'), opts.map(o => h('option', { value: o }, o)));
    if (v && !opts.includes(v)) el.append(h('option', { value: v }, v));
    el.value = v || ''; get = () => el.value;
  } else if (f.type === 'multi') {
    const opts = f.source === 'sku' ? IV.meta.skus.map(k => [k.code, `${k.code}${k.brand ? ' · ' + k.brand : ''}`]) : (f.options || []).map(o => [o, o]);
    const chosen = new Set(Array.isArray(v) ? v : v ? String(v).split(',').map(x => x.trim()) : []);
    for (const c of chosen) if (!opts.some(o => o[0] === c)) opts.push([c, c]);
    const sum = h('summary', {});
    const showSum = () => { sum.textContent = chosen.size ? [...chosen].join(', ') : '— choose —'; };
    const q = h('input', { type: 'search', placeholder: 'Search', oninput: () => { for (const r of list.children) r.hidden = !r.textContent.toLowerCase().includes(q.value.toLowerCase()); } });
    const list = h('div', { class: 'ivmlist' }, opts.map(([val, lab]) => h('label', {}, h('input', { type: 'checkbox', checked: chosen.has(val), onchange: (e) => { e.target.checked ? chosen.add(val) : chosen.delete(val); showSum(); } }), lab)));
    if (!opts.length) list.append(h('p', { class: 'muted' }, f.source === 'sku' ? 'No Brand / SKU yet (BOM master).' : 'No choices set.'));
    el = h('details', { class: 'ivmulti' }, sum, h('div', { class: 'ivmpop' }, opts.length > 8 ? q : null, list));
    showSum(); get = () => [...chosen];
  } else {
    el = h('input', { type: f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text', step: 'any', value: v ?? '' });
    get = () => el.value;
  }
  return { el, get };
}
const ivFieldText = (f, v) => (v === null || v === undefined || v === '' ? '' : Array.isArray(v) ? v.join(', ') : `${f.type === 'number' ? ivNum(v, 3) : f.type === 'date' ? dmy(v) : v}${f.unit ? ' ' + f.unit : ''}`);
const ivAttrsText = (fields, attrs, per) => fields.filter(f => (!per || f.per === per) && attrs && attrs[f.key] !== undefined && attrs[f.key] !== '').map(f => `${f.label}: ${ivFieldText(f, attrs[f.key])}`).join(' · ');
// Excel (SheetJS, loaded when needed)
function ivXlsx() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, no) => { const s = h('script', { src: 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js' }); s.onload = ok; s.onerror = () => no(new Error('Could not load the Excel tool – check the internet')); document.head.append(s); });
}
async function ivExcel(file, sheets) {
  await ivXlsx();
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name.slice(0, 31));
  XLSX.writeFile(wb, file);
}
const ivPrint = (type, id, extra = '') => printDoc(`/print-inv.html?type=${type}&id=${id}${extra}`);

// ---------- Dashboard notices ----------
function invNotices(box) {
  if (!['indent_approve', 'qc', 'pi_accept', 'stock_approve', 'stock_view'].some(canDo)) return;
  api('GET', '/api/inv/summary').then(s => {
    const n = [[s.indents_pending, 'indent', 'waiting for your approval', '#/ind/pending'], [s.qc_pending, 'GRN', 'waiting for QC', '#/qc'],
      [s.pi_pending, 'purchase order', 'without an accepted supplier PI', '#/po/open'], [s.adjust_pending, 'stock adjustment', 'waiting for approval', '#/smove'],
      [s.low_stock, 'material', 'below minimum stock', '#/stock/low']].filter(x => x[0]);
    for (const [c, what, txt, href] of n) box.append(h('a', { class: 'notice', href }, h('b', {}, `${c} ${what}${c > 1 ? 's' : ''} ${txt}`), h('span', {}, 'Open →')));
  }).catch(() => {});
}

// ================= Indents =================
async function viewInd(tab) {
  await ivMeta();
  tab = ['pending', 'open', 'ordered', 'all'].includes(tab) ? tab : 'all';
  const q = h('input', { type: 'search', placeholder: 'Search indent no., person, department', style: 'max-width:320px' });
  const box = h('div', {});
  const load = async () => {
    const rows = await api('GET', `/api/inv/indents?status=${tab === 'all' ? '' : tab}&q=${encodeURIComponent(q.value)}`);
    ivSet(box, ivTable(['Indent No.', 'Date', 'Needed by', 'Requested by', 'Department', 'Materials', 'Priority', 'Status', ''], rows.map(r => h('tr', {},
      h('td', {}, h('a', { href: '#/ind-view/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)), h('td', {}, dmy(r.needed_by)), h('td', {}, r.requested_by), h('td', {}, r.department),
      h('td', { class: 'muted', style: 'max-width:320px' }, r.mats), h('td', {}, r.priority === 'Urgent' ? h('span', { class: 'pill st-cancelled', style: 'text-decoration:none' }, 'Urgent') : 'Normal'),
      h('td', {}, ivPill(r.status)), h('td', { class: 'num' }, h('a', { class: 'btn small ghost', href: '#/ind-view/' + r.id }, 'Open')))), 'No indents here.'));
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(ivHead('Indents', 'A request for material. Once approved, Purchase makes the purchase order from it.', canDo('indent') ? h('a', { class: 'btn', href: '#/ind-new' }, '+ New indent') : null),
    ivTabs([['all', 'All', '#/ind'], ['pending', 'Waiting for approval', '#/ind/pending'], ['open', 'Approved, PO pending', '#/ind/open'], ['ordered', 'Ordered', '#/ind/ordered']], tab),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q), box));
  await load();
}

async function viewIndNew(id) {
  const M = await ivMeta(true);
  const old = id ? await api('GET', '/api/inv/indents/' + id) : null;
  const masters = await api('GET', '/api/masters').catch(() => ({ departments: [] }));
  const stock = canDo('stock_view') ? await api('GET', '/api/inv/stock').catch(() => []) : [];
  const by = h('input', { value: old ? old.requested_by : (state.me.name || state.me.username) });
  const dept = h('input', { list: 'ivdepts', value: old ? old.department : '' });
  const need = h('input', { type: 'date', value: old ? old.needed_by || '' : '' });
  const pri = ivSelect([['Normal', 'Normal'], ['Urgent', 'Urgent']], old ? old.priority : 'Normal');
  const rem = h('input', { value: old ? old.remarks : '' });
  const body = h('tbody', {}), err = ivErr();
  const rows = [];
  const addRow = (l = {}) => {
    const info = h('td', { class: 'muted', style: 'font-size:12px' });
    const showInfo = () => { const m = ivMat(Number(mat.value)), s = stock.find(x => x.material_id === m.id); ivSet(info, m.id ? `${m.unit}${ivApprox(m.id, qn.value) ? ' ' + ivApprox(m.id, qn.value) : ''}${s ? ' · in stock ' + ivQ(s.available, m.unit) + (ivIsPack(m.id) && s.units ? ` (${ivCount(s.units, ivUnit(m.id))})` : '') : ''}` : ''); };
    const mat = ivMatSelect(l.material_id, showInfo);
    const qn = h('input', { type: 'number', step: 'any', min: 0, value: l.qty ?? '', style: 'width:110px', oninput: () => showInfo() });
    const spec = h('input', { value: l.spec || '', placeholder: 'GSM, width, colour …' }), rk = h('input', { value: l.remarks || '' });
    const r = { mat, qn, spec, rk };
    const tr = h('tr', {}, h('td', {}, mat), h('td', {}, qn), info, h('td', {}, spec), h('td', {}, rk),
      h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); tr.remove(); } }, '✕')));
    rows.push(r); body.append(tr); showInfo();
  };
  (old ? old.lines : [{}]).forEach(addRow);
  const save = h('button', { class: 'btn' }, old ? 'Save changes' : 'Save indent');
  save.onclick = () => ivDo(save, err, async () => {
    const b = { requested_by: by.value, department: dept.value, needed_by: need.value, priority: pri.value, remarks: rem.value,
      lines: rows.map(r => ({ material_id: r.mat.value, qty: r.qn.value, spec: r.spec.value, remarks: r.rk.value })) };
    const r = old ? await api('PUT', '/api/inv/indents/' + old.id, b) : await api('POST', '/api/inv/indents', b);
    toast('Indent saved'); location.hash = '#/ind-view/' + (old ? old.id : r.id);
  });
  render(ivBack('#/ind', 'Indents'), h('h1', {}, old ? 'Edit indent ' + old.doc_no : 'New indent'), h('p', { class: 'sub' }, 'What material is needed, how much and by when.'),
    h('datalist', { id: 'ivdepts' }, (masters.departments || []).map(d => h('option', { value: d.name }))),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Requested by', by), h('label', { class: 'f' }, 'Department', dept),
      h('label', { class: 'f' }, 'Needed by', need), h('label', { class: 'f' }, 'Priority', pri), h('label', { class: 'f' }, 'Remarks', rem))),
    h('div', { class: 'card' }, h('h2', {}, 'Materials'), h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' },
      h('thead', {}, h('tr', {}, ['Material', 'Qty', '', 'Specification', 'Remarks', ''].map(x => h('th', {}, x)))), body)),
      h('button', { class: 'btn small ghost', style: 'margin-top:10px', onclick: () => addRow() }, '+ Add material')),
    err, h('div', { class: 'row' }, save, h('a', { class: 'btn ghost', href: old ? '#/ind-view/' + old.id : '#/ind' }, 'Back')));
}

async function viewIndView(id) {
  await ivMeta();
  const i = await api('GET', '/api/inv/indents/' + id);
  const err = ivErr();
  const approving = i.status === 'pending' && canDo('indent_approve');
  const apq = new Map();
  const act = (label, cls, fn) => { const b = h('button', { class: 'btn ' + cls }, label); b.onclick = () => ivDo(b, err, fn); return b; };
  const decide = async (action, note) => { await api('POST', `/api/inv/indents/${i.id}/decide`, { action, note, lines: [...apq].map(([lid, el]) => ({ id: lid, approved_qty: el.value })) }); toast('Saved'); route(); };
  const btns = [
    approving ? act('Approve', '', () => decide('approve', '')) : null,
    approving ? act('Reject', 'danger', async () => { const n = await ivAsk('Reject indent', 'Reason'); if (n) await decide('reject', n); }) : null,
    i.status === 'pending' && (i.created_by === state.me.id || canDo('indent_approve')) && canDo('indent') ? h('a', { class: 'btn ghost', href: '#/ind-new/' + i.id }, 'Edit') : null,
    i.status === 'pending' && (i.created_by === state.me.id || canDo('indent_approve')) ? act('Cancel indent', 'danger', async () => { const n = await ivAsk('Cancel indent', 'Reason', { required: false }); if (n !== null) await decide('cancel', n); }) : null,
    ['approved', 'part_ordered'].includes(i.status) && canDo('po') ? h('a', { class: 'btn', href: '#/po-new/ind-' + i.id }, 'Make purchase order') : null,
    i.status === 'approved' && (canDo('indent_approve') || canDo('po')) ? act('Close (not needed)', 'ghost', async () => { const n = await ivAsk('Close indent', 'Why is the rest not needed?'); if (n) await decide('close', n); }) : null,
    h('button', { class: 'btn ghost', onclick: () => ivPrint('ind', i.id) }, 'Print'),
  ];
  render(ivBack('#/ind', 'Indents'), ivHead(`Indent ${i.doc_no}`, null, ivPill(i.status)),
    h('div', { class: 'card' }, ivKv([['Date', dmy(i.doc_date)], ['Needed by', dmy(i.needed_by)], ['Requested by', i.requested_by], ['Department', i.department], ['Priority', i.priority],
      ['Made by', i.created_by_name], ['Remarks', i.remarks], ['Decided by', i.decided_by_name ? `${i.decided_by_name} · ${(i.decided_at || '').slice(0, 10).split('-').reverse().join('-')}` : ''],
      ['Note', i.decision_note], ['Purchase orders', i.pos.length ? i.pos.map(p => p.doc_no).join(', ') : '']])),
    h('div', { class: 'card' }, h('h2', {}, 'Materials'), ivTable(['Material', 'Qty asked', 'Approved', 'Ordered', 'Specification', 'Remarks'], i.lines.map(l => {
      let ap = ivQ(l.approved_qty, l.unit);
      if (approving) { const el = h('input', { type: 'number', step: 'any', min: 0, value: l.qty, style: 'width:110px' }); apq.set(l.id, el); ap = el; }
      return h('tr', {}, h('td', {}, l.material_name), h('td', { class: 'num' }, ivQ(l.qty, l.unit), ivApproxEl(l.material_id, l.qty)), h('td', { class: 'num' }, ap), h('td', { class: 'num' }, ivQ(l.ordered, l.unit)), h('td', {}, l.spec), h('td', {}, l.remarks));
    })), approving ? h('p', { class: 'muted', style: 'font-size:13px' }, 'You can lower the approved quantity before approving.') : null,
      i.pos.length ? h('p', {}, 'Purchase orders: ', i.pos.map(p => [h('a', { href: '#/po-view/' + p.id }, p.doc_no), ' '])) : null),
    err, h('div', { class: 'row' }, btns));
}

// ================= Purchase orders =================
async function viewPo(tab) {
  await ivMeta();
  tab = ['open', 'draft', 'received', 'all'].includes(tab) ? tab : 'open';
  const q = h('input', { type: 'search', placeholder: 'Search PO no., supplier, PI no.', style: 'max-width:320px' });
  const box = h('div', {});
  const showMoney = canDo('po_view') || canDo('po');
  const load = async () => {
    const rows = await api('GET', `/api/inv/pos?state=${tab === 'all' ? '' : tab}&q=${encodeURIComponent(q.value)}`);
    ivSet(box, ivTable(['PO No.', 'Date', 'Supplier', 'Materials', 'Delivery by', 'Supplier PI', showMoney ? 'Amount (with GST)' : null, 'Status', ''].filter(Boolean), rows.map(r => h('tr', {},
      h('td', {}, h('a', { href: '#/po-view/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)), h('td', {}, r.supplier_name), h('td', { class: 'muted', style: 'max-width:300px' }, r.materials),
      h('td', {}, dmy(r.delivery_date)), h('td', {}, r.pi_no ? `${r.pi_no}${r.pi_status === 'rejected' ? ' (not accepted)' : ''}` : h('span', { class: 'muted' }, '—')),
      showMoney ? h('td', { class: 'num' }, '₹ ' + ivNum(r.grand)) : null, h('td', {}, ivPill(r.state)),
      h('td', { class: 'num', style: 'white-space:nowrap' }, canDo('grn') && ['issued', 'confirmed', 'part_received'].includes(r.state) ? h('a', { class: 'btn small', href: '#/grn-new/' + r.id }, 'Receive') : null, ' ',
        h('a', { class: 'btn small ghost', href: '#/po-view/' + r.id }, 'Open')))), 'No purchase orders here.'));
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(ivHead('Purchase orders', 'Draft → sent to supplier → supplier PI accepted → received.', canDo('po') ? h('a', { class: 'btn', href: '#/po-new' }, '+ New purchase order') : null),
    ivTabs([['open', 'Open', '#/po/open'], ['draft', 'Draft', '#/po/draft'], ['received', 'Received', '#/po/received'], ['all', 'All', '#/po/all']], tab),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q), box));
  await load();
}

async function viewPoNew(arg) {
  const M = await ivMeta(true);
  const old = arg && /^\d+$/.test(arg) ? await api('GET', '/api/inv/pos/' + arg) : null;
  const fromInd = arg && /^ind-\d+$/.test(arg) ? Number(arg.slice(4)) : null;
  const openLines = await api('GET', '/api/inv/indent-open').catch(() => []);
  const sup = ivSelect(M.suppliers.filter(s => s.active || (old && s.id === old.supplier_id)).map(s => [s.id, s.name]), old ? old.supplier_id : '', '— choose supplier —');
  const addSup = h('button', { class: 'btn small ghost', type: 'button', onclick: async () => {
    const n = await ivAsk('New supplier', 'Supplier name (other details under Suppliers & setup)'); if (!n) return;
    try { const r = await api('POST', '/api/inv/suppliers', { name: n }); await ivMeta(true); sup.append(h('option', { value: r.id }, n)); sup.value = r.id; } catch (e) { toast(e.message, true); }
  } }, '+ New');
  const del = h('input', { type: 'date', value: old ? old.delivery_date || '' : '' });
  const pay = h('input', { value: old ? old.payment_terms : '', placeholder: 'e.g. 30 days from receipt' });
  const dterm = h('input', { value: old ? old.delivery_terms : '', placeholder: 'e.g. Ex-works, freight extra' });
  const rem = h('textarea', { style: 'min-height:50px' }); rem.value = old ? old.remarks : '';
  const body = h('tbody', {}), totals = h('div', { class: 'ivtot' }), err = ivErr();
  const rows = [];
  const calc = () => {
    let t = 0, g = 0;
    for (const r of rows) { const a = (Number(r.qn.value) || 0) * (Number(r.rate.value) || 0); r.amt.textContent = a ? '₹ ' + ivNum(a) : ''; t += a; g += a * (Number(r.gst.value) || 0) / 100; }
    ivSet(totals, h('span', {}, 'Amount ', h('b', {}, '₹ ' + ivNum(t))), h('span', {}, 'GST ', h('b', {}, '₹ ' + ivNum(g))), h('span', {}, 'Total ', h('b', {}, '₹ ' + ivNum(t + g))));
  };
  const addRow = (l = {}) => {
    const unit = h('td', { class: 'muted' });
    const showUnit = () => { const mid = Number(mat.value); ivSet(unit, mid ? ivMat(mid).unit : '', mid ? ivApproxEl(mid, qn.value) : null); };
    const mat = ivMatSelect(l.material_id, () => showUnit());
    const qn = h('input', { type: 'number', step: 'any', min: 0, value: l.qty ?? '', style: 'width:100px', oninput: () => { calc(); showUnit(); } });
    const rate = h('input', { type: 'number', step: 'any', min: 0, value: l.rate ?? '', style: 'width:90px', oninput: calc });
    const gst = h('input', { type: 'number', step: 'any', min: 0, value: l.gst_pct ?? 18, style: 'width:64px', oninput: calc });
    const spec = h('input', { value: l.spec || '' }), rk = h('input', { value: l.remarks || '' });
    const amt = h('td', { class: 'num' });
    const r = { mat, qn, rate, gst, spec, rk, amt, indent_line_id: l.indent_line_id || null };
    showUnit();
    const tr = h('tr', {}, h('td', {}, mat, l.indent_no ? h('div', { class: 'muted', style: 'font-size:11px' }, 'from ' + l.indent_no) : null), h('td', {}, qn), unit, h('td', {}, rate), h('td', {}, gst), amt,
      h('td', {}, spec), h('td', {}, rk), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); tr.remove(); calc(); } }, '✕')));
    rows.push(r); body.append(tr); calc();
  };
  const fromIndentLine = (l) => addRow({ material_id: l.material_id, qty: l.open_qty, spec: l.spec, indent_line_id: l.id, indent_no: l.doc_no });
  if (old) old.lines.forEach(l => addRow(l));
  else if (fromInd) openLines.filter(l => l.indent_id === fromInd).forEach(fromIndentLine);
  if (!rows.length) addRow();
  const pickInd = openLines.length ? h('button', { class: 'btn small ghost', onclick: () => {
    const chosen = new Set(rows.map(r => r.indent_line_id).filter(Boolean));
    const ticks = openLines.filter(l => !chosen.has(l.id)).map(l => ({ l, cb: h('input', { type: 'checkbox' }) }));
    const dlg = ivDialog('Approved indents waiting for a PO', [ivTable(['', 'Indent', 'Needed by', 'Material', 'Qty open', 'Specification'], ticks.map(({ l, cb }) => h('tr', {},
      h('td', {}, cb), h('td', {}, l.doc_no, l.priority === 'Urgent' ? h('span', { class: 'pill st-cancelled', style: 'text-decoration:none;margin-left:6px' }, 'Urgent') : null), h('td', {}, dmy(l.needed_by)),
      h('td', {}, l.material_name), h('td', { class: 'num' }, ivQ(l.open_qty, ivMat(l.material_id).unit)), h('td', {}, l.spec))), 'All approved indents are on a PO.'),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => {
        if (rows.length === 1 && !rows[0].mat.value) { rows[0].mat.closest('tr').remove(); rows.length = 0; }
        ticks.filter(t => t.cb.checked).forEach(t => fromIndentLine(t.l)); dlg.close();
      } }, 'Add ticked lines'))]);
  } }, `+ From approved indents (${openLines.length})`) : null;
  const reasonBox = old && old.state !== 'draft' ? h('input', { placeholder: 'Reason for changing an issued PO (required)' }) : null;
  const send = async (issue) => {
    const b = { supplier_id: sup.value, delivery_date: del.value, payment_terms: pay.value, delivery_terms: dterm.value, remarks: rem.value, issue,
      reason: reasonBox ? reasonBox.value : '', lines: rows.map(r => ({ material_id: r.mat.value, qty: r.qn.value, rate: r.rate.value, gst_pct: r.gst.value, spec: r.spec.value, remarks: r.rk.value, indent_line_id: r.indent_line_id })) };
    const r = old ? await api('PUT', '/api/inv/pos/' + old.id, b) : await api('POST', '/api/inv/pos', b);
    toast('Purchase order saved'); location.hash = '#/po-view/' + (old ? old.id : r.id);
  };
  const b1 = h('button', { class: 'btn' }, old ? 'Save changes' : 'Save & send to supplier'), b2 = old ? null : h('button', { class: 'btn ghost' }, 'Save as draft');
  b1.onclick = () => ivDo(b1, err, () => send(true));
  if (b2) b2.onclick = () => ivDo(b2, err, () => send(false));
  render(ivBack('#/po', 'Purchase orders'), h('h1', {}, old ? `Edit ${old.doc_no}` : 'New purchase order'), h('p', { class: 'sub' }, 'The PO number is given on save. Rates and GST print on the PO.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Supplier *', h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, sup, canDo('po') ? addSup : null)),
      h('label', { class: 'f' }, 'Delivery by', del), h('label', { class: 'f' }, 'Payment terms', pay), h('label', { class: 'f' }, 'Delivery terms', dterm)),
      h('label', { class: 'f', style: 'margin-top:12px' }, 'Remarks (print on the PO)', rem)),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h2', { style: 'margin:0' }, 'Materials'), h('span', { class: 'spacer' }), pickInd),
      h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Material', 'Qty', 'Unit', 'Rate ₹', 'GST %', 'Amount', 'Specification', 'Remarks', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => addRow() }, '+ Add material'), h('span', { class: 'spacer' }), totals)),
    reasonBox ? h('div', { class: 'card' }, h('label', { class: 'f' }, 'Reason *', reasonBox)) : null,
    err, h('div', { class: 'row' }, b1, b2, h('a', { class: 'btn ghost', href: old ? '#/po-view/' + old.id : '#/po' }, 'Back')));
}

async function viewPoView(id) {
  await ivMeta();
  const p = await api('GET', '/api/inv/pos/' + id);
  const err = ivErr(), money = p.grand !== undefined;
  const act = (label, cls, fn) => { const b = h('button', { class: 'btn ' + cls }, label); b.onclick = () => ivDo(b, err, fn); return b; };
  const post = async (a, body) => { await api('POST', `/api/inv/pos/${p.id}/${a}`, body || {}); toast('Saved'); route(); };
  // Supplier PI
  let piCard = null;
  if (canDo('pi_accept') && ['issued', 'confirmed', 'part_received'].includes(p.state)) {
    const no = h('input', { value: p.pi_no || '' }), dt = h('input', { type: 'date', value: p.pi_date || '' });
    const amt = h('input', { type: 'number', step: 'any', value: p.pi_amount ?? '' }), rk = h('input', { value: p.pi_remarks || '', placeholder: 'Differences in rate, qty, terms …' });
    const pe = ivErr();
    const go = (decision) => { const b = h('button', { class: 'btn ' + (decision === 'accept' ? '' : 'danger') }, decision === 'accept' ? 'Accept PI' : 'PI not OK'); b.onclick = () => ivDo(b, pe, () => post('pi', { pi_no: no.value, pi_date: dt.value, pi_amount: amt.value, pi_remarks: rk.value, decision })); return b; };
    piCard = h('div', { class: 'card' }, h('h2', {}, "Supplier's PI (proforma invoice)"),
      p.pi_status ? h('p', {}, p.pi_status === 'accepted' ? '✔ Accepted' : '✖ Not accepted', ` by ${p.pi_by_name || ''}`, p.pi_remarks ? ` · ${p.pi_remarks}` : '') : h('p', { class: 'muted' }, 'Check the PI against this PO (rate, quantity, GST, delivery) and accept it.'),
      h('div', { class: 'grid' }, h('label', { class: 'f' }, 'PI number *', no), h('label', { class: 'f' }, 'PI date', dt), h('label', { class: 'f' }, 'PI amount ₹', amt), h('label', { class: 'f' }, 'Remarks', rk)),
      money && amt.value === '' ? h('p', { class: 'muted', style: 'font-size:12px' }, `PO total with GST: ₹ ${ivNum(p.grand)}`) : null,
      pe, h('div', { class: 'row', style: 'margin-top:10px' }, go('accept'), go('reject')));
  } else if (p.pi_no) piCard = h('div', { class: 'card' }, h('h2', {}, "Supplier's PI"), ivKv([['PI no.', p.pi_no], ['Date', dmy(p.pi_date)], ['Amount', p.pi_amount != null && money ? '₹ ' + ivNum(p.pi_amount) : ''], ['Status', p.pi_status === 'accepted' ? 'Accepted' : 'Not accepted'], ['By', p.pi_by_name], ['Remarks', p.pi_remarks]]));
  const btns = [
    p.state === 'draft' && canDo('po') ? act('Send to supplier', '', () => post('issue')) : null,
    canDo('grn') && ['issued', 'confirmed', 'part_received'].includes(p.state) ? h('a', { class: 'btn', href: '#/grn-new/' + p.id }, 'Receive material (GRN)') : null,
    canDo('po') && ['draft', 'issued', 'confirmed'].includes(p.state) ? h('a', { class: 'btn ghost', href: '#/po-new/' + p.id }, 'Edit') : null,
    h('button', { class: 'btn ghost', onclick: () => ivPrint('po', p.id) }, 'Print PO'),
    canDo('po') && ['issued', 'confirmed', 'part_received', 'received'].includes(p.state) ? act('Close PO', 'ghost', async () => { const n = await ivAsk('Close purchase order', 'Why is the rest not coming?'); if (n) await post('close', { reason: n }); }) : null,
    canDo('po') && p.state === 'closed' ? act('Reopen', 'ghost', () => post('reopen')) : null,
    canDo('po_cancel') && ['draft', 'issued', 'confirmed'].includes(p.state) ? act('Cancel PO', 'danger', async () => { const n = await ivAsk('Cancel purchase order', 'Reason'); if (n) await post('cancel', { reason: n }); }) : null,
  ];
  render(ivBack('#/po', 'Purchase orders'), ivHead(`Purchase order ${p.doc_no}`, null, ivPill(p.state)),
    h('div', { class: 'card' }, ivKv([['Supplier', p.supplier_name], ['GSTIN', p.supplier_gstin], ['Date', dmy(p.doc_date)], ['Delivery by', dmy(p.delivery_date)], ['Payment terms', p.payment_terms],
      ['Delivery terms', p.delivery_terms], ['Made by', p.created_by_name], ['Remarks', p.remarks], ['Cancelled', p.cancel_reason ? `${p.cancel_reason}` : ''], ['Closed', p.close_reason || '']])),
    h('div', { class: 'card' }, h('h2', {}, 'Materials'), ivTable(['Material', 'Indent', 'Qty ordered', money ? 'Rate ₹' : null, money ? 'GST %' : null, money ? 'Amount ₹' : null, 'Received', 'Pending', 'Specification'].filter(Boolean),
      p.lines.map(l => h('tr', {}, h('td', {}, l.material_name), h('td', {}, l.indent_no || ''), h('td', { class: 'num' }, ivQ(l.qty, l.unit), ivApproxEl(l.material_id, l.qty)),
        money ? h('td', { class: 'num' }, ivNum(l.rate)) : null, money ? h('td', { class: 'num' }, ivNum(l.gst_pct)) : null, money ? h('td', { class: 'num' }, ivNum(l.amount)) : null,
        h('td', { class: 'num' }, ivQ(l.received, l.unit)), h('td', { class: 'num' + (l.pending > 0 ? ' ivwarn' : '') }, ivQ(l.pending, l.unit)), h('td', {}, l.spec)))),
      money ? h('div', { class: 'ivtot', style: 'margin-top:10px' }, h('span', {}, 'Amount ', h('b', {}, '₹ ' + ivNum(p.total))), h('span', {}, 'GST ', h('b', {}, '₹ ' + ivNum(p.gst))), h('span', {}, 'Total ', h('b', {}, '₹ ' + ivNum(p.grand)))) : null),
    piCard,
    p.grns.length ? h('div', { class: 'card' }, h('h2', {}, 'Received on this PO'), ivTable(['GRN', 'Date', 'Invoice', 'Status'], p.grns.map(g => h('tr', {},
      h('td', {}, h('a', { href: '#/grn-view/' + g.id }, g.doc_no)), h('td', {}, dmy(g.doc_date)), h('td', {}, g.invoice_no), h('td', {}, ivPill(g.cancelled_at ? 'cancelled' : g.status)))))) : null,
    err, h('div', { class: 'row' }, btns));
}

// ================= GRN (inward) and opening stock =================
async function viewGrn(tab) {
  await ivMeta();
  tab = ['opening', 'qc'].includes(tab) ? tab : 'grn';
  const q = h('input', { type: 'search', placeholder: 'Search GRN, supplier, invoice, PO', style: 'max-width:320px' });
  const box = h('div', {});
  const load = async () => {
    const rows = await api('GET', `/api/inv/grns?kind=${tab === 'opening' ? 'opening' : 'grn'}&status=${tab === 'qc' ? 'qc' : ''}&q=${encodeURIComponent(q.value)}`);
    ivSet(box, ivTable([tab === 'opening' ? 'Entry No.' : 'GRN No.', 'Date', tab === 'opening' ? null : 'Supplier', tab === 'opening' ? null : 'Invoice', tab === 'opening' ? null : 'PO', 'Materials', 'Count', 'Total qty', 'Status', ''].filter(Boolean),
      rows.map(r => h('tr', {}, h('td', {}, h('a', { href: '#/grn-view/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)),
        tab === 'opening' ? null : h('td', {}, r.supplier_name), tab === 'opening' ? null : h('td', {}, r.invoice_no), tab === 'opening' ? null : h('td', {}, r.po_no || h('span', { class: 'muted' }, 'without PO')),
        h('td', { class: 'muted', style: 'max-width:280px' }, r.materials), h('td', { class: 'num' }, r.item_count), h('td', { class: 'num' }, ivNum(r.total_qty, 3)),
        h('td', {}, r.cancelled_at ? ivPill('cancelled') : r.kind === 'opening' ? ivPill('done') : ivPill(r.status), r.pending_items && !r.cancelled_at && r.kind !== 'opening' ? h('span', { class: 'muted', style: 'font-size:11px;margin-left:6px' }, `${r.pending_items} to check`) : null),
        h('td', { class: 'num' }, canDo('qc') && r.kind === 'grn' && r.status !== 'qc_done' && !r.cancelled_at ? h('a', { class: 'btn small', href: '#/grn-view/' + r.id }, 'Do QC') : h('a', { class: 'btn small ghost', href: '#/grn-view/' + r.id }, 'Open')))),
      tab === 'qc' ? 'Nothing waiting for QC.' : 'Nothing yet.'));
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(ivHead(tab === 'opening' ? 'Opening stock' : 'Inward (GRN)', tab === 'opening' ? 'Stock that was already in the godown when the app started. No QC needed.' : 'Material received from a supplier, roll by roll. It is usable after QC.',
      canDo('grn') && tab !== 'opening' ? h('a', { class: 'btn', href: '#/grn-new' }, '+ New GRN') : null, canDo('stock_move') && tab === 'opening' ? h('a', { class: 'btn', href: '#/grn-new/opening' }, '+ Opening stock') : null),
    ivTabs([['grn', 'GRN', '#/grn'], ['qc', 'Waiting for QC', '#/grn/qc'], ['opening', 'Opening stock', '#/grn/opening']], tab),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q), box));
  await load();
}
const viewQc = () => viewGrn('qc');

// One material block on a GRN / opening entry: lot details + one row per roll / bag / box.
function ivGrnBlock(M, opts) {
  const { material_id, poLine, onRemove, onChange } = opts;
  const wrapEl = h('div', { class: 'card ivblock' });
  const st = { mid: material_id || null, lot: {}, items: [], coa: null, rolls: null };
  const head = h('div', { class: 'row' }), lotBox = h('div', {}), itemBox = h('div', {}), foot = h('div', { class: 'row ivfoot' });
  let matSel = null;
  if (!poLine) matSel = ivMatSelect(st.mid, () => { st.mid = Number(matSel.value) || null; st.items = []; build(true); });
  const lotNo = h('input', {}), mfg = h('input', { type: 'date' }), exp = h('input', { type: 'date' }), rate = h('input', { type: 'number', step: 'any', value: poLine ? poLine.rate ?? '' : '' }), rk = h('input', {});
  const coaIn = h('input', { type: 'file', accept: 'application/pdf,image/*', style: 'max-width:220px' }), coaInfo = h('span', { class: 'muted', style: 'font-size:12px' });
  // Roll-to-roll details as a file (PDF or Excel) kept with the line, and pcs in 1 kg for packing material (stock in kg and pcs).
  const rollIn = h('input', { type: 'file', accept: 'application/pdf,.xlsx,.xls,.csv', style: 'max-width:220px' }), rollInfo = h('span', { class: 'muted', style: 'font-size:12px' });
  const ppk = h('input', { type: 'number', step: 'any', min: 0, placeholder: 'pcs in 1 kg', oninput: () => calc() });
  rollIn.onchange = async () => {
    const f = rollIn.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('The file must be under 5 MB', true); rollIn.value = ''; return; }
    rollInfo.textContent = 'Uploading…';
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); });
    const mime = f.type || (/\.xlsx$/i.test(f.name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : /\.xls$/i.test(f.name) ? 'application/vnd.ms-excel' : /\.csv$/i.test(f.name) ? 'text/csv' : 'application/pdf');
    try { const r = await api('POST', '/api/inv/files', { name: f.name, mime, data }); st.rolls = r.id; rollInfo.textContent = '✔ ' + f.name; }
    catch (e) { rollInfo.textContent = ''; toast(e.message, true); rollIn.value = ''; }
  };
  coaIn.onchange = async () => {
    const f = coaIn.files[0]; if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast('The COA file must be under 5 MB', true); coaIn.value = ''; return; }
    coaInfo.textContent = 'Uploading…';
    const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(f); });
    try { const r = await api('POST', '/api/inv/files', { name: f.name, mime: f.type || 'application/pdf', data }); st.coa = r.id; coaInfo.textContent = '✔ ' + f.name; }
    catch (e) { coaInfo.textContent = ''; toast(e.message, true); coaIn.value = ''; }
  };
  let lotInputs = [];
  const totalEl = h('b', {});
  const calc = () => {
    const c = ivCatOfMat(st.mid), u = ivMat(st.mid).unit;
    const tot = st.items.reduce((a, r) => a + (Number(r.qty.value) || 0), 0), cnt = st.items.reduce((a, r) => a + (r.qty.value ? (Number(r.cnt ? r.cnt.value : 1) || 1) : 0), 0);
    const pk = Number(ppk.value) || 0;
    totalEl.textContent = `Combined: ${ivIsPack(st.mid) ? ivCount(cnt, ivUnit(st.mid)) + ' · ' : ''}${ivQ(tot, u)}` + (pk && u !== 'pcs' ? ` · ≈ ${ivNum(Math.round(tot * pk), 0)} pcs` : '') + (poLine ? ` · pending on PO ${ivQ(poLine.pending, poLine.unit)}` : '');
    if (onChange) onChange();
  };
  const pkgFields = () => ivCatOfMat(st.mid).fields.filter(f => f.per === 'pkg');
  // Rows of bags / boxes can hold many at once (40 bags of 25 kg); rolls are one per row.
  const multi = () => ivIsPack(st.mid) && ivUnit(st.mid) !== 'Roll' && ivUnit(st.mid) !== 'Spool';
  const rowName = () => (ivIsPack(st.mid) ? ivUnit(st.mid) : 'Lot');
  const body = h('tbody', {});
  const addItem = (v = {}) => {
    const r = { no: h('input', { value: v.pkg_no ?? '', style: 'width:80px' }), qty: h('input', { type: 'number', step: 'any', min: 0, value: v.qty ?? '', style: 'width:100px', oninput: calc }),
      cnt: multi() ? h('input', { type: 'number', step: 1, min: 1, value: v.pkg_count ?? 1, style: 'width:70px', oninput: calc }) : null,
      fields: pkgFields().map(f => ({ f, ...ivField(f, (v.attrs || {})[f.key]) })) };
    r.tr = h('tr', {}, h('td', { class: 'muted' }, st.items.length + 1), h('td', {}, r.no), r.cnt ? h('td', {}, r.cnt) : null, h('td', {}, r.qty), r.fields.map(x => h('td', {}, x.el)),
      h('td', {}, h('button', { class: 'btn small ghost', tabindex: -1, onclick: () => { st.items.splice(st.items.indexOf(r), 1); r.tr.remove(); renumber(); calc(); } }, '✕')));
    st.items.push(r); body.append(r.tr);
    return r;
  };
  const renumber = () => st.items.forEach((r, i) => { r.tr.firstChild.textContent = i + 1; });
  const paste = () => {
    const cols = [rowName() + ' no.', multi() ? 'Count' : null, 'Qty (' + ivMat(st.mid).unit + ')', ...pkgFields().map(f => f.label + (f.unit ? ` (${f.unit})` : ''))].filter(Boolean);
    const ta = h('textarea', { style: 'min-height:200px;font-family:monospace', placeholder: cols.join('\t') });
    const dlg = ivDialog('Paste from Excel', [h('p', { class: 'muted' }, 'Copy the rows from the packing list in Excel, in this column order (no header row needed):'), h('p', {}, h('b', {}, cols.join('  ·  '))), ta,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => {
        const lines = ta.value.split(/\r?\n/).map(l => l.split('\t')).filter(a => a.some(x => x.trim()));
        if (st.items.length === 1 && !st.items[0].qty.value) { st.items[0].tr.remove(); st.items.length = 0; }
        let n = 0;
        for (const a of lines) {
          let i = 0; const v = { pkg_no: a[i++] }; if (multi()) v.pkg_count = a[i++];
          v.qty = String(a[i++] || '').replace(/,/g, '').trim();
          if (!(Number(v.qty) > 0)) continue;
          v.attrs = {}; for (const f of pkgFields()) v.attrs[f.key] = String(a[i++] ?? '').trim();
          addItem(v); n++;
        }
        calc(); dlg.close(); toast(`${n} rows added`);
      } }, 'Add rows'))], false);
  };
  async function build(fresh) {
    ivSet(head, poLine ? h('h2', { style: 'margin:0' }, poLine.material_name) : h('label', { class: 'f', style: 'min-width:280px' }, 'Material', matSel),
      h('span', { class: 'spacer' }), st.mid ? h('span', { class: 'pill' }, ivCatOfMat(st.mid).name) : null, onRemove ? h('button', { class: 'btn small ghost', onclick: onRemove }, 'Remove') : null);
    if (!st.mid) { ivSet(lotBox); ivSet(itemBox); ivSet(foot); calc(); return; }
    const c = ivCatOfMat(st.mid);
    let last = {};
    if (fresh) try { last = (await api('GET', '/api/inv/last-lot?material_id=' + st.mid)).attrs || {}; } catch {}
    IV.fieldCat = c.id; lotInputs = c.fields.filter(f => f.per === 'lot').map(f => ({ f, ...ivField(f, last[f.key]) })); IV.fieldCat = null;
    const isPm = !!ivMat(st.mid).pm_kind;
    ivSet(lotBox, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Lot / batch no.', lotNo), c.show_mfg ? h('label', { class: 'f' }, 'Manufacturing date', mfg) : null,
      c.show_exp ? h('label', { class: 'f' }, 'Expiry date', exp) : null,
      lotInputs.map(x => h('label', { class: 'f' }, x.f.label + (x.f.unit ? ` (${x.f.unit})` : '') + (x.f.req ? ' *' : ''), x.el)),
      isPm ? h('label', { class: 'f' }, `Pcs in 1 ${ivMat(st.mid).unit === 'pcs' ? 'kg (to keep kg too)' : 'kg'} *`, ppk) : null,
      opts.opening ? null : h('label', { class: 'f' }, 'Rate ₹ / ' + ivMat(st.mid).unit, rate), h('label', { class: 'f' }, 'COA copy (PDF / photo)', coaIn, coaInfo),
      h('label', { class: 'f' }, 'Roll-to-roll details (PDF / Excel)', rollIn, rollInfo), h('label', { class: 'f' }, 'Remarks', rk)),
      Object.keys(last).length ? h('p', { class: 'muted', style: 'font-size:12px;margin:6px 0 0' }, 'Filled from the last receipt of this material — check and change.') : null);
    body.replaceChildren(); st.items = [];
    ivSet(itemBox, h('div', { class: 'tablewrap', style: 'margin-top:14px' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, h('th', {}, '#'), h('th', {}, rowName() + ' no.'),
      multi() ? h('th', { title: 'How many ' + ivPlural(rowName(), 2) + ' in this row (e.g. 40 bags of 25 kg in one row)' }, 'Count') : null, h('th', {}, `Qty (${ivMat(st.mid).unit})${multi() ? ' total' : ''}`),
      pkgFields().map(f => h('th', {}, f.label + (f.unit ? ` (${f.unit})` : ''))), h('th', {}))), body)));
    addItem();
    ivSet(foot, h('button', { class: 'btn small ghost', onclick: () => { addItem(); } }, `+ Add ${rowName().toLowerCase()}`),
      h('button', { class: 'btn small ghost', onclick: () => { for (let i = 0; i < 10; i++) addItem(); } }, '+ 10 rows'),
      h('button', { class: 'btn small ghost', onclick: () => { const lastR = st.items[st.items.length - 1]; if (!lastR) return; const r = addItem({ qty: lastR.qty.value, pkg_count: lastR.cnt ? lastR.cnt.value : 1, attrs: Object.fromEntries(lastR.fields.map(x => [x.f.key, x.get()])) });
        const n = String(lastR.no.value).match(/^(.*?)(\d+)$/); if (n) r.no.value = n[1] + String(Number(n[2]) + 1).padStart(n[2].length, '0'); calc(); } }, 'Copy last row'),
      h('button', { class: 'btn small ghost', onclick: paste }, 'Paste from Excel'), h('span', { class: 'spacer' }), totalEl);
    calc();
  }
  build(true);
  ivSet(wrapEl, head, lotBox, itemBox, foot);
  return { el: wrapEl, get: () => st.mid ? {
    material_id: st.mid, po_line_id: poLine ? poLine.id : null, lot_no: lotNo.value, mfg_date: mfg.value, exp_date: exp.value, rate: rate.value, remarks: rk.value, coa_file_id: st.coa,
    rolls_file_id: st.rolls || null, pcs_per_kg: ppk.value,
    attrs: Object.fromEntries(lotInputs.map(x => [x.f.key, x.get()])),
    items: st.items.filter(r => r.qty.value !== '').map(r => ({ pkg_no: r.no.value, pkg_count: r.cnt ? r.cnt.value : 1, qty: r.qty.value, attrs: Object.fromEntries(r.fields.map(x => [x.f.key, x.get()])) })),
  } : null };
}

async function viewGrnNew(arg) {
  const M = await ivMeta(true);
  const opening = arg === 'opening';
  let po = arg && /^\d+$/.test(arg) ? await api('GET', '/api/inv/pos/' + arg) : null;
  const pos = opening ? [] : await api('GET', '/api/inv/pos?state=open');
  const rmLocs = M.locations.filter(l => l.active && (l.kind === 'rm' || l.kind === 'both'));
  const loc = ivSelect(rmLocs.map(l => [l.id, l.name]), (rmLocs.find(l => l.name === 'RM Store') || rmLocs[0] || {}).id);
  const poSel = ivSelect(pos.map(p => [p.id, `${p.doc_no} · ${p.supplier_name} · ${p.materials}`]), po ? po.id : '', '— without a purchase order —', () => { location.hash = '#/grn-new/' + (poSel.value || ''); });
  const sup = ivSelect(M.suppliers.filter(s => s.active).map(s => [s.id, s.name]), po ? po.supplier_id : '', '— choose supplier —');
  if (po) sup.disabled = true;
  const inv = h('input', {}), invDt = h('input', { type: 'date' }), veh = h('input', { placeholder: 'GJ05AB1234' }), trn = h('input', {}), rem = h('input', { placeholder: po || opening ? '' : 'Reason for receiving without a PO (required)' });
  const dt = h('input', { type: 'date', value: today() });
  // Gate entry: the GRN is made from the vehicle entered at the gate.
  const gates = opening || !canDo('gate_view') && !canDo('gate') && !canDo('grn') ? [] : await api('GET', '/api/proc/gate?status=open').catch(() => []);
  const gateSel = ivSelect(gates.map(g => [g.id, `${g.doc_no} · ${g.vehicle_no} · ${g.supplier_name || ''}${g.po_no ? ' · ' + g.po_no : ' · no PO'}`]), IV.gateId || '', gates.length ? '— choose the gate entry —' : 'No open gate entry', () => {
    const g = gates.find(x => x.id === Number(gateSel.value)); IV.gateId = g ? g.id : null;
    if (g && g.po_id && (!po || po.id !== g.po_id)) { location.hash = '#/grn-new/' + g.po_id; return; }
    if (g) { veh.value = g.vehicle_no; inv.value = g.invoice_no; if (!po) sup.value = g.supplier_id || ''; }
  });
  { const g = gates.find(x => x.id === IV.gateId); if (g) { veh.value = g.vehicle_no; inv.value = g.invoice_no; if (!po) sup.value = g.supplier_id || ''; } }
  const blocks = [], area = h('div', {}), err = ivErr();
  if (po) {
    for (const l of po.lines.filter(x => x.pending > 0 || true)) {
      const inc = h('input', { type: 'checkbox', checked: l.pending > 0 });
      const b = ivGrnBlock(M, { material_id: l.material_id, poLine: l });
      const holder = h('div', { hidden: !inc.checked }, b.el);
      inc.onchange = () => { holder.hidden = !inc.checked; };
      blocks.push({ b, on: () => inc.checked });
      area.append(h('label', { class: 'ivinc' }, inc, ` ${l.material_name} — ordered ${ivQ(l.qty, l.unit)}, pending ${ivQ(l.pending, l.unit)}`), holder);
    }
  } else {
    const addBlock = () => { const x = { on: () => true }; x.b = ivGrnBlock(M, { opening, onRemove: () => { blocks.splice(blocks.indexOf(x), 1); x.b.el.remove(); } }); blocks.push(x); area.append(x.b.el); };
    addBlock();
    var addBtn = h('button', { class: 'btn ghost', onclick: addBlock }, '+ Add another material');
  }
  const save = h('button', { class: 'btn' }, opening ? 'Save opening stock' : 'Save GRN');
  save.onclick = () => ivDo(save, err, async () => {
    const lines = blocks.filter(x => x.on()).map(x => x.b.get()).filter(Boolean);
    const r = await api('POST', '/api/inv/grns', { kind: opening ? 'opening' : 'grn', gate_id: opening ? null : gateSel.value || null, po_id: po ? po.id : null, supplier_id: sup.value, invoice_no: inv.value, invoice_date: invDt.value,
      vehicle_no: veh.value, transporter: trn.value, location_id: loc.value, remarks: rem.value, doc_date: dt.value, lines });
    IV.gateId = null; toast(opening ? 'Opening stock saved' : 'GRN saved — now waiting for QC');
    location.hash = '#/grn-view/' + r.id;
  });
  render(ivBack(opening ? '#/grn/opening' : '#/grn', opening ? 'Opening stock' : 'Inward (GRN)'),
    h('h1', {}, opening ? 'Opening stock' : 'New GRN (material received)'),
    h('p', { class: 'sub' }, opening ? 'Enter what is in the godown now, roll by roll (or paste from Excel). Each gets its own stock code.' : 'Write every roll / bag / box from the supplier’s label or packing list. Each gets its own stock code (RM26-00001) to print on a label.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' },
      opening ? null : h('label', { class: 'f', style: 'grid-column:span 2' }, 'Gate entry', gateSel),
      opening ? h('label', { class: 'f' }, 'Stock as on date', dt) : h('label', { class: 'f', style: 'grid-column:span 2' }, 'Purchase order', poSel),
      opening ? null : h('label', { class: 'f' }, 'Supplier *', sup),
      opening ? null : h('label', { class: 'f' }, 'Invoice / challan no. *', inv), opening ? null : h('label', { class: 'f' }, 'Invoice date', invDt),
      opening ? null : h('label', { class: 'f' }, 'Vehicle no.', veh), opening ? null : h('label', { class: 'f' }, 'Transporter', trn),
      h('label', { class: 'f' }, 'Kept at', loc), h('label', { class: 'f' }, 'Remarks', rem))),
    area, typeof addBtn !== 'undefined' ? h('div', { class: 'row', style: 'margin-bottom:16px' }, addBtn) : null,
    err, h('div', { class: 'row' }, save, h('a', { class: 'btn ghost', href: opening ? '#/grn/opening' : '#/grn' }, 'Back')));
}

async function viewGrnView(id) {
  await ivMeta();
  const g = await api('GET', '/api/inv/grns/' + id);
  const err = ivErr();
  const qcMode = canDo('qc') && g.kind === 'grn' && !g.cancelled_at;
  const qcRows = [], coaTicks = [];
  const blocks = g.lines.map(l => {
    const pk = l.fields.filter(f => f.per === 'pkg');
    const coa = l.coa_file_id ? h('a', { href: '/api/inv/files/' + l.coa_file_id, target: '_blank' }, '📄 ' + (l.coa_name || 'COA')) : h('span', { class: 'muted' }, 'No COA attached');
    let coaUp = null;
    if ((canDo('grn') || canDo('qc')) && !g.cancelled_at) {
      const f = h('input', { type: 'file', accept: 'application/pdf,image/*', style: 'max-width:200px' });
      f.onchange = async () => {
        const file = f.files[0]; if (!file) return;
        if (file.size > 5 * 1024 * 1024) { toast('Under 5 MB please', true); return; }
        const data = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(file); });
        try { const r = await api('POST', '/api/inv/files', { name: file.name, mime: file.type || 'application/pdf', data }); await api('PUT', `/api/inv/grn-lines/${l.id}/coa`, { file_id: r.id }); toast('COA attached'); route(); } catch (e) { toast(e.message, true); }
      };
      coaUp = h('label', { class: 'muted', style: 'font-size:12px' }, l.coa_file_id ? 'Replace: ' : 'Attach: ', f);
    }
    let coaOk = null;
    if (qcMode) { coaOk = h('input', { type: 'checkbox', checked: !!l.coa_ok }); coaTicks.push({ id: l.id, el: coaOk }); }
    const rows = l.items.map(it => {
      let qcCell = h('td', {}, ivPill(it.qc_status), it.qc_note ? h('div', { class: 'muted', style: 'font-size:11px' }, it.qc_note) : null);
      if (qcMode) {
        const sel = ivSelect([['pending', 'Not checked'], ['accepted', 'Accept'], ['hold', 'Hold'], ['rejected', 'Reject']], it.qc_status);
        sel.style.width = '130px';
        const note = h('input', { value: it.qc_note || '', placeholder: 'Note', style: 'width:140px' });
        if (it.moves > 0) { sel.disabled = true; sel.title = 'Already used'; }
        qcRows.push({ id: it.id, sel, note });
        sel.onchange = () => { sel.className = 'ivqc-' + sel.value; }; sel.onchange();
        qcCell = h('td', { style: 'white-space:nowrap' }, sel, ' ', note);
      }
      return h('tr', {}, h('td', {}, h('a', { href: '#/item/' + it.id }, it.code)), h('td', {}, it.pkg_no), h('td', { class: 'num' }, Number(it.pkg_count) > 1 ? ivNum(it.pkg_count) : ''),
        h('td', { class: 'num' }, ivQ(it.qty_in, l.unit)), pk.map(f => h('td', {}, ivFieldText(f, it.attrs[f.key]))), h('td', { class: 'num' }, ivQ(it.balance, l.unit)), qcCell);
    });
    return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, l.material_name), h('span', { class: 'pill' }, l.category || 'Other'), h('span', { class: 'spacer' }),
      h('b', {}, `${ivIsPack(l.material_id) ? ivCount(l.pkgs, l.pkg_name) + ' · ' : ''}${ivQ(l.total, l.unit)}`)),
      ivKv([['Lot / batch', l.lot_no], ['Mfg date', dmy(l.mfg_date)], ['Expiry', dmy(l.exp_date)], ...l.fields.filter(f => f.per === 'lot').map(f => [f.label, ivFieldText(f, l.attrs[f.key])]),
        ['Rate', l.rate != null && canDo('po_view') ? '₹ ' + ivNum(l.rate) : ''], ['Pcs in 1 kg', l.pcs_per_kg ? `${ivNum(l.pcs_per_kg)} (≈ ${ivNum(Math.round(l.total * l.pcs_per_kg), 0)} pcs)` : ''], ['Remarks', l.remarks]]),
      h('div', { class: 'row', style: 'margin:8px 0' }, coa, coaUp, l.rolls_file_id ? h('a', { href: '/api/inv/files/' + l.rolls_file_id, target: '_blank' }, '📄 Roll-to-roll: ' + (l.rolls_file_name || 'file')) : null, coaOk ? h('label', { class: 'ivinc' }, coaOk, ' COA received and checked') : (l.coa_ok ? h('span', { class: 'pill st-completed' }, 'COA checked') : null)),
      ivTable(['Code', (l.pkg_name || 'Item') + ' no.', 'Count', 'Qty', ...pk.map(f => f.label + (f.unit ? ` (${f.unit})` : '')), 'Balance now', 'QC'], rows));
  });
  let qcBar = null;
  if (qcMode) {
    const qrem = h('input', { value: g.qc_remarks || '', placeholder: 'QC remarks' });
    const save = h('button', { class: 'btn' }, 'Save QC');
    save.onclick = () => ivDo(save, err, async () => {
      await api('POST', `/api/inv/grns/${g.id}/qc`, { qc_remarks: qrem.value, items: qcRows.map(r => ({ id: r.id, status: r.sel.value, note: r.note.value })), lines: coaTicks.map(c => ({ id: c.id, coa_ok: c.el.checked })) });
      toast('QC saved'); route();
    });
    qcBar = h('div', { class: 'card ivqcbar' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, 'Quality check'),
      h('button', { class: 'btn small ghost', onclick: () => qcRows.forEach(r => { if (!r.sel.disabled && r.sel.value === 'pending') { r.sel.value = 'accepted'; r.sel.onchange(); } }) }, 'Accept all not checked'),
      h('span', { class: 'spacer' }), h('div', { style: 'min-width:260px' }, qrem), save),
      h('p', { class: 'muted', style: 'margin:8px 0 0;font-size:13px' }, 'Accepted = can be issued. Rejected goes out of stock (back to the supplier). Hold = keep aside, decide later.'));
  }
  render(ivBack(g.kind === 'opening' ? '#/grn/opening' : '#/grn', g.kind === 'opening' ? 'Opening stock' : 'Inward (GRN)'),
    ivHead(`${g.kind === 'opening' ? 'Opening stock' : 'GRN'} ${g.doc_no}`, null, g.cancelled_at ? ivPill('cancelled') : g.kind === 'opening' ? ivPill('done') : ivPill(g.status)),
    h('div', { class: 'card' }, ivKv([['Date', dmy(g.doc_date)], ['Supplier', g.supplier_name], ['Purchase order', g.po_no || (g.kind === 'grn' ? 'without PO' : '')], ['Invoice / challan', g.invoice_no],
      ['Invoice date', dmy(g.invoice_date)], ['Vehicle', g.vehicle_no], ['Transporter', g.transporter], ['Kept at', g.location_name], ['Entered by', g.created_by_name],
      ['QC by', g.qc_by_name], ['QC remarks', g.qc_remarks], ['Remarks', g.remarks], ['Cancelled', g.cancel_reason || '']])),
    qcBar, blocks, err,
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => ivPrint('grn', g.id) }, 'Print GRN'), h('button', { class: 'btn ghost', onclick: () => ivPrint('labels', g.id) }, 'Print labels'),
      g.kind !== 'opening' && !g.cancelled_at && (canDo('qc') || canDo('grn_view')) ? h('a', { class: 'btn' + (g.status === 'qc_done' ? ' ghost' : ''), href: '#/qcr/' + g.id }, 'QC checklist & report') : null,
      g.po_id ? h('a', { class: 'btn ghost', href: '#/po-view/' + g.po_id }, 'Open ' + g.po_no) : null,
      canDo('grn_cancel') && !g.cancelled_at ? (() => { const b = h('button', { class: 'btn danger' }, 'Cancel GRN'); b.onclick = () => ivDo(b, err, async () => { const n = await ivAsk('Cancel GRN', 'Reason'); if (!n) return; await api('POST', `/api/inv/grns/${g.id}/cancel`, { reason: n }); toast('Cancelled'); route(); }); return b; })() : null));
}

// ================= RM stock =================
async function viewStock(arg) {
  const M = await ivMeta();
  if (arg && /^\d+$/.test(arg)) return viewStockMat(Number(arg));
  const loc = ivSelect(M.locations.filter(l => (l.kind === 'rm' || l.kind === 'both')).map(l => [l.id, l.name]), IV.loc || '', 'All locations', () => { IV.loc = loc.value; load(); });
  const cat = ivSelect(M.categories.map(c => [c.id, c.name]), IV.cat || '', 'All categories', () => { IV.cat = cat.value; draw(); });
  const q = h('input', { type: 'search', placeholder: 'Search material', oninput: () => draw() });
  const lowOnly = h('input', { type: 'checkbox', checked: arg === 'low', onchange: () => draw() });
  const box = h('div', {}); let rows = [], sizes = null;
  // View: by material, or size-wise and supplier-wise.
  const view = ivSelect([['mat', 'By material'], ['size', 'By size & supplier']], IV.stockView || 'mat', null, async () => { IV.stockView = view.value; if (view.value === 'size' && !sizes) await loadSizes(); draw(); });
  const loadSizes = async () => { sizes = await api('GET', '/api/inv/stock-sizes' + (loc.value ? '?location_id=' + loc.value : '')); };
  const drawSizes = () => {
    const term = q.value.toLowerCase();
    const list = sizes.filter(r => (!cat.value || r.category === (M.categories.find(c => c.id === Number(cat.value)) || {}).name) && (!term || `${r.name} ${r.size} ${r.details} ${r.supplier}`.toLowerCase().includes(term)));
    const mats = [...new Set(list.map(r => r.material_id))];
    ivSet(box, ivTable(['Material', 'Size', 'Other details', 'Supplier', 'Available', 'In QC'], mats.flatMap(mid => {
      const rs = list.filter(r => r.material_id === mid), f = rs[0];
      const tot = rs.reduce((a, r) => a + r.available, 0), totq = rs.reduce((a, r) => a + r.in_qc, 0);
      return [...rs.map((r, i) => h('tr', {}, h('td', {}, i ? '' : h('a', { href: '#/stock/' + r.material_id }, r.name)), h('td', {}, h('b', {}, r.size || '—')), h('td', { class: 'muted' }, r.details),
        h('td', {}, r.supplier), h('td', { class: 'num' }, h('b', {}, ivQ(r.available, r.unit)), r.units && ivIsPack(r.material_id) ? h('div', { class: 'muted', style: 'font-size:11px' }, ivCount(r.units, r.pkg_name) + (r.uncounted ? ` + ${r.uncounted} lot(s)` : '')) : null),
        h('td', { class: 'num muted' }, r.in_qc ? ivQ(r.in_qc, r.unit) : ''))),
        rs.length > 1 ? h('tr', { class: 'dttot' }, h('td', { colspan: 4 }, `${f.name} — total`), h('td', { class: 'num' }, ivQ(tot, f.unit)), h('td', { class: 'num' }, totq ? ivQ(totq, f.unit) : '')) : null].filter(Boolean);
    }), 'Nothing in stock.'));
  };
  const draw = () => {
    if (view.value === 'size' && sizes) return drawSizes();
    const term = q.value.toLowerCase();
    const list = rows.filter(r => (!cat.value || r.category_id === Number(cat.value)) && (!term || r.name.toLowerCase().includes(term)) && (!lowOnly.checked || r.low) && (r.available || r.in_qc || r.min_stock != null || !lowOnly.checked));
    const groups = [...new Set(list.map(r => r.category || 'No category'))];
    const avail = (r) => (ivIsPack(r.material_id) && r.uncounted ? [h('b', {}, ivQ(r.available, r.unit)), h('div', { class: 'muted', style: 'font-size:12px' },
        r.units ? `${ivCount(r.units, r.pkg_name)} + ${r.uncounted} lot${r.uncounted === 1 ? '' : 's'} from stock sheet` : `${r.uncounted} lot${r.uncounted === 1 ? '' : 's'} from stock sheet (${ivPlural(r.pkg_name, 2)} not counted)`)]
      : ivIsPack(r.material_id)
      ? [h('b', {}, ivCount(r.units, r.pkg_name)), r.part_units ? h('span', { class: 'muted', style: 'font-size:12px' }, ` (${r.part_units} part used)`) : null, h('div', { class: 'muted', style: 'font-size:12px' }, ivQ(r.available, r.unit))]
      : [h('b', {}, ivQ(r.available, r.unit)), r.units ? h('div', { class: 'muted', style: 'font-size:12px' }, `${r.units} lot${r.units === 1 ? '' : 's'}`) : null]);
    ivSet(box, ivTable(['Material', 'Available', 'In QC', 'Counted in', 'Min stock', ''], groups.flatMap(gn => [h('tr', { class: 'ivgrp' }, h('td', { colspan: 6 }, gn)),
      ...list.filter(r => (r.category || 'No category') === gn).map(r => h('tr', { class: r.low ? 'ivlow' : '' },
        h('td', {}, h('a', { href: '#/stock/' + r.material_id }, r.name), r.low ? h('span', { class: 'pill st-cancelled', style: 'text-decoration:none;margin-left:6px' }, 'Low') : null),
        h('td', { class: 'num' }, r.available || r.units ? avail(r) : h('span', { class: 'muted' }, '0')), h('td', { class: 'num muted' }, r.in_qc ? ivQ(r.in_qc, r.unit) : ''),
        h('td', { class: 'num muted' }, ivIsPack(r.material_id) ? r.pkg_name + (ivMat(r.material_id).pkg_wt ? ` of ~${ivNum(ivMat(r.material_id).pkg_wt)} ${r.unit}` : '') : r.unit), h('td', { class: 'num muted' }, r.min_stock != null ? ivQ(r.min_stock, r.unit) : ''),
        h('td', { class: 'num' }, h('a', { class: 'btn small ghost', href: '#/stock/' + r.material_id }, ivIsPack(r.material_id) ? ivPlural(r.pkg_name, 2).replace(/^./, x => x.toUpperCase()) : 'Lots'))))]), 'No material.'));
  };
  const load = async () => { rows = await api('GET', '/api/inv/stock' + (loc.value ? '?location_id=' + loc.value : '')); if (view.value === 'size') await loadSizes(); else sizes = null; draw(); };
  const xls = h('button', { class: 'btn ghost' }, '⬇ Excel');
  xls.onclick = () => ivDo(xls, ivErr(), async () => {
    const items = await api('GET', '/api/inv/items?status=in_stock' + (loc.value ? '&location_id=' + loc.value : ''));
    const sz = await api('GET', '/api/inv/stock-sizes' + (loc.value ? '?location_id=' + loc.value : ''));
    await ivExcel(`RM stock ${dmy(today())}.xlsx`, [['Summary', [['Category', 'Material', 'Unit', 'Available', 'In QC', 'Counted in', 'Count available', 'Part used', 'Min stock'], ...rows.filter(r => r.available || r.in_qc).map(r => [r.category, r.name, r.unit, r.available, r.in_qc, r.pkg_name, r.units, r.part_units, r.min_stock])]],
      ['Size & supplier', [['Category', 'Material', 'GSM', 'Width mm', 'Other details', 'Supplier', 'Available', 'In QC', 'Unit', 'Count'], ...sz.map(r => [r.category, r.name, r.gsm, r.width, r.details, r.supplier, r.available, r.in_qc, r.unit, r.units])]],
      ['Roll-wise', [['Code', 'Material', 'Lot', 'Roll/Bag/Box no.', 'Supplier', 'GRN', 'Received', 'Location', 'QC', 'Balance', 'Unit', 'Details'],
        ...items.map(i => { const c = ivCatOfMat(i.material_id); return [i.code, i.material_name, i.lot_no, i.pkg_no, i.supplier_name, i.grn_no, i.grn_date, i.location_name, i.qc_status, i.balance, i.unit, [ivAttrsText(c.fields, i.lot_attrs, 'lot'), ivAttrsText(c.fields, i.attrs, 'pkg')].filter(Boolean).join(' · ')]; })]]]);
  });
  render(ivHead('RM stock', 'Accepted material that can be issued. Click a material to see its rolls / bags / boxes.',
      canDo('stock_move') ? h('a', { class: 'btn ghost', href: '#/grn-new/opening' }, '+ Opening stock') : null, canDo('stock_move') ? h('a', { class: 'btn ghost', href: '#/smove-new/transfer' }, 'Transfer') : null, xls),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'width:190px' }, view), h('div', { style: 'width:200px' }, loc), h('div', { style: 'width:220px' }, cat), h('div', { style: 'width:220px' }, q),
      h('label', { class: 'ivinc' }, lowOnly, ' Only below minimum')), box));
  await load();
}
async function viewStockMat(mid) {
  const M = await ivMeta(); const m = ivMat(mid), c = ivCatOfMat(mid), U = ivUnit(mid), pack = ivIsPack(mid);
  const st = ivSelect([['available', 'Available (QC accepted)'], ['in_stock', 'All in stock (incl. QC)'], ['all', 'Everything, incl. used up']], 'available', null, () => load());
  const box = h('div', {}), sel = new Set();
  const keyLot = c.fields.filter(f => f.per === 'lot' && ['gsm', 'width', 'grade', 'type', 'nw_type', 'glue_type', 'dtex', 'brand'].includes(f.key));
  const load = async () => {
    const rows = await api('GET', `/api/inv/items?material_id=${mid}&status=${st.value}`);
    sel.clear();
    const tot = rows.reduce((a, r) => a + r.balance, 0);
    ivSet(box, ivTable(['', 'Code', (pack ? U : 'Lot') + ' no.', 'Lot', ...keyLot.map(f => f.label), 'Supplier', 'Received', 'Age (days)', 'Location', 'QC', 'Balance'], rows.map(r => h('tr', {},
      h('td', {}, h('input', { type: 'checkbox', onchange: (e) => (e.target.checked ? sel.add(r.id) : sel.delete(r.id)) })),
      h('td', {}, h('a', { href: '#/item/' + r.id }, r.code)), h('td', {}, r.pkg_no, Number(r.pkg_count) > 1 ? h('span', { class: 'muted' }, ` (${ivNum(r.pkg_count)})`) : null), h('td', {}, r.lot_no),
      keyLot.map(f => h('td', {}, ivFieldText(f, r.lot_attrs[f.key]))), h('td', {}, r.supplier_name), h('td', {}, dmy(r.grn_date)),
      h('td', { class: 'num' }, r.grn_date ? Math.round((Date.parse(today()) - Date.parse(r.grn_date)) / 864e5) : ''), h('td', {}, r.location_name), h('td', {}, ivPill(r.qc_status)),
      h('td', { class: 'num' }, h('b', {}, ivQ(r.balance, m.unit)), pack && r.balance > 0 && Number(r.pkg_count) > 0 ? h('div', { class: 'muted', style: 'font-size:11px' },
        Number(r.pkg_count) !== 1 || r.pkgs_left < 0.995 ? `${ivCount(r.pkgs_left, U)}${r.pkgs_left % 1 > 0.005 ? ' (part)' : ''}` : '') : null))).concat(rows.length ? [h('tr', { class: 'dttot' },
        h('td', { colspan: 8 + keyLot.length }, pack && rows.every(r => Number(r.pkg_count) > 0) ? `${ivCount(rows.reduce((a, r) => a + Math.ceil(r.pkgs_left - 1e-6), 0), U)}${rows.some(r => r.pkgs_left % 1 > 0.005) ? `, ${rows.filter(r => r.pkgs_left % 1 > 0.005).length} part used` : ''}` : `${rows.length} lots`),
        h('td', { class: 'num' }, ivQ(tot, m.unit)))] : []),
    'Nothing in stock.'));
  };
  render(ivBack('#/stock', 'RM stock'), ivHead(m.name, `${c.name} · counted in ${pack ? ivPlural(U, 2) : m.unit}, weighed in ${m.unit}. Tick rows to print labels.`,
      h('button', { class: 'btn ghost', onclick: () => { if (!sel.size) return toast('Tick the rows first', true); ivPrint('labels', 0, '&items=' + [...sel].join(',')); } }, 'Print labels'),
      canDo('stock_move') ? h('a', { class: 'btn ghost', href: '#/smove-new/adjust-' + mid }, 'Physical count') : null),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'width:260px' }, st)), box));
  await load();
}
async function viewItem(id) {
  await ivMeta();
  const i = await api('GET', '/api/inv/items/' + id);
  const refLink = (l) => l.ref_type === 'rm_issue' || l.ref_type === 'rm_return' ? h('a', { href: '#/move/' + l.ref_id }, l.ref_no)
    : ['grn', 'opening', 'qc_reject'].includes(l.ref_type) ? h('a', { href: '#/grn-view/' + l.ref_id }, l.ref_no) : h('a', { href: '#/smove-view/' + l.ref_id }, l.ref_no);
  const what = { grn: 'Received (GRN)', opening: 'Opening stock', qc_reject: 'QC rejected', rm_issue: 'Issued to machine', rm_return: 'Returned from machine', split_out: 'Part moved', split_in: 'Part moved in', adjust: 'Adjustment', issue: 'Issued to machine', return: 'Returned from machine' };
  let run = 0;
  render(ivBack('#/stock/' + i.material_id, i.material_name), ivHead(`${i.code}`, `${i.material_name} · ${i.category || ''}`, ivPill(i.qc_status),
      h('button', { class: 'btn ghost', onclick: () => ivPrint('labels', 0, '&items=' + i.id) }, 'Print label')),
    h('div', { class: 'kpirow' }, h('div', { class: 'kpi' }, h('span', {}, 'Balance'), h('b', {}, ivQ(i.balance, i.unit)), h('small', {}, `${ivIsPack(i.material_id) && Number(i.pkg_count) > 0 ? ivCount(i.pkgs_left, i.pkg_name) + ' left · ' : ''}received ${ivQ(i.qty_in, i.unit)}${ivIsPack(i.material_id) && Number(i.pkg_count) > 0 ? ' in ' + ivCount(Number(i.pkg_count), i.pkg_name) : ''}`)),
      h('div', { class: 'kpi' }, h('span', {}, 'Location'), h('b', { style: 'font-size:20px' }, i.location_name || '—'), h('small', {}, i.parent_code ? 'part of ' + i.parent_code : ''))),
    h('div', { class: 'card' }, ivKv([[i.pkg_name + ' no.', i.pkg_no], ['Count', Number(i.pkg_count) > 1 ? ivNum(i.pkg_count) : ''], ['Lot / batch', i.lot_no], ['Supplier', i.supplier_name],
      [i.grn_kind === 'opening' ? 'Opening entry' : 'GRN', i.grn_no], ['Received', dmy(i.grn_date)], ['Invoice', i.invoice_no], ['Mfg date', dmy(i.mfg_date)], ['Expiry', dmy(i.exp_date)],
      ...i.fields.map(f => [f.label, ivFieldText(f, f.per === 'pkg' ? i.attrs[f.key] : i.lot_attrs[f.key])]), ['QC', i.qc_note ? `${i.qc_status} · ${i.qc_note}` : ''], ['QC by', i.qc_by_name],
      ['Parts moved to', i.children.map(c => c.code).join(', ')]]),
      i.coa_file_id ? h('p', {}, h('a', { href: '/api/inv/files/' + i.coa_file_id, target: '_blank' }, '📄 COA copy')) : null),
    h('div', { class: 'card' }, h('h2', {}, 'Ledger'), ivTable(['Date', 'What', 'Document', 'Production order', 'Qty', 'Balance'], i.ledger.map(l => { run += l.qty; return h('tr', {},
      h('td', {}, dmy(l.doc_date)), h('td', {}, what[l.ref_type] || l.ref_type, l.note && !/^order /.test(l.note) ? h('div', { class: 'muted', style: 'font-size:11px' }, l.note) : null), h('td', {}, refLink(l)),
      h('td', {}, l.order ? h('a', { href: '#/slip/' + l.order.id }, `${l.order.slip_no} · ${l.order.machine || ''}`) : ''),
      h('td', { class: 'num', style: l.qty < 0 ? 'color:var(--danger)' : 'color:var(--ok)' }, (l.qty > 0 ? '+' : '') + ivNum(l.qty, 3)), h('td', { class: 'num' }, ivNum(run, 3))); }))));
}

// ================= Purchase register =================
async function viewPreg() {
  const M = await ivMeta();
  const t = today();
  const from = h('input', { type: 'date', value: IV.pregFrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: IV.pregTo || t });
  const cat = ivSelect(M.categories.map(c => [c.id, c.name]), IV.pregCat || '', 'All categories (choose one to see its columns)');
  const sup = ivSelect(M.suppliers.map(s => [s.id, s.name]), '', 'All suppliers');
  const qc = ivSelect([['accepted', 'QC accepted'], ['rejected', 'Rejected'], ['pending', 'Waiting for QC']], 'accepted', 'Any QC status');
  const mode = ivSelect([['roll', 'Roll to roll'], ['lot', 'Combined (one row per lot)']], IV.pregMode || 'roll');
  const box = h('div', {}); let data = [], cols = [];
  const build = () => {
    const c = cat.value ? ivCat(Number(cat.value)) : null;
    const lotF = c ? c.fields.filter(f => f.per === 'lot') : [], pkgF = c ? c.fields.filter(f => f.per === 'pkg') : [];
    const base = [['GRN', r => r.grn_no], ['Date', r => dmy(r.grn_date)], ['Supplier', r => r.supplier_name], ['Invoice', r => r.invoice_no], ['PO', r => r.po_no || ''], ['Material', r => r.material_name],
      ['Lot', r => r.lot_no], ...(c && c.show_mfg ? [['Mfg date', r => dmy(r.mfg_date)]] : []), ...(c && c.show_exp ? [['Expiry', r => dmy(r.exp_date)]] : []),
      ...lotF.map(f => [f.label + (f.unit ? ` (${f.unit})` : ''), r => ivFieldText({ ...f, unit: '' }, r.lot_attrs[f.key])]), ...(c ? [] : [['Details', r => ivAttrsText(ivCat(r.category_id).fields, r.lot_attrs, 'lot')]])];
    if (mode.value === 'roll') {
      cols = [...base, ['Code', r => r.code], [(c ? c.pkg_name : 'Roll/Bag/Box') + ' no.', r => r.pkg_no], ['Count', r => Number(r.pkg_count)],
        ...pkgF.map(f => [f.label + (f.unit ? ` (${f.unit})` : ''), r => ivFieldText({ ...f, unit: '' }, r.attrs[f.key])]), ['Qty', r => r.qty_in], ['Unit', r => r.unit], ['QC', r => r.qc_status], ['Balance', r => r.balance], ['COA', r => (r.coa_ok ? 'Yes' : '')]];
      return data;
    }
    const lots = new Map();
    for (const r of data) { if (!lots.has(r.grn_line_id)) lots.set(r.grn_line_id, { ...r, n: 0, qty: 0, acc: 0, rej: 0, bal: 0 }); const x = lots.get(r.grn_line_id); x.n += Number(r.pkg_count) || 1; x.qty += r.qty_in; x.bal += r.balance; if (r.qc_status === 'accepted') x.acc += r.qty_in; if (r.qc_status === 'rejected') x.rej += r.qty_in; }
    cols = [...base, [c ? ivPlural(c.pkg_name, 2).replace(/^./, x => x.toUpperCase()) : 'Count', r => r.n], ['Qty received', r => +r.qty.toFixed(3)], ['Accepted', r => +r.acc.toFixed(3)], ['Rejected', r => +r.rej.toFixed(3)], ['Unit', r => r.unit],
      ...(canDo('po_view') ? [['Rate', r => r.rate], ['Amount', r => (r.rate ? +(r.acc * r.rate).toFixed(2) : '')]] : []), ['Balance', r => +r.bal.toFixed(3)], ['COA', r => (r.coa_ok ? 'Yes' : '')]];
    return [...lots.values()];
  };
  const draw = () => {
    const rows = build();
    const numIdx = new Set(cols.map((c, i) => (/^(Qty|Count|Balance|Accepted|Rejected|Rate|Amount|.*s$)/.test(c[0]) && !['Details', 'Rolls'].includes(c[0]) ? i : -1)));
    const sumCol = cols.findIndex(c => c[0] === 'Qty' || c[0] === 'Qty received');
    const total = rows.reduce((a, r) => a + Number(cols[sumCol][1](r) || 0), 0);
    ivSet(box, h('p', { class: 'muted' }, `${rows.length} rows · total ${ivNum(total, 3)}`), h('div', { class: 'tablewrap' }, h('table', { class: 't ivreg' },
      h('thead', {}, h('tr', {}, cols.map(c => h('th', {}, c[0])))),
      h('tbody', {}, rows.length ? rows.map(r => h('tr', {}, cols.map((c, i) => { const v = c[1](r); return h('td', { class: numIdx.has(i) && typeof v === 'number' ? 'num' : '' }, c[0] === 'Code' ? h('a', { href: '#/item/' + r.id }, v) : c[0] === 'QC' ? ivPill(v) : typeof v === 'number' ? ivNum(v, 3) : v); })))
        : [h('tr', {}, h('td', { class: 'empty', colspan: cols.length }, 'Nothing in these dates.'))]))));
  };
  const load = async () => {
    IV.pregFrom = from.value; IV.pregTo = to.value; IV.pregCat = cat.value; IV.pregMode = mode.value;
    data = await api('GET', `/api/inv/register?from=${from.value}&to=${to.value}&category_id=${cat.value}&supplier_id=${sup.value}&qc=${qc.value}`); draw();
  };
  [from, to, cat, sup, qc].forEach(x => x.addEventListener('change', load)); mode.addEventListener('change', () => { IV.pregMode = mode.value; draw(); });
  const xls = h('button', { class: 'btn ghost' }, '⬇ Excel');
  xls.onclick = () => ivDo(xls, ivErr(), async () => { const rows = build(); await ivExcel(`Purchase register ${dmy(from.value)} to ${dmy(to.value)}.xlsx`, [[mode.value === 'roll' ? 'Roll to roll' : 'Combined', [cols.map(c => c[0]), ...rows.map(r => cols.map(c => c[1](r)))]]]); });
  render(ivHead('Purchase register', 'Everything received, with the details of each category. Roll to roll or combined; download as Excel or print as PDF.', xls, h('button', { class: 'btn ghost', onclick: () => window.print() }, 'Print / PDF')),
    h('div', { class: 'card noprint' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to), h('label', { class: 'f', style: 'grid-column:span 2' }, 'Category', cat),
      h('label', { class: 'f' }, 'Supplier', sup), h('label', { class: 'f' }, 'QC', qc), h('label', { class: 'f' }, 'Show', mode))),
    h('div', { class: 'card' }, box));
  await load();
}

// ================= Transfers and adjustments =================
async function viewSmove() {
  await ivMeta();
  const rows = await api('GET', '/api/inv/docs?kind=transfer,adjust');
  const err = ivErr();
  render(ivHead('Transfers & adjustments', 'Moving rolls between stores and correcting stock after a physical count.',
      canDo('stock_move') ? h('a', { class: 'btn', href: '#/smove-new/transfer' }, '+ Transfer') : null, canDo('stock_move') ? h('a', { class: 'btn ghost', href: '#/smove-new/adjust' }, '+ Physical count / adjustment') : null),
    h('div', { class: 'card' }, ivTable(['No.', 'Date', 'Type', 'From → To / Reason', 'Lines', 'By', 'Status', ''], rows.map(r => h('tr', {},
      h('td', {}, h('a', { href: '#/smove-view/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)), h('td', {}, r.kind === 'transfer' ? 'Transfer' : 'Adjustment'),
      h('td', {}, r.kind === 'transfer' ? `${r.from_name || 'several'} → ${r.to_name}` : r.reason), h('td', { class: 'num' }, r.line_count), h('td', {}, r.created_by_name),
      h('td', {}, ivPill(r.status)), h('td', { class: 'num' }, h('a', { class: 'btn small ghost', href: '#/smove-view/' + r.id }, 'Open')))), 'Nothing yet.')), err);
}
async function viewSmoveNew(arg) {
  const M = await ivMeta();
  const adjust = /^adjust/.test(arg || '');
  const mid0 = adjust && /^adjust-\d+$/.test(arg) ? Number(arg.slice(7)) : '';
  const mat = ivMatSelect(mid0, () => load());
  const locs = M.locations.filter(l => l.active && (l.kind === 'rm' || l.kind === 'both'));
  const from = ivSelect(locs.map(l => [l.id, l.name]), '', 'Any location', () => load());
  const to = ivSelect(locs.map(l => [l.id, l.name]), (locs.find(l => l.name === 'Production floor') || {}).id || '', '— choose —');
  const reason = h('input', { placeholder: adjust ? 'e.g. Physical count on 10-12-2026 (required)' : 'Optional' });
  const box = h('div', {}), err = ivErr(); let inputs = [];
  const load = async () => {
    if (!mat.value) { ivSet(box, h('p', { class: 'muted' }, 'Choose a material.')); return; }
    const rows = await api('GET', `/api/inv/items?material_id=${mat.value}&status=in_stock${from.value ? '&location_id=' + from.value : ''}`);
    const u = ivMat(Number(mat.value)).unit;
    inputs = rows.map(r => ({ r, cb: adjust ? null : h('input', { type: 'checkbox' }), q: h('input', { type: 'number', step: 'any', min: 0, style: 'width:110px', placeholder: adjust ? 'counted' : 'all' }), rk: adjust ? h('input', { style: 'width:150px' }) : null }));
    ivSet(box, ivTable([adjust ? null : '', 'Code', 'No.', 'Lot', 'Location', 'QC', 'Balance', adjust ? 'Counted qty' : 'Qty to move (blank = all)', adjust ? 'Remarks' : null].filter(x => x !== null),
      inputs.map(x => h('tr', {}, x.cb ? h('td', {}, x.cb) : null, h('td', {}, x.r.code), h('td', {}, x.r.pkg_no), h('td', {}, x.r.lot_no), h('td', {}, x.r.location_name), h('td', {}, ivPill(x.r.qc_status)),
        h('td', { class: 'num' }, ivQ(x.r.balance, u)), h('td', {}, x.q), x.rk ? h('td', {}, x.rk) : null)), 'Nothing in stock.'));
  };
  const save = h('button', { class: 'btn' }, adjust ? 'Save adjustment' : 'Save transfer');
  save.onclick = () => ivDo(save, err, async () => {
    const r = adjust ? await api('POST', '/api/inv/adjust', { reason: reason.value, items: inputs.filter(x => x.q.value !== '').map(x => ({ id: x.r.id, counted: x.q.value, remarks: x.rk.value })) })
      : await api('POST', '/api/inv/transfer', { to_location_id: to.value, reason: reason.value, items: inputs.filter(x => x.cb.checked).map(x => ({ id: x.r.id, qty: x.q.value })) });
    toast('Saved'); location.hash = '#/smove-view/' + r.id;
  });
  render(ivBack('#/smove', 'Transfers & adjustments'), h('h1', {}, adjust ? 'Physical count / adjustment' : 'Transfer'),
    h('p', { class: 'sub' }, adjust ? 'Write the counted quantity for the rolls that differ. Without “approve adjustments” access it waits for approval.' : 'Tick the rolls to move. Part of a lot (e.g. 10 of 40 bags) becomes a new code at the new place.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f', style: 'grid-column:span 2' }, 'Material', mat), h('label', { class: 'f' }, adjust ? 'Location' : 'From', from),
      adjust ? null : h('label', { class: 'f' }, 'To *', to), h('label', { class: 'f' }, adjust ? 'Reason *' : 'Remarks', reason))),
    h('div', { class: 'card' }, box), err, h('div', { class: 'row' }, save));
  await load();
}
async function viewSmoveView(id) {
  await ivMeta();
  const d = await api('GET', '/api/inv/docs/' + id);
  const err = ivErr();
  if (d.kind === 'issue' || d.kind === 'return') return ivDirectView(d);
  const decide = (ok) => { const b = h('button', { class: 'btn ' + (ok ? '' : 'danger') }, ok ? 'Approve' : 'Reject'); b.onclick = () => ivDo(b, err, async () => { const n = ok ? '' : await ivAsk('Reject adjustment', 'Reason'); if (!ok && !n) return; await api('POST', `/api/inv/docs/${d.id}/decide`, { action: ok ? 'approve' : 'reject', note: n }); toast('Saved'); route(); }); return b; };
  render(ivBack('#/smove', 'Transfers & adjustments'), ivHead(`${d.kind === 'transfer' ? 'Transfer' : 'Adjustment'} ${d.doc_no}`, null, ivPill(d.status)),
    h('div', { class: 'card' }, ivKv([['Date', dmy(d.doc_date)], ['From', d.from_name], ['To', d.to_name], [d.kind === 'adjust' ? 'Reason' : 'Remarks', d.reason], ['By', d.created_by_name], ['Decided by', d.decided_by_name], ['Note', d.decision_note]])),
    h('div', { class: 'card' }, ivTable(['Code', 'Material', 'No.', d.kind === 'adjust' ? 'Change' : 'Qty moved', d.kind === 'transfer' ? 'New code' : 'Remarks'], d.lines.map(l => h('tr', {},
      h('td', {}, h('a', { href: '#/item/' + l.stock_item_id }, l.code)), h('td', {}, l.material_name), h('td', {}, l.pkg_no), h('td', { class: 'num' }, (d.kind === 'adjust' && l.qty > 0 ? '+' : '') + ivQ(l.qty, l.unit)),
      h('td', {}, d.kind === 'transfer' ? (l.new_code ? h('a', { href: '#/item/' + l.new_item_id }, l.new_code) : 'whole moved') : l.remarks))))),
    err, d.status === 'pending' && canDo('stock_approve') ? h('div', { class: 'row' }, decide(true), decide(false)) : null);
}

// ================= Masters: suppliers, locations, materials, RM categories, settings =================
async function viewInvMasters(tab) {
  const M = await ivMeta(true);
  tab = ['suppliers', 'locations', 'materials', 'categories', 'settings'].includes(tab) ? tab : (tab && tab.startsWith('cat-') ? 'categories' : 'suppliers');
  const err = ivErr();
  const tabs = ivTabs([['suppliers', 'Suppliers', '#/inv-masters/suppliers'], ['locations', 'Locations / godowns', '#/inv-masters/locations'], ['materials', 'Materials', '#/inv-masters/materials'],
    ['categories', 'RM categories & fields', '#/inv-masters/categories'], ['settings', 'Settings', '#/inv-masters/settings']], tab);
  const saveBtn = (fn, label = 'Save') => { const b = h('button', { class: 'btn small ghost' }, label); b.onclick = () => ivDo(b, err, async () => { await fn(); toast('Saved'); }); return b; };
  let content;
  if (tab === 'suppliers') {
    const list = await api('GET', '/api/inv/suppliers');
    const nn = h('input', { placeholder: 'Supplier name' }), ng = h('input', { placeholder: 'GSTIN' }), nc = h('input', { placeholder: 'Contact person' }), np = h('input', { placeholder: 'Phone' });
    content = [h('div', { class: 'card' }, h('h2', {}, 'Add supplier'), h('div', { class: 'grid' }, nn, ng, nc, np, saveBtn(async () => { await api('POST', '/api/inv/suppliers', { name: nn.value, gstin: ng.value, contact: nc.value, phone: np.value }); route(); }, 'Add'))),
      h('div', { class: 'card' }, ivTable(['Vendor code', 'Name', 'GSTIN', 'Contact', 'Phone', 'Email', 'Address', 'Status', ''], list.map(s => {
        const f = Object.fromEntries(['name', 'gstin', 'contact', 'phone', 'email', 'address'].map(k => [k, h('input', { value: s[k] || '' })]));
        return h('tr', {}, h('td', {}, h('b', {}, s.vendor_code || '')), Object.values(f).map(x => h('td', {}, x)), h('td', {}, s.active ? h('span', { class: 'pill' }, 'Active') : h('span', { class: 'pill off' }, 'Hidden')),
          h('td', { style: 'white-space:nowrap' }, saveBtn(() => api('PUT', '/api/inv/suppliers/' + s.id, Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value])))), ' ',
            saveBtn(async () => { await api('PUT', '/api/inv/suppliers/' + s.id, { active: !s.active }); route(); }, s.active ? 'Hide' : 'Show')));
      }), 'No suppliers yet.'))];
  } else if (tab === 'locations') {
    const kinds = [['rm', 'Raw material'], ['fg', 'Finished goods'], ['both', 'Both'], ['hold', 'Packing hold'], ['bale', 'Bale area'], ['sell', 'Selling area'], ['yard', 'Scrap yard']];
    const nn = h('input', { placeholder: 'e.g. Godown No. 15' }), nk = ivSelect(kinds, 'fg');
    content = [h('div', { class: 'card' }, h('h2', {}, 'Add location'), h('div', { class: 'row' }, h('div', { style: 'flex:1' }, nn), h('div', { style: 'width:180px' }, nk), saveBtn(async () => { await api('POST', '/api/inv/locations', { name: nn.value, kind: nk.value }); route(); }, 'Add'))),
      h('div', { class: 'card' }, ivTable(['Name', 'Keeps', 'Status', ''], M.locations.map(l => { const n = h('input', { value: l.name }), k = ivSelect(kinds, l.kind);
        return h('tr', {}, h('td', {}, n), h('td', { style: 'width:200px' }, k), h('td', {}, l.active ? h('span', { class: 'pill' }, 'Active') : h('span', { class: 'pill off' }, 'Hidden')),
          h('td', { style: 'white-space:nowrap' }, saveBtn(() => api('PUT', '/api/inv/locations/' + l.id, { name: n.value, kind: k.value })), ' ', saveBtn(async () => { await api('PUT', '/api/inv/locations/' + l.id, { active: !l.active }); route(); }, l.active ? 'Hide' : 'Show'))); })))];
  } else if (tab === 'materials') {
    const cats = M.categories.map(c => [c.id, c.name]);
    const nn = h('input', { placeholder: 'New material name' }), nu = ivSelect([['kg', 'kg'], ['pcs', 'pcs'], ['mtr', 'mtr'], ['roll', 'roll']], 'kg'), nc = ivSelect(cats, '', '— category —');
    content = [h('div', { class: 'card' }, h('h2', {}, 'Add material'), h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:220px' }, nn), h('div', { style: 'width:100px' }, nu), h('div', { style: 'width:240px' }, nc),
      saveBtn(async () => { await api('POST', '/api/inv/materials', { name: nn.value, unit: nu.value, category_id: nc.value }); route(); }, 'Add')),
      h('p', { class: 'muted', style: 'font-size:13px;margin-bottom:0' }, 'Names and units are also kept under Masters & admin → Materials (the same list used by the BOM).')),
      h('div', { class: 'card' }, h('p', { class: 'muted', style: 'margin-top:0;font-size:13px' }, 'Weight (kg) stays the unit for BOM, indents, POs and issue slips. "Counted in" is how stock is counted on the GRN, labels and stock screens (rolls, bags, boxes …); blank = the category’s unit. "Qty in one" (e.g. 25 kg in a SAP bag, 400 kg in a roll) works out about how many rolls / bags an indent or PO is.'),
        h('p', { class: 'muted', style: 'font-size:13px' }, '"Extra limit" is the most that may be issued above the BOM need of a shift allotment (e.g. glue 5 kg, pulp 1000 kg, nonwoven 50 kg); more needs approval. Blank = no limit set. "Packing material" marks pouches, inner pouches and outer bags, kept in kg and pcs.'),
        ivTable(['Material', 'Unit', 'RM category', 'Counted in', 'Qty in one', 'Minimum stock', 'Extra limit', 'Packing material', ''], M.materials.filter(m => m.active).map(m => {
        const lim = h('input', { type: 'number', step: 'any', min: 0, value: m.extra_limit ?? '', style: 'width:90px', placeholder: m.unit });
        const pmk = ivSelect([['pouch', 'Pouch'], ['inner', 'Inner pouch'], ['outer', 'Outer bag'], ['tape', 'Tape'], ['other', 'Other packing']], m.pm_kind || '', '—');
        const c = ivSelect(cats, m.category_id || '', '— none —'), mn = h('input', { type: 'number', step: 'any', min: 0, value: m.min_stock ?? '', style: 'width:110px' });
        const catUnit = () => (M.categories.find(x => x.id === Number(c.value)) || {}).pkg_name || 'Lot';
        const su = ivSelect((M.stock_units || []).map(u => [u, u]), m.stock_unit || '', `As category (${catUnit()})`);
        c.addEventListener('change', () => { su.options[0].textContent = `As category (${catUnit()})`; });
        const wt = h('input', { type: 'number', step: 'any', min: 0, value: m.pkg_wt ?? '', style: 'width:90px', placeholder: m.unit });
        return h('tr', {}, h('td', {}, m.name), h('td', {}, m.unit), h('td', { style: 'width:230px' }, c), h('td', { style: 'width:190px' }, su), h('td', { style: 'white-space:nowrap' }, wt, ' ', h('span', { class: 'muted' }, m.unit)), h('td', {}, mn),
          h('td', {}, lim), h('td', { style: 'width:150px' }, pmk),
          h('td', {}, saveBtn(async () => { await api('PUT', '/api/inv/materials/' + m.id, { category_id: c.value, min_stock: mn.value, stock_unit: su.value, pkg_wt: wt.value, extra_limit: lim.value, pm_kind: pmk.value }); IV.meta = null; })));
      })))];
  } else if (tab === 'categories') {
    const cur = M.categories.find(c => 'cat-' + c.id === location.hash.split('/')[2]) || null;
    content = [h('div', { class: 'ivcats' }, h('div', { class: 'card ivcatlist' }, h('h2', {}, 'Categories'), M.categories.map(c => h('a', { href: '#/inv-masters/cat-' + c.id, class: cur && cur.id === c.id ? 'on' : '' },
      c.name, h('small', {}, `${c.fields.length} fields · per ${c.pkg_name.toLowerCase()}`))), h('a', { href: '#/inv-masters/cat-new', class: location.hash.endsWith('cat-new') ? 'on' : '' }, '+ New category')),
      ivCatEditor(cur, location.hash.endsWith('cat-new'), err))];
  } else {
    const strict = h('input', { type: 'checkbox', checked: M.settings.issue_from_stock === '1' });
    const allot = h('input', { type: 'checkbox', checked: M.settings.issue_against_allotment === '1' });
    const terms = h('textarea', { style: 'min-height:90px' }); terms.value = M.settings.po_terms || '';
    content = [h('div', { class: 'card' }, h('h2', {}, 'Issue slips'), h('label', { class: 'ivinc' }, strict, ' Issue only from stock: every issue line must name the roll(s) it comes from'),
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Leave it off until the opening stock is entered; until then the Roll / Lot box can hold any text.'),
      h('label', { class: 'ivinc' }, allot, ' Issue to machine only against a shift allotment (approved by the GM Operations)'),
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Switch on when planning is in use. The issue is then checked against the BOM need of that shift and the extra limit of each material.'),
      h('h2', { style: 'margin-top:18px' }, 'Terms printed on every purchase order'), terms,
      h('div', { style: 'margin-top:12px' }, saveBtn(() => api('PUT', '/api/inv/settings', { issue_from_stock: strict.checked, issue_against_allotment: allot.checked, po_terms: terms.value }))))];
  }
  render(h('h1', {}, 'Suppliers & setup'), h('p', { class: 'sub' }, 'Lists used by Purchase & Inventory.'), tabs, err, content);
}
function ivCatEditor(c, isNew, err) {
  if (!c && !isNew) return h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Choose a category to see and change its fields.'));
  const name = h('input', { value: c ? c.name : '' }), pkg = h('input', { value: c ? c.pkg_name : 'Roll', list: 'ivpkgs' });
  const mfg = h('input', { type: 'checkbox', checked: c ? !!c.show_mfg : true }), exp = h('input', { type: 'checkbox', checked: c ? !!c.show_exp : false });
  const body = h('tbody', {}), rows = [];
  const TYPES = [['text', 'Text'], ['number', 'Number'], ['date', 'Date'], ['select', 'Choose one'], ['multi', 'Choose many'], ['yesno', 'Yes / No']];
  const add = (f = { type: 'text', per: 'lot' }) => {
    const r = { key: f.key, label: h('input', { value: f.label || '' }), type: ivSelect(TYPES, f.type), per: ivSelect([['lot', 'Once per lot'], ['pkg', 'Each roll / bag / box']], f.per),
      opts: h('input', { value: (f.options || []).join(', '), placeholder: 'Choices, comma separated' }), unit: h('input', { value: f.unit || '', style: 'width:60px' }),
      req: h('input', { type: 'checkbox', checked: !!f.req }),
      src: ivSelect([['sku', 'Brand / SKU list'], ['producer', 'Producer master'], ['material', 'Our product names (materials)']], f.source || '', 'Choices typed here') };
    const showOpts = () => { const ch = ['select', 'multi'].includes(r.type.value); r.src.disabled = !ch; r.opts.disabled = !ch || !!r.src.value; };
    r.type.onchange = showOpts; r.src.onchange = showOpts; showOpts();
    r.tr = h('tr', {}, h('td', {}, r.label), h('td', {}, r.type), h('td', {}, r.src, r.opts), h('td', {}, r.unit), h('td', {}, r.per), h('td', { style: 'text-align:center' }, r.req),
      h('td', { style: 'white-space:nowrap' }, h('button', { class: 'btn small ghost', onclick: () => { const i = rows.indexOf(r); if (i > 0) { rows.splice(i, 1); rows.splice(i - 1, 0, r); body.insertBefore(r.tr, rows[i].tr); } } }, '↑'),
        h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕')));
    rows.push(r); body.append(r.tr);
  };
  (c ? c.fields : []).forEach(add);
  const save = h('button', { class: 'btn' }, 'Save category');
  save.onclick = () => ivDo(save, err, async () => {
    const b = { name: name.value, pkg_name: pkg.value, show_mfg: mfg.checked, show_exp: exp.checked,
      fields: rows.map(r => ({ key: r.key, label: r.label.value, type: r.type.value, per: r.per.value, unit: r.unit.value, req: r.req.checked, source: ['select', 'multi'].includes(r.type.value) && r.src.value ? r.src.value : undefined, options: r.opts.value })) };
    if (c) await api('PUT', '/api/inv/categories/' + c.id, b); else { const r = await api('POST', '/api/inv/categories', b); location.hash = '#/inv-masters/cat-' + r.id; }
    IV.meta = null; toast('Category saved'); route();
  });
  return h('div', { class: 'card' }, h('h2', {}, c ? c.name : 'New category'),
    h('datalist', { id: 'ivpkgs' }, ['Roll', 'Bag', 'Box', 'Bundle', 'Drum', 'Lot'].map(x => h('option', { value: x }))),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Name', name), h('label', { class: 'f' }, 'Counted as (Roll, Bag, Box …)', pkg),
      h('label', { class: 'ivinc' }, mfg, ' Ask manufacturing date'), h('label', { class: 'ivinc' }, exp, ' Ask expiry date')),
    h('p', { class: 'muted', style: 'font-size:13px' }, 'Always asked: supplier, lot no., ' + 'roll / bag / box no., quantity, COA copy. Add the other details below. "Once per lot" is written once for the whole lot; "Each roll" gets a column in the roll table.'),
    h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Field', 'Type', 'Choices', 'Unit', 'Written', 'Must fill', ''].map(x => h('th', {}, x)))), body)),
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => add() }, '+ Add field'), h('span', { class: 'spacer' }), save));
}

// ================= Issue / return slip: pick rolls from stock =================
// Adds a small "Pick" button next to the Roll / Lot box. The box then holds "RM26-00012:250, RM26-00013:300" and the qty is the total.
function invRollPick(line, lotInput, qtyInput, type, orderId) {
  if (!canDo('issue') || lotInput.disabled) return null;
  const b = h('button', { class: 'btn small ghost', type: 'button', title: 'Choose rolls from stock' }, type === 'issue' ? '📦 Pick' : '📦 Rolls');
  b.onclick = async () => {
    let rows;
    try { rows = await api('GET', `/api/inv/pick?type=${type}&material_id=${line.material_id || ''}&order_id=${orderId}`); } catch (e) { toast(e.message, true); return; }
    const cur = new Map(String(lotInput.value || '').split(/[,;]+/).map(s => s.trim().split(':')).filter(a => a[0]).map(([c, q]) => [c.toUpperCase(), q]));
    const list = rows.map(r => {
      const cb = h('input', { type: 'checkbox', checked: cur.has(r.code) });
      const q = h('input', { type: 'number', step: 'any', min: 0, style: 'width:100px', value: cur.has(r.code) ? (cur.get(r.code) || qtyInput.value) : '', placeholder: ivNum(r.balance, 3) });
      cb.onchange = () => { if (cb.checked && !q.value) q.value = r.balance; total(); };
      q.oninput = () => { cb.checked = !!q.value; total(); };
      return { r, cb, q };
    });
    const tot = h('b', {});
    const total = () => { tot.textContent = ivNum(list.filter(x => x.cb.checked).reduce((a, x) => a + (Number(x.q.value) || 0), 0), 3) + ' ' + line.unit; };
    const c = IV.meta ? ivCatOfMat(line.material_id) : null;
    const dlg = ivDialog(`${line.material_name} — ${type === 'issue' ? 'rolls in stock' : 'rolls taken by this order'}`, [
      rows.length ? ivTable(['', 'Code', 'No.', 'Lot', type === 'issue' ? 'Details' : null, type === 'issue' ? 'Location' : null, type === 'issue' ? 'Balance' : 'Not yet returned', type === 'issue' && IV.meta && ivIsPack(line.material_id) ? 'Left' : null, type === 'issue' ? 'Qty to issue' : 'Qty coming back'].filter(Boolean),
        list.map(x => h('tr', {}, h('td', {}, x.cb), h('td', {}, x.r.code), h('td', {}, x.r.pkg_no), h('td', {}, x.r.lot_no),
          type === 'issue' ? h('td', { class: 'muted', style: 'font-size:12px' }, c ? ivAttrsText(c.fields.filter(f => ['gsm', 'width', 'grade', 'glue_type', 'dtex'].includes(f.key)), x.r.lot_attrs) : '') : null,
          type === 'issue' ? h('td', {}, x.r.location_name) : null, h('td', { class: 'num' }, ivQ(x.r.balance, line.unit)), type === 'issue' && IV.meta && ivIsPack(line.material_id) ? h('td', { class: 'num muted' }, ivCount(x.r.pkgs_left, ivUnit(line.material_id))) : null, h('td', {}, x.q))))
        : h('p', { class: 'muted' }, type === 'issue' ? 'No QC-accepted stock of this material. Enter the GRN / opening stock first, or type the roll no. by hand.' : 'No stock rolls were issued to this order for this material.'),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('span', {}, 'Total '), tot, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: () => {
          const ch = list.filter(x => x.cb.checked && Number(x.q.value) > 0);
          for (const x of ch) if (Number(x.q.value) > x.r.balance + 1e-6) { toast(`${x.r.code}: only ${x.r.balance} ${line.unit}`, true); return; }
          lotInput.value = ch.length === 1 ? `${ch[0].r.code}:${ch[0].q.value}` : ch.map(x => `${x.r.code}:${x.q.value}`).join(', ');
          if (ch.length) { qtyInput.value = +ch.reduce((a, x) => a + Number(x.q.value), 0).toFixed(3); qtyInput.dispatchEvent(new Event('input')); }
          dlg.close();
        } }, 'Use these'))]);
    total();
  };
  if (!IV.meta) ivMeta().catch(() => {});
  return b;
}

// ================= Issue to machine (store issue / return slips by date, no production order) =================
async function viewSissue(arg) {
  await ivMeta();
  if (arg === 'issue' || arg === 'return') return ivDirectNew(arg);
  const t = today();
  const from = h('input', { type: 'date', value: IV.isFrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: IV.isTo || t });
  const box = h('div', {});
  const load = async () => {
    IV.isFrom = from.value; IV.isTo = to.value;
    const rows = (await api('GET', '/api/inv/docs?kind=issue,return')).filter(r => r.doc_date >= from.value && r.doc_date <= to.value);
    ivSet(box, ivTable(['No.', 'Date', 'Type', 'Line', 'Person', 'Rolls', 'Qty', 'Remarks', ''], rows.map(r => h('tr', { class: r.status === 'cancelled' ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/smove-view/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)), h('td', {}, r.kind === 'issue' ? h('span', { class: 'pill ty-issue' }, 'Issue') : h('span', { class: 'pill ty-return' }, 'Return')),
      h('td', {}, r.machine || ''), h('td', {}, r.person), h('td', { class: 'num' }, r.line_count), h('td', { class: 'num' }, ivNum(r.total_qty, 3)), h('td', { class: 'muted', style: 'max-width:260px' }, r.reason),
      h('td', {}, r.status === 'cancelled' ? ivPill('cancelled') : h('a', { class: 'btn small ghost', href: '#/smove-view/' + r.id }, 'Open')))), 'No issue or return slips in these dates.'));
  };
  [from, to].forEach(x => x.addEventListener('change', load));
  render(ivHead('Issue to machine', 'Material given from the store to a line, date by date, without a production order (production-order slips stay under RM Issue). Returns bring the balance back onto the same roll.',
      h('a', { class: 'btn', href: '#/sissue/issue' }, '+ Issue'), h('a', { class: 'btn ghost', href: '#/sissue/return' }, '+ Return')),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to)), box));
  await load();
}
async function ivDirectNew(kind) {
  const M = await ivMeta();
  const masters = await api('GET', '/api/masters').catch(() => ({ machines: [], employees: [], shifts: [] }));
  const shifts = (masters.shifts || []).map(s => s.name || s);
  const isIssue = kind === 'issue';
  const date = h('input', { type: 'date', value: today(), max: today() });
  const line = ivSelect((masters.machines || []).map(m => [m.id, m.name]), '', '— line / machine —', () => loadAllot());
  const shift = ivSelect(shifts.map(s => [s, s]), '', '— shift —', () => loadAllot());
  const person = h('input', { list: 'ivpeople', placeholder: isIssue ? 'Issued to' : 'Returned by' }), rem = h('input', {}), reason = h('input', { placeholder: 'Why (needed for an emergency or extra issue)' });
  // Shift allotment (from the plan approved by the GM Operations): the BOM need of that shift.
  const allot = ivSelect([], '', '— shift allotment —', () => showNeed());
  const needBox = h('div', {});
  let allots = [], need = null;
  async function loadAllot() {
    if (!isIssue) return;
    allots = await api('GET', `/api/proc/allotments?from=${date.value}&to=${date.value}${line.value ? '&machine_id=' + line.value : ''}`).catch(() => []);
    const cur = allot.value;
    ivSet(allot, h('option', { value: '' }, allots.length ? '— shift allotment —' : 'No allotment for this date / line'),
      allots.filter(a => !shift.value || a.shift === shift.value).map(a => h('option', { value: a.id }, `${a.plan_no} · ${a.shift} · ${a.machine} · ${a.sku_code} · ${ivNum(a.pcs, 0)} pcs`)));
    allot.value = cur; showNeed();
  }
  async function showNeed() {
    need = allot.value ? await api('GET', '/api/inv/allotment-need/' + allot.value).catch(() => null) : null;
    if (need) { if (!line.value) line.value = need.machine_id; if (!shift.value) shift.value = need.shift; }
    drawNeed();
  }
  const drawNeed = () => {
    if (!need) { ivSet(needBox, M.settings.issue_against_allotment === '1' && isIssue ? h('p', { class: 'muted' }, 'Choose the shift allotment this material is for.') : null); return; }
    const onSlip = (mid) => [...chosen.values()].filter(x => x.r.material_id === mid).reduce((a, x) => a + (Number(x.q) || 0), 0);
    ivSet(needBox, h('h3', {}, `BOM need for ${ivNum(need.pcs, 0)} pcs of ${need.sku_code}`), ivTable(['Material', 'Need', 'Issued so far', 'On this slip', 'Extra limit', 'Above need'], need.materials.map(m => {
      const over = m.issued + onSlip(m.material_id) - m.need, lim = m.extra_limit;
      return h('tr', { class: lim !== null && over > lim ? 'bad' : '' }, h('td', {}, m.name), h('td', { class: 'num' }, ivQ(m.need, m.unit)), h('td', { class: 'num' }, ivQ(m.issued, m.unit)),
        h('td', { class: 'num' }, ivQ(onSlip(m.material_id), m.unit)), h('td', { class: 'num' }, lim === null ? '—' : ivQ(lim, m.unit)),
        h('td', { class: 'num' }, over > 0 ? h('b', { style: lim !== null && over > lim ? 'color:var(--danger)' : '' }, '+' + ivQ(Math.round(over * 1000) / 1000, m.unit) + (lim !== null && over > lim ? ' · needs approval' : '')) : ''));
    }), 'No BOM for this SKU.'));
  };
  const emergency = h('input', { type: 'checkbox', onchange: () => load() });
  const chosen = new Map(); // item id → { r, q }
  const mat = ivMatSelect('', () => load());
  const box = h('div', {}), picked = h('div', {}), err = ivErr();
  const drawPicked = () => {
    const list = [...chosen.values()].filter(x => Number(x.q) > 0);
    ivSet(picked, list.length ? ivTable(['Code', 'Material', 'No.', 'QC', 'Qty', ''], list.map(x => h('tr', {}, h('td', {}, x.r.code), h('td', {}, x.r.material_name), h('td', {}, x.r.pkg_no), h('td', {}, ivPill(x.r.qc_status)),
      h('td', { class: 'num' }, ivQ(x.q, x.r.unit)), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { chosen.delete(x.r.id); drawPicked(); load(); } }, '✕'))))) : h('p', { class: 'muted' }, 'Nothing chosen yet.'));
    drawNeed();
  };
  const load = async () => {
    if (!mat.value) { ivSet(box, h('p', { class: 'muted' }, 'Choose a material to see its rolls.')); return; }
    let rows = await api('GET', `/api/inv/items?material_id=${mat.value}&status=${isIssue ? (emergency.checked ? 'in_stock' : 'available') : 'all'}`);
    if (isIssue && emergency.checked) rows = rows.filter(r => ['accepted', 'pending', 'hold'].includes(r.qc_status));
    if (!isIssue) rows = rows.filter(r => r.balance < r.qty_in - 1e-6 || r.qty_in === 0);
    const u = ivMat(Number(mat.value)).unit, c = ivCatOfMat(Number(mat.value));
    const key = c.fields.filter(f => f.per === 'lot' && ['gsm', 'width', 'nw_type', 'treatment', 'grade', 'glue_type', 'dtex'].includes(f.key));
    ivSet(box, ivTable(['Code', 'Supplier', ...key.map(f => f.label), 'No.', 'Location', 'QC', 'Balance', isIssue ? 'Qty to issue' : 'Qty coming back'], rows.map(r => {
      const q = h('input', { type: 'number', step: 'any', min: 0, style: 'width:110px', value: chosen.has(r.id) ? chosen.get(r.id).q : '', oninput: () => { if (q.value) chosen.set(r.id, { r, q: q.value }); else chosen.delete(r.id); drawPicked(); } });
      return h('tr', { class: r.qc_status !== 'accepted' ? 'ivqc' : '' }, h('td', {}, r.code), h('td', {}, r.supplier_name), key.map(f => h('td', {}, ivFieldText(f, r.lot_attrs[f.key]))), h('td', {}, r.pkg_no), h('td', {}, r.location_name),
        h('td', {}, ivPill(r.qc_status)), h('td', { class: 'num' }, ivQ(r.balance, u)), h('td', {}, q));
    }), isIssue ? 'No QC-accepted stock of this material.' : 'No roll of this material has been issued.'));
  };
  const save = h('button', { class: 'btn' }, isIssue ? 'Save issue slip' : 'Save return slip');
  save.onclick = () => ivDo(save, err, async () => {
    const r = await api('POST', '/api/inv/issue', { kind, doc_date: date.value, machine_id: line.value, shift: shift.value, allotment_id: isIssue ? allot.value || null : null, person: person.value, remarks: rem.value, reason: reason.value,
      items: [...chosen.values()].map(x => ({ id: x.r.id, qty: x.q })) });
    toast('Saved'); location.hash = '#/smove-view/' + r.id;
  });
  date.addEventListener('change', loadAllot);
  render(ivBack('#/sissue', 'Issue to machine'), h('h1', {}, isIssue ? 'Issue to machine' : 'Return from machine'),
    h('p', { class: 'sub' }, isIssue ? 'Choose the shift allotment, then a material, and write the quantity against each roll you are giving; repeat for other materials, then save once.' : 'Write what is coming back against the roll it was issued from.'),
    h('datalist', { id: 'ivpeople' }, (masters.employees || []).map(e => h('option', { value: e.name }))),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Line', line), h('label', { class: 'f' }, 'Shift', shift),
      isIssue ? h('label', { class: 'f', style: 'grid-column:span 2' }, 'Shift allotment', allot) : null,
      h('label', { class: 'f' }, isIssue ? 'Issued to' : 'Returned by', person), h('label', { class: 'f' }, 'Remarks', rem), isIssue ? h('label', { class: 'f' }, 'Reason (approval)', reason) : null), needBox),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, h('label', { class: 'f', style: 'max-width:420px;flex:1' }, 'Material', mat),
      isIssue ? h('label', { class: 'ivinc' }, emergency, ' Show rolls still on QC hold (emergency issue — needs approval)') : null), box),
    h('div', { class: 'card' }, h('h2', {}, 'On this slip'), picked), err, h('div', { class: 'row' }, save));
  drawPicked(); await load(); await loadAllot();
}
function ivDirectView(d) {
  const err = ivErr(), isIssue = d.kind === 'issue';
  const cancel = d.status !== 'cancelled' && (canDo('issue') || canDo('stock_move')) ? (() => { const b = h('button', { class: 'btn danger' }, 'Cancel slip');
    b.onclick = () => ivDo(b, err, async () => { const n = await ivAsk('Cancel slip', 'Reason'); if (!n) return; await api('POST', `/api/inv/docs/${d.id}/cancel`, { reason: n }); toast('Cancelled'); route(); }); return b; })() : null;
  const aps = d.approvals || [];
  render(ivBack('#/sissue', 'Issue to machine'), ivHead(`${isIssue ? 'Issue to machine' : 'Return from machine'} ${d.doc_no}`, null, ivPill(d.status)),
    d.status === 'awaiting' ? h('div', { class: 'notice' }, h('b', {}, 'Waiting for approval — no stock has moved yet.'), h('span', {}, (d.payload && d.payload.notes || []).join('; '))) : null,
    h('div', { class: 'card' }, ivKv([['Date', dmy(d.doc_date)], ['Line', d.machine], ['Shift', d.shift], ['Shift allotment', d.allotment ? `${d.allotment.plan_no} · ${d.allotment.shift} · ${d.allotment.sku_code} · ${ivNum(d.allotment.pcs, 0)} pcs` : ''],
      [isIssue ? 'Issued to' : 'Returned by', d.person], ['Remarks', d.reason], ['Entered by', d.created_by_name],
      ['Emergency issue before QC', d.payload && d.payload.emergency ? 'Yes' : ''],
      ['Cancelled', d.status === 'cancelled' ? `${d.decision_note} (${d.decided_by_name})` : '']])),
    aps.length ? h('div', { class: 'card' }, h('h2', {}, 'Approvals'), ivTable(['What', 'Reason', 'Status', 'By', 'Note'], aps.map(a => h('tr', {}, h('td', {}, a.kind === 'qc_hold_issue' ? 'Issue before QC (emergency)' : 'Issue above the extra limit'),
      h('td', {}, a.reason), h('td', {}, ivPill(a.status)), h('td', {}, a.decided_by_name || ''), h('td', {}, a.decision_note))))) : null,
    h('div', { class: 'card' }, ivTable(['Code', 'Material', 'No.', 'Qty'], d.lines.map(l => h('tr', {}, h('td', {}, h('a', { href: '#/item/' + l.stock_item_id }, l.code)), h('td', {}, l.material_name), h('td', {}, l.pkg_no),
      h('td', { class: 'num' }, ivQ(l.qty, l.unit)))))), err, h('div', { class: 'row' }, cancel));
}

// ================= Stock register: date by date, like the stock sheet =================
async function viewSreg() {
  const M = await ivMeta();
  const t = today();
  const nw = M.categories.find(c => c.name === 'Non Woven');
  const cat = ivSelect(M.categories.map(c => [c.id, c.name]), IV.rgCat ?? (nw ? nw.id : ''), 'All categories');
  const from = h('input', { type: 'date', value: IV.rgFrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: IV.rgTo || t });
  const sup = ivSelect(M.suppliers.map(s => [s.id, s.name]), '', 'All suppliers');
  const showDates = h('input', { type: 'checkbox', checked: IV.rgDates !== false });
  const asOn = h('input', { type: 'date', value: t });
  const box = h('div', {}); let R = null, cols = [];
  const build = () => {
    const c = cat.value ? ivCat(Number(cat.value)) : null;
    const used = new Set(R.rows.flatMap(r => Object.keys(r.attrs)));
    const specF = (c ? c.fields : []).filter(f => f.per === 'lot' && used.has(f.key));
    const short = { gsm: 'GSM', width: 'Width', nw_type: 'Type', treatment: 'HO/HI', uses: 'Sizes', surface: 'Plain / Bubble', nw_kind: 'Kind', quality: 'Quality' };
    const D = showDates.checked;
    const near = [...new Set(R.rows.flatMap(r => Object.keys(r.now)))].sort();
    const live = R.to >= R.today;
    cols = [['Where used', r => r.material_name, 'txt'], ['Supplier', r => r.supplier_name, 'txt'],
      ...(c ? specF.map(f => [short[f.key] || f.label, r => ivFieldText({ ...f, unit: '' }, r.attrs[f.key]).replace(/ \(hydro(phobic|philic)\)/, ''), 'txt']) : [['Details', r => Object.values(r.attrs).flat().join(' · '), 'txt']]),
      ['Section', r => r.notes, 'txt'],
      [`Opening ${dmy(R.from).slice(0, 5)}`, r => r.opening, 'num'],
      ...(D ? R.in_dates.map(d => [`In ${dmy(d).slice(0, 5)}`, r => r.in[d] || 0, 'in']) : []), ['Inward total', r => Object.values(r.in).reduce((a, x) => a + x, 0), 'tin'],
      ...(D ? R.out_dates.map(d => [`Issue ${dmy(d).slice(0, 5)}`, r => r.out[d] || 0, 'out']) : []), ['Issue total', r => Object.values(r.out).reduce((a, x) => a + x, 0), 'tout'],
      ['Returned', r => Object.values(r.ret).reduce((a, x) => a + x, 0), 'num'], ['Other (QC, adj.)', r => r.other, 'num'],
      [`Closing ${dmy(R.to).slice(0, 5)}`, r => r.closing, 'close'],
      ...(live ? near.map(n => [`Now at ${n}`, r => r.now[n] || 0, 'num']) : [])];
  };
  const draw = () => {
    build();
    const grp = (r) => `${r.notes || ''}|${r.material_name}`;
    const mats = [...new Set(R.rows.map(grp))].sort();
    const secs = [...new Set(R.rows.map(r => r.notes || ''))].sort();
    const tot = (rows, i) => rows.reduce((a, r) => a + (Number(cols[i][1](r)) || 0), 0);
    const cell = (v, kind) => kind === 'txt' ? h('td', {}, v) : h('td', { class: 'num' + (kind === 'close' ? ' ivclose' : '') + (Number(v) < -1e-6 ? ' ivneg' : '') }, Math.abs(Number(v)) > 1e-9 ? ivNum(v, 2) : (kind === 'close' || kind === 'num' && false ? '0' : ''));
    const body = [];
    for (const sc of secs) {
      if (secs.length > 1 && sc) body.push(h('tr', { class: 'ivgrp' }, h('td', { colspan: cols.length }, sc)));
      for (const g of mats.filter(x => x.split('|')[0] === sc)) {
        const rs = R.rows.filter(r => grp(r) === g), m = g.split('|')[1];
        body.push(...rs.map(r => h('tr', {}, cols.map(c => cell(c[1](r), c[2])))));
        body.push(h('tr', { class: 'ivsub' }, cols.map((c, i) => i === 0 ? h('td', {}, `${m} total`) : c[2] === 'txt' ? h('td', {}) : cell(tot(rs, i), c[2]))));
      }
      if (secs.length > 1 && sc) body.push(h('tr', { class: 'ivsub' }, cols.map((c, i) => i === 0 ? h('td', {}, `${sc} total`) : c[2] === 'txt' ? h('td', {}) : cell(tot(R.rows.filter(r => (r.notes || '') === sc), i), c[2]))));
    }
    if (R.rows.length) body.push(h('tr', { class: 'dttot' }, cols.map((c, i) => i === 0 ? h('td', {}, 'Grand total') : c[2] === 'txt' ? h('td', {}) : cell(tot(R.rows, i), c[2]))));
    ivSet(box, h('p', { class: 'muted', style: 'margin-top:0' }, `${dmy(R.from)} to ${dmy(R.to)} · ${R.rows.length} lines · kg. Opening = stock at the start of ${dmy(R.from)}; closing = at the end of ${dmy(R.to)}.`),
      h('div', { class: 'tablewrap' }, h('table', { class: 't ivreg' }, h('thead', {}, h('tr', {}, cols.map(c => h('th', { class: c[2] === 'txt' ? '' : 'num' }, c[0])))),
        h('tbody', {}, body.length ? body : [h('tr', {}, h('td', { class: 'empty', colspan: cols.length }, 'No stock or movement in these dates.'))]))));
  };
  const load = async () => {
    IV.rgCat = cat.value; IV.rgFrom = from.value; IV.rgTo = to.value; IV.rgDates = showDates.checked;
    R = await api('GET', `/api/inv/stock-register?category_id=${cat.value}&from=${from.value}&to=${to.value}&supplier_id=${sup.value}`); draw();
  };
  [cat, from, to, sup].forEach(x => x.addEventListener('change', load)); showDates.addEventListener('change', () => { IV.rgDates = showDates.checked; draw(); });
  const asOnBtn = h('button', { class: 'btn small ghost', onclick: () => { if (!asOn.value) return; from.value = asOn.value; to.value = asOn.value; showDates.checked = false; load(); } }, 'Show');
  const xls = h('button', { class: 'btn ghost' }, '⬇ Excel');
  xls.onclick = () => ivDo(xls, ivErr(), async () => {
    build();
    const rows = [], grp = (r) => `${r.notes || ''}|${r.material_name}`, mats = [...new Set(R.rows.map(grp))].sort();
    for (const g of mats) { const rs = R.rows.filter(r => grp(r) === g), m = `${g.split('|')[0] ? g.split('|')[0] + ' · ' : ''}${g.split('|')[1]}`; rows.push(...rs.map(r => cols.map(c => { const v = c[1](r); return c[2] === 'txt' ? v : Math.round(Number(v || 0) * 1000) / 1000; })));
      rows.push(cols.map((c, i) => i === 0 ? `${m} total` : c[2] === 'txt' ? '' : Math.round(rs.reduce((a, r) => a + Number(c[1](r) || 0), 0) * 1000) / 1000)); }
    rows.push(cols.map((c, i) => i === 0 ? 'Grand total' : c[2] === 'txt' ? '' : Math.round(R.rows.reduce((a, r) => a + Number(c[1](r) || 0), 0) * 1000) / 1000));
    const catName = cat.value ? ivCat(Number(cat.value)).name : 'All RM';
    await ivExcel(`${catName} stock ${dmy(R.from)} to ${dmy(R.to)}.xlsx`, [[`${catName} stock`, [[`${catName} stock register · ${dmy(R.from)} to ${dmy(R.to)} · kg`], [], cols.map(c => c[0]), ...rows]]]);
  });
  render(ivHead('Stock register', 'Opening, inward and issue date by date, and closing — like the stock sheet. For the stock on one date, use “Stock as on”.', xls, h('button', { class: 'btn ghost', onclick: () => window.print() }, 'Print / PDF')),
    h('div', { class: 'card noprint' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Category', cat), h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Supplier', sup),
      h('label', { class: 'f' }, 'Stock as on', h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, asOn, asOnBtn))),
      h('label', { class: 'ivinc', style: 'margin-top:10px' }, showDates, ' Show each date (inward and issue columns per day)')),
    h('div', { class: 'card' }, box));
  await load();
}

// ================= Import a stock sheet (Excel) =================
// Reads the store's daily stock sheet: Product Name (where used) · supplier · Size / Specification · size used in · opening KGS ·
// near machine · inward by day (1–31) · KGS total · issue by day · KGS total · returns · closing KGS.
const ivWords = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2);
function ivLev(a, b) { const m = a.length, n = b.length; if (Math.abs(m - n) > 1) return 9; const d = [...Array(m + 1)].map((_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
function ivParseSheet(aoa, year, month) {
  const hdr = aoa.findIndex(r => r.some(v => /product\s*name/i.test(String(v || ''))));
  if (hdr < 0) throw new Error('Could not find the "Product Name" heading row in this sheet.');
  const H = aoa[hdr].map(v => (v === null || v === undefined ? '' : String(v).trim()));
  const sub = (aoa[hdr + 1] || []).map(v => String(v || ''));
  const cName = H.findIndex(v => /product\s*name/i.test(v)), cSpec = H.findIndex(v => /size|spec/i.test(v));
  const kgs = H.map((v, i) => (/^kgs?$/i.test(v) ? i : -1)).filter(i => i >= 0);
  if (kgs.length < 4) throw new Error('Expected four "KGS" headings (opening, inward total, issue total, closing).');
  const [kOpen, kIn, kOut, kClose] = kgs;
  const days = (a, b) => H.map((v, i) => (i > a && i < b && /^\d{1,2}$/.test(v) ? [i, Number(v)] : null)).filter(Boolean);
  const nearCol = /near/i.test(sub[kOpen + 1] || H[kOpen + 1] || '') ? kOpen + 1 : -1;
  const inDays = days(kOpen, kIn), outDays = days(kIn, kOut);
  const retCols = [...Array(Math.max(0, kClose - kOut - 1))].map((_, k) => kOut + 1 + k);
  const ds = (d) => `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const n = (v) => { const x = Number(String(v ?? '').toString().replace(/,/g, '')); return Number.isFinite(x) ? x : 0; };
  const rows = []; let section = '', used = '';
  for (let r = hdr + 1; r < aoa.length; r++) {
    const a = aoa[r] || [], name = String(a[cName] ?? '').trim(), supRaw = String(a[cName + 1] ?? '').trim(), spec = String(a[cSpec] ?? '').trim();
    if (name && !supRaw && !spec) { if (!/^(store|near\s*machine)$/i.test(name)) { section = name.replace(/\s+/g, ' '); used = ''; } continue; }
    if (name) used = name.replace(/\s+/g, ' ');
    if (!spec && !supRaw) continue;
    const open = n(a[kOpen]), near = nearCol >= 0 ? n(a[nearCol]) : 0;
    const inward = inDays.map(([c, d]) => ({ date: ds(d), qty: n(a[c]) })).filter(x => Math.abs(x.qty) > 1e-9);
    const issue = outDays.map(([c, d]) => ({ date: ds(d), qty: n(a[c]) })).filter(x => Math.abs(x.qty) > 1e-9);
    const retQ = retCols.reduce((s, c) => s + n(a[c]), 0);
    const closeV = a[kClose];
    // Specification: "13 GSM X 158 MM ( SSS/HI )"
    const m = spec.match(/(\d+(?:\.\d+)?)\s*GSM\s*[X×*]\s*(\d+(?:\.\d+)?)\s*MM\s*\(?\s*([A-Z]+)?\s*[\/ ]?\s*(H[IO])?/i);
    const extra = (supRaw.match(/\(([^)]*)\)/) || [])[1] || '';
    const supplier = supRaw.replace(/\([^)]*\)/g, '').trim();
    const sizesRaw = String(a[cSpec + 1] ?? '').trim();
    rows.push({ sheet_row: r + 1, section: section || 'Baby Diaper', used_in: used, supplier_raw: supRaw, supplier, extra, spec, sizes: sizesRaw,
      gsm: m ? Number(m[1]) : null, width: m ? Number(m[2]) : null, type: m && m[3] ? m[3].toUpperCase() : '', ho: m && m[4] ? m[4].toUpperCase() : '',
      bubble: /bubble/i.test(supRaw + spec), opening: open, near, inward, issue,
      retQ,
      sheet_closing: closeV === null || closeV === undefined || closeV === '' ? null : n(closeV) });
  }
  // Returns have no date in the sheet: put them on the last day that has any entry.
  const last = rows.flatMap(r => [...r.inward, ...r.issue].map(x => x.date)).sort().pop() || ds(1);
  for (const r of rows) { r.ret = Math.abs(r.retQ) > 1e-9 ? [{ date: last, qty: r.retQ }] : []; delete r.retQ; }
  // Same supplier written differently (Eximus / Eximius / EXIMUS / vision): one name, the most used spelling.
  const counts = new Map(); for (const r of rows) if (r.supplier) counts.set(r.supplier, (counts.get(r.supplier) || 0) + 1);
  const names = [...counts.keys()].sort((x, y) => counts.get(y) - counts.get(x));
  const canon = new Map();
  for (const nm of names) {
    const k = nm.toLowerCase().replace(/[^a-z]/g, '');
    const hit = [...canon.keys()].find(c => { const ck = c.toLowerCase().replace(/[^a-z]/g, ''); return ck === k || (k.length >= 5 && ivLev(ck, k) <= 1); });
    canon.set(nm, hit ? canon.get(hit) : (nm === nm.toUpperCase() || nm === nm.toLowerCase() ? nm.charAt(0).toUpperCase() + nm.slice(1).toLowerCase() : nm));
  }
  for (const r of rows) r.supplier = canon.get(r.supplier) || r.supplier;
  return { rows, inDays: inDays.length, outDays: outDays.length, hasNear: nearCol >= 0, merged: names.filter(nm => canon.get(nm) !== nm).map(nm => `${nm} → ${canon.get(nm)}`) };
}
const ivSizes = (s) => String(s || '').split(/[\/,]/).map(x => x.replace(/\./g, '').trim().toUpperCase()).filter(Boolean).map(x => (x === 'COMM' ? 'Common' : x));
async function viewSimport() {
  const M = await ivMeta(true);
  const nw = M.categories.find(c => c.name === 'Non Woven');
  const cat = ivSelect(M.categories.map(c => [c.id, c.name]), nw ? nw.id : '');
  const mon = h('input', { type: 'month', value: today().slice(0, 7) });
  const rmLocs = M.locations.filter(l => l.active && (l.kind === 'rm' || l.kind === 'both'));
  const store = ivSelect(rmLocs.map(l => [l.id, l.name]), (rmLocs.find(l => l.name === 'RM Store') || rmLocs[0] || {}).id);
  const near = ivSelect(rmLocs.map(l => [l.id, l.name]), (rmLocs.find(l => /floor|near|machine/i.test(l.name)) || rmLocs[0] || {}).id);
  const file = h('input', { type: 'file', accept: '.xlsx,.xls' });
  const out = h('div', {}), err = ivErr();
  const past = await api('GET', '/api/inv/imports').catch(() => []);
  let P = null, fname = '';
  const matMap = new Map();
  const readFile = async () => {
    err.textContent = ''; const f = file.files[0]; if (!f) return;
    fname = f.name;
    await ivXlsx();
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const [y, m] = mon.value.split('-').map(Number);
    P = ivParseSheet(aoa, y, m);
    draw();
  };
  const catId = () => Number(cat.value);
  const guess = (used) => {
    const mats = M.materials.filter(x => x.active && x.category_id === catId());
    const w = ivWords(used).map(x => ({ cuff: 'cuff', inner: 'inner', outer: 'outer' }[x] || x));
    let best = null, score = 0;
    for (const x of mats) { const nw2 = ivWords(x.name); const s2 = w.filter(z => nw2.some(y => y.startsWith(z) || z.startsWith(y))).length; if (s2 > score) { score = s2; best = x; } }
    return best ? String(best.id) : 'new';
  };
  const attrsOf = (r) => {
    const c = ivCat(catId()), keys = new Set(c.fields.map(f => f.key)), a = {};
    if (keys.has('gsm') && r.gsm !== null) a.gsm = r.gsm;
    if (keys.has('width') && r.width !== null) a.width = r.width;
    if (keys.has('nw_type') && r.type) a.nw_type = r.type;
    if (keys.has('treatment') && r.ho) a.treatment = r.ho === 'HO' ? 'HO (hydrophobic)' : 'HI (hydrophilic)';
    if (keys.has('surface') && r.bubble) a.surface = 'Bubble';
    if (keys.has('uses') && r.sizes) a.uses = ivSizes(r.sizes);
    if (keys.has('our_product')) a.our_product = `${r.used_in} ${r.spec}`.replace(/\s+/g, ' ').trim();
    return a;
  };
  function draw() {
    if (!P) { ivSet(out); return; }
    const rows = P.rows;
    const active = rows.filter(r => Math.abs(r.opening) > 1e-9 || Math.abs(r.near) > 1e-9 || r.inward.length || r.issue.length || r.ret.length);
    const uses = [...new Set(rows.map(r => r.used_in))];
    for (const u of uses) if (!matMap.has(u)) matMap.set(u, guess(u));
    const mats = M.materials.filter(x => x.active && x.category_id === catId());
    const mapTable = ivTable(['Where used (sheet)', 'Material in the ERP'], uses.map(u => { const s2 = ivSelect([...mats.map(x => [String(x.id), x.name]), ['new', `+ New material “${u}”`]], matMap.get(u), null, () => matMap.set(u, s2.value)); return h('tr', {}, h('td', {}, u), h('td', { style: 'width:360px' }, s2)); }));
    const calc = (r) => r.opening + r.near + r.inward.reduce((a, x) => a + x.qty, 0) - r.issue.reduce((a, x) => a + x.qty, 0) + r.ret.reduce((a, x) => a + x.qty, 0);
    const flag = (r) => { const c = calc(r); if (r.sheet_closing === null) return 'Closing blank in sheet'; if (Math.abs(c - r.sheet_closing) > 0.011) return `Sheet closing ${ivNum(r.sheet_closing, 3)}`; if (c < -1e-6) return 'Below zero'; return ''; };
    const tot = (f) => active.reduce((a, r) => a + f(r), 0);
    ivSet(out, h('div', { class: 'card' }, h('h2', {}, `${fname}`),
        h('p', {}, `${rows.length} lines found · ${active.length} with stock or movement (the other ${rows.length - active.length} are all zero and are skipped) · ${P.inDays} inward and ${P.outDays} issue day columns${P.hasNear ? ' · near-machine column found' : ''}.`),
        P.merged.length ? h('p', { class: 'muted' }, 'Supplier names joined: ' + P.merged.join(', ')) : null,
        h('div', { class: 'kpirow' }, [['Opening', tot(r => r.opening + r.near)], ['Inward', tot(r => r.inward.reduce((a, x) => a + x.qty, 0))], ['Issued', tot(r => r.issue.reduce((a, x) => a + x.qty, 0))], ['Closing', tot(calc)]]
          .map(([l, v]) => h('div', { class: 'kpi' }, h('span', {}, l), h('b', { style: 'font-size:24px' }, ivNum(v, 2)), h('small', {}, 'kg'))))),
      h('div', { class: 'card' }, h('h2', {}, 'Materials'), h('p', { class: 'muted', style: 'margin-top:-6px;font-size:13px' }, 'Each “Product Name” of the sheet becomes one material. Check the matches.'), mapTable),
      h('div', { class: 'card' }, h('h2', {}, 'Lines to import'), ivTable(['Row', 'Section', 'Where used', 'Supplier', 'GSM', 'Width', 'Type', 'HO/HI', 'Sizes', 'Opening', 'Inward', 'Issued', 'Closing', 'Check'], active.map(r => {
        const f = flag(r);
        return h('tr', { class: f ? 'ivlow' : '' }, h('td', { class: 'muted' }, r.sheet_row), h('td', {}, r.section), h('td', {}, r.used_in), h('td', {}, r.supplier, r.extra ? h('div', { class: 'muted', style: 'font-size:11px' }, `(${r.extra})`) : null),
          h('td', { class: 'num' }, r.gsm ?? ''), h('td', { class: 'num' }, r.width ?? ''), h('td', {}, r.type), h('td', {}, r.ho), h('td', {}, ivSizes(r.sizes).join(', '), r.bubble ? h('div', { class: 'muted', style: 'font-size:11px' }, 'Bubble') : null),
          h('td', { class: 'num' }, ivNum(r.opening + r.near, 3)), h('td', { class: 'num' }, ivNum(r.inward.reduce((a, x) => a + x.qty, 0), 3)), h('td', { class: 'num' }, ivNum(r.issue.reduce((a, x) => a + x.qty, 0), 3)),
          h('td', { class: 'num' }, h('b', {}, ivNum(calc(r), 3))), h('td', { class: f ? 'ivwarn' : 'muted', style: 'font-size:12px' }, f || '✓'));
      }))),
      (() => { const b = h('button', { class: 'btn' }, `Import ${active.length} lines`); b.onclick = () => ivDo(b, err, async () => {
        const [y, m] = mon.value.split('-').map(Number);
        const payload = { file_name: fname, category_id: catId(), opening_date: `${y}-${String(m).padStart(2, '0')}-01`, store_location_id: store.value, near_location_id: near.value,
          rows: active.map(r => ({ sheet_row: r.sheet_row, section: r.section, used_in: r.used_in, supplier: r.supplier, material_id: matMap.get(r.used_in) === 'new' ? null : Number(matMap.get(r.used_in)),
            new_material: matMap.get(r.used_in) === 'new' ? r.used_in : '', attrs: attrsOf(r), opening: r.opening, near: r.near, inward: r.inward, issue: r.issue, ret: r.ret, sheet_closing: r.sheet_closing })) };
        const res = await api('POST', '/api/inv/import-sheet', payload);
        IV.meta = null;
        ivDialog('Imported', [h('p', {}, `${res.rows} lines · ${res.items} stock items · ${res.grns} inward GRNs · issues on ${res.issue_days} days. Closing now ${ivNum(res.closing, 3)} kg.`),
          res.checks.length ? [h('p', { class: 'ivwarn' }, `${res.checks.length} line(s) differ from the sheet's closing column:`), ivTable(['Row', 'Where used', 'Supplier', 'ERP closing', 'Sheet closing'], res.checks.map(c => h('tr', {}, h('td', {}, c.sheet_row), h('td', {}, c.used_in), h('td', {}, c.supplier), h('td', { class: 'num' }, ivNum(c.closing, 3)), h('td', { class: 'num' }, c.sheet_closing === null ? 'blank' : ivNum(c.sheet_closing, 3)))))] : h('p', {}, '✓ Every line matches the sheet’s closing.'),
          res.negatives.length ? h('details', {}, h('summary', {}, `${res.negatives.length} issue(s) were more than the stock that day (balance below zero, as in the sheet)`), h('ul', {}, res.negatives.map(x => h('li', {}, x)))) : null,
          h('div', { class: 'row', style: 'margin-top:12px' }, h('a', { class: 'btn', href: '#/sreg', onclick: () => document.querySelectorAll('dialog').forEach(d2 => d2.close()) }, 'Open stock register'))]);
      }); return h('div', { class: 'row' }, b); })());
  }
  file.onchange = () => readFile().catch(e => { err.textContent = e.message; });
  mon.onchange = () => { if (file.files[0]) readFile().catch(e => { err.textContent = e.message; }); };
  cat.onchange = () => { matMap.clear(); draw(); };
  const undo = (imp) => { const b = h('button', { class: 'btn small danger' }, 'Undo'); b.onclick = () => ivDo(b, err, async () => { if (!confirm(`Remove everything imported from ${imp.file_name}?`)) return; await api('POST', `/api/inv/imports/${imp.id}/undo`, {}); toast('Import undone'); route(); }); return b; };
  render(h('h1', {}, 'Import stock sheet'), h('p', { class: 'sub' }, 'Bring a month’s stock sheet from Excel into the ERP: the opening on the 1st, inward and issues on their dates. Check the preview, then import. An import can be undone until its stock is used.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'RM category', cat), h('label', { class: 'f' }, 'Month of the sheet', mon), h('label', { class: 'f' }, 'Store', store),
      h('label', { class: 'f' }, 'Near machine', near), h('label', { class: 'f', style: 'grid-column:span 2' }, 'Excel file', file)),
      h('p', { class: 'muted', style: 'font-size:13px;margin-bottom:0' }, 'Layout read: Product Name (where used) · supplier · Size / Specification (e.g. 13 GSM X 158 MM ( SSS/HI )) · sizes · KGS opening · near machine · inward days 1–31 · KGS · issue days 1–31 · KGS · returns · KGS closing.')),
    err, out,
    past.length ? h('div', { class: 'card' }, h('h2', {}, 'Earlier imports'), ivTable(['File', 'Category', 'Opening date', 'Lines', 'Closing kg', 'By', 'Status', ''], past.map(p2 => h('tr', {},
      h('td', {}, p2.file_name), h('td', {}, p2.category), h('td', {}, dmy(p2.opening_date)), h('td', { class: 'num' }, p2.summary.rows ?? ''), h('td', { class: 'num' }, ivNum(p2.summary.closing, 3)), h('td', {}, p2.created_by_name),
      h('td', {}, p2.undone_at ? ivPill('cancelled') : ivPill('done')), h('td', {}, !p2.undone_at && canDo('stock_approve') ? undo(p2) : null))))) : null);
}

Object.assign(routes, {
  ind: viewInd, 'ind-new': viewIndNew, 'ind-view': viewIndView, po: viewPo, 'po-new': viewPoNew, 'po-view': viewPoView,
  grn: viewGrn, 'grn-new': viewGrnNew, 'grn-view': viewGrnView, qc: viewQc, stock: viewStock, item: viewItem, preg: viewPreg,
  smove: viewSmove, 'smove-new': viewSmoveNew, 'smove-view': viewSmoveView, 'inv-masters': viewInvMasters, sreg: viewSreg, sissue: viewSissue, simport: viewSimport,
});
