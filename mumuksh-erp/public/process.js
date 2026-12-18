'use strict';
// ================= Process modules (17-12-2026) =================
// From the Claude Doc "Mumuksh ERP – end-to-end process flow": approvals, process setup, gate entry, bill match, QC report,
// planning (tentative → confirmed → GM approval → shift allotment), production report window, packing report, manual packing,
// sorting, C grade check, scrap, bales, sales (order → PI → loading → invoice → payment → DO → dispatch), stock as on any date.

const PS = { meta: null };
async function psMeta(force) { if (!PS.meta || force) PS.meta = await api('GET', '/api/proc/meta'); return PS.meta; }
const psSku = (id) => PS.meta.skus.find(k => k.id === Number(id)) || {};
const psProd = (id) => PS.meta.products.find(p => p.id === Number(id)) || {};
const psLoc = (kind) => PS.meta.locations.filter(l => !kind || [].concat(kind).includes(l.kind));
const psLocSel = (kinds, value, first) => ivSelect(psLoc(kinds).map(l => [l.id, l.name]), value ?? (psLoc(kinds)[0] || {}).id, first);
// Brand / SKU box: type part of the SKU, brand or product (e.g. "foam") and only those SKUs are listed.
// Works like a select for the rest of the code: .value gives / sets the SKU id, onchange runs after a pick.
const psSkuSel = (value, onchange) => {
  const P = skuPicker(PS.meta.skus, { value: Number(value) || null, onPick: () => { if (onchange) onchange(); } });
  const el = P.el, input = el.querySelector('input'), list = el.querySelector('.combo-list');
  input.placeholder = 'Type SKU, brand or product…';
  input.style.minWidth = '230px';
  // Keep the list on top of the page, so a table that scrolls sideways doesn't cut it off.
  const place = () => { const r = input.getBoundingClientRect(); Object.assign(list.style, { position: 'fixed', left: r.left + 'px', top: r.bottom + 2 + 'px', minWidth: r.width + 'px', marginTop: '0' }); };
  input.addEventListener('focus', place); input.addEventListener('input', place);
  window.addEventListener('scroll', () => { if (!list.hidden) place(); }, true);
  Object.defineProperty(el, 'value', { get: () => P.get(), set: (v) => P.set(v) });
  return el;
};
const psProdSel = (value, onchange) => {
  const cats = [...new Set(PS.meta.products.map(p => p.category))];
  const s = h('select', { onchange }, h('option', { value: '' }, '— product —'), cats.map(c => h('optgroup', { label: c }, PS.meta.products.filter(p => p.category === c).map(p => h('option', { value: p.id }, `${p.name}${p.size ? ' · ' + p.size : ''}`)))));
  s.value = value || ''; return s;
};
const psNum = (attrs = {}) => h('input', { type: 'number', min: 0, step: attrs.step || 1, style: `width:${attrs.w || 90}px`, ...attrs });
const psBtn = (label, cls, fn, err) => { const b = h('button', { class: 'btn ' + (cls || '') }, label); b.onclick = () => ivDo(b, err, fn); return b; };
const psCancel = (url, label, err) => psBtn(label || 'Cancel', 'danger', async () => { const n = await ivAsk(label || 'Cancel', 'Reason'); if (!n) return; await api('POST', url, { reason: n }); toast('Cancelled'); route(); }, err);
const psCtn = (k, q) => (typeof prCtnText === 'function' ? prCtnText(q, k) : ivNum(q, 0) + ' pcs');
// A saved-at time (UTC) as the India date / date + time.
const psDay = (ts) => (ts ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(String(ts).replace(' ', 'T') + 'Z')) : '');
const psWhen = (ts) => (ts ? `${dmy(psDay(ts))} ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(String(ts).replace(' ', 'T') + 'Z'))}` : '');
const FLOOR_LABEL = { prod_report: 'Production report', pack_report: 'Packing report', manual_pack: 'Manual packing', sort: 'Sorting', c_check: 'C grade check', scrap: 'Scrap entry', bale: 'Bales made', bale_move: 'Bales moved' };
const psDocPill = (d) => (d.cancelled_at ? h('span', { class: 'pill st-cancelled' }, 'Cancelled') : null);

// ================= Approvals =================
async function viewApprovals(st) {
  st = ['pending', 'all'].includes(st) ? st : 'pending';
  const rows = await api('GET', '/api/proc/approvals?status=' + st);
  const err = ivErr();
  const link = (a) => a.ref_type === 'stock_doc' ? '#/smove-view/' + a.ref_id : a.ref_type === 'bill' ? '#/bill-view/' + a.ref_id : a.ref_type === 'gate' ? '#/gate' : '#/home';
  render(ivHead('Approvals', 'Requests that need an authoriser: issue before QC, issue above the extra limit, unloading without a PO, bill differences. The admin sets who approves what under Masters → Process setup.'),
    ivTabs([['pending', 'Waiting', '#/approvals'], ['all', 'All', '#/approvals/all']], st),
    h('div', { class: 'card' }, ivTable(['When', 'What', 'Document', 'Details', 'Reason', 'Asked by', 'Status', ''], rows.map(a => h('tr', {},
      h('td', {}, psWhen(a.requested_at)), h('td', {}, a.kind_label), h('td', {}, h('a', { href: link(a) }, a.ref_no)), h('td', { style: 'max-width:320px' }, a.details), h('td', {}, a.reason),
      h('td', {}, a.requested_by_name || ''), h('td', {}, ivPill(a.status), a.decided_by_name ? h('div', { class: 'muted', style: 'font-size:11px' }, `${a.decided_by_name}${a.decision_note ? ' · ' + a.decision_note : ''}`) : null),
      h('td', { style: 'white-space:nowrap' }, a.can_decide ? [psBtn('Approve', 'small', async () => { await api('POST', `/api/proc/approvals/${a.id}/decide`, { action: 'approve' }); toast('Approved'); route(); }, err), ' ',
        psBtn('Reject', 'small danger', async () => { const n = await ivAsk('Reject', 'Why'); if (!n) return; await api('POST', `/api/proc/approvals/${a.id}/decide`, { action: 'reject', note: n }); toast('Rejected'); route(); }, err)] : null))), 'Nothing waiting.')), err);
}

// ================= Process setup =================
async function viewProcSetup(tab) {
  const M = await psMeta(true); await ivMeta(true);
  tab = ['approvers', 'producers', 'scrap', 'qc'].includes(tab) ? tab : 'approvers';
  const err = ivErr();
  let content;
  if (tab === 'approvers') {
    content = Object.entries(M.approval_kinds).map(([k, label]) => {
      const have = new Set(M.approvers.filter(a => a.kind === k).map(a => a.user_id));
      const boxes = M.users.map(u => ({ u, cb: h('input', { type: 'checkbox', checked: have.has(u.id) }) }));
      return h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', { style: 'margin:0' }, label), h('span', { class: 'spacer' }),
        psBtn('Save', 'small', async () => { await api('PUT', '/api/proc/approvers/' + k, { user_ids: boxes.filter(b => b.cb.checked).map(b => b.u.id) }); toast('Saved'); }, err)),
        h('div', { class: 'row', style: 'flex-wrap:wrap;gap:6px 16px;margin-top:8px' }, boxes.map(b => h('label', { class: 'ivinc' }, b.cb, ' ', b.u.name || b.u.username))),
        h('p', { class: 'muted', style: 'font-size:12px;margin-bottom:0' }, 'Super Admins can always approve. Change this any time.'));
    });
  } else if (tab === 'producers' || tab === 'scrap') {
    const isP = tab === 'producers', list = isP ? M.producers : M.scrap_types, path = isP ? 'producers' : 'scrap-types';
    const HOW = [['bale', 'Baled'], ['tie', 'Tied (cores)'], ['loose', 'Loose / in bags']];
    const nn = h('input', { placeholder: isP ? 'Producer / manufacturer name' : 'Scrap type' }), nx = isP ? h('input', { placeholder: 'Country' }) : ivSelect(HOW, 'bale');
    content = [h('div', { class: 'card' }, h('h2', {}, isP ? 'Add producer' : 'Add scrap type'), h('div', { class: 'row' }, h('div', { style: 'flex:1' }, nn), h('div', { style: 'width:200px' }, nx),
      psBtn('Add', '', async () => { await api('POST', '/api/proc/' + path, { name: nn.value, [isP ? 'country' : 'how']: nx.value }); route(); }, err)),
      isP ? h('p', { class: 'muted', style: 'font-size:13px;margin-bottom:0' }, 'Producers appear as a dropdown on the GRN (Pulp, SAP, Spandex, Glue).') : h('p', { class: 'muted', style: 'font-size:13px;margin-bottom:0' }, 'Each scrap type is its own product in the scrap yard. Bale numbers run on across all products.')),
      h('div', { class: 'card' }, ivTable(['Name', isP ? 'Country' : 'How it is kept', 'Status', ''], list.map(x => {
        const n = h('input', { value: x.name }), e = isP ? h('input', { value: x.country || '' }) : ivSelect(HOW, x.how);
        return h('tr', { class: x.active ? '' : 'dim' }, h('td', {}, n), h('td', { style: 'width:220px' }, e), h('td', {}, x.active ? h('span', { class: 'pill' }, 'Active') : h('span', { class: 'pill off' }, 'Hidden')),
          h('td', { style: 'white-space:nowrap' }, psBtn('Save', 'small ghost', async () => { await api('PUT', `/api/proc/${path}/${x.id}`, { name: n.value, [isP ? 'country' : 'how']: e.value }); toast('Saved'); }, err), ' ',
            psBtn(x.active ? 'Hide' : 'Show', 'small ghost', async () => { await api('PUT', `/api/proc/${path}/${x.id}`, { active: !x.active }); route(); }, err)));
      }), 'Nothing yet.'))];
  } else {
    const IVM = IV.meta;
    const cat = ivSelect(IVM.categories.map(c => [c.id, c.name]), PS.qcCat || '', '— RM category —', () => { PS.qcCat = cat.value; PS.qcMat = ''; route(); });
    const mats = IVM.materials.filter(m => m.active && (!cat.value || m.category_id === Number(cat.value)));
    const mat = ivSelect(mats.map(m => [m.id, m.name]), PS.qcMat || '', '— whole category —', () => { PS.qcMat = mat.value; route(); });
    const body = h('tbody', {}), rows = [];
    const TYPES = [['number', 'Number (min / max)'], ['yesno', 'Yes / No'], ['text', 'Text']];
    const add = (p = { type: 'number' }) => {
      const r = { name: h('input', { value: p.name || '' }), type: ivSelect(TYPES, p.type), unit: h('input', { value: p.unit || '', style: 'width:70px' }),
        min: h('input', { type: 'number', step: 'any', value: p.min_val ?? '', style: 'width:90px' }), max: h('input', { type: 'number', step: 'any', value: p.max_val ?? '', style: 'width:90px' }), req: h('input', { type: 'checkbox', checked: !!p.req }) };
      r.tr = h('tr', {}, h('td', {}, r.name), h('td', {}, r.type), h('td', {}, r.unit), h('td', {}, r.min), h('td', {}, r.max), h('td', { style: 'text-align:center' }, r.req),
        h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕')));
      rows.push(r); body.append(r.tr);
    };
    const have = cat.value || mat.value ? await api('GET', mat.value ? '/api/proc/qc-params?material_id=' + mat.value : '/api/proc/qc-params?category_id=' + cat.value) : [];
    have.forEach(add); if (!have.length && (cat.value || mat.value)) add();
    content = [h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'RM category', cat), h('label', { class: 'f' }, 'Only for one material (optional)', mat)),
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Any parameter can be added for any RM. A material with its own list uses that; otherwise its category’s list. QC fills these for each GRN and submits the report.'),
      cat.value || mat.value ? [h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Parameter', 'Type', 'Unit', 'Min', 'Max', 'Must fill', ''].map(x => h('th', {}, x)))), body)),
        h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => add() }, '+ Add parameter'), h('span', { class: 'spacer' }),
          psBtn('Save checklist', '', async () => { await api('PUT', '/api/proc/qc-params', { category_id: cat.value || null, material_id: mat.value || null, params: rows.map(r => ({ name: r.name.value, type: r.type.value, unit: r.unit.value, min_val: r.min.value, max_val: r.max.value, req: r.req.checked })) }); toast('Checklist saved'); }, err))] : null)];
  }
  render(h('h1', {}, 'Process setup'), h('p', { class: 'sub' }, 'Who approves what, producers, scrap types and QC checklists.'),
    ivTabs([['approvers', 'Who approves', '#/proc-setup/approvers'], ['producers', 'Producers', '#/proc-setup/producers'], ['scrap', 'Scrap types', '#/proc-setup/scrap'], ['qc', 'QC checklists', '#/proc-setup/qc']], tab), err, content);
}

// ================= Gate entry =================
async function viewGate() {
  await ivMeta();
  const rows = await api('GET', '/api/proc/gate');
  const err = ivErr();
  let form = null;
  if (canDo('gate')) {
    const pos = await api('GET', '/api/inv/pos?state=open').catch(() => []);
    const po = ivSelect(pos.map(p => [p.id, `${p.doc_no} · ${p.supplier_name} · ${p.materials}`]), '', '— no purchase order —', () => { sup.disabled = !!po.value; reason.parentElement.hidden = !!po.value; });
    const sup = ivSelect(IV.meta.suppliers.filter(s => s.active).map(s => [s.id, `${s.vendor_code ? s.vendor_code + ' · ' : ''}${s.name}`]), '', '— supplier —');
    const veh = h('input', { placeholder: 'GJ05AB1234' }), drv = h('input', {}), inv = h('input', {}), pk = h('input', { placeholder: 'e.g. 24 rolls' }), rem = h('input', {}), reason = h('input', { placeholder: 'Why it should be unloaded without a PO' });
    form = h('div', { class: 'card' }, h('h2', {}, 'Vehicle at the gate'), h('div', { class: 'grid' }, h('label', { class: 'f', style: 'grid-column:span 2' }, 'Purchase order', po), h('label', { class: 'f' }, 'Supplier', sup),
      h('label', { class: 'f' }, 'Vehicle no. *', veh), h('label', { class: 'f' }, 'Driver', drv), h('label', { class: 'f' }, 'Invoice / challan no. *', inv), h('label', { class: 'f' }, 'Packages', pk),
      h('label', { class: 'f' }, 'Reason (no PO — needs approval)', reason), h('label', { class: 'f' }, 'Remarks', rem)),
      h('div', { class: 'row', style: 'margin-top:12px' }, psBtn('Save gate entry', '', async () => {
        const r = await api('POST', '/api/proc/gate', { po_id: po.value, supplier_id: sup.value, vehicle_no: veh.value, driver: drv.value, invoice_no: inv.value, packages: pk.value, remarks: rem.value, reason: reason.value });
        toast(r.waiting ? 'Saved — waiting for approval to unload (no PO)' : 'Saved — the store can make the GRN'); route();
      }, err)));
  }
  render(ivHead('Gate entry', 'Every vehicle with material is checked against an open purchase order before unloading. Without a PO it waits for approval. The GRN is made from the gate entry.'), form, err,
    h('div', { class: 'card' }, ivTable(['No.', 'Date', 'Time', 'Vehicle', 'Supplier', 'PO', 'Invoice', 'Packages', 'Status', ''], rows.map(g => h('tr', { class: g.cancelled_at ? 'dim' : '' },
      h('td', {}, g.doc_no), h('td', {}, dmy(g.doc_date)), h('td', {}, g.doc_time), h('td', {}, g.vehicle_no), h('td', {}, g.supplier_name || ''), h('td', {}, g.po_no || h('span', { class: 'muted' }, 'no PO')),
      h('td', {}, g.invoice_no), h('td', {}, g.packages), h('td', {}, ivPill(g.status), g.grn_no ? h('div', {}, h('a', { href: '#/grn-view/' + g.grn_id }, g.grn_no)) : null),
      h('td', { style: 'white-space:nowrap' }, g.status === 'open' && canDo('grn') ? h('button', { class: 'btn small', onclick: () => { IV.gateId = g.id; location.hash = '#/grn-new/' + (g.po_id || ''); } }, 'Make GRN') : null, ' ',
        g.status !== 'grn' && !g.cancelled_at && canDo('gate_cancel') ? psCancel(`/api/proc/gate/${g.id}/cancel`, 'Cancel', err) : null))), 'No gate entries yet.')));
}

