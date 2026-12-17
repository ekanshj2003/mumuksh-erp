'use strict';
// ================= Production & Finished Goods =================
// Production entry per line + shift: A grade, B grade (cartons / packets / pieces of a Brand / SKU), Bulk (pcs), C grade (kg), Scrap (kg).
// Sorting & packing turns bulk into A / B / C / scrap. Finished-goods stock is kept per location.

const PR = { meta: null };
async function prMeta(force) { if (!PR.meta || force) PR.meta = await api('GET', '/api/prod/meta'); return PR.meta; }
const PR_GRADE = { A: 'A grade', B: 'B grade', BULK: 'Bulk', SORT: 'Sorting stock', BLOOSE: 'B unpacked', C: 'C grade', SCRAP: 'Scrap', BULK_IN: 'Bulk taken' };
const prSku = (id) => PR.meta.skus.find(k => k.id === id) || {};
const prProd = (id) => PR.meta.products.find(p => p.id === id) || {};
const prProdName = (p) => p && p.name ? `${p.name}${p.size ? ' · ' + p.size : ''}` : '';
const prPcs = (k, ctn, pkt, pcs) => (Number(ctn) || 0) * (k.pkt_per_ctn || 0) * (k.pcs_per_pkt || 0) + (Number(pkt) || 0) * (k.pcs_per_pkt || 0) + (Number(pcs) || 0);
const prPack = (k) => (k.pcs_per_pkt ? `${k.pcs_per_pkt} pcs/pkt${k.pkt_per_ctn ? ` · ${k.pkt_per_ctn} pkt/ctn` : ''}` : 'pack size not set');
const prCtnText = (q, k) => {
  if (!k || !k.pcs_per_pkt) return `${ivNum(q, 0)} pcs`;
  const per = k.pcs_per_pkt * (k.pkt_per_ctn || 0); const neg = q < 0; q = Math.abs(q);
  const c = per ? Math.floor(q / per) : 0; let r = q - c * per; const p = Math.floor(r / k.pcs_per_pkt); r -= p * k.pcs_per_pkt;
  return (neg ? '− ' : '') + [c ? `${c} ctn` : '', p ? `${p} pkt` : '', r ? `${ivNum(r, 0)} pcs` : ''].filter(Boolean).join(' ') || '0';
};
function prSkuSelect(productId, value, onchange) {
  const list = PR.meta.skus.filter(k => !productId || k.product_id === productId);
  const s = h('select', { onchange }, h('option', { value: '' }, list.length ? '— Brand / SKU —' : 'No SKU for this product (add it in the BOM master)'),
    list.map(k => h('option', { value: k.id }, `${k.code}${k.brand ? ' · ' + k.brand : ''}`)));
  s.value = value || '';
  return s;
}
function prProdSelect(value, onchange) {
  const cats = [...new Set(PR.meta.products.map(p => p.category))];
  const s = h('select', { onchange }, h('option', { value: '' }, '— product —'), cats.map(c => h('optgroup', { label: c }, PR.meta.products.filter(p => p.category === c).map(p => h('option', { value: p.id }, prProdName(p))))));
  s.value = value || '';
  return s;
}
// Rows of packed output (A or B grade): SKU, cartons, packets, loose pieces → total pieces.
function prPackRows(grade, getProduct, onChange) {
  const rows = [], body = h('tbody', {});
  const add = (v = {}) => {
    const tot = h('td', { class: 'num' }), pack = h('div', { class: 'muted', style: 'font-size:11px' });
    const r = { sku: prSkuSelect(getProduct(), v.sku_id, () => calc()), ctn: h('input', { type: 'number', min: 0, step: 1, style: 'width:80px', oninput: () => calc() }),
      pkt: h('input', { type: 'number', min: 0, step: 1, style: 'width:80px', oninput: () => calc() }), pcs: h('input', { type: 'number', min: 0, step: 1, style: 'width:90px', oninput: () => calc() }) };
    r.total = () => prPcs(prSku(Number(r.sku.value)), r.ctn.value, r.pkt.value, r.pcs.value);
    const calc = () => { const k = prSku(Number(r.sku.value)); pack.textContent = k.id ? prPack(k) : ''; tot.textContent = r.total() ? ivNum(r.total(), 0) : ''; onChange(); };
    r.tr = h('tr', {}, h('td', {}, r.sku, pack), h('td', {}, r.ctn), h('td', {}, r.pkt), h('td', {}, r.pcs), tot,
      h('td', {}, h('button', { class: 'btn small ghost', tabindex: -1, onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); onChange(); } }, '✕')));
    r.refresh = () => { const old = r.sku.value; const n = prSkuSelect(getProduct(), old, () => calc()); r.sku.replaceWith(n); r.sku = n; if (!n.value && n.options.length === 2) n.selectedIndex = 1; calc(); };
    rows.push(r); body.append(r.tr); calc();
    return r;
  };
  add();
  const el = h('div', { class: 'prgrade prg-' + grade }, h('div', { class: 'row' }, h('h3', {}, PR_GRADE[grade]), h('span', { class: 'spacer' }), h('button', { class: 'btn small ghost', onclick: () => add() }, '+ Another SKU')),
    h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Brand / SKU', 'Cartons', 'Packets', 'Loose pcs', 'Total pcs', ''].map(x => h('th', {}, x)))), body)));
  return { el, rows, total: () => rows.reduce((a, r) => a + r.total(), 0), refresh: () => rows.forEach(r => r.refresh()),
    lines: () => rows.filter(r => r.ctn.value || r.pkt.value || r.pcs.value).map(r => ({ grade, sku_id: r.sku.value, ctn: r.ctn.value, pkt: r.pkt.value, pcs: r.pcs.value })) };
}

// ================= New production / sorting entry =================
async function viewPrdNew(arg) {
  const M = await prMeta(true);
  const sorting = arg === 'sorting';
  if (sorting && !canDo('sorting')) throw new Error('You have no access to sorting & packing.');
  if (!sorting && !canDo('prod')) return viewPrdNew('sorting');
  const masters = await api('GET', '/api/masters').catch(() => ({ employees: [] }));
  const date = h('input', { type: 'date', value: today(), max: today() });
  const shift = ivSelect(M.shifts.map(s => [s.name, s.name]), '', '— shift —');
  const line = ivSelect(M.machines.map(m => [m.id, m.name]), '', '— line —');
  const locs = M.locations;
  const loc = ivSelect(locs.map(l => [l.id, l.name]), (locs.find(l => l.name === 'FG Store') || locs[0] || {}).id);
  const op = h('input', { list: 'propnames' }), rem = h('input', {});
  const orderInfo = h('div', { class: 'muted', style: 'font-size:13px' });
  let productId = null;
  const prod = prProdSelect('', () => { productId = Number(prod.value) || null; refresh(); });
  const order = ivSelect(M.orders.map(o => [o.id, `${o.slip_no} · ${dmy(o.slip_date)} ${o.shift} · ${o.machine || ''} · ${o.product_name} ${o.size || ''} · ${ivNum(o.planned_qty, 0)} pcs`]), '', '— no production order —', async () => {
    const o = M.orders.find(x => x.id === Number(order.value));
    prod.disabled = !!o;
    if (o) {
      prod.value = o.product_id; productId = o.product_id; if (o.machine_id) line.value = o.machine_id; if (o.shift) shift.value = o.shift; if (o.operator && !op.value) op.value = o.operator;
      const done = await api('GET', '/api/prod/produced?order_id=' + o.id).catch(() => ({}));
      const made = (done.A || 0) + (done.B || 0) + (done.BULK || 0);
      orderInfo.textContent = `Planned ${ivNum(o.planned_qty, 0)} pcs · made so far ${ivNum(made, 0)} pcs (A ${ivNum(done.A || 0, 0)}, B ${ivNum(done.B || 0, 0)}, bulk ${ivNum(done.BULK || 0, 0)})`;
    } else orderInfo.textContent = '';
    refresh();
  });
  const bulkAvail = h('span', { class: 'muted', style: 'font-size:13px' });
  const bulkIn = h('input', { type: 'number', min: 0, step: 1 });
  const bulk = h('input', { type: 'number', min: 0, step: 1 }), ckg = h('input', { type: 'number', min: 0, step: 'any' }), skg = h('input', { type: 'number', min: 0, step: 'any' });
  const sumBox = h('div', { class: 'prsum' });
  let A = null, B = null;
  A = prPackRows('A', () => productId, () => summary()); B = prPackRows('B', () => productId, () => summary());
  [bulk, ckg, skg, bulkIn].forEach(x => x.addEventListener('input', () => summary()));
  function summary() {
    if (!A || !B) return;
    const a = A.total(), b = B.total(), bl = Number(bulk.value) || 0, pcs = a + b + bl;
    if (sorting) {
      const taken = Number(bulkIn.value) || 0, diff = taken - a - b;
      ivSet(sumBox, h('div', {}, h('span', {}, 'Bulk taken'), h('b', {}, ivNum(taken, 0))), h('div', {}, h('span', {}, 'Packed A'), h('b', {}, ivNum(a, 0))), h('div', {}, h('span', {}, 'Packed B'), h('b', {}, ivNum(b, 0))),
        h('div', { class: diff < 0 ? 'bad' : '' }, h('span', {}, diff < 0 ? 'Packed more than taken!' : 'Not packed (C / scrap / loss)'), h('b', {}, ivNum(diff, 0))));
    } else ivSet(sumBox, h('div', {}, h('span', {}, 'A grade'), h('b', {}, ivNum(a, 0))), h('div', {}, h('span', {}, 'B grade'), h('b', {}, ivNum(b, 0))), h('div', {}, h('span', {}, 'Bulk'), h('b', {}, ivNum(bl, 0))),
      h('div', {}, h('span', {}, 'Total pcs'), h('b', {}, ivNum(pcs, 0))), h('div', {}, h('span', {}, 'A %'), h('b', {}, pcs ? (a / pcs * 100).toFixed(1) + '%' : '—')),
      h('div', {}, h('span', {}, 'C / scrap kg'), h('b', {}, `${ivNum(Number(ckg.value) || 0)} / ${ivNum(Number(skg.value) || 0)}`)));
  }
  async function refresh() {
    A.refresh(); B.refresh();
    if (sorting && productId && loc.value) {
      const st = await api('GET', '/api/fg/stock?location_id=' + loc.value).catch(() => []);
      const b = st.find(r => r.grade === 'BULK' && r.product_id === productId);
      bulkAvail.textContent = `Bulk in stock here: ${ivNum(b ? b.qty : 0, 0)} pcs`;
    } else bulkAvail.textContent = '';
    summary();
  }
  loc.addEventListener('change', refresh);
  const err = ivErr(), save = h('button', { class: 'btn' }, sorting ? 'Save sorting & packing' : 'Save production');
  save.onclick = () => ivDo(save, err, async () => {
    const lines = [...A.lines(), ...B.lines()];
    if (!sorting && bulk.value) lines.push({ grade: 'BULK', pcs: bulk.value });
    if (ckg.value) lines.push({ grade: 'C', qty: ckg.value });
    if (skg.value) lines.push({ grade: 'SCRAP', qty: skg.value });
    const r = await api('POST', '/api/prod/entries', { kind: sorting ? 'sorting' : 'production', doc_date: date.value, shift: shift.value, machine_id: line.value, order_id: order.value,
      product_id: prod.value, operator: op.value, location_id: loc.value, remarks: rem.value, bulk_in: bulkIn.value, lines });
    toast('Saved'); location.hash = '#/prd-view/' + r.id;
  });
  const kg = (label, el, hint) => h('div', { class: 'prgrade' }, h('h3', {}, label), h('div', { class: 'row' }, h('div', { style: 'width:160px' }, el), h('span', { class: 'muted' }, hint)));
  render(h('div', { class: 'row' }, h('h1', {}, sorting ? 'Sorting & packing' : 'Production entry'), h('span', { class: 'spacer' }),
      ivTabs([['p', 'Production', '#/prd-new'], ['s', 'Sorting & packing of bulk', '#/prd-new/sorting']].filter(x => x[0] === 'p' ? canDo('prod') : canDo('sorting')), sorting ? 's' : 'p')),
    h('p', { class: 'sub' }, sorting ? 'Bulk pieces taken for sorting, and what came out: A / B packed, C grade and scrap.' : 'What one line made in one shift. Packed goods go into finished-goods stock at once; bulk waits for sorting & packing.'),
    h('datalist', { id: 'propnames' }, (masters.employees || []).map(e => h('option', { value: e.name }))),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date),
      sorting ? null : h('label', { class: 'f', style: 'grid-column:span 2' }, 'Production order (optional)', order),
      h('label', { class: 'f' }, 'Product *', prod), sorting ? null : h('label', { class: 'f' }, 'Line *', line), sorting ? null : h('label', { class: 'f' }, 'Shift *', shift),
      h('label', { class: 'f' }, sorting ? 'Done by' : 'Operator', op), h('label', { class: 'f' }, 'Goods kept at', loc), h('label', { class: 'f' }, 'Remarks', rem)), orderInfo),
    sorting ? h('div', { class: 'card' }, kg('Bulk taken for sorting (pcs) *', bulkIn, ''), bulkAvail) : null,
    h('div', { class: 'card' }, A.el, B.el, sorting ? null : kg('Bulk (pcs, not yet packed)', bulk, 'goes to bulk stock for sorting & packing later'),
      kg('C grade (kg)', ckg, 'by weight'), kg('Scrap (kg)', skg, 'by weight')),
    h('div', { class: 'card' }, sumBox), err, h('div', { class: 'row' }, save, h('a', { class: 'btn ghost', href: '#/prd' }, 'Back')));
  summary();
}