// ================= Bill entry and match =================
async function viewBills(st) {
  const rows = await api('GET', '/api/proc/bills' + (st ? '?status=' + st : ''));
  render(ivHead('Bill match', 'Supplier bills checked against the PO rate and the GRN quantity. A difference waits for an authoriser.', canDo('bill') ? h('a', { class: 'btn', href: '#/bill-new' }, '+ Enter bill') : null),
    ivTabs([['', 'All', '#/bills'], ['waiting', 'Waiting', '#/bills/waiting'], ['passed', 'Matched', '#/bills/passed'], ['approved', 'Approved', '#/bills/approved'], ['rejected', 'Rejected', '#/bills/rejected']], st || ''),
    h('div', { class: 'card' }, ivTable(['No.', 'Supplier', 'PO', 'Bill no.', 'Bill date', 'Amount', 'Lines', 'Status', ''], rows.map(b => h('tr', { class: b.cancelled_at ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/bill-view/' + b.id }, b.doc_no)), h('td', {}, b.supplier_name), h('td', {}, b.po_no || ''), h('td', {}, b.bill_no), h('td', {}, dmy(b.bill_date)),
      h('td', { class: 'num' }, b.amount ? '₹ ' + ivNum(b.amount) : ''), h('td', { class: 'num' }, b.line_count), h('td', {}, ivPill(b.status)), h('td', {}, h('a', { class: 'btn small ghost', href: '#/bill-view/' + b.id }, 'Open')))), 'No bills yet.')));
}
async function viewBillNew() {
  await ivMeta();
  const pos = await api('GET', '/api/inv/pos').catch(() => []);
  const err = ivErr(), box = h('div', {});
  const po = ivSelect(pos.filter(p => !['draft', 'cancelled'].includes(p.state)).map(p => [p.id, `${p.doc_no} · ${p.supplier_name}`]), '', '— purchase order —', () => load());
  const sup = ivSelect(IV.meta.suppliers.map(s => [s.id, `${s.vendor_code ? s.vendor_code + ' · ' : ''}${s.name}`]), '', '— or supplier (no PO) —', () => load());
  const no = h('input', {}), dt = h('input', { type: 'date', value: today() }), amt = h('input', { type: 'number', step: 'any' }), rem = h('input', {});
  let inputs = [];
  async function load() {
    if (!po.value && !sup.value) { ivSet(box, h('p', { class: 'muted' }, 'Choose the purchase order (or the supplier).')); inputs = []; return; }
    const rows = await api('GET', `/api/proc/billable?${po.value ? 'po_id=' + po.value : 'supplier_id=' + sup.value}`);
    inputs = rows.map(r => ({ r, q: h('input', { type: 'number', step: 'any', value: r.open, style: 'width:110px', oninput: () => mark() }), rate: h('input', { type: 'number', step: 'any', value: r.po_rate ?? '', style: 'width:100px', oninput: () => mark() }),
      gst: h('input', { type: 'number', step: 'any', value: r.po_gst ?? '', style: 'width:70px' }), flag: h('td', {}) }));
    const mark = () => { for (const x of inputs) { const rd = x.r.po_rate != null && x.rate.value !== '' ? Number(x.rate.value) - x.r.po_rate : 0, qd = Number(x.q.value || 0) - x.r.open;
      ivSet(x.flag, Math.abs(rd) > 0.005 ? h('span', { class: 'pill st-issued' }, `Rate ${rd > 0 ? '+' : ''}${ivNum(rd)}`) : null, Math.abs(qd) > 0.001 ? h('span', { class: 'pill st-issued' }, `Qty ${qd > 0 ? '+' : ''}${ivNum(qd, 3)}`) : null,
        Math.abs(rd) <= 0.005 && Math.abs(qd) <= 0.001 ? h('span', { class: 'pill st-completed' }, 'Matches') : null); } };
    ivSet(box, ivTable(['GRN', 'Date', 'Material', 'GRN qty (accepted)', 'Already billed', 'Open', 'PO rate', 'Bill qty', 'Bill rate', 'GST %', 'Check'], inputs.map(x => h('tr', {},
      h('td', {}, x.r.grn_no), h('td', {}, dmy(x.r.grn_date)), h('td', {}, x.r.material_name), h('td', { class: 'num' }, ivQ(x.r.grn_qty, x.r.unit)), h('td', { class: 'num' }, ivQ(x.r.billed, x.r.unit)),
      h('td', { class: 'num' }, ivQ(x.r.open, x.r.unit)), h('td', { class: 'num' }, x.r.po_rate != null ? ivNum(x.r.po_rate) : '—'), h('td', {}, x.q), h('td', {}, x.rate), h('td', {}, x.gst), x.flag)), 'Nothing left to bill.'));
    mark();
  }
  const save = psBtn('Save bill', '', async () => {
    const r = await api('POST', '/api/proc/bills', { po_id: po.value, supplier_id: sup.value, bill_no: no.value, bill_date: dt.value, amount: amt.value, remarks: rem.value,
      lines: inputs.filter(x => Number(x.q.value) > 0).map(x => ({ grn_line_id: x.r.grn_line_id, qty: x.q.value, rate: x.rate.value, gst_pct: x.gst.value })) });
    toast(r.status === 'passed' ? 'Bill matched — passed for payment' : 'Saved — waiting for approval of the difference'); location.hash = '#/bill-view/' + r.id;
  }, err);
  render(ivBack('#/bills', 'Bill match'), h('h1', {}, 'Enter supplier bill'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f', style: 'grid-column:span 2' }, 'Purchase order', po), h('label', { class: 'f' }, 'Supplier', sup), h('label', { class: 'f' }, 'Bill no. *', no),
      h('label', { class: 'f' }, 'Bill date', dt), h('label', { class: 'f' }, 'Bill amount ₹', amt), h('label', { class: 'f' }, 'Remarks', rem))),
    h('div', { class: 'card' }, box), err, h('div', { class: 'row' }, save));
  await load();
}
async function viewBillView(id) {
  const b = await api('GET', '/api/proc/bills/' + id);
  const err = ivErr();
  render(ivBack('#/bills', 'Bill match'), ivHead(`Bill ${b.doc_no}`, `${b.supplier_name} · bill ${b.bill_no}`, ivPill(b.status)),
    h('div', { class: 'card' }, ivKv([['Bill date', dmy(b.bill_date)], ['PO', b.po_no], ['Amount', b.amount ? '₹ ' + ivNum(b.amount) : ''], ['Remarks', b.remarks], ['Entered by', b.created_by_name],
      ['Cancelled', b.cancelled_at ? b.cancel_reason : '']])),
    h('div', { class: 'card' }, ivTable(['GRN', 'Material', 'GRN qty', 'Bill qty', 'Qty diff', 'PO rate', 'Bill rate', 'Rate diff', 'GST %', 'Amount'], b.lines.map(l => h('tr', {},
      h('td', {}, l.grn_no), h('td', {}, l.material_name), h('td', { class: 'num' }, ivQ(l.grn_qty, l.unit)), h('td', { class: 'num' }, ivQ(l.qty, l.unit)),
      h('td', { class: 'num', style: Math.abs(l.qty_diff) > 0.001 ? 'color:var(--danger)' : '' }, l.qty_diff ? ivNum(l.qty_diff, 3) : ''), h('td', { class: 'num' }, l.po_rate != null ? ivNum(l.po_rate) : ''),
      h('td', { class: 'num' }, ivNum(l.rate)), h('td', { class: 'num', style: Math.abs(l.rate_diff || 0) > 0.005 ? 'color:var(--danger)' : '' }, l.rate_diff ? ivNum(l.rate_diff) : ''), h('td', { class: 'num' }, l.gst_pct ?? ''),
      h('td', { class: 'num' }, '₹ ' + ivNum(l.qty * l.rate)))))),
    b.approvals.length ? h('div', { class: 'card' }, h('h2', {}, 'Approvals'), ivTable(['What', 'Details', 'Status', 'By', 'Note'], b.approvals.map(a => h('tr', {}, h('td', {}, a.kind === 'bill_rate' ? 'Rate different from PO' : 'Qty different from GRN'),
      h('td', {}, a.details), h('td', {}, ivPill(a.status)), h('td', {}, a.decided_by_name || ''), h('td', {}, a.decision_note))))) : null,
    err, h('div', { class: 'row' }, b.status === 'waiting' ? h('a', { class: 'btn', href: '#/approvals' }, 'Go to approvals') : null, !b.cancelled_at && canDo('bill_cancel') ? psCancel(`/api/proc/bills/${b.id}/cancel`, 'Cancel bill', err) : null));
}

// ================= QC checklist and report =================
async function viewQcr(grnId) {
  const d = await api('GET', '/api/proc/qc/' + grnId);
  const err = ivErr(), inputs = [];
  const blocks = d.lines.map(l => h('div', { class: 'card' }, h('h2', {}, l.material_name), l.params.length ? ivTable(['Parameter', 'Limits', 'Result', 'Sample / roll'], l.params.map(p => {
    const v = p.type === 'yesno' ? ivSelect([['yes', 'Yes'], ['no', 'No']], '', '—') : h('input', { type: p.type === 'number' ? 'number' : 'text', step: 'any', style: 'width:120px' });
    const s = h('input', { placeholder: 'e.g. R3', style: 'width:110px' });
    inputs.push({ l, p, v, s });
    return h('tr', {}, h('td', {}, p.name + (p.req ? ' *' : '')), h('td', { class: 'muted' }, p.type === 'number' ? `${p.min_val ?? '—'} to ${p.max_val ?? '—'} ${p.unit || ''}` : p.type === 'yesno' ? 'Yes = pass' : ''), h('td', {}, v), h('td', {}, s));
  })) : h('p', { class: 'muted' }, 'No QC checklist for this material yet (Masters → Process setup → QC checklists).')));
  const verdict = ivSelect([['pass', 'Pass'], ['hold', 'Hold'], ['fail', 'Fail']], 'pass'), rem = h('input', { placeholder: 'Remarks (needed if passed with a value out of limits)' });
  const send = (all) => psBtn(all ? 'Submit and approve the whole GRN' : 'Submit report', all ? '' : 'ghost', async () => {
    const r = await api('POST', '/api/proc/qc/' + grnId, { verdict: verdict.value, remarks: rem.value, approve_all: all, results: inputs.map(x => ({ grn_line_id: x.l.id, param_id: x.p.id, value: x.v.value, sample: x.s.value })) });
    toast(all ? 'QC report saved — GRN approved into stock' : 'QC report saved' + (r.out_of_limits.length ? ' (out of limits: ' + r.out_of_limits.join('; ') + ')' : '')); location.hash = '#/grn-view/' + grnId;
  }, err);
  render(ivBack('#/grn-view/' + grnId, 'GRN ' + d.grn.doc_no), ivHead(`QC report · ${d.grn.doc_no}`, 'Check a few rolls at random, fill the checklist and submit. One button then accepts all rolls still pending into stock and the purchase register.', ivPill(d.grn.status),
      d.reports.length ? h('button', { class: 'btn ghost', onclick: () => ivPrint('qcr', grnId) }, 'Print QC report') : null),
    blocks, h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Verdict', verdict), h('label', { class: 'f', style: 'grid-column:span 2' }, 'Remarks', rem))),
    err, canDo('qc') && d.grn.status !== 'qc_done' ? h('div', { class: 'row' }, send(true), send(false)) : canDo('qc') ? h('div', { class: 'row' }, send(false)) : null,
    d.reports.length ? h('div', { class: 'card' }, h('h2', {}, 'Reports submitted'), d.reports.map(r => h('div', { style: 'margin-bottom:10px' }, h('b', {}, `${r.doc_no} · ${r.verdict.toUpperCase()} · ${r.by_name || ''} · ${psWhen(r.created_at)}`),
      r.remarks ? h('div', { class: 'muted' }, r.remarks) : null, ivTable(['Material', 'Parameter', 'Result', 'Limits', 'OK', 'Sample'], r.results.map(x => h('tr', { class: x.ok ? '' : 'bad' }, h('td', {}, x.material), h('td', {}, x.name),
        h('td', {}, `${x.value}${x.unit ? ' ' + x.unit : ''}`), h('td', { class: 'muted' }, x.min !== null || x.max !== null ? `${x.min ?? '—'} – ${x.max ?? '—'}` : ''), h('td', {}, x.ok ? '✔' : '✖'), h('td', {}, x.sample))))))) : null);
}