// ================= Entries list, one entry =================
async function viewPrd() {
  const M = await prMeta();
  const t = today();
  const from = h('input', { type: 'date', value: PR.from || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: PR.to || t });
  const kind = ivSelect([['production', 'Production'], ['sorting', 'Sorting & packing']], '', 'All entries');
  const line = ivSelect(M.machines.map(m => [m.id, m.name]), '', 'All lines'), prod = prProdSelect('');
  prod.options[0].textContent = 'All products';
  const box = h('div', {});
  const load = async () => {
    PR.from = from.value; PR.to = to.value;
    const rows = await api('GET', `/api/prod/entries?from=${from.value}&to=${to.value}&kind=${kind.value}&machine_id=${line.value}&product_id=${prod.value}`);
    const live = rows.filter(r => !r.cancelled_at), sum = (k) => live.reduce((a, r) => a + Number(r[k] || 0), 0);
    ivSet(box, ivTable(['No.', 'Date', 'Shift', 'Line', 'Product', 'Order', 'A pcs', 'B pcs', 'Bulk pcs', 'C kg', 'Scrap kg', ''], rows.map(r => h('tr', { class: r.cancelled_at ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/prd-view/' + r.id }, r.doc_no), r.cancelled_at ? h('span', { class: 'pill st-cancelled', style: 'margin-left:6px' }, 'Cancelled') : null), h('td', {}, dmy(r.doc_date)),
      h('td', {}, r.kind === 'sorting' ? h('span', { class: 'pill ty-return' }, 'Sorting') : r.shift), h('td', {}, r.machine || ''), h('td', {}, `${r.product_name || ''} ${r.size || ''}`), h('td', {}, r.order_no || ''),
      h('td', { class: 'num' }, ivNum(r.g_a, 0)), h('td', { class: 'num' }, ivNum(r.g_b, 0)), h('td', { class: 'num' }, r.kind === 'sorting' ? h('span', { class: 'muted' }, '−' + ivNum(r.g_bulk_in, 0)) : ivNum(r.g_bulk, 0)),
      h('td', { class: 'num' }, ivNum(r.g_c)), h('td', { class: 'num' }, ivNum(r.g_scrap)), h('td', { class: 'num' }, h('a', { class: 'btn small ghost', href: '#/prd-view/' + r.id }, 'Open'))))
      .concat(live.length ? [h('tr', { class: 'dttot' }, h('td', { colspan: 6 }, `${live.length} entries`), h('td', { class: 'num' }, ivNum(sum('g_a'), 0)), h('td', { class: 'num' }, ivNum(sum('g_b'), 0)),
        h('td', { class: 'num' }, ivNum(sum('g_bulk') - sum('g_bulk_in'), 0)), h('td', { class: 'num' }, ivNum(sum('g_c'))), h('td', { class: 'num' }, ivNum(sum('g_scrap'))), h('td', {}))] : []), 'No entries in these dates.'));
  };
  [from, to, kind, line, prod].forEach(x => x.addEventListener('change', load));
  render(ivHead('Production entries', null, canDo('prod') ? h('a', { class: 'btn', href: '#/prd-new' }, '+ Production entry') : null, canDo('sorting') ? h('a', { class: 'btn ghost', href: '#/prd-new/sorting' }, '+ Sorting & packing') : null),
    h('div', { class: 'card' }, h('div', { class: 'grid', style: 'margin-bottom:12px' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Type', kind), h('label', { class: 'f' }, 'Line', line), h('label', { class: 'f' }, 'Product', prod)), box));
  await load();
}
async function viewPrdView(id) {
  await prMeta();
  const e = await api('GET', '/api/prod/entries/' + id);
  const err = ivErr();
  const unit = (g) => (g === 'C' || g === 'SCRAP' ? 'kg' : 'pcs');
  render(ivBack('#/prd', 'Production entries'), ivHead(`${e.kind === 'sorting' ? 'Sorting & packing' : 'Production'} ${e.doc_no}`, null, e.cancelled_at ? ivPill('cancelled') : null,
      h('button', { class: 'btn ghost', onclick: () => ivPrint('prd', e.id) }, 'Print')),
    h('div', { class: 'card' }, ivKv([['Date', dmy(e.doc_date)], ['Shift', e.shift], ['Line', e.machine], ['Product', `${e.product_name} ${e.size || ''}`], ['Production order', e.order_no],
      [e.kind === 'sorting' ? 'Done by' : 'Operator', e.operator], ['Kept at', e.location_name], ['Remarks', e.remarks], ['Entered by', e.created_by_name],
      ['Cancelled', e.cancelled_at ? `${e.cancel_reason} (${e.cancelled_by_name})` : '']])),
    h('div', { class: 'card' }, ivTable(['Grade', 'Brand / SKU', 'Cartons', 'Packets', 'Loose pcs', 'Total'], e.lines.map(l => h('tr', {},
      h('td', {}, h('span', { class: 'pill prg-' + l.grade }, PR_GRADE[l.grade] || l.grade)), h('td', {}, l.sku_code ? `${l.sku_code}${l.brand ? ' · ' + l.brand : ''}` : ''),
      h('td', { class: 'num' }, l.ctn ? ivNum(l.ctn, 0) : ''), h('td', { class: 'num' }, l.pkt ? ivNum(l.pkt, 0) : ''), h('td', { class: 'num' }, ['A', 'B'].includes(l.grade) && l.pcs ? ivNum(l.pcs, 0) : ''),
      h('td', { class: 'num' }, h('b', {}, `${ivNum(l.qty, unit(l.grade) === 'kg' ? 2 : 0)} ${unit(l.grade)}`)))))),
    err, canDo('prod_cancel') && !e.cancelled_at ? h('div', { class: 'row' }, (() => { const b = h('button', { class: 'btn danger' }, 'Cancel entry');
      b.onclick = () => ivDo(b, err, async () => { const n = await ivAsk('Cancel entry', 'Reason'); if (!n) return; await api('POST', `/api/prod/entries/${e.id}/cancel`, { reason: n }); toast('Cancelled'); route(); }); return b; })()) : null);
}

// ================= Production report =================
async function viewPrdReport() {
  const M = await prMeta();
  const t = today();
  const from = h('input', { type: 'date', value: PR.rfrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: PR.rto || t });
  const line = ivSelect(M.machines.map(m => [m.id, m.name]), '', 'All lines'), prod = prProdSelect('');
  prod.options[0].textContent = 'All products';
  const box = h('div', {}); let R = null;
  const cols = [['A pcs', 'A'], ['B pcs', 'B'], ['Bulk pcs', 'BULK'], ['C kg', 'C'], ['Scrap kg', 'SCRAP'], ['Sorted: A', 'S_A'], ['Sorted: B', 'S_B'], ['Sorted: C kg', 'S_C'], ['Sorted: scrap kg', 'S_SCRAP']];
  const pct = (r) => { const p = r.A + r.B + r.BULK; return p ? (r.A / p * 100).toFixed(1) + '%' : ''; };
  const tbl = (first, rows, label) => ivTable([...first.map(f => f[0]), ...cols.map(c => c[0]), 'A % (line)'], rows.map(r => h('tr', {}, first.map(f => h('td', {}, f[1](r))),
    cols.map(c => h('td', { class: 'num' }, r[c[1]] ? ivNum(r[c[1]], c[0].includes('kg') ? 2 : 0) : '')), h('td', { class: 'num' }, pct(r)))), 'Nothing in these dates.');
  const load = async () => {
    PR.rfrom = from.value; PR.rto = to.value;
    R = await api('GET', `/api/prod/report?from=${from.value}&to=${to.value}&machine_id=${line.value}&product_id=${prod.value}`);
    const T = R.total, made = T.A + T.B + T.BULK;
    const k = (l, v, s) => h('div', { class: 'kpi' }, h('span', {}, l), h('b', {}, v), h('small', {}, s || ''));
    ivSet(box, h('div', { class: 'kpirow' }, k('Made on lines', ivNum(made, 0), 'pcs (A + B + bulk)'), k('A grade', ivNum(T.A + T.S_A, 0), `incl. ${ivNum(T.S_A, 0)} from sorting`),
      k('B grade', ivNum(T.B + T.S_B, 0), `incl. ${ivNum(T.S_B, 0)} from sorting`), k('A % on line', pct(T) || '—', 'A ÷ (A + B + bulk)'),
      k('C grade', ivNum(T.C + T.S_C) + ' kg'), k('Scrap', ivNum(T.SCRAP + T.S_SCRAP) + ' kg'), k('Bulk left to sort', ivNum(T.BULK - T.BULK_IN, 0), 'made − taken for sorting in these dates')),
      h('div', { class: 'card' }, h('h2', {}, 'By product'), tbl([['Product', r => `${r.product_name || ''} ${r.size || ''}`]], R.by_product)),
      h('div', { class: 'card' }, h('h2', {}, 'By line'), tbl([['Line', r => r.machine || '']], R.by_line)),
      h('div', { class: 'card' }, h('h2', {}, 'By date, shift and line'), tbl([['Date', r => dmy(r.date)], ['Shift', r => r.shift], ['Line', r => r.machine || ''], ['Product', r => `${r.product_name || ''} ${r.size || ''}`]], R.by_shift)));
  };
  [from, to, line, prod].forEach(x => x.addEventListener('change', load));
  const xls = h('button', { class: 'btn ghost' }, '⬇ Excel');
  xls.onclick = () => ivDo(xls, ivErr(), async () => {
    const sheet = (first, rows) => [[...first.map(f => f[0]), ...cols.map(c => c[0]), 'A %'], ...rows.map(r => [...first.map(f => f[1](r)), ...cols.map(c => r[c[1]] || 0), pct(r)])];
    await ivExcel(`Production ${dmy(from.value)} to ${dmy(to.value)}.xlsx`, [['By product', sheet([['Product', r => `${r.product_name} ${r.size || ''}`]], R.by_product)], ['By line', sheet([['Line', r => r.machine]], R.by_line)],
      ['By shift', sheet([['Date', r => r.date], ['Shift', r => r.shift], ['Line', r => r.machine], ['Product', r => `${r.product_name} ${r.size || ''}`]], R.by_shift)], ['By day', sheet([['Date', r => r.date]], R.by_day)]]);
  });
  render(ivHead('Production report', 'A, B, bulk, C grade and scrap by product, line and shift.', xls),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to), h('label', { class: 'f' }, 'Line', line), h('label', { class: 'f' }, 'Product', prod))), box);
  await load();
}

// ================= Finished goods stock =================
async function viewFg(arg) {
  const M = await prMeta(); const IVM = await ivMeta();
  const fgLocs = IVM.locations.filter(l => l.kind !== 'rm');
  const loc = ivSelect(fgLocs.map(l => [l.id, l.name]), PR.fgLoc || '', 'All godowns', () => { PR.fgLoc = loc.value; load(); });
  const grade = ['A', 'B', 'BULK', 'SORT', 'BLOOSE', 'C', 'SCRAP'].includes(arg) ? arg : 'A';
  const q = h('input', { type: 'search', placeholder: 'Search product, brand, SKU', oninput: () => draw() });
  const split = h('input', { type: 'checkbox', checked: !!PR.fgSplit, onchange: () => { PR.fgSplit = split.checked; load(); } });
  const box = h('div', {}); let rows = [];
  const draw = () => {
    const term = q.value.toLowerCase();
    const list = rows.filter(r => r.grade === grade && (!term || `${r.product_name} ${r.brand} ${r.sku_code} ${r.size}`.toLowerCase().includes(term)))
      .sort((a, b) => a.category.localeCompare(b.category) || a.product_name.localeCompare(b.product_name) || (a.brand || '').localeCompare(b.brand || '') || String(a.size).localeCompare(String(b.size)) || String(a.location_name || '').localeCompare(String(b.location_name || '')));
    const kg = grade === 'C' || grade === 'SCRAP', packed = grade === 'A' || grade === 'B';
    const led = (r) => `#/fg-led/${r.grade}.${r.sku_id || 0}.${r.product_id || 0}.${r.location_id || loc.value || 0}`;
    const head = packed ? ['Product', 'Brand', 'SKU', 'Colour / variant', 'Pcs / pkt', 'Pkt / ctn', 'Size', PR.fgSplit ? 'Godown' : null, 'Cartons', 'Loose pkt', 'Loose pcs', 'Total pcs'].filter(Boolean)
      : ['Product', 'Size', PR.fgSplit ? 'Godown' : null, kg ? 'Kg' : 'Pcs'].filter(Boolean);
    const out = [];
    for (const cat of [...new Set(list.map(r => r.category || 'Other'))]) {
      out.push(h('tr', { class: 'ivgrp' }, h('td', { colspan: head.length }, cat)));
      const inCat = list.filter(r => (r.category || 'Other') === cat);
      for (const pn of [...new Set(inCat.map(r => r.product_name))]) {
        const items = inCat.filter(r => r.product_name === pn);
        for (const r of items) out.push(h('tr', {}, packed ? [h('td', {}, r.product_name), h('td', {}, r.brand), h('td', {}, h('a', { href: led(r) }, r.sku_code)), h('td', {}, r.colour), h('td', { class: 'num' }, r.pcs_per_pkt || ''),
          h('td', { class: 'num' }, r.pkt_per_ctn || ''), h('td', {}, r.size), PR.fgSplit ? h('td', {}, r.location_name) : null, h('td', { class: 'num' }, h('b', {}, r.ctn !== undefined ? ivNum(r.ctn, 0) : '')),
          h('td', { class: 'num' }, r.pkt ? ivNum(r.pkt, 0) : ''), h('td', { class: 'num' }, r.pcs ? ivNum(r.pcs, 0) : ''), h('td', { class: 'num' }, h('a', { href: led(r) }, ivNum(r.qty, 0)))]
          : [h('td', {}, r.product_name || (grade === 'SCRAP' ? 'Scrap (no product)' : '')), h('td', {}, r.size), PR.fgSplit ? h('td', {}, r.location_name) : null, h('td', { class: 'num' }, h('a', { href: led(r) }, ivNum(r.qty, kg ? 2 : 0)))]));
        if (items.length > 1 && packed) out.push(h('tr', { class: 'ivsub' }, h('td', { colspan: head.length - 4 }, `${pn} total`), h('td', { class: 'num' }, ivNum(items.reduce((a, r) => a + (r.ctn || 0), 0), 0)), h('td', {}), h('td', {}), h('td', { class: 'num' }, ivNum(items.reduce((a, r) => a + r.qty, 0), 0))));
      }
      if (packed) out.push(h('tr', { class: 'dttot' }, h('td', { colspan: head.length - 4 }, `${cat} total`), h('td', { class: 'num' }, ivNum(inCat.reduce((a, r) => a + (r.ctn || 0), 0), 0)), h('td', {}), h('td', {}), h('td', { class: 'num' }, ivNum(inCat.reduce((a, r) => a + r.qty, 0), 0))));
    }
    if (list.length) out.push(h('tr', { class: 'dttot' }, h('td', { colspan: head.length - 1 }, 'Grand total' + (packed ? ` · ${ivNum(list.reduce((a, r) => a + (r.ctn || 0), 0), 0)} cartons` : '')), h('td', { class: 'num' }, ivNum(list.reduce((a, r) => a + r.qty, 0), kg ? 2 : 0) + (kg ? ' kg' : ' pcs'))));
    ivSet(box, ivTable(head, out, 'No stock in this grade.'));
  };
  const load = async () => { rows = await api('GET', `/api/fg/stock?${loc.value ? 'location_id=' + loc.value : ''}${PR.fgSplit ? '&by=location' : ''}`); draw(); };
  const xls = h('button', { class: 'btn ghost' }, '⬇ Excel');
  xls.onclick = () => ivDo(xls, ivErr(), async () => {
    const all = await api('GET', `/api/fg/stock?by=location${loc.value ? '&location_id=' + loc.value : ''}`);
    const sheets = ['A', 'B', 'BULK', 'SORT', 'BLOOSE', 'C', 'SCRAP'].map(g => [PR_GRADE[g], g === 'A' || g === 'B'
      ? [['Category', 'Product', 'Brand', 'SKU', 'Colour / Variant', 'Pcs per Pkt', 'Pkt per Ctn', 'Size', 'Godown', 'Cartons', 'Loose pkt', 'Loose pcs', 'Total pcs'], ...all.filter(r => r.grade === g).map(r => [r.category, r.product_name, r.brand, r.sku_code, r.colour, r.pcs_per_pkt, r.pkt_per_ctn, r.size, r.location_name, r.ctn, r.pkt, r.pcs, r.qty])]
      : [['Category', 'Product', 'Size', 'Godown', ['BULK', 'SORT', 'BLOOSE'].includes(g) ? 'Pcs' : 'Kg'], ...all.filter(r => r.grade === g).map(r => [r.category, r.product_name, r.size, r.location_name, r.qty])]]);
    await ivExcel(`FG stock ${dmy(today())}${loc.value ? ' ' + ivLocName(Number(loc.value)) : ''}.xlsx`, sheets);
  });
  render(ivHead('Finished goods stock', 'A and B grade in cartons, loose packets and pieces; bulk in pieces; C grade and scrap in kg.',
      canDo('fg_move') ? h('a', { class: 'btn', href: '#/fgdoc-new/dispatch' }, '+ Dispatch') : null, xls, h('button', { class: 'btn ghost', onclick: () => window.print() }, 'Print')),
    ivTabs(['A', 'B', 'BULK', 'SORT', 'BLOOSE', 'C', 'SCRAP'].map(g => [g, PR_GRADE[g], '#/fg/' + g]), grade),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'width:220px' }, loc), h('div', { style: 'width:240px' }, q), h('label', { class: 'ivinc' }, split, ' Show each godown separately')), box));
  await load();
}
async function viewFgLed(arg) {
  await prMeta(); await ivMeta();
  const [g, sku, prod, loc] = String(arg || '').split('.');
  const rows = await api('GET', `/api/fg/ledger?grade=${g}&sku_id=${sku}&product_id=${prod}&location_id=${loc || ''}`);
  const k = Number(sku) ? prSku(Number(sku)) : null, p = prProd(Number(prod));
  let run = 0;
  render(ivBack('#/fg/' + g, 'FG stock'), ivHead(`${PR_GRADE[g]} · ${k && k.code ? k.code : prProdName(p) || 'Scrap'}`, `${Number(loc) ? ivLocName(Number(loc)) : 'All godowns'}${k && k.pcs_per_pkt ? ' · ' + prPack(k) : ''}`),
    h('div', { class: 'card' }, ivTable(['Date', 'What', 'Document', Number(loc) ? null : 'Godown', 'In / out', 'Balance'].filter(Boolean), rows.map(r => { run += r.qty; return h('tr', {},
      h('td', {}, dmy(r.doc_date)), h('td', {}, r.what), h('td', {}, h('a', { href: '#/' + (r.link || (r.ref_type === 'prod' ? 'prd-view/' + r.ref_id : 'fgdoc/' + r.ref_id)) }, r.ref_no)), Number(loc) ? null : h('td', {}, r.location_name),
      h('td', { class: 'num', style: r.qty < 0 ? 'color:var(--danger)' : 'color:var(--ok)' }, k ? prCtnText(r.qty, k) : (r.qty > 0 ? '+' : '') + ivNum(r.qty)), h('td', { class: 'num' }, k ? prCtnText(run, k) : ivNum(run))); }))));
}