// ================= Planning =================
const PLAN_ST = { draft: ['Draft', 'off'], active: ['Active', 'st-planned'], sent: ['Sent to GM Operations', 'st-issued'], approved: ['Approved', 'st-completed'], returned: ['Sent back', 'st-cancelled'], closed: ['Closed', 'off'], cancelled: ['Cancelled', 'st-cancelled'] };
const psPlanPill = (s) => h('span', { class: 'pill ' + (PLAN_ST[s] || [])[1] }, (PLAN_ST[s] || [s])[0]);
async function viewPlans(kind) {
  kind = kind === 'confirmed' ? 'confirmed' : 'tentative';
  const rows = await api('GET', '/api/proc/plans?kind=' + kind);
  render(ivHead(kind === 'tentative' ? 'Monthly plans (tentative)' : 'Confirmed plans & shift allotment',
    kind === 'tentative' ? 'Made by the Super Admins: the month’s plan SKU-wise, in cartons or pcs. Parts of it are then confirmed for a few days at a time.' : 'A part of the monthly plan confirmed for 2 days / 4 days / 1 week. The GM Operations approves it and allots it shift-wise; RM is issued against those shifts.',
    canDo('plan_make') && kind === 'tentative' ? h('a', { class: 'btn', href: '#/plan-new/tentative' }, '+ Monthly plan') : null),
    ivTabs([['tentative', 'Monthly plans', '#/plans'], ['confirmed', 'Confirmed plans', '#/plans/confirmed']], kind),
    h('div', { class: 'card' }, ivTable(kind === 'tentative' ? ['No.', 'Month', 'SKUs', 'Total pcs', 'Status', ''] : ['No.', 'From plan', 'Period', 'SKUs', 'Total pcs', 'Allotted', 'Status', ''], rows.map(p => h('tr', { class: p.cancelled_at ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/plan-view/' + p.id }, p.doc_no)), kind === 'tentative' ? h('td', {}, p.month) : [h('td', {}, p.parent_no), h('td', {}, `${dmy(p.period_from)} – ${dmy(p.period_to)}`)],
      h('td', { class: 'num' }, p.line_count), h('td', { class: 'num' }, ivNum(p.total_pcs, 0)), kind === 'confirmed' ? h('td', { class: 'num' }, ivNum(p.allotted, 0)) : null, h('td', {}, psPlanPill(p.status)),
      h('td', {}, h('a', { class: 'btn small ghost', href: '#/plan-view/' + p.id }, 'Open')))), 'No plans yet.')));
}
async function viewPlanNew(arg) {
  await psMeta();
  const [mode, ref] = String(arg || 'tentative').split('-');
  const edit = mode === 'edit' ? await api('GET', '/api/proc/plans/' + ref) : null;
  const kind = edit ? edit.kind : mode === 'confirmed' ? 'confirmed' : 'tentative';
  const parent = kind === 'confirmed' ? await api('GET', '/api/proc/plans/' + (edit ? edit.parent_id : ref)) : null;
  const month = h('input', { type: 'month', value: edit ? edit.month : today().slice(0, 7) });
  const from = h('input', { type: 'date', value: edit ? edit.period_from : today() }), to = h('input', { type: 'date', value: edit ? edit.period_to : today() }), rem = h('input', { value: edit ? edit.remarks : '' });
  const body = h('tbody', {}), rows = [], totEl = h('b', {}), err = ivErr();
  const calc = () => { totEl.textContent = ivNum(rows.reduce((a, r) => a + r.total(), 0), 0) + ' pcs'; };
  const add = (v = {}) => {
    const r = { sku: psSkuSel(v.sku_id, () => r.show()), ctn: psNum({ value: v.ctn || '', step: 'any', oninput: () => r.show() }), pcs: psNum({ value: v.ctn ? '' : (v.pcs || ''), w: 110, oninput: () => r.show() }),
      parent: v.parent_line_id || null, info: h('div', { class: 'muted', style: 'font-size:11px' }), tot: h('td', { class: 'num' }) };
    r.total = () => { const k = psSku(r.sku.value); return Math.round((Number(r.ctn.value) || 0) * (k.pcs_per_pkt || 0) * (k.pkt_per_ctn || 0) + (Number(r.pcs.value) || 0)); };
    r.show = () => { const k = psSku(r.sku.value); r.info.textContent = k.id ? (k.pcs_per_pkt && k.pkt_per_ctn ? `${k.pcs_per_pkt} pcs/pkt · ${k.pkt_per_ctn} pkt/ctn = ${k.pcs_per_pkt * k.pkt_per_ctn} pcs/ctn` : 'Pack size not set in the BOM master — plan in pcs') + (v.left !== undefined ? ` · left in monthly plan ${ivNum(v.left, 0)} pcs` : '') : ''; r.tot.textContent = r.total() ? ivNum(r.total(), 0) : ''; calc(); };
    r.tr = h('tr', {}, h('td', {}, r.sku, r.info), h('td', {}, r.ctn), h('td', {}, r.pcs), r.tot, h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); calc(); } }, '✕')));
    rows.push(r); body.append(r.tr); r.show();
  };
  // Paste the plan from Excel: SKU code | cartons | pcs (a header row and empty cells are fine).
  const pasteDlg = () => {
    const ta = h('textarea', { rows: 12, style: 'width:100%;font-family:monospace', placeholder: 'SKU code\tCartons\tPcs\nFOAM-M-42\t500\nFK-L-36\t\t100000' });
    const msg = h('div', {});
    const dlg = ivDialog('Paste the plan from Excel', [h('p', { class: 'muted', style: 'font-size:13px' }, 'Copy three columns from Excel — SKU code, Cartons, Pcs — and paste here. Either cartons or pcs (or both) on each row.'), ta, msg,
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: () => {
        const bad = [], got = [];
        for (const line of ta.value.split(/\r?\n/)) {
          const c = line.split('\t').map(x => x.trim()); if (!c[0]) continue;
          const num = (v) => Number(String(v || '').replace(/,/g, '')) || 0;
          const k = PS.meta.skus.find(x => x.code.toLowerCase() === c[0].toLowerCase()) || PS.meta.skus.find(x => `${x.brand} ${x.code}`.toLowerCase() === c[0].toLowerCase());
          if (!k) { if (!/sku|code/i.test(c[0])) bad.push(c[0]); continue; }
          if (!num(c[1]) && !num(c[2])) { bad.push(c[0] + ' (no cartons / pcs)'); continue; }
          got.push({ sku_id: k.id, ctn: num(c[1]) || '', pcs: num(c[2]) || '' });
        }
        if (bad.length) { ivSet(msg, h('div', { class: 'card err' }, 'Not found in the BOM master: ' + bad.join(', '))); return; }
        if (!got.length) { ivSet(msg, h('div', { class: 'card err' }, 'Nothing to add')); return; }
        for (const r of [...rows]) if (!r.sku.value) { rows.splice(rows.indexOf(r), 1); r.tr.remove(); }
        got.forEach(g => add(g)); dlg.close(); toast(`${got.length} SKU${got.length > 1 ? 's' : ''} added`);
      } }, 'Add to the plan'))]);
    ta.focus();
  };
  if (edit) edit.lines.forEach(l => add(l));
  else if (parent) parent.lines.forEach(l => add({ sku_id: l.sku_id, parent_line_id: l.id, pcs: Math.max(0, l.pcs - l.confirmed), left: Math.max(0, l.pcs - l.confirmed) }));
  else add();
  const save = psBtn(edit ? 'Save changes' : 'Save plan', '', async () => {
    const b = { kind, month: month.value, parent_id: parent ? parent.id : null, period_from: from.value, period_to: to.value, remarks: rem.value,
      lines: rows.map(r => ({ sku_id: r.sku.value, ctn: r.ctn.value, pcs: r.pcs.value, parent_line_id: r.parent })) };
    const r = edit ? await api('PUT', '/api/proc/plans/' + edit.id, b) : await api('POST', '/api/proc/plans', b);
    toast('Plan saved'); location.hash = '#/plan-view/' + r.id;
  }, err);
  render(ivBack(kind === 'tentative' ? '#/plans' : '#/plans/confirmed', 'Plans'), h('h1', {}, kind === 'tentative' ? 'Monthly plan (tentative)' : `Confirm part of ${parent.doc_no} (${parent.month})`),
    h('p', { class: 'sub' }, kind === 'tentative' ? 'Write each SKU in cartons (converted to pcs with its pack size) or directly in pcs.' : 'Choose the days this part runs. Quantity and SKU can be changed. It then goes to the GM Operations for approval.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, kind === 'tentative' ? h('label', { class: 'f' }, 'Month', month) : [h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to)], h('label', { class: 'f', style: 'grid-column:span 2' }, 'Remarks', rem))),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Brand / SKU', 'Cartons', 'Pcs (or extra pcs)', 'Total pcs', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => add() }, '+ Add SKU'), h('button', { class: 'btn small ghost', onclick: pasteDlg }, '📋 Paste from Excel'),
        h('span', { class: 'spacer' }), h('span', {}, 'Total ', totEl))),
    err, h('div', { class: 'row' }, save));
}
async function viewPlanView(id) {
  await psMeta();
  const p = await api('GET', '/api/proc/plans/' + id);
  const err = ivErr(), isT = p.kind === 'tentative', gm = canDo('plan_approve') || (PS.meta.my_approvals || []).includes('plan');
  const act = (a, label, cls, ask) => psBtn(label, cls, async () => { let note = ''; if (ask) { note = await ivAsk(label, ask); if (!note) return; } await api('POST', `/api/proc/plans/${p.id}/${a}`, { note }); toast('Saved'); route(); }, err);
  let allotForm = null;
  if (!isT && p.status === 'approved' && gm) {
    const masters = await api('GET', '/api/masters').catch(() => ({ machines: [], shifts: [] }));
    const body = h('tbody', {}), rows = [];
    const add = () => {
      const r = { line: ivSelect(p.lines.map(l => [l.id, `${l.sku_code} · ${ivNum(l.pcs - l.allotted, 0)} left`]), p.lines.length === 1 ? p.lines[0].id : '', p.lines.length === 1 ? null : '— SKU —'),
        date: h('input', { type: 'date', value: p.period_from }), shift: ivSelect(masters.shifts.map(s => [s.name, s.name]), '', '— shift —'), mach: ivSelect(masters.machines.map(m => [m.id, m.name]), '', '— line —'),
        pcs: psNum({ w: 120 }), rem: h('input', {}) };
      r.tr = h('tr', {}, h('td', {}, r.line), h('td', {}, r.date), h('td', {}, r.shift), h('td', {}, r.mach), h('td', {}, r.pcs), h('td', {}, r.rem), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕')));
      rows.push(r); body.append(r.tr);
    };
    add();
    allotForm = h('div', { class: 'card' }, h('h2', {}, 'Allot to shifts'), h('p', { class: 'muted', style: 'font-size:13px' }, 'Example: 7 lakh pcs → Shift A 2.5 lakh, Shift B 2.5 lakh, then Shift A again 2 lakh. The total can’t pass the confirmed pcs.'),
      h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['SKU', 'Date', 'Shift', 'Line', 'Pcs', 'Remarks', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: add }, '+ Another shift'), h('span', { class: 'spacer' }),
        psBtn('Save allotment', '', async () => { await api('POST', `/api/proc/plans/${p.id}/allot`, { lines: rows.map(r => ({ plan_line_id: r.line.value, date: r.date.value, shift: r.shift.value, machine_id: r.mach.value, pcs: r.pcs.value, remarks: r.rem.value })) }); toast('Allotted'); route(); }, err)));
  }
  // Raw material for this plan: total pcs × BOM of each SKU's product (with wastage), against stock.
  const rm = await api('GET', `/api/proc/plans/${p.id}/indent-suggest`).catch(() => null);
  const rmCard = rm ? h('div', { class: 'card' }, h('h2', {}, 'Raw material needed'),
    h('p', { class: 'muted', style: 'font-size:13px;margin-top:-4px' }, `For ${ivNum(p.total_pcs, 0)} pcs: each SKU's pcs × the BOM of its product (with wastage %). Cartons are turned into pcs with the pack size in the BOM master.`),
    rm.no_bom && rm.no_bom.length ? h('div', { class: 'notice' }, h('b', {}, 'No BOM linked: '), h('span', {}, rm.no_bom.join(', '))) : null,
    ivTable(['Material', 'Size', 'Needed', 'In stock (by supplier)', 'In QC', 'Near machine', 'On order', 'Short', 'Already indented', 'To indent'], rm.lines.map(l => h('tr', {}, h('td', {}, l.name), h('td', {}, h('b', {}, l.size_text || '—')),
      h('td', { class: 'num' }, h('b', {}, ivQ(l.need, l.unit))),
      h('td', { class: 'num' }, ivQ(l.stock, l.unit), l.stock_by_supplier.length ? h('div', { class: 'muted', style: 'font-size:11px' }, l.stock_by_supplier.map(x => `${x.name} ${ivNum(x.qty)}`).join(' · ')) : null), h('td', { class: 'num' }, l.in_qc ? ivQ(l.in_qc, l.unit) : ''), h('td', { class: 'num' }, l.near_machine ? ivQ(l.near_machine, l.unit) : ''),
      h('td', { class: 'num' }, l.on_order ? ivQ(l.on_order, l.unit) : ''), h('td', { class: 'num', style: l.short > 0 ? 'color:var(--danger)' : '' }, l.short > 0 ? ivQ(l.short, l.unit) : '—'),
      h('td', { class: 'num' }, l.indented ? ivQ(l.indented, l.unit) : ''), h('td', { class: 'num', style: l.suggest > 0 ? 'color:var(--danger);font-weight:600' : '' }, l.suggest > 0 ? ivQ(l.suggest, l.unit) : '—'))), 'No BOM for the SKUs of this plan.'),
    h('div', { class: 'row', style: 'margin-top:10px' },
      canDo('indent') && rm.lines.some(l => l.suggest > 0) ? psBtn(`Make indent for the short quantity (${rm.lines.filter(l => l.suggest > 0).length} line${rm.lines.filter(l => l.suggest > 0).length > 1 ? 's' : ''})`, '', async () => {
        const r = await api('POST', '/api/inv/indents', { needed_by: [p.period_from || (p.month + '-01'), today()].sort().pop(), department: 'Production', priority: 'Normal', remarks: `Short for plan ${p.doc_no} (${p.month}${p.period_from ? ', ' + dmy(p.period_from) + ' – ' + dmy(p.period_to) : ''})`,
          lines: rm.lines.filter(l => l.suggest > 0).map(l => ({ material_id: l.material_id, qty: l.suggest, attrs: l.attrs })) });
        toast('Indent made — approve it, then make the purchase order'); location.hash = '#/ind-view/' + r.id;
      }, err) : null,
      canDo('indent') ? h('a', { class: 'btn ghost small', href: '#/ind-plan/' + p.id }, 'Change quantities first') : null, h('span', { class: 'spacer' }),
      h('button', { class: 'btn small ghost', onclick: () => ivExcel(`RM for ${p.doc_no}.xlsx`, [['Raw material', [['Material', 'Size', 'Unit', 'Needed', 'In stock', 'In QC', 'Near machine', 'On order', 'Short', 'Already indented', 'To indent'],
      ...rm.lines.map(l => [l.name, l.size_text, l.unit, l.need, l.stock, l.in_qc, l.near_machine, l.on_order, l.short, l.indented, l.suggest])]], ['By SKU', [['Material', 'Size', 'SKU', 'Pcs', 'Qty'], ...rm.lines.flatMap(l => l.by_sku.map(x => [l.name, l.size_text, x.sku_code, x.pcs, x.qty]))]],
      ['Stock by supplier', [['Material', 'Size', 'Supplier', 'Qty'], ...rm.lines.flatMap(l => l.stock_by_supplier.map(x => [l.name, l.size_text, x.name, x.qty]))]]]) }, '⬇ Excel'))) : null;
  render(ivBack(isT ? '#/plans' : '#/plans/confirmed', 'Plans'), ivHead(`${isT ? 'Monthly plan' : 'Confirmed plan'} ${p.doc_no}`, isT ? p.month : `${dmy(p.period_from)} – ${dmy(p.period_to)} · from ${p.parent_no}`, psPlanPill(p.status),
      canDo('plan_make') && !p.cancelled_at && (isT || ['draft', 'returned'].includes(p.status)) ? h('a', { class: 'btn ghost', href: '#/plan-new/edit-' + p.id }, 'Change') : null),
    h('div', { class: 'card' }, ivKv([['Made by', p.created_by_name], ['Remarks', p.remarks], ['Decided by', p.decided_by_name], ['Note', p.decision_note], ['Cancelled', p.cancelled_at ? p.cancel_reason : ''], ['Total', ivNum(p.total_pcs, 0) + ' pcs']])),
    h('div', { class: 'card' }, ivTable(['Brand / SKU', 'Product', 'Pack size', 'Cartons', 'Pcs', isT ? 'Confirmed so far' : 'Allotted', 'Left'], p.lines.map(l => h('tr', {}, h('td', {}, `${l.sku_code}${l.brand ? ' · ' + l.brand : ''}`),
      h('td', {}, `${l.product_name || ''} ${l.size || ''}`), h('td', { class: 'muted' }, l.pcs_per_pkt && l.pkt_per_ctn ? `${l.pcs_per_pkt} × ${l.pkt_per_ctn} = ${l.pcs_per_pkt * l.pkt_per_ctn} pcs/ctn` : ''),
      h('td', { class: 'num' }, l.ctn ? ivNum(l.ctn) : ''), h('td', { class: 'num' }, ivNum(l.pcs, 0)),
      h('td', { class: 'num' }, ivNum(isT ? l.confirmed : l.allotted, 0)), h('td', { class: 'num' }, h('b', {}, ivNum(l.pcs - (isT ? l.confirmed : l.allotted), 0))))))),
    isT && p.confirmed_plans.length ? h('div', { class: 'card' }, h('h2', {}, 'Confirmed from this plan'), ivTable(['No.', 'Period', 'Pcs', 'Status'], p.confirmed_plans.map(c => h('tr', {}, h('td', {}, h('a', { href: '#/plan-view/' + c.id }, c.doc_no)),
      h('td', {}, `${dmy(c.period_from)} – ${dmy(c.period_to)}`), h('td', { class: 'num' }, ivNum(c.pcs, 0)), h('td', {}, psPlanPill(c.status)))))) : null,
    !isT ? h('div', { class: 'card' }, h('h2', {}, 'Shift allotment'), ivTable(['Date', 'Shift', 'Line', 'SKU', 'Pcs', 'Issue slips', ''], (p.allotments || []).map(a => h('tr', {}, h('td', {}, dmy(a.alot_date)), h('td', {}, a.shift), h('td', {}, a.machine),
      h('td', {}, a.sku_code), h('td', { class: 'num' }, ivNum(a.pcs, 0)), h('td', { class: 'num' }, a.issues || ''),
      h('td', {}, gm && !a.issues ? psBtn('Remove', 'small ghost', async () => { await api('POST', `/api/proc/allotments/${a.id}/cancel`, {}); route(); }, err) : null))), p.status === 'approved' ? 'Not allotted yet.' : 'Allotted after the GM Operations approves.')) : null,
    rmCard, allotForm, err,
    h('div', { class: 'row' }, isT && canDo('plan_make') && !p.cancelled_at ? h('a', { class: 'btn', href: '#/plan-new/confirmed-' + p.id }, 'Confirm part of this plan') : null,
      canDo('indent') ? h('a', { class: 'btn ghost', href: '#/ind-plan/' + p.id }, 'Indent from this plan') : null,
      !isT && canDo('plan_make') && ['draft', 'returned'].includes(p.status) ? act('send', 'Send to GM Operations', '') : null,
      !isT && gm && p.status === 'sent' ? [act('approve', 'Approve', ''), act('return', 'Send back', 'danger', 'Why is it sent back?')] : null,
      canDo('plan_make') && !p.cancelled_at ? act('cancel', 'Cancel plan', 'ghost', 'Reason') : null));
}
async function viewIndPlan(id) {
  await ivMeta();
  const s = await api(`GET`, `/api/proc/plans/${id}/indent-suggest`);
  const err = ivErr(), need = h('input', { type: 'date', value: today() });
  const rows = s.lines.map(l => ({ l, cb: h('input', { type: 'checkbox', checked: l.suggest > 0 }), q: h('input', { type: 'number', step: 'any', value: l.suggest || '', style: 'width:110px' }) }));
  render(ivBack('#/plan-view/' + id, 'Plan ' + s.plan.doc_no), h('h1', {}, `Indent from ${s.plan.doc_no} (${s.plan.month})`),
    h('p', { class: 'sub' }, `What the plan needs (${ivNum(s.plan.total_pcs, 0)} pcs × BOM) less stock in hand, in QC, near the machines, already on order and already indented. Change the quantities if needed; after the indent is approved, make the purchase order from it.`),
    h('div', { class: 'card' }, h('label', { class: 'f', style: 'max-width:220px' }, 'Needed by', need), ivTable(['', 'Material', 'Size', 'Need', 'In stock', 'In QC', 'Near machine', 'On order', 'Short', 'Already indented', 'To indent', 'Indent qty'], rows.map(r => h('tr', {},
      h('td', {}, r.cb), h('td', {}, r.l.name), h('td', {}, h('b', {}, r.l.size_text || '—')), h('td', { class: 'num' }, ivQ(r.l.need, r.l.unit)), h('td', { class: 'num' }, ivQ(r.l.stock, r.l.unit)), h('td', { class: 'num' }, ivQ(r.l.in_qc, r.l.unit)),
      h('td', { class: 'num' }, ivQ(r.l.near_machine, r.l.unit)), h('td', { class: 'num' }, ivQ(r.l.on_order, r.l.unit)), h('td', { class: 'num' }, ivQ(r.l.short, r.l.unit)), h('td', { class: 'num' }, r.l.indented ? ivQ(r.l.indented, r.l.unit) : ''),
      h('td', { class: 'num' }, h('b', {}, ivQ(r.l.suggest, r.l.unit))), h('td', {}, r.q))), 'No BOM for the SKUs of this plan.')),
    err, h('div', { class: 'row' }, psBtn('Make indent', '', async () => {
      const r = await api('POST', '/api/inv/indents', { needed_by: need.value, department: 'Production', remarks: `Short for plan ${s.plan.doc_no} (${s.plan.month})`, lines: rows.filter(x => x.cb.checked && Number(x.q.value) > 0).map(x => ({ material_id: x.l.material_id, qty: x.q.value, attrs: x.l.attrs })) });
      toast('Indent made'); location.hash = '#/ind-view/' + r.id;
    }, err)));
}

// ================= Production report window =================
async function viewPrr() {
  const t = today(), from = h('input', { type: 'date', value: PS.prrFrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: PS.prrTo || t }), box = h('div', {});
  const load = async () => {
    PS.prrFrom = from.value; PS.prrTo = to.value;
    const rows = await api('GET', `/api/floor/docs?kind=prod_report&from=${from.value}&to=${to.value}`);
    ivSet(box, ivTable(['No.', 'Date', 'Shift', 'Line', 'TPC', 'GPC', 'B', 'C pcs', 'C kg', 'Start-up waste', 'Downtime min', ''], rows.map(r => { const T = (r.data && r.data.totals) || {};
      return h('tr', { class: r.cancelled_at ? 'dim' : '' }, h('td', {}, h('a', { href: '#/floor/' + r.id }, r.doc_no), psDocPill(r)), h('td', {}, dmy(r.doc_date)), h('td', {}, r.shift), h('td', {}, r.machine),
        ['tpc', 'gpc', 'b', 'c_pcs'].map(k => h('td', { class: 'num' }, ivNum(T[k], 0))), h('td', { class: 'num' }, ivNum(T.c_kg)), h('td', { class: 'num' }, T.startup_pcs || T.startup_kg ? `${ivNum(T.startup_pcs, 0)} pcs / ${ivNum(T.startup_kg)} kg` : ''),
        h('td', { class: 'num' }, r.data.downtime_min || ''), h('td', {}, h('a', { class: 'btn small ghost', href: '#/floor/' + r.id }, 'Open'))); }), 'No reports in these dates.'));
  };
  [from, to].forEach(x => x.addEventListener('change', load));
  render(ivHead('Shift production reports', 'One per line and shift: shift details, SKU-wise TPC / GPC / B / C, start-up waste, downtime and RM consumed.', canDo('prr') ? h('a', { class: 'btn', href: '#/prr-new' }, '+ Production report') : null),
    h('div', { class: 'card' }, h('div', { class: 'grid', style: 'margin-bottom:12px' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to)), box));
  await load();
}
// Shift details: the format is still to come from Ekansh, so these are the usual ones (more can be added later).
const PRR_DETAILS = [['operator', 'Operator(s)', 'text'], ['start_time', 'Start time', 'time'], ['end_time', 'End time', 'time'], ['run_hours', 'Running hours', 'number'], ['avg_speed_ppm', 'Average speed (pcs / min)', 'number'], ['rated_speed_ppm', 'Rated speed (pcs / min)', 'number'], ['notes', 'Shift notes', 'text']];
async function viewPrrNew(editId) {
  await psMeta(); await ivMeta();
  const edit = editId ? await api('GET', '/api/floor/docs/' + editId) : null;
  const masters = await api('GET', '/api/masters').catch(() => ({ machines: [], shifts: [] }));
  const faults = masters.faults || [];
  const date = h('input', { type: 'date', value: edit ? edit.doc_date : today(), max: today(), disabled: !!edit });
  const shift = ivSelect(masters.shifts.map(s => [s.name, s.name]), edit ? edit.shift : '', '— shift —'); shift.disabled = !!edit;
  const line = ivSelect(masters.machines.map(m => [m.id, m.name]), edit ? edit.machine_id : '', '— line —'); line.disabled = !!edit;
  const det = PRR_DETAILS.map(([k, l, ty]) => ({ k, l, el: h('input', { type: ty, step: 'any', value: edit ? (edit.data.details || {})[k] ?? '' : '' }) }));
  const err = ivErr(), info = h('div', {}), outBody = h('tbody', {}), stopBody = h('tbody', {}), rmBody = h('tbody', {}), oldStops = h('div', {});
  const outs = [], stops = [], rms = new Map(); const bomCache = new Map();
  const T = { el: h('div', { class: 'prsum' }) };
  const sumUp = () => {
    const s = outs.reduce((a, r) => { const v = r.vals(); for (const k in v) a[k] = (a[k] || 0) + v[k]; return a; }, {});
    ivSet(T.el, ['tpc', 'gpc', 'b', 'c'].map(k => h('div', {}, h('span', {}, k.toUpperCase()), h('b', {}, ivNum(s[k] || 0, 0)))), h('div', {}, h('span', {}, 'GPC %'), h('b', {}, s.tpc ? (s.gpc / s.tpc * 100).toFixed(1) + '%' : '—')),
      h('div', {}, h('span', {}, 'Downtime'), h('b', {}, stops.reduce((a, r) => a + r.min(), 0) + ' min')));
    drawRm();
  };
  const addOut = (v = {}) => {
    const d = v.data || {};
    const r = { sku: psSkuSel(v.sku_id, async () => { await bomOf(r.sku.value); r.calc(); }), gpc: psNum({ value: d.gpc ?? '', oninput: () => r.calc() }), b: psNum({ value: d.b ?? '', oninput: () => r.calc() }),
      c: psNum({ value: d.c_pcs ?? '', oninput: () => r.calc() }), ckg: psNum({ value: d.c_kg ?? '', step: 'any', w: 80, oninput: () => r.calc() }), su: psNum({ value: d.startup_pcs ?? '', w: 80 }), skg: psNum({ value: d.startup_kg ?? '', step: 'any', w: 80 }),
      tpc: h('td', { class: 'num' }) };
    r.cPcs = () => { if (r.c.value !== '') return Number(r.c.value) || 0; const k = psSku(r.sku.value); return Number(r.ckg.value) && k.std_weight_g ? Math.round(Number(r.ckg.value) * 1000 / k.std_weight_g) : 0; };
    r.vals = () => { const g = Number(r.gpc.value) || 0, b = Number(r.b.value) || 0, c = r.cPcs(); return { tpc: g + b + c, gpc: g, b, c }; };
    r.calc = () => { r.tpc.textContent = ivNum(r.vals().tpc, 0); r.c.placeholder = r.c.value === '' && r.cPcs() ? String(r.cPcs()) : ''; sumUp(); };
    r.tr = h('tr', {}, h('td', {}, r.sku), r.tpc, h('td', {}, r.gpc), h('td', {}, r.b), h('td', {}, r.c), h('td', {}, r.ckg), h('td', {}, r.su), h('td', {}, r.skg),
      h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { outs.splice(outs.indexOf(r), 1); r.tr.remove(); sumUp(); } }, '✕')));
    outs.push(r); outBody.append(r.tr); if (r.sku.value) bomOf(r.sku.value).then(() => r.calc()); r.calc();
  };
  const addStop = (v = {}) => {
    const r = { f: ivSelect(faults.map(f => [f.no, `${f.no} · ${f.name}`]), v.fault_no || '', '— fault —'), s: h('input', { type: 'time', value: v.start_time || '' }), e: h('input', { type: 'time', value: v.end_time || '' }),
      op: h('input', { value: v.operator || '', style: 'width:120px' }), rk: h('input', { value: v.remarks || '' }), m: h('td', { class: 'num' }) };
    r.min = () => { if (!r.s.value || !r.e.value) return 0; const [a, b] = r.s.value.split(':').map(Number), [c, d] = r.e.value.split(':').map(Number); return ((c * 60 + d) - (a * 60 + b) + 1440) % 1440; };
    [r.s, r.e].forEach(x => x.addEventListener('input', () => { r.m.textContent = r.min() || ''; sumUp(); }));
    r.tr = h('tr', {}, h('td', {}, r.f), h('td', {}, r.s), h('td', {}, r.e), r.m, h('td', {}, r.op), h('td', {}, r.rk), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { stops.splice(stops.indexOf(r), 1); r.tr.remove(); sumUp(); } }, '✕')));
    stops.push(r); stopBody.append(r.tr); r.m.textContent = r.min() || '';
  };
  async function bomOf(skuId) { const k = psSku(skuId); if (!k.product_id || bomCache.has(k.product_id)) return; bomCache.set(k.product_id, await api('GET', '/api/floor/bom/' + k.product_id).catch(() => [])); }
  const rmRow = (m) => {
    if (rms.has(m.material_id)) { Object.assign(rms.get(m.material_id).m, { issue: m.issue, return: m.return }); return; }
    const r = { m, open: h('input', { type: 'number', step: 'any', value: m.opening ?? '', style: 'width:90px', oninput: () => drawRm() }), close: h('input', { type: 'number', step: 'any', value: m.closing ?? '', style: 'width:90px', oninput: () => drawRm() }),
      rk: h('input', { value: m.remarks || '', style: 'width:140px' }), cells: [h('td', { class: 'num' }), h('td', { class: 'num' }), h('td', { class: 'num' }), h('td', { class: 'num' }), h('td', { class: 'num' })] };
    r.tr = h('tr', {}, h('td', {}, m.name), h('td', {}, r.open), r.cells[0], r.cells[1], h('td', {}, r.close), r.cells[2], r.cells[3], r.cells[4], h('td', {}, r.rk));
    rms.set(m.material_id, r); rmBody.append(r.tr);
  };
  function drawRm() {
    const bom = new Map();
    for (const o of outs) { const k = psSku(o.sku.value), list = bomCache.get(k.product_id) || []; for (const b of list) { bom.set(b.material_id, (bom.get(b.material_id) || 0) + o.vals().tpc * (Number(b.qty_per_1000) || 0) / 1000); if (!rms.has(b.material_id)) rmRow({ material_id: b.material_id, name: b.name, unit: b.unit, issue: 0, return: 0 }); } }
    for (const r of rms.values()) {
      const net = (Number(r.open.value) || 0) + (r.m.issue || 0) - (r.m.return || 0) - (Number(r.close.value) || 0), bq = bom.get(r.m.material_id) || 0, diff = net - bq;
      r.cells[0].textContent = ivNum(r.m.issue || 0, 3); r.cells[1].textContent = ivNum(r.m.return || 0, 3); r.cells[2].textContent = ivNum(net, 3); r.cells[3].textContent = ivNum(bq, 3);
      ivSet(r.cells[4], h('b', { style: Math.abs(diff) > 0.0005 ? `color:var(${diff > 0 ? '--danger' : '--ok'})` : '' }, `${diff > 0 ? '+' : ''}${ivNum(diff, 3)}${bq ? ` (${(diff / bq * 100).toFixed(1)}%)` : ''}`));
    }
  }
  async function prefill() {
    if (!date.value || !shift.value || !line.value) { ivSet(info, h('p', { class: 'muted' }, 'Choose the date, shift and line: issues and returns of that shift come in by themselves.')); return; }
    const p = await api('GET', `/api/floor/prod-report/prefill?date=${date.value}&shift=${encodeURIComponent(shift.value)}&machine_id=${line.value}`);
    if (p.existing && !edit) { ivSet(info, h('div', { class: 'notice' }, h('b', {}, `${p.existing.doc_no} is already the report of this line and shift.`), h('a', { href: '#/floor/' + p.existing.id }, 'Open it →'))); return; }
    ivSet(info, p.allotments.length ? h('p', { class: 'muted' }, 'Allotted for this shift: ' + p.allotments.map(a => `${a.sku_code} ${ivNum(a.pcs, 0)} pcs (${a.plan_no})`).join(', ')) : h('p', { class: 'muted' }, 'No shift allotment for this line and shift.'));
    if (!edit && !outs.some(o => o.sku.value)) { outBody.replaceChildren(); outs.length = 0; (p.allotments.length ? p.allotments : [{}]).forEach(a => addOut({ sku_id: a.sku_id })); }
    for (const m of p.materials) rmRow(m);
    const other = p.stops.filter(s => !edit || s.report_id !== edit.id);
    ivSet(oldStops, other.length ? [h('p', { class: 'muted', style: 'margin:0 0 6px' }, 'Already in the downtime log for this shift (not part of this report):'), ivTable(['Fault', 'From', 'To', 'Min', 'Remarks'], other.map(s => h('tr', {}, h('td', {}, `${s.fault_no} · ${s.fault_name || ''}`), h('td', {}, s.start_time), h('td', {}, s.end_time), h('td', { class: 'num' }, s.minutes), h('td', {}, s.remarks))))] : null);
    sumUp();
  }
  [date, shift, line].forEach(x => x.addEventListener('change', prefill));
  if (edit) { edit.lines.filter(l => l.role === 'out').forEach(l => addOut(l)); edit.stops.forEach(s => addStop(s)); for (const l of edit.lines.filter(x => x.role === 'rm')) rmRow({ material_id: l.material_id, name: l.material_name, unit: l.unit, ...l.data }); }
  else { addStop(); }
  const reason = h('input', { placeholder: 'Why it is corrected (required)' });
  const save = psBtn(edit ? 'Save correction' : 'Save report', '', async () => {
    const b = { doc_date: date.value, shift: shift.value, machine_id: line.value, reason: reason.value, details: Object.fromEntries(det.map(d => [d.k, d.el.value])),
      lines: outs.map(r => ({ sku_id: r.sku.value, gpc: r.gpc.value, b: r.b.value, c_pcs: r.c.value, c_kg: r.ckg.value, startup_pcs: r.su.value, startup_kg: r.skg.value })),
      stops: stops.map(r => ({ fault_no: r.f.value, start_time: r.s.value, end_time: r.e.value, operator: r.op.value, remarks: r.rk.value })),
      rm: [...rms.values()].map(r => ({ material_id: r.m.material_id, opening: r.open.value, closing: r.close.value, remarks: r.rk.value })) };
    const r = edit ? await api('PUT', '/api/floor/prod-report/' + edit.id, b) : await api('POST', '/api/floor/prod-report', b);
    toast('Saved'); location.hash = '#/floor/' + r.id;
  }, err);
  const th = (list) => h('thead', {}, h('tr', {}, list.map(x => h('th', {}, x))));
  render(ivBack('#/prr', 'Shift production reports'), h('h1', {}, edit ? `Correct ${edit.doc_no}` : 'Production report'),
    h('p', { class: 'sub' }, 'TPC = GPC + B + C (sorting is not part of TPC). Start-up waste is written separately. Stops written here go into the downtime log. RM consumed = opening at machine + issue − return − left at machine, compared with BOM × TPC.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Shift', shift), h('label', { class: 'f' }, 'Line', line)), info),
    h('div', { class: 'card' }, h('h2', {}, 'Shift details'), h('p', { class: 'muted', style: 'font-size:12px;margin-top:-4px' }, 'Standard fields until the final format is set.'), h('div', { class: 'grid' }, det.map(d => h('label', { class: 'f' }, d.l, d.el)))),
    h('div', { class: 'card' }, h('h2', {}, 'Output by SKU (pcs)'), h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, th(['Brand / SKU', 'TPC', 'GPC', 'B grade', 'C grade pcs', 'C grade kg', 'Start-up waste pcs', 'Start-up waste kg', '']), outBody)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => addOut() }, '+ Another SKU')), T.el),
    h('div', { class: 'card' }, h('h2', {}, 'Downtime'), oldStops, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, th(['Fault', 'From', 'To', 'Min', 'Operator', 'Remarks', '']), stopBody)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => addStop() }, '+ Another stop'))),
    h('div', { class: 'card' }, h('h2', {}, 'RM consumed'), h('p', { class: 'muted', style: 'font-size:12px;margin-top:-4px' }, 'Issue and return come from the issue / return slips of this line and shift. Opening = what was left at the machine from the last shift.'),
      h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, th(['Material', 'Opening at machine', 'Issued', 'Returned', 'Left at machine', 'Net consumed', 'BOM × TPC', 'Difference', 'Remarks']), rmBody))),
    edit ? h('div', { class: 'card' }, h('label', { class: 'f' }, 'Reason for the correction *', reason)) : null, err, h('div', { class: 'row' }, save));
  await prefill(); sumUp();
}