// ================= FG documents: dispatch, transfer, opening, adjustment =================
const FG_KIND = { dispatch: 'Dispatch', transfer: 'Transfer', opening: 'Opening stock', adjust: 'Adjustment' };
async function viewFgDocs(kind) {
  await ivMeta();
  kind = FG_KIND[kind] ? kind : '';
  const q = h('input', { type: 'search', placeholder: 'Search no., party, invoice', style: 'max-width:300px' });
  const box = h('div', {});
  const load = async () => {
    const rows = await api('GET', `/api/fg/docs?kind=${kind}&q=${encodeURIComponent(q.value)}`);
    ivSet(box, ivTable(['No.', 'Date', 'Type', 'From', 'To / Party', 'Invoice', 'Lines', 'Cartons', ''], rows.map(r => h('tr', { class: r.cancelled_at ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/fgdoc/' + r.id }, r.doc_no), r.cancelled_at ? h('span', { class: 'pill st-cancelled', style: 'margin-left:6px' }, 'Cancelled') : null), h('td', {}, dmy(r.doc_date)),
      h('td', {}, FG_KIND[r.kind]), h('td', {}, r.from_name || ''), h('td', {}, r.kind === 'dispatch' ? r.party : r.to_name || ''), h('td', {}, r.invoice_no), h('td', { class: 'num' }, r.line_count),
      h('td', { class: 'num' }, r.cartons ? ivNum(Math.abs(r.cartons), 0) : ''), h('td', { class: 'num' }, h('a', { class: 'btn small ghost', href: '#/fgdoc/' + r.id }, 'Open')))), 'Nothing yet.'));
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(ivHead('Dispatch & movements', null, canDo('fg_move') ? h('a', { class: 'btn', href: '#/fgdoc-new/dispatch' }, '+ Dispatch') : null, canDo('fg_move') ? h('a', { class: 'btn ghost', href: '#/fgdoc-new/transfer' }, '+ Transfer') : null,
      canDo('fg_move') ? h('a', { class: 'btn ghost', href: '#/fgdoc-new/opening' }, '+ Opening stock') : null, canDo('fg_adjust') ? h('a', { class: 'btn ghost', href: '#/fgdoc-new/adjust' }, '+ Adjustment') : null),
    ivTabs([['', 'All', '#/fgdocs'], ...Object.entries(FG_KIND).map(([k, l]) => [k, l, '#/fgdocs/' + k])], kind),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q), box));
  await load();
}
async function viewFgDocNew(kind) {
  const M = await prMeta(true); const IVM = await ivMeta();
  kind = FG_KIND[kind] ? kind : 'dispatch';
  if (kind === 'adjust' ? !canDo('fg_adjust') : !canDo('fg_move')) throw new Error('No access.');
  const locs = IVM.locations.filter(l => l.active && l.kind !== 'rm');
  const fromSel = ivSelect(locs.map(l => [l.id, l.name]), (locs.find(l => l.name === 'FG Store') || locs[0] || {}).id, null, () => loadStock());
  const toSel = ivSelect(locs.map(l => [l.id, l.name]), '', '— choose —');
  const party = h('input', { placeholder: 'Customer / marketplace / branch' }), inv = h('input', {}), veh = h('input', {}), rem = h('input', { placeholder: kind === 'adjust' ? 'Reason (required)' : '' });
  const dt = h('input', { type: 'date', value: today() });
  let stock = [];
  async function loadStock() { if (kind === 'opening') return; stock = await api('GET', '/api/fg/stock?location_id=' + fromSel.value).catch(() => []); rows.forEach(r => r.avail()); }
  const body = h('tbody', {}), rows = [], err = ivErr();
  const tot = h('div', { class: 'ivtot' });
  const calcTot = () => { let ctn = 0, pcs = 0, kg = 0; for (const r of rows) { const g = r.g.value; if (g === 'C' || g === 'SCRAP') kg += Number(r.kg.value) || 0; else { ctn += Number(r.ctn.value) || 0; pcs += r.total(); } }
    ivSet(tot, h('span', {}, 'Cartons ', h('b', {}, ivNum(ctn, 0))), h('span', {}, 'Pieces ', h('b', {}, ivNum(pcs, 0))), kg ? h('span', {}, 'Kg ', h('b', {}, ivNum(kg))) : null); };
  const add = () => {
    const r = { g: ivSelect([['A', 'A grade'], ['B', 'B grade'], ['BULK', 'Bulk'], ['C', 'C grade'], ['SCRAP', 'Scrap']], 'A'), sign: ivSelect([['1', 'Add (+)'], ['-1', 'Remove (−)']], '1'),
      ctn: h('input', { type: 'number', min: 0, step: 1, style: 'width:80px' }), pkt: h('input', { type: 'number', min: 0, step: 1, style: 'width:80px' }), pcs: h('input', { type: 'number', min: 0, step: 1, style: 'width:90px' }),
      kg: h('input', { type: 'number', min: 0, step: 'any', style: 'width:100px' }), rk: h('input', {}) };
    const what = h('td', {}), qty = h('td', {}), av = h('td', { class: 'num muted', style: 'font-size:12px' }), totEl = h('td', { class: 'num' });
    r.skuSel = prSkuSelect(null, '', () => r.avail()); r.prodSel = prProdSelect('', () => r.avail());
    r.total = () => { const g = r.g.value; return g === 'A' || g === 'B' ? prPcs(prSku(Number(r.skuSel.value)), r.ctn.value, r.pkt.value, r.pcs.value) : g === 'BULK' ? Number(r.pcs.value) || 0 : 0; };
    r.avail = () => {
      const g = r.g.value, s = stock.find(x => x.grade === g && (g === 'A' || g === 'B' ? x.sku_id === Number(r.skuSel.value) : (x.product_id || 0) === (Number(r.prodSel.value) || 0)));
      av.textContent = kind === 'opening' ? '' : s ? (g === 'A' || g === 'B' ? prCtnText(s.qty, prSku(s.sku_id)) : `${ivNum(s.qty)} ${g === 'BULK' ? 'pcs' : 'kg'}`) : 'none here';
      totEl.textContent = r.total() ? ivNum(r.total(), 0) : ''; calcTot();
    };
    r.shape = () => {
      const g = r.g.value;
      ivSet(what, g === 'A' || g === 'B' ? r.skuSel : r.prodSel);
      ivSet(qty, g === 'A' || g === 'B' ? h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, r.ctn, r.pkt, r.pcs) : g === 'BULK' ? h('div', { class: 'row', style: 'gap:4px' }, r.pcs, h('span', { class: 'muted' }, 'pcs')) : h('div', { class: 'row', style: 'gap:4px' }, r.kg, h('span', { class: 'muted' }, 'kg')));
      r.avail();
    };
    r.g.onchange = r.shape; [r.ctn, r.pkt, r.pcs, r.kg].forEach(x => x.addEventListener('input', () => r.avail()));
    r.tr = h('tr', {}, kind === 'adjust' ? h('td', {}, r.sign) : null, h('td', {}, r.g), what, qty, totEl, kind === 'opening' ? null : av, h('td', {}, r.rk),
      h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); calcTot(); } }, '✕')));
    rows.push(r); body.append(r.tr); r.shape();
  };
  add();
  const save = h('button', { class: 'btn' }, 'Save ' + FG_KIND[kind].toLowerCase());
  save.onclick = () => ivDo(save, err, async () => {
    const lines = rows.map(r => { const g = r.g.value; return { grade: g, sign: r.sign.value, sku_id: g === 'A' || g === 'B' ? r.skuSel.value : null, product_id: g === 'A' || g === 'B' ? null : r.prodSel.value,
      ctn: r.ctn.value, pkt: r.pkt.value, pcs: r.pcs.value, qty: g === 'C' || g === 'SCRAP' ? r.kg.value : r.pcs.value, remarks: r.rk.value }; });
    const res = await api('POST', '/api/fg/docs', { kind, from_location_id: fromSel.value, to_location_id: toSel.value, location_id: fromSel.value, party: party.value, invoice_no: inv.value, vehicle_no: veh.value, remarks: rem.value, doc_date: dt.value, lines });
    toast('Saved'); location.hash = '#/fgdoc/' + res.id;
  });
  render(ivBack('#/fgdocs', 'Dispatch & movements'), h('h1', {}, FG_KIND[kind]),
    h('p', { class: 'sub' }, { dispatch: 'Goods going out to a customer. Stock at the godown goes down.', transfer: 'Moving goods between godowns.', opening: 'Finished goods already in the godown when the app started.', adjust: 'Correcting stock after a physical count. Write the reason.' }[kind]),
    h('div', { class: 'card' }, h('div', { class: 'grid' },
      kind === 'opening' ? h('label', { class: 'f' }, 'Stock as on date', dt) : null,
      kind === 'opening' ? h('label', { class: 'f' }, 'Godown', toSel) : h('label', { class: 'f' }, kind === 'adjust' ? 'Godown' : 'From', fromSel),
      kind === 'transfer' ? h('label', { class: 'f' }, 'To *', toSel) : null,
      kind === 'dispatch' ? [h('label', { class: 'f' }, 'Party *', party), h('label', { class: 'f' }, 'Invoice no.', inv), h('label', { class: 'f' }, 'Vehicle no.', veh)] : null,
      h('label', { class: 'f' }, kind === 'adjust' ? 'Reason *' : 'Remarks', rem))),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, [kind === 'adjust' ? '+ / −' : null, 'Grade', 'Brand / SKU or product', 'Cartons · Packets · Pcs (or kg)', 'Total pcs', kind === 'opening' ? null : 'In stock', 'Remarks', ''].filter(x => x !== null).map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: add }, '+ Add line'), h('span', { class: 'spacer' }), tot)),
    err, h('div', { class: 'row' }, save, h('a', { class: 'btn ghost', href: '#/fgdocs' }, 'Back')));
  if (kind === 'opening') { toSel.value = (locs.find(l => l.name === 'FG Store') || locs[0] || {}).id || ''; }
  await loadStock();
}
async function viewFgDoc(id) {
  await prMeta();
  const d = await api('GET', '/api/fg/docs/' + id);
  const err = ivErr();
  render(ivBack('#/fgdocs', 'Dispatch & movements'), ivHead(`${FG_KIND[d.kind]} ${d.doc_no}`, null, d.cancelled_at ? ivPill('cancelled') : null, h('button', { class: 'btn ghost', onclick: () => ivPrint('fgdoc', d.id) }, d.kind === 'dispatch' ? 'Print challan' : 'Print')),
    h('div', { class: 'card' }, ivKv([['Date', dmy(d.doc_date)], ['From', d.from_name], ['To', d.to_name], ['Party', d.party], ['Invoice', d.invoice_no], ['Vehicle', d.vehicle_no], ['Remarks', d.remarks],
      ['Entered by', d.created_by_name], ['Cancelled', d.cancelled_at ? `${d.cancel_reason} (${d.cancelled_by_name})` : '']])),
    h('div', { class: 'card' }, ivTable(['Grade', 'Product', 'Brand / SKU', 'Size', 'Cartons', 'Packets', 'Pcs', 'Total', 'Remarks'], d.lines.map(l => h('tr', {},
      h('td', {}, h('span', { class: 'pill prg-' + l.grade }, PR_GRADE[l.grade])), h('td', {}, l.product_name || ''), h('td', {}, l.sku_code ? `${l.sku_code} · ${l.brand || ''}` : ''), h('td', {}, l.size || ''),
      h('td', { class: 'num' }, l.ctn ? ivNum(l.ctn, 0) : ''), h('td', { class: 'num' }, l.pkt ? ivNum(l.pkt, 0) : ''), h('td', { class: 'num' }, l.pcs && (l.grade === 'A' || l.grade === 'B') ? ivNum(l.pcs, 0) : ''),
      h('td', { class: 'num' }, h('b', {}, `${ivNum(l.qty, l.grade === 'C' || l.grade === 'SCRAP' ? 2 : 0)} ${l.grade === 'C' || l.grade === 'SCRAP' ? 'kg' : 'pcs'}`)), h('td', {}, l.remarks))))),
    err, canDo('fg_cancel') && !d.cancelled_at ? h('div', { class: 'row' }, (() => { const b = h('button', { class: 'btn danger' }, 'Cancel');
      b.onclick = () => ivDo(b, err, async () => { const n = await ivAsk('Cancel ' + FG_KIND[d.kind].toLowerCase(), 'Reason'); if (!n) return; await api('POST', `/api/fg/docs/${d.id}/cancel`, { reason: n }); toast('Cancelled'); route(); }); return b; })()) : null);
}

// ================= Pack sizes =================
async function viewFgPack() {
  const list = await api('GET', '/api/fg/skus');
  const err = ivErr();
  render(h('h1', {}, 'Pack sizes'), h('p', { class: 'sub' }, 'For every Brand / SKU: pieces per packet and packets per carton. Cartons and packets are worked out from these. Brand / SKU names are added in the BOM master.'),
    h('div', { class: 'card' }, ivTable(['Category', 'Product', 'Size', 'Brand', 'SKU', 'Colour / variant', 'Pcs / pkt', 'Pkt / ctn', 'Pcs / ctn', ''], list.map(k => {
      const ppp = h('input', { type: 'number', min: 1, step: 1, value: k.pcs_per_pkt ?? '', style: 'width:80px' }), ppc = h('input', { type: 'number', min: 1, step: 1, value: k.pkt_per_ctn ?? '', style: 'width:80px' });
      const col = h('input', { value: k.colour || '', style: 'width:130px' }), per = h('td', { class: 'num' });
      const show = () => { per.textContent = ppp.value && ppc.value ? ivNum(ppp.value * ppc.value, 0) : ''; }; ppp.oninput = show; ppc.oninput = show; show();
      const b = h('button', { class: 'btn small ghost' }, 'Save');
      b.onclick = () => ivDo(b, err, async () => { await api('PUT', '/api/fg/skus/' + k.id, { pcs_per_pkt: ppp.value, pkt_per_ctn: ppc.value, colour: col.value }); PR.meta = null; toast('Saved ' + k.code); });
      return h('tr', { class: k.active ? '' : 'dim' }, h('td', {}, k.category || ''), h('td', {}, k.product_name || ''), h('td', {}, k.size || ''), h('td', {}, k.brand), h('td', {}, k.code), h('td', {}, col), h('td', {}, ppp), h('td', {}, ppc), per, h('td', {}, b));
    }), 'No Brand / SKU yet. Add them in the BOM master.')), err);
}

Object.assign(routes, { 'prd-new': viewPrdNew, prd: viewPrd, 'prd-view': viewPrdView, 'prd-report': viewPrdReport, fg: viewFg, 'fg-led': viewFgLed, fgdocs: viewFgDocs, 'fgdoc-new': viewFgDocNew, fgdoc: viewFgDoc, 'fg-pack': viewFgPack });