// ================= Any shop-floor document =================
async function viewFloor(id) {
  await psMeta();
  const d = await api('GET', '/api/floor/docs/' + id);
  const err = ivErr(), D = d.data || {};
  const back = d.kind === 'prod_report' ? ['#/prr', 'Shift production reports'] : ['bale', 'bale_move'].includes(d.kind) ? ['#/bales', 'Bales'] : ['#/pkr', 'Packing & yard'];
  let body;
  if (d.kind === 'prod_report') {
    const outs = d.lines.filter(l => l.role === 'out'), rm = d.lines.filter(l => l.role === 'rm');
    body = [h('div', { class: 'card' }, h('h2', {}, 'Shift details'), ivKv(PRR_DETAILS.map(([k, l]) => [l, (D.details || {})[k]]))),
      h('div', { class: 'card' }, h('h2', {}, 'Output by SKU'), ivTable(['SKU', 'Product', 'TPC', 'GPC', 'B', 'C pcs', 'C kg', 'Start-up waste'], outs.map(l => h('tr', {}, h('td', {}, l.sku_code), h('td', {}, `${l.product_name || ''} ${l.size || ''}`),
        ['tpc', 'gpc', 'b', 'c_pcs'].map(k => h('td', { class: 'num' }, ivNum(l.data[k], 0))), h('td', { class: 'num' }, ivNum(l.data.c_kg)), h('td', { class: 'num' }, `${ivNum(l.data.startup_pcs, 0)} pcs · ${ivNum(l.data.startup_kg)} kg`))))),
      h('div', { class: 'card' }, h('h2', {}, `Downtime (${D.downtime_min || 0} min)`), ivTable(['Fault', 'From', 'To', 'Min', 'Operator', 'Remarks'], d.stops.map(s => h('tr', {}, h('td', {}, `${s.fault_no} · ${s.fault_name || ''}`), h('td', {}, s.start_time), h('td', {}, s.end_time),
        h('td', { class: 'num' }, s.minutes), h('td', {}, s.operator), h('td', {}, s.remarks))), 'No stops.')),
      h('div', { class: 'card' }, h('h2', {}, 'RM consumed vs BOM × TPC'), ivTable(['Material', 'Opening', 'Issued', 'Returned', 'Left', 'Net consumed', 'BOM × TPC', 'With wastage allowed', 'Difference'], rm.map(l => h('tr', {}, h('td', {}, l.material_name),
        ['opening', 'issue', 'return', 'closing'].map(k => h('td', { class: 'num' }, ivNum(l.data[k], 3))), h('td', { class: 'num' }, h('b', {}, ivNum(l.data.net, 3))), h('td', { class: 'num' }, ivNum(l.data.bom, 3)), h('td', { class: 'num' }, ivNum(l.data.bom_allow, 3)),
        h('td', { class: 'num', style: l.data.diff > 0.0005 ? 'color:var(--danger)' : '' }, `${l.data.diff > 0 ? '+' : ''}${ivNum(l.data.diff, 3)}${l.data.diff_pct !== null ? ` (${l.data.diff_pct}%)` : ''}`))), 'No material.'))];
  } else if (d.kind === 'pack_report') {
    body = [h('div', { class: 'card' }, ivTable(['SKU', 'Packed', 'Bulk', 'Sorting', 'B grade', 'C grade kg', 'Report GPC / B / C kg', 'Difference GPC / B / C kg'], d.lines.map(l => { const x = l.data, r = x.report, df = x.diff;
      return h('tr', {}, h('td', {}, l.sku_code), h('td', { class: 'num' }, `${l.ctn} ctn${l.pkt ? ` ${l.pkt} pkt` : ''}${l.pcs ? ` ${l.pcs} pcs` : ''} = ${ivNum(x.packed_pcs, 0)}`), h('td', { class: 'num' }, `${ivNum(x.bulk_kg)} kg = ${ivNum(x.bulk_pcs, 0)}`),
        h('td', { class: 'num' }, `${ivNum(x.sort_kg)} kg = ${ivNum(x.sort_pcs, 0)}`), h('td', { class: 'num' }, ivNum(x.b_pcs, 0)), h('td', { class: 'num' }, ivNum(x.c_kg)), h('td', { class: 'num' }, r ? `${ivNum(r.gpc, 0)} / ${ivNum(r.b, 0)} / ${ivNum(r.c_kg)}` : '—'),
        h('td', { class: 'num', style: df && (df.gpc || df.b || df.c_kg) ? 'color:var(--danger);font-weight:600' : '' }, df ? `${df.gpc} / ${df.b} / ${df.c_kg}` : '—')); })),
      h('p', { class: 'muted', style: 'font-size:13px' }, `Packed cartons are in ${d.location_name} (packing hold) until moved to the FG godown. Bulk, sorting, B and C are at ${d.to_location_name}.`))];
  } else if (d.kind === 'sort') {
    body = [h('div', { class: 'card' }, ivKv([['Product', `${d.lines[0].product_name} ${d.lines[0].size || ''}`], ['Taken from sorting stock', ivNum(D.taken, 0) + ' pcs'], ['A grade (to bulk, to be packed)', ivNum(D.a, 0)], ['B grade', ivNum(D.b, 0)], ['C grade', ivNum(D.c_kg) + ' kg'], ['Where', d.location_name]]))];
  } else if (d.kind === 'c_check') {
    body = [h('div', { class: 'card' }, ivTable(['Product', 'Written in report', 'Standard (C pcs × weight)', 'Weighed', 'Difference'], d.lines.map(l => h('tr', {}, h('td', {}, `${l.product_name} ${l.size || ''}`), h('td', { class: 'num' }, ivNum(l.data.written) + ' kg'),
      h('td', { class: 'num' }, l.data.std_kg !== null ? ivNum(l.data.std_kg) + ' kg' : '—'), h('td', { class: 'num' }, h('b', {}, ivNum(l.data.weighed) + ' kg')), h('td', { class: 'num', style: Math.abs(l.data.diff) > 0.001 ? 'color:var(--danger)' : '' }, ivNum(l.data.diff) + ' kg')))))];
  } else {
    body = [h('div', { class: 'card' }, ivTable(['What', 'Bale no.', 'Cartons / pcs', 'Kg', 'Details'], d.lines.map(l => h('tr', {}, h('td', {}, l.sku_code ? `${l.sku_code} (${l.role === 'BLOOSE' ? 'B grade' : 'from bulk'})` : l.scrap_type || `${l.product_name || ''} ${l.size || ''}`),
      h('td', {}, l.bale_no ? h('b', {}, l.bale_no) : ''), h('td', { class: 'num' }, l.ctn ? `${l.ctn} ctn = ${ivNum(l.pcs, 0)}` : l.pcs ? ivNum(l.pcs, 0) : ''), h('td', { class: 'num' }, l.kg ? ivNum(l.kg) : ''), h('td', {}, l.data.form || l.data.remarks || ''))))) ];
  }
  const canCancel = !d.cancelled_at && canDo(d.kind === 'prod_report' ? 'prr_cancel' : 'floor_cancel');
  render(ivBack(...back), ivHead(`${FLOOR_LABEL[d.kind]} ${d.doc_no}`, [dmy(d.doc_date), d.shift, d.machine].filter(Boolean).join(' · '), psDocPill(d),
      d.kind === 'prod_report' ? h('button', { class: 'btn ghost', onclick: () => ivPrint('prr', d.id) }, 'Print') : null,
      d.kind === 'bale' ? h('button', { class: 'btn ghost', onclick: () => ivPrint('bales', d.id) }, 'Print bale labels') : null,
      d.kind === 'prod_report' && canDo('prr_edit') && !d.cancelled_at ? h('a', { class: 'btn ghost', href: '#/prr-new/' + d.id }, 'Correct') : null,
      d.kind === 'prod_report' && canDo('pack') && !d.cancelled_at && !d.used_by.some(x => x.kind === 'pack_report') ? h('a', { class: 'btn', href: '#/pkr-new/' + d.id }, '+ Packing report') : null,
      d.kind === 'pack_report' && canDo('ccheck') && !d.cancelled_at && !d.used_by.some(x => x.kind === 'c_check') ? h('a', { class: 'btn', href: '#/ccheck-new/' + d.id }, 'Check C grade') : null),
    h('div', { class: 'card' }, ivKv([['Report', d.ref_doc_no ? h('a', { href: '#/floor/' + d.ref_doc_id }, d.ref_doc_no) : ''], ['From / at', d.location_name], ['To', d.to_location_name], ['By', d.person], ['Remarks', d.remarks],
      ['Entered by', d.created_by_name], ['Corrected by', d.edited_by_name], ['Used by', d.used_by.length ? d.used_by.map(x => x.doc_no).join(', ') : ''], ['Cancelled', d.cancelled_at ? `${d.cancel_reason} (${d.cancelled_by_name})` : '']])),
    body, err, canCancel ? h('div', { class: 'row' }, psCancel(`/api/floor/docs/${d.id}/cancel`, 'Cancel', err)) : null);
}

// ================= Packing & yard =================
async function viewPkr(kind) {
  const kinds = { pack: 'pack_report,manual_pack,sort', check: 'c_check', yard: 'scrap,bale,bale_move' };
  kind = kinds[kind] ? kind : 'pack';
  const rows = await api('GET', `/api/floor/docs?kind=${kinds[kind]}`);
  render(ivHead('Packing & yard', 'Packing reports, manual packing of bulk and B grade, sorting, C grade checks, scrap and bales.',
      canDo('pack') ? h('a', { class: 'btn', href: '#/pkr-new' }, '+ Packing report') : null, canDo('pack') ? h('a', { class: 'btn ghost', href: '#/mpack-new' }, '+ Manual packing') : null,
      canDo('pack') ? h('a', { class: 'btn ghost', href: '#/sort-new' }, '+ Sorting') : null, canDo('yard') ? h('a', { class: 'btn ghost', href: '#/scrap-new' }, '+ Scrap') : null),
    ivTabs([['pack', 'Packing & sorting', '#/pkr'], ['check', 'C grade checks', '#/pkr/check'], ['yard', 'Scrap & bales', '#/pkr/yard']], kind),
    h('div', { class: 'card' }, ivTable(['No.', 'Date', 'What', 'Shift / line', 'From / at', 'To', 'Report', 'Lines', ''], rows.map(r => h('tr', { class: r.cancelled_at ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/floor/' + r.id }, r.doc_no), psDocPill(r)), h('td', {}, dmy(r.doc_date)), h('td', {}, FLOOR_LABEL[r.kind]), h('td', {}, [r.shift, r.machine].filter(Boolean).join(' · ')),
      h('td', {}, r.location_name || ''), h('td', {}, r.to_location_name || ''), h('td', {}, r.ref_doc_no ? h('a', { href: '#/floor/' + r.ref_doc_id }, r.ref_doc_no) : ''), h('td', { class: 'num' }, r.line_count),
      h('td', {}, h('a', { class: 'btn small ghost', href: '#/floor/' + r.id }, 'Open')))), 'Nothing yet.')));
}
async function viewPkrNew(repId) {
  await psMeta();
  const t = today(), reps = (await api('GET', `/api/floor/docs?kind=prod_report&open=1&from=${new Date(Date.parse(t) - 14 * 864e5).toISOString().slice(0, 10)}`));
  const rep = ivSelect(reps.map(r => [r.id, `${r.doc_no} · ${dmy(r.doc_date)} ${r.shift} · ${r.machine} · GPC ${ivNum((r.data.totals || {}).gpc, 0)}`]), repId || '', '— production report —', () => { location.hash = '#/pkr-new/' + (rep.value || ''); });
  const R = rep.value ? await api('GET', '/api/floor/docs/' + rep.value) : null;
  const date = h('input', { type: 'date', value: R ? R.doc_date : t, max: t });
  const hold = psLocSel(['hold'], undefined), loose = psLocSel(['bale', 'hold', 'fg', 'both'], (psLoc('bale')[0] || {}).id);
  const body = h('tbody', {}), rows = [], err = ivErr();
  const add = (sku, rep) => {
    const r = { sku: psSkuSel(sku, () => r.calc()), ctn: psNum({ w: 80, oninput: () => r.calc() }), pkt: psNum({ w: 70, oninput: () => r.calc() }), pcs: psNum({ w: 80, oninput: () => r.calc() }),
      bulk: psNum({ step: 'any', w: 80, oninput: () => r.calc() }), sort: psNum({ step: 'any', w: 80, oninput: () => r.calc() }), b: psNum({ w: 80, value: rep ? rep.b : '', oninput: () => r.calc() }), c: psNum({ step: 'any', w: 80, value: rep ? rep.c_kg : '', oninput: () => r.calc() }),
      chk: h('td', { style: 'font-size:12px' }) };
    r.calc = () => {
      const k = psSku(r.sku.value), g = Number(k.std_weight_g) || 0;
      const packed = Math.round((Number(r.ctn.value) || 0) * (k.pcs_per_pkt || 0) * (k.pkt_per_ctn || 0) + (Number(r.pkt.value) || 0) * (k.pcs_per_pkt || 0) + (Number(r.pcs.value) || 0));
      const bulk = g ? Math.round((Number(r.bulk.value) || 0) * 1000 / g) : 0, sort = g ? Math.round((Number(r.sort.value) || 0) * 1000 / g) : 0;
      const lines = [`Packed ${ivNum(packed, 0)} + bulk ${ivNum(bulk, 0)} + sorting ${ivNum(sort, 0)} = ${ivNum(packed + bulk + sort, 0)} pcs`];
      if (!g && (r.bulk.value || r.sort.value)) lines.push('Set the SKU weight (BOM master) to turn kg into pcs');
      ivSet(r.chk, lines.map(x => h('div', {}, x)), rep ? h('div', { style: packed + bulk + sort !== rep.gpc ? 'color:var(--danger);font-weight:600' : 'color:var(--ok)' }, `Report GPC ${ivNum(rep.gpc, 0)} · diff ${ivNum(packed + bulk + sort - rep.gpc, 0)}`) : null,
        rep && Number(r.b.value || 0) !== rep.b ? h('div', { style: 'color:var(--danger)' }, `B: report ${rep.b}`) : null, rep && Math.abs(Number(r.c.value || 0) - rep.c_kg) > 0.001 ? h('div', { style: 'color:var(--danger)' }, `C: report ${rep.c_kg} kg`) : null);
    };
    r.tr = h('tr', {}, h('td', {}, r.sku), h('td', {}, r.ctn), h('td', {}, r.pkt), h('td', {}, r.pcs), h('td', {}, r.bulk), h('td', {}, r.sort), h('td', {}, r.b), h('td', {}, r.c), r.chk);
    rows.push(r); body.append(r.tr); r.calc();
  };
  if (R) R.lines.filter(l => l.role === 'out').forEach(l => add(l.sku_id, l.data)); else add();
  const save = psBtn('Save packing report', '', async () => {
    const r = await api('POST', '/api/floor/pack-report', { doc_date: date.value, ref_doc_id: rep.value || null, hold_location_id: hold.value, loose_location_id: loose.value,
      lines: rows.map(x => ({ sku_id: x.sku.value, ctn: x.ctn.value, pkt: x.pkt.value, pcs: x.pcs.value, bulk_kg: x.bulk.value, sort_kg: x.sort.value, b_pcs: x.b.value, c_kg: x.c.value })) });
    toast(r.diffs.length ? 'Saved — differences with the production report are shown' : 'Saved'); location.hash = '#/floor/' + r.id;
  }, err);
  render(ivBack('#/pkr', 'Packing & yard'), h('h1', {}, 'Packing report'),
    h('p', { class: 'sub' }, 'For one production report: how much of GPC was packed (cartons, into the packing hold), how much is bulk and how much goes to sorting (in kg, turned into pcs with the SKU weight). Check B and C against the report.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f', style: 'grid-column:span 2' }, 'Production report', rep), h('label', { class: 'f' }, 'Date', date),
      h('label', { class: 'f' }, 'Packed cartons go to (packing hold)', hold), h('label', { class: 'f' }, 'Bulk, sorting, B and C kept at', loose))),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['SKU', 'Cartons', 'Packets', 'Loose pcs', 'Bulk kg', 'Sorting kg', 'B grade pcs', 'C grade kg', 'Check'].map(x => h('th', {}, x)))), body)),
      R ? null : h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => add() }, '+ Another SKU'))),
    err, h('div', { class: 'row' }, save));
}
async function psFgStockAt(locId) { return locId ? api('GET', '/api/fg/stock?location_id=' + locId).catch(() => []) : []; }
async function viewMpackNew() {
  await psMeta();
  const from = psLocSel(['bale', 'hold', 'fg', 'both'], (psLoc('bale')[0] || {}).id), to = psLocSel(['fg', 'both'], (PS.meta.locations.find(l => l.name === 'FG Store') || psLoc(['fg', 'both'])[0] || {}).id);
  const date = h('input', { type: 'date', value: today(), max: today() }), avail = h('div', {}), body = h('tbody', {}), rows = [], err = ivErr();
  const showAvail = async () => { const st = (await psFgStockAt(from.value)).filter(r => ['BULK', 'BLOOSE'].includes(r.grade));
    ivSet(avail, st.length ? ivTable(['Waiting to be packed', 'Product', 'Pcs'], st.map(r => h('tr', {}, h('td', {}, r.grade === 'BULK' ? 'Bulk (A grade)' : 'B grade'), h('td', {}, `${r.product_name} ${r.size || ''}`), h('td', { class: 'num' }, ivNum(r.qty, 0))))) : h('p', { class: 'muted' }, 'No bulk or B grade waiting here.')); };
  from.addEventListener('change', showAvail);
  const add = () => { const r = { src: ivSelect([['BULK', 'Bulk → A cartons'], ['BLOOSE', 'B grade → B cartons']], 'BULK'), sku: psSkuSel(''), ctn: psNum({ w: 80 }), pkt: psNum({ w: 70 }), pcs: psNum({ w: 80 }) };
    r.tr = h('tr', {}, h('td', {}, r.src), h('td', {}, r.sku), h('td', {}, r.ctn), h('td', {}, r.pkt), h('td', {}, r.pcs), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕'))); rows.push(r); body.append(r.tr); };
  add();
  const save = psBtn('Save manual packing', '', async () => { const r = await api('POST', '/api/floor/manual-pack', { doc_date: date.value, from_location_id: from.value, to_location_id: to.value, lines: rows.map(x => ({ source: x.src.value, sku_id: x.sku.value, ctn: x.ctn.value, pkt: x.pkt.value, pcs: x.pcs.value })) }); toast('Saved'); location.hash = '#/floor/' + r.id; }, err);
  render(ivBack('#/pkr', 'Packing & yard'), h('h1', {}, 'Manual packing'), h('p', { class: 'sub' }, 'Bulk from GPC packed by hand into cartons (A grade), and B grade packed into cartons. They go into the FG godown.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'Cartons go to', to)), avail),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Packed from', 'SKU', 'Cartons', 'Packets', 'Pcs', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: add }, '+ Another line'))), err, h('div', { class: 'row' }, save));
  await showAvail();
}
async function viewSortNew() {
  await psMeta();
  const at = psLocSel(['bale', 'hold', 'fg', 'both'], (psLoc('bale')[0] || {}).id), date = h('input', { type: 'date', value: today(), max: today() });
  const prod = psProdSel('', () => show()), taken = psNum({ w: 120 }), a = psNum({ w: 120 }), b = psNum({ w: 120 }), c = psNum({ step: 'any', w: 120 }), avail = h('span', { class: 'muted' }), err = ivErr();
  const show = async () => { const st = (await psFgStockAt(at.value)).filter(r => r.grade === 'SORT');
    const mine = st.find(r => r.product_id === Number(prod.value)); avail.textContent = prod.value ? `Sorting stock here: ${ivNum(mine ? mine.qty : 0, 0)} pcs` : st.length ? 'Waiting for sorting: ' + st.map(r => `${r.product_name} ${r.size || ''} ${ivNum(r.qty, 0)}`).join(', ') : 'No sorting stock here.'; };
  at.addEventListener('change', show);
  const save = psBtn('Save sorting', '', async () => { const r = await api('POST', '/api/floor/sort', { doc_date: date.value, location_id: at.value, product_id: prod.value, taken_pcs: taken.value, a_pcs: a.value, b_pcs: b.value, c_kg: c.value }); toast('Saved'); location.hash = '#/floor/' + r.id; }, err);
  render(ivBack('#/pkr', 'Packing & yard'), h('h1', {}, 'Sorting'), h('p', { class: 'sub' }, 'Labour sorts the sorting stock into A (goes to bulk, to be packed), B and C. Keep entering until the sorting stock is zero.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Where', at), h('label', { class: 'f' }, 'Product', prod)), avail),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Pcs taken from sorting stock *', taken), h('label', { class: 'f' }, 'A grade pcs', a), h('label', { class: 'f' }, 'B grade pcs', b), h('label', { class: 'f' }, 'C grade kg', c))),
    err, h('div', { class: 'row' }, save));
  await show();
}
async function viewCcheckNew(repId) {
  await psMeta();
  const reps = await api('GET', '/api/floor/docs?kind=pack_report&open=1');
  const rep = ivSelect(reps.map(r => [r.id, `${r.doc_no} · ${dmy(r.doc_date)} ${r.shift} · ${r.machine || ''} · C ${ivNum((r.data.totals || {}).c_kg)} kg`]), repId || '', '— packing report —', () => { location.hash = '#/ccheck-new/' + (rep.value || ''); });
  const R = rep.value ? await api('GET', '/api/floor/docs/' + rep.value) : null, err = ivErr(), date = h('input', { type: 'date', value: today(), max: today() });
  const prods = R ? [...new Map(R.lines.map(l => [l.product_id, l])).values()] : [];
  const rows = prods.map(l => { const written = R.lines.filter(x => x.product_id === l.product_id).reduce((a, x) => a + (Number(x.data.c_kg) || 0), 0); return { l, written, w: psNum({ step: 'any', w: 120 }) }; });
  const save = psBtn('Confirm weight', '', async () => { const r = await api('POST', '/api/floor/c-check', { doc_date: date.value, ref_doc_id: rep.value, lines: rows.map(x => ({ product_id: x.l.product_id, weighed_kg: x.w.value })) }); toast('Saved'); location.hash = '#/floor/' + r.id; }, err);
  render(ivBack('#/pkr/check', 'C grade checks'), h('h1', {}, 'C grade weight check'), h('p', { class: 'sub' }, 'Weighed by a person other than the one who wrote the report. The stock of loose C grade becomes what was weighed; then it goes to the bale area.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f', style: 'grid-column:span 2' }, 'Packing report', rep), h('label', { class: 'f' }, 'Date', date))),
    R ? h('div', { class: 'card' }, ivTable(['Product', 'Written in the report', 'Standard (BOM weight)', 'Weighed kg'], rows.map(x => { const rl = R.lines.filter(y => y.product_id === x.l.product_id); const cp = rl.reduce((a, y) => a + (y.data.report ? y.data.report.c_pcs : 0), 0);
      return h('tr', {}, h('td', {}, `${x.l.product_name} ${x.l.size || ''}`), h('td', { class: 'num' }, ivNum(x.written) + ' kg'), h('td', { class: 'num' }, cp && x.l.std_weight_g ? `${ivNum(cp * x.l.std_weight_g / 1000)} kg (${ivNum(cp, 0)} pcs)` : '—'), h('td', {}, x.w)); }))) : null,
    err, R ? h('div', { class: 'row' }, save) : null);
}
async function viewScrapNew() {
  await psMeta();
  const at = psLocSel(['yard', 'bale', 'sell'], (psLoc('yard')[0] || {}).id), date = h('input', { type: 'date', value: today(), max: today() }), body = h('tbody', {}), rows = [], err = ivErr();
  const add = () => { const r = { st: ivSelect(PS.meta.scrap_types.filter(s => s.active).map(s => [s.id, s.name]), '', '— scrap type —'), kg: psNum({ step: 'any', w: 110 }), form: ivSelect([['loose', 'Loose / bags'], ['tied', 'Tied'], ['bag', 'In bags']], 'loose'), rk: h('input', {}) };
    r.tr = h('tr', {}, h('td', {}, r.st), h('td', {}, r.kg), h('td', {}, r.form), h('td', {}, r.rk), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕'))); rows.push(r); body.append(r.tr); };
  PS.meta.scrap_types.filter(s => s.active).forEach(() => add()); rows.forEach((r, i) => { r.st.value = PS.meta.scrap_types.filter(s => s.active)[i].id; });
  const save = psBtn('Save scrap', '', async () => { const r = await api('POST', '/api/floor/scrap', { doc_date: date.value, location_id: at.value, lines: rows.map(x => ({ scrap_type_id: x.st.value, kg: x.kg.value, form: x.form.value, remarks: x.rk.value })) }); toast('Saved'); location.hash = '#/floor/' + r.id; }, err);
  render(ivBack('#/pkr/yard', 'Scrap & bales'), h('h1', {}, 'Scrap entry'), h('p', { class: 'sub' }, 'Scrap collected with its weight, by type. Bale it under Bales (each bale gets the next number); cores can be tied.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Kept at (scrap yard)', at))),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Scrap type', 'Kg', 'Kept as', 'Remarks', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: add }, '+ Another line'))), err, h('div', { class: 'row' }, save));
}
async function viewBales(st) {
  await psMeta();
  st = ['in_stock', 'sold', 'all'].includes(st) ? st : 'in_stock';
  const rows = await api('GET', '/api/floor/bales?status=' + st), err = ivErr();
  const picks = rows.map(b => ({ b, cb: h('input', { type: 'checkbox' }) }));
  const to = psLocSel(['sell', 'yard', 'bale', 'fg', 'both'], (psLoc('sell')[0] || {}).id);
  render(ivHead('Bales', 'One running bale number for every product: C grade, nonwoven scrap, plastic scrap and the rest.', canDo('yard') ? h('a', { class: 'btn', href: '#/bale-new' }, '+ Make bales') : null),
    ivTabs([['in_stock', 'In stock', '#/bales'], ['sold', 'Sold', '#/bales/sold'], ['all', 'All', '#/bales/all']], st),
    h('div', { class: 'card' }, ivTable([st === 'in_stock' && canDo('yard') ? '' : null, 'Bale no.', 'What', 'Kg', 'Made on', 'Where', 'Status', 'Made by doc'].filter(x => x !== null), picks.map(({ b, cb }) => h('tr', { class: b.status === 'cancelled' ? 'dim' : '' },
      st === 'in_stock' && canDo('yard') ? h('td', {}, cb) : null, h('td', {}, h('b', {}, b.bale_no)), h('td', {}, b.what), h('td', { class: 'num' }, ivNum(b.kg)), h('td', {}, dmy(b.made_on)), h('td', {}, b.location_name),
      h('td', {}, b.status === 'in_stock' ? h('span', { class: 'pill st-completed' }, 'In stock') : b.status === 'sold' ? h('span', { class: 'pill st-planned' }, 'Sold') : h('span', { class: 'pill st-cancelled' }, 'Cancelled')),
      h('td', {}, b.doc_id ? h('a', { href: '#/floor/' + b.doc_id }, b.made_doc) : ''))), 'No bales.'),
      st === 'in_stock' && canDo('yard') && rows.length ? h('div', { class: 'row', style: 'margin-top:12px' }, h('span', {}, 'Move ticked bales to'), h('div', { style: 'width:220px' }, to),
        psBtn('Move', 'ghost', async () => { await api('POST', '/api/floor/bale-move', { to_location_id: to.value, bale_ids: picks.filter(x => x.cb.checked).map(x => x.b.id) }); toast('Moved'); route(); }, err),
        h('span', { class: 'spacer' }), h('button', { class: 'btn ghost', onclick: () => { const ids = picks.filter(x => x.cb.checked).map(x => x.b.id); if (!ids.length) return toast('Tick the bales to print', true); ivPrint('bales', 0, '&ids=' + ids.join(',')); } }, 'Print labels of ticked bales')) : null), err);
}
async function viewBaleNew() {
  await psMeta();
  const from = psLocSel(['bale', 'yard', 'hold', 'fg', 'both'], (psLoc('bale')[0] || {}).id), to = psLocSel(['sell', 'yard', 'bale'], (psLoc('sell')[0] || {}).id);
  const date = h('input', { type: 'date', value: today(), max: today() }), body = h('tbody', {}), rows = [], err = ivErr(), avail = h('div', {});
  const showAvail = async () => {
    const fg = (await psFgStockAt(from.value)).filter(r => r.grade === 'C');
    const st = await api('GET', `/api/floor/stock-as-on?location_id=${from.value}`).catch(() => ({ scrap: [] }));
    ivSet(avail, h('p', { class: 'muted', style: 'margin:0' }, 'Loose here: ' + [...fg.map(r => `C grade ${r.product_name} ${r.size || ''} ${ivNum(r.qty)} kg`), ...st.scrap.map(s => `${s.name} ${ivNum(s.kg)} kg`)].join(' · ') || 'nothing loose here'));
  };
  from.addEventListener('change', showAvail);
  const add = () => {
    const r = { kind: ivSelect([['C', 'C grade'], ['SCRAP', 'Scrap']], 'C', null, () => r.shape()), prod: psProdSel(''), st: ivSelect(PS.meta.scrap_types.filter(s => s.active).map(s => [s.id, s.name]), '', '— scrap type —'), kg: psNum({ step: 'any', w: 110 }), rk: h('input', {}), what: h('td', {}) };
    r.shape = () => ivSet(r.what, r.kind.value === 'C' ? r.prod : r.st);
    r.tr = h('tr', {}, h('td', { class: 'muted' }, 'next no.'), h('td', {}, r.kind), r.what, h('td', {}, r.kg), h('td', {}, r.rk), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕')));
    rows.push(r); body.append(r.tr); r.shape();
  };
  add();
  const save = psBtn('Make bales', '', async () => { const r = await api('POST', '/api/floor/bales', { doc_date: date.value, from_location_id: from.value, to_location_id: to.value, lines: rows.map(x => ({ kind: x.kind.value, product_id: x.prod.value, scrap_type_id: x.st.value, kg: x.kg.value, remarks: x.rk.value })) });
    toast('Bale no. ' + r.bale_nos.join(', ')); location.hash = '#/floor/' + r.id; }, err);
  render(ivBack('#/bales', 'Bales'), h('h1', {}, 'Make bales'), h('p', { class: 'sub' }, 'Each line is one bale: it gets the next bale number and its weight. The loose C grade / scrap goes down; the bale goes to the selling area or scrap yard.'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Loose material from', from), h('label', { class: 'f' }, 'Bales go to', to)), avail),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Bale no.', 'Kind', 'Product / scrap type', 'Weight kg *', 'Remarks', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: add }, '+ Another bale'))), err, h('div', { class: 'row' }, save));
  await showAvail();
}

// ================= Stock of every stage, as on any date =================
async function viewStockAll(tab) {
  await psMeta();
  tab = ['rm', 'near', 'fg', 'yard'].includes(tab) ? tab : 'fg';
  const date = h('input', { type: 'date', value: PS.asOn || today(), max: today() }), loc = ivSelect(PS.meta.locations.map(l => [l.id, l.name]), PS.asLoc || '', 'All godowns');
  const box = h('div', {}); let S = null;
  const G = { A: 'A grade (cartons)', B: 'B grade (cartons)', BULK: 'Bulk (pcs)', SORT: 'Sorting stock (pcs)', BLOOSE: 'B grade unpacked (pcs)', C: 'C grade loose (kg)', SCRAP: 'Scrap, old entries (kg)' };
  const draw = () => {
    if (tab === 'rm') ivSet(box, ivTable(['Category', 'Material', 'Godown', 'Free (QC accepted)', 'On QC hold', 'Packing material pcs'], S.rm.map(r => h('tr', {}, h('td', {}, r.category || ''), h('td', {}, r.name), h('td', {}, r.location),
      h('td', { class: 'num' }, ivQ(r.free, r.unit)), h('td', { class: 'num' }, r.qc ? ivQ(r.qc, r.unit) : ''), h('td', { class: 'num' }, r.pcs !== null ? ivNum(r.pcs, 0) : ''))), 'Nothing.'));
    else if (tab === 'near') ivSet(box, ivTable(['Material', 'Near the machines'], S.near.map(r => h('tr', {}, h('td', {}, r.name), h('td', { class: 'num' }, ivQ(r.qty, r.unit)))), loc.value ? 'Shown for all godowns only.' : 'Nothing near the machines.'));
    else if (tab === 'fg') ivSet(box, Object.keys(G).map(g => { const rows = S.fg.filter(r => r.grade === g); if (!rows.length) return null;
      return [h('h3', {}, G[g]), ivTable(['Product', 'SKU', 'Godown', 'Cartons', 'Loose pkt', 'Loose pcs', g === 'C' || g === 'SCRAP' ? 'Kg' : 'Total pcs'], rows.map(r => h('tr', {}, h('td', {}, `${r.product_name || ''} ${r.size || ''}`), h('td', {}, r.sku_code || ''), h('td', {}, r.location + (r.location_kind === 'hold' ? ' (packing hold)' : '')),
        h('td', { class: 'num' }, r.ctn !== undefined ? ivNum(r.ctn, 0) : ''), h('td', { class: 'num' }, r.pkt ? ivNum(r.pkt, 0) : ''), h('td', { class: 'num' }, r.pcs ? ivNum(r.pcs, 0) : ''), h('td', { class: 'num' }, h('b', {}, ivNum(r.qty, g === 'C' || g === 'SCRAP' ? 2 : 0))))))]; }).filter(Boolean).flat().concat(S.fg.length ? [] : [h('p', { class: 'muted' }, 'No finished goods.')]));
    else ivSet(box, h('h3', {}, 'Scrap by type (loose / tied)'), ivTable(['Scrap type', 'Godown', 'Kg'], S.scrap.map(r => h('tr', {}, h('td', {}, r.name), h('td', {}, r.location), h('td', { class: 'num' }, ivNum(r.kg)))), 'No loose scrap.'),
      h('h3', {}, `Bales (${S.bales.length}, ${ivNum(S.bales.reduce((a, b) => a + b.kg, 0))} kg)`), ivTable(['Bale no.', 'What', 'Godown', 'Kg'], S.bales.map(b => h('tr', {}, h('td', {}, h('b', {}, b.bale_no)), h('td', {}, b.what), h('td', {}, b.location), h('td', { class: 'num' }, ivNum(b.kg)))), 'No bales.'));
  };
  const load = async () => { PS.asOn = date.value; PS.asLoc = loc.value; S = await api('GET', `/api/floor/stock-as-on?date=${date.value}${loc.value ? '&location_id=' + loc.value : ''}`); draw(); };
  [date, loc].forEach(x => x.addEventListener('change', load));
  const xls = psBtn('⬇ Excel', 'ghost', async () => ivExcel(`Stock as on ${dmy(S.date)}.xlsx`, [
    ['RM & packing', [['Category', 'Material', 'Godown', 'Free', 'QC hold', 'Unit', 'PM pcs'], ...S.rm.map(r => [r.category, r.name, r.location, r.free, r.qc, r.unit, r.pcs])]],
    ['Near machine', [['Material', 'Qty', 'Unit'], ...S.near.map(r => [r.name, r.qty, r.unit])]],
    ['FG stages', [['Stage', 'Product', 'SKU', 'Godown', 'Cartons', 'Loose pkt', 'Loose pcs', 'Total (pcs or kg)'], ...S.fg.map(r => [G[r.grade] || r.grade, `${r.product_name || ''} ${r.size || ''}`, r.sku_code, r.location, r.ctn, r.pkt, r.pcs, r.qty])]],
    ['Scrap', [['Scrap type', 'Godown', 'Kg'], ...S.scrap.map(r => [r.name, r.location, r.kg])]], ['Bales', [['Bale no.', 'What', 'Godown', 'Kg'], ...S.bales.map(b => [b.bale_no, b.what, b.location, b.kg])]]]), ivErr());
  render(ivHead('Stock as on date', 'Every stage from the ledgers, up to the end of the chosen date: RM (free and on QC hold), near the machines, packing material in kg and pcs, packing hold, FG A / B, bulk, sorting, B unpacked, loose C grade, scrap and bales.', xls),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'As on', date), h('label', { class: 'f' }, 'Godown', loc))),
    ivTabs([['fg', 'Finished goods stages', '#/stockall/fg'], ['rm', 'RM & packing material', '#/stockall/rm'], ['near', 'Near machines', '#/stockall/near'], ['yard', 'Scrap & bales', '#/stockall/yard']], tab),
    h('div', { class: 'card' }, box));
  await load();
}

// ================= Consumption and packing material reports =================
async function viewCons() {
  const t = today(), from = h('input', { type: 'date', value: PS.cFrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: PS.cTo || t }), box = h('div', {});
  const load = async () => {
    PS.cFrom = from.value; PS.cTo = to.value;
    const R = await api('GET', `/api/floor/consumption?from=${from.value}&to=${to.value}`);
    ivSet(box, h('p', {}, `TPC in these dates: `, h('b', {}, ivNum(R.tpc, 0) + ' pcs')), ivTable(['Material', 'Issued', 'Returned', 'Net consumed', 'BOM × TPC', 'With wastage allowed', 'Difference', 'Diff %'], R.materials.map(m => h('tr', {},
      h('td', {}, m.name), h('td', { class: 'num' }, ivQ(m.issue, m.unit)), h('td', { class: 'num' }, ivQ(m.return, m.unit)), h('td', { class: 'num' }, h('b', {}, ivQ(m.net, m.unit))), h('td', { class: 'num' }, ivQ(m.bom, m.unit)),
      h('td', { class: 'num' }, ivQ(m.bom_allow, m.unit)), h('td', { class: 'num', style: m.diff > 0 ? 'color:var(--danger)' : '' }, `${m.diff > 0 ? '+' : ''}${ivNum(m.diff, 3)}`), h('td', { class: 'num' }, m.diff_pct !== null ? m.diff_pct + '%' : ''))), 'No production reports in these dates.'),
      h('h3', {}, 'By report'), ivTable(['Report', 'Date', 'Shift', 'Line', 'Material', 'Opening', 'Issued', 'Returned', 'Left', 'Net', 'BOM × TPC', 'Diff'], R.rows.map(r => h('tr', {}, h('td', {}, h('a', { href: '#/floor/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)), h('td', {}, r.shift), h('td', {}, r.machine), h('td', {}, r.material_name),
        ['opening', 'issue', 'return', 'closing', 'net', 'bom', 'diff'].map(k => h('td', { class: 'num' }, ivNum(r[k], 3)))))));
  };
  [from, to].forEach(x => x.addEventListener('change', load));
  render(ivHead('RM consumption vs BOM × TPC', 'From the shift production reports: opening at machine + issue − return − left at machine = net consumed.'), h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to))), h('div', { class: 'card' }, box));
  await load();
}
async function viewPmRec() {
  const t = today(), from = h('input', { type: 'date', value: PS.pFrom || t.slice(0, 8) + '01' }), to = h('input', { type: 'date', value: PS.pTo || t }), box = h('div', {});
  const load = async () => {
    PS.pFrom = from.value; PS.pTo = to.value;
    const R = await api('GET', `/api/floor/pm-rec?from=${from.value}&to=${to.value}`);
    ivSet(box, h('p', {}, 'Packed in these dates: ', h('b', {}, `${ivNum(R.cartons, 0)} cartons, ${ivNum(R.packets, 0)} packets`), ' (packing reports and manual packing).'),
      ivTable(['Material', 'Kind', 'Net issued kg', 'Pcs used', 'Compared with', 'Should be', 'Difference pcs', 'Kg without pcs per kg'], R.materials.map(m => h('tr', {}, h('td', {}, m.name), h('td', {}, { pouch: 'Pouch', inner: 'Inner pouch', outer: 'Outer bag', tape: 'Tape', other: 'Other' }[m.pm_kind] || ''),
        h('td', { class: 'num' }, m.net_kg !== null ? ivNum(m.net_kg, 3) : '—'), h('td', { class: 'num' }, h('b', {}, ivNum(m.used_pcs, 0))), h('td', {}, m.against), h('td', { class: 'num' }, m.expected_pcs !== null ? ivNum(m.expected_pcs, 0) : '—'),
        h('td', { class: 'num', style: m.diff_pcs ? 'color:var(--danger);font-weight:600' : '' }, m.diff_pcs !== null ? (m.diff_pcs > 0 ? '+' : '') + ivNum(m.diff_pcs, 0) : '—'), h('td', { class: 'num' }, m.without_pcs_per_kg ? ivNum(m.without_pcs_per_kg, 3) : ''))),
      'Mark pouches, inner pouches and outer bags under Purchase & Inventory → Suppliers & setup → Materials (Packing material).'),
      h('p', { class: 'muted', style: 'font-size:13px' }, 'Pcs used = issue − return, each lot at its own pcs per kg (written at GRN). A positive difference means pcs went out that did not end up on packed goods — find where they went.'));
  };
  [from, to].forEach(x => x.addEventListener('change', load));
  render(ivHead('Packing material check', 'Pouches and outer bags in pcs: what was issued against what was packed.'), h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to))), h('div', { class: 'card' }, box));
  await load();
}

// ================= Sales =================
const SO_ST = { order: ['Order', 'off'], pi: ['PI entered', 'st-planned'], loaded: ['Loaded', 'st-issued'], invoiced: ['Invoiced', 'st-issued'], paid: ['Payment confirmed', 'ty-issue'], do: ['DO released', 'st-planned'], dispatched: ['Dispatched', 'st-completed'], cancelled: ['Cancelled', 'st-cancelled'] };
const psSoPill = (s) => h('span', { class: 'pill ' + (SO_ST[s] || [])[1] }, (SO_ST[s] || [s])[0]);
async function viewSo(st) {
  const q = h('input', { type: 'search', placeholder: 'Search no., party, PI, invoice', style: 'max-width:300px' }), box = h('div', {});
  const load = async () => {
    const rows = await api('GET', `/api/sales/orders?status=${st || ''}&q=${encodeURIComponent(q.value)}`);
    ivSet(box, ivTable(['No.', 'Date', 'Party', 'PI', 'Invoice', 'Vehicle', 'Cartons', 'Kg', 'Step', ''], rows.map(o => h('tr', { class: o.status === 'cancelled' ? 'dim' : '' },
      h('td', {}, h('a', { href: '#/so-view/' + o.id }, o.doc_no)), h('td', {}, dmy(o.doc_date)), h('td', {}, o.party), h('td', {}, o.pi_no), h('td', {}, o.invoice_no), h('td', {}, o.vehicle_no),
      h('td', { class: 'num' }, o.cartons ? ivNum(o.cartons, 0) : ''), h('td', { class: 'num' }, o.kg ? ivNum(o.kg) : ''), h('td', {}, psSoPill(o.status)), h('td', {}, h('a', { class: 'btn small ghost', href: '#/so-view/' + o.id }, 'Open')))), 'No orders.'));
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(ivHead('Sales orders & dispatch', 'Order → PI → loading → invoice & e-way bill → payment → DO → dispatch. Stock goes down on dispatch.', canDo('sales') ? h('a', { class: 'btn', href: '#/so-new' }, '+ Sales order') : null),
    ivTabs([['', 'All', '#/so'], ['open', 'Open', '#/so/open'], ['dispatched', 'Dispatched', '#/so/dispatched']], st || ''), h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q), box));
  await load();
}
async function viewSoNew(editId) {
  await psMeta();
  const o = editId ? await api('GET', '/api/sales/orders/' + editId) : null;
  const bales = await api('GET', '/api/floor/bales').catch(() => []);
  const party = h('input', { value: o ? o.party : '' }), gst = h('input', { value: o ? o.party_gstin : '' }), addr = h('input', { value: o ? o.address : '' }), rem = h('input', { value: o ? o.remarks : '' });
  const from = psLocSel(['fg', 'both', 'yard', 'sell'], o ? o.from_location_id : (PS.meta.locations.find(l => l.name === 'FG Store') || {}).id);
  const body = h('tbody', {}), rows = [], err = ivErr();
  const add = (v = {}) => {
    const r = { kind: ivSelect([['goods', 'Goods (cartons)'], ['bale', 'Bale'], ['scrap', 'Scrap (kg)']], v.kind || 'goods', null, () => r.shape()), grade: ivSelect([['A', 'A'], ['B', 'B']], v.grade === 'B' ? 'B' : 'A'),
      sku: psSkuSel(v.sku_id), ctn: psNum({ w: 80, value: v.ctn || '' }), pkt: psNum({ w: 70, value: v.pkt || '' }), pcs: psNum({ w: 80, value: v.pcs || '' }),
      bale: ivSelect(bales.map(b => [b.id, `Bale ${b.bale_no} · ${b.what} · ${ivNum(b.kg)} kg · ${b.location_name}`]), v.bale_id || '', '— bale —'),
      st: ivSelect(PS.meta.scrap_types.map(s => [s.id, s.name]), v.scrap_type_id || '', '— scrap type —'), kg: psNum({ step: 'any', w: 100, value: v.kind === 'scrap' ? v.kg : '' }), rate: psNum({ step: 'any', w: 90, value: v.rate ?? '' }), what: h('td', {}), qty: h('td', {}) };
    r.shape = () => { const k = r.kind.value; ivSet(r.what, k === 'goods' ? h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, r.grade, r.sku) : k === 'bale' ? r.bale : r.st);
      ivSet(r.qty, k === 'goods' ? h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, r.ctn, r.pkt, r.pcs) : k === 'scrap' ? r.kg : h('span', { class: 'muted' }, 'whole bale')); };
    r.tr = h('tr', {}, h('td', {}, r.kind), r.what, r.qty, h('td', {}, r.rate), h('td', {}, h('button', { class: 'btn small ghost', onclick: () => { rows.splice(rows.indexOf(r), 1); r.tr.remove(); } }, '✕')));
    rows.push(r); body.append(r.tr); r.shape();
  };
  if (o) o.lines.forEach(l => add(l)); else add();
  const save = psBtn(o ? 'Save order' : 'Save sales order', '', async () => {
    const b = { party: party.value, party_gstin: gst.value, address: addr.value, remarks: rem.value, from_location_id: from.value,
      lines: rows.map(r => ({ kind: r.kind.value, grade: r.grade.value, sku_id: r.sku.value, ctn: r.ctn.value, pkt: r.pkt.value, pcs: r.pcs.value, bale_id: r.bale.value, scrap_type_id: r.st.value, kg: r.kg.value, rate: r.rate.value })) };
    const r = o ? (await api('PUT', '/api/sales/orders/' + o.id, b), { id: o.id }) : await api('POST', '/api/sales/orders', b);
    toast('Saved'); location.hash = '#/so-view/' + r.id;
  }, err);
  render(ivBack('#/so', 'Sales orders'), h('h1', {}, o ? `Change ${o.doc_no}` : 'New sales order'),
    h('div', { class: 'card' }, h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Party *', party), h('label', { class: 'f' }, 'GSTIN', gst), h('label', { class: 'f', style: 'grid-column:span 2' }, 'Address', addr),
      h('label', { class: 'f' }, 'Goods / scrap go from', from), h('label', { class: 'f' }, 'Remarks', rem))),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't ivform' }, h('thead', {}, h('tr', {}, ['Kind', 'What', 'Cartons · Packets · Pcs (or kg)', 'Rate ₹', ''].map(x => h('th', {}, x)))), body)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn small ghost', onclick: () => add() }, '+ Add line'))), err, h('div', { class: 'row' }, save));
}
async function viewSoView(id) {
  const o = await api('GET', '/api/sales/orders/' + id);
  const err = ivErr(), idx = o.steps.findIndex(s => s.key === o.status);
  const bar = h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, o.steps.map((s, i) => h('span', { class: 'pill ' + (o.status === 'cancelled' ? 'off' : i < idx ? 'st-completed' : i === idx ? 'st-planned' : 'off') }, `${i + 1}. ${s.label}`)));
  const step = (key, perm, title, fields, label) => {
    if (!canDo(perm)) return h('div', { class: 'card' }, h('p', { class: 'muted' }, `Next: ${title} — done by someone with that access.`));
    const ins = fields.map(([k, l, ty, opts]) => ({ k, el: ty === 'select' ? ivSelect(opts, '', '—') : h('input', { type: ty || 'text', step: 'any', value: ty === 'date' ? today() : '' }), l }));
    const extra = key === 'load' ? o.lines.map(l => ({ l, ctn: l.kind === 'goods' ? psNum({ w: 80, value: l.ctn }) : null, pkt: l.kind === 'goods' ? psNum({ w: 70, value: l.pkt }) : null, pcs: l.kind === 'goods' ? psNum({ w: 80, value: l.pcs }) : null, kg: l.kind === 'scrap' ? psNum({ step: 'any', w: 90, value: l.kg }) : null })) : [];
    return h('div', { class: 'card ivqcbar' }, h('h2', {}, title), h('div', { class: 'grid' }, ins.map(x => h('label', { class: 'f' }, x.l, x.el))),
      extra.length ? ivTable(['Line', 'Ordered', 'In stock', 'Loaded'], extra.map(x => h('tr', {}, h('td', {}, x.l.kind === 'goods' ? `${x.l.grade} · ${x.l.sku_code}` : x.l.kind === 'bale' ? `Bale ${x.l.bale_no}` : x.l.scrap_type),
        h('td', { class: 'num' }, x.l.kind === 'goods' ? `${x.l.ctn} ctn ${x.l.pkt ? x.l.pkt + ' pkt ' : ''}${x.l.pcs ? x.l.pcs + ' pcs' : ''}` : ivNum(x.l.kg) + ' kg'), h('td', { class: 'num' }, ivNum(x.l.in_stock)),
        h('td', {}, x.ctn ? h('div', { class: 'row', style: 'gap:4px;flex-wrap:nowrap' }, x.ctn, x.pkt, x.pcs) : x.kg || h('span', { class: 'muted' }, 'whole bale'))))) : null,
      h('div', { class: 'row', style: 'margin-top:12px' }, psBtn(label, '', async () => {
        const b = Object.fromEntries(ins.map(x => [x.k, x.el.value]));
        if (extra.length) b.lines = extra.map(x => ({ id: x.l.id, ...(x.ctn ? { ctn: x.ctn.value, pkt: x.pkt.value, pcs: x.pcs.value } : {}), ...(x.kg ? { kg: x.kg.value } : {}) }));
        await api('POST', `/api/sales/orders/${o.id}/step/${key}`, b); toast('Saved'); route();
      }, err)));
  };
  const next = { order: () => step('pi', 'sales', 'Enter the PI', [['pi_no', 'PI no. *'], ['pi_date', 'PI date', 'date'], ['pi_amount', 'PI amount ₹', 'number']], 'Save PI'),
    pi: () => step('load', 'sales', 'Loading against the PI', [['vehicle_no', 'Vehicle no. *'], ['transporter', 'Transporter']], 'Loaded'),
    loaded: () => step('invoice', 'sales_invoice', 'Invoice and e-way bill', [['invoice_no', 'Invoice no. *'], ['invoice_date', 'Invoice date', 'date'], ['invoice_value', 'Invoice value ₹', 'number'], ['ewb_no', 'E-way bill no. *']], 'Save invoice'),
    invoiced: () => step('payment', 'sales_payment', 'Payment confirmation', [['payment_mode', 'Payment', 'select', [['received', 'Payment received'], ['credit', 'Credit approved']]], ['payment_ref', 'UTR / cheque no. or who approved the credit *']], 'Confirm'),
    paid: () => step('do', 'sales_do', 'Release the DO', [['do_no', 'DO no. (blank = next number)']], 'Release DO'),
    do: () => step('dispatch', 'sales_do', 'Dispatch', [['dispatch_date', 'Dispatch date', 'date']], 'Dispatch — stock goes down') }[o.status];
  render(ivBack('#/so', 'Sales orders'), ivHead(`Sales order ${o.doc_no}`, o.party, psSoPill(o.status), h('button', { class: 'btn ghost', onclick: () => ivPrint('so', o.id) }, o.do_no ? 'Print DO' : 'Print order'),
      canDo('sales') && ['order', 'pi'].includes(o.status) ? h('a', { class: 'btn ghost', href: '#/so-new/' + o.id }, 'Change') : null),
    h('div', { class: 'card' }, bar), next ? next() : null,
    h('div', { class: 'card' }, ivKv([['Date', dmy(o.doc_date)], ['GSTIN', o.party_gstin], ['Address', o.address], ['From', o.from_name], ['PI', o.pi_no ? `${o.pi_no} · ${dmy(o.pi_date)}${o.pi_amount ? ' · ₹ ' + ivNum(o.pi_amount) : ''} (${o.pi_by_name})` : ''],
      ['Loaded', o.vehicle_no ? `${o.vehicle_no} ${o.transporter || ''} (${o.loaded_by_name})` : ''], ['Invoice', o.invoice_no ? `${o.invoice_no} · ${dmy(o.invoice_date)}${o.invoice_value ? ' · ₹ ' + ivNum(o.invoice_value) : ''} (${o.invoice_by_name})` : ''],
      ['E-way bill', o.ewb_no], ['Payment', o.payment_mode ? `${o.payment_mode === 'received' ? 'Received' : 'Credit approved'} · ${o.payment_ref} (${o.payment_by_name})` : ''], ['DO', o.do_no ? `${o.do_no} (${o.do_by_name})` : ''],
      ['Dispatched', o.dispatched_at ? `${dmy(o.dispatch_date)} (${o.dispatched_by_name})` : ''], ['Remarks', o.remarks], ['Cancelled', o.cancelled_at ? `${o.cancel_reason} (${o.cancelled_by_name})` : '']])),
    h('div', { class: 'card' }, ivTable(['Kind', 'What', 'Ordered', 'Loaded', 'Rate', 'In stock now'], o.lines.map(l => h('tr', {}, h('td', {}, l.kind === 'goods' ? `${l.grade} grade` : l.kind === 'bale' ? 'Bale' : 'Scrap'),
      h('td', {}, l.kind === 'goods' ? `${l.sku_code} · ${l.product_name || ''} ${l.size || ''}` : l.kind === 'bale' ? `Bale ${l.bale_no}` : l.scrap_type),
      h('td', { class: 'num' }, l.kind === 'goods' ? `${l.ctn} ctn${l.pkt ? ` ${l.pkt} pkt` : ''}${l.pcs ? ` ${l.pcs} pcs` : ''}` : ivNum(l.kg) + ' kg'),
      h('td', { class: 'num' }, l.loaded_qty != null ? (l.kind === 'goods' ? `${l.loaded_ctn} ctn${l.loaded_pkt ? ` ${l.loaded_pkt} pkt` : ''}${l.loaded_pcs ? ` ${l.loaded_pcs} pcs` : ''}` : ivNum(l.loaded_kg) + ' kg') : ''),
      h('td', { class: 'num' }, l.rate ? ivNum(l.rate) : ''), h('td', { class: 'num' }, o.status === 'dispatched' ? '' : ivNum(l.in_stock)))))),
    err, o.status !== 'cancelled' && canDo('sales_cancel') ? h('div', { class: 'row' }, psCancel(`/api/sales/orders/${o.id}/cancel`, o.status === 'dispatched' ? 'Cancel (goods come back into stock)' : 'Cancel order', err)) : null);
}

Object.assign(routes, {
  approvals: viewApprovals, 'proc-setup': viewProcSetup, gate: viewGate, bills: viewBills, 'bill-new': viewBillNew, 'bill-view': viewBillView, qcr: viewQcr,
  plans: viewPlans, 'plan-new': viewPlanNew, 'plan-view': viewPlanView, 'ind-plan': viewIndPlan,
  prr: viewPrr, 'prr-new': viewPrrNew, floor: viewFloor, cons: viewCons, pmrec: viewPmRec,
  pkr: viewPkr, 'pkr-new': viewPkrNew, 'mpack-new': viewMpackNew, 'sort-new': viewSortNew, 'ccheck-new': viewCcheckNew, 'scrap-new': viewScrapNew, bales: viewBales, 'bale-new': viewBaleNew, stockall: viewStockAll,
  so: viewSo, 'so-new': viewSoNew, 'so-view': viewSoView,
});
