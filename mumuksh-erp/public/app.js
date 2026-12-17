'use strict';

// ---------- tiny helpers (all text goes in with textContent — never as HTML) ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
const $app = document.getElementById('app');
// Put a screen on the page; blank (null/false) parts are skipped.
const render = (...k) => $app.replaceChildren(...k.flat().filter(x => x !== null && x !== undefined && x !== false));
const fmt = (n, d = 2) => (n === null || n === undefined || n === '' ? '' :
  Number(n).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const dmy = (iso) => (iso ? iso.split('-').reverse().join('-') : '');

function toast(msg, bad) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = ''), 2600);
}

async function api(method, url, body) {
  const res = await fetch(url, {
    method, credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/api/login') { state.me = null; route(); throw new Error(data.error || 'Please log in'); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

const state = { me: null, settings: {} };
const isAdmin = () => !!(state.me && state.me.is_super);
// Print a slip without opening a new window: load the print page in a hidden frame and print from there.
function printDoc(url) {
  document.querySelectorAll('iframe.printframe').forEach(f => f.remove());
  const f = h('iframe', { class: 'printframe', src: url + (url.includes('?') ? '&' : '?') + 'auto=1', title: 'print',
    style: 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden' });
  document.body.append(f);
  setTimeout(() => f.remove(), 10 * 60 * 1000);
}
const printBtn = (url, label = 'Print', cls = 'btn small') => h('button', { class: cls, type: 'button', onclick: () => printDoc(url) }, label);
const editedPill = (n) => h('span', { class: 'pill edited', title: 'Open the slip to see what was changed and why' }, n > 1 ? `Edited ×${n}` : 'Edited');
const canDo = (p) => !!(state.me && (state.me.is_super || (state.me.perms || []).includes(p)));
// Which permission opens each screen (any one of the list is enough).
const ROUTE_PERMS = {
  dt: ['downtime'], 'dt-list': ['downtime_view'], 'dt-report': ['downtime_reports'], 'dt-faults': ['fault_request', 'fault_approve'], 'dt-import': ['downtime_import'],
  slips: ['rm'], slip: ['rm'], move: ['rm'], new: ['plan'], issue: ['issue'], return: ['issue'], consumption: ['reports'],
  roster: ['roster_view', 'roster'],
  ind: ['indent_view', 'indent', 'indent_approve'], 'ind-new': ['indent'], 'ind-view': ['indent_view', 'indent', 'indent_approve', 'po'],
  po: ['po_view', 'po'], 'po-new': ['po'], 'po-view': ['po_view', 'po', 'grn'],
  grn: ['grn_view', 'grn', 'qc', 'stock_move'], 'grn-new': ['grn', 'stock_move'], 'grn-view': ['grn_view', 'grn', 'qc', 'stock_view'], qc: ['qc'],
  stock: ['stock_view', 'stock_move'], item: ['stock_view', 'stock_move', 'issue', 'qc'], preg: ['stock_view', 'po_view'],
  smove: ['stock_view', 'stock_move'], 'smove-new': ['stock_move'], sreg: ['stock_view', 'stock_move'], sissue: ['issue', 'stock_move'], simport: ['stock_approve'], 'smove-view': ['stock_view', 'stock_move'], 'inv-masters': ['inv_masters'],
  'prd-new': ['prod', 'sorting'], prd: ['prod_view', 'prod', 'sorting'], 'prd-view': ['prod_view', 'prod', 'sorting'], 'prd-report': ['prod_reports'],
  fg: ['fg_view', 'fg_move'], 'fg-led': ['fg_view', 'fg_move'], fgdocs: ['fg_view', 'fg_move'], 'fgdoc-new': ['fg_move', 'fg_adjust'], fgdoc: ['fg_view', 'fg_move'], 'fg-pack': ['fg_masters'],
  masters: ['masters'], bom: ['bom'], materials: ['materials'], users: ['users'], activity: ['activity'], settings: ['settings'], password: ['__super'],
  // Process modules (17-12-2026)
  gate: ['gate_view', 'gate'], bills: ['bill_view', 'bill'], 'bill-new': ['bill'], 'bill-view': ['bill_view', 'bill'], qcr: ['qc', 'grn_view'],
  plans: ['plan_view', 'plan_make', 'plan_approve'], 'plan-new': ['plan_make'], 'plan-view': ['plan_view', 'plan_make', 'plan_approve'], 'ind-plan': ['indent'],
  prr: ['prr_view', 'prr'], 'prr-new': ['prr', 'prr_edit'], floor: ['prr_view', 'prr', 'pack_view', 'pack', 'ccheck', 'yard'], cons: ['cons_view', 'prr_view'], pmrec: ['cons_view', 'pack_view'],
  pkr: ['pack_view', 'pack', 'ccheck', 'yard'], 'pkr-new': ['pack'], 'mpack-new': ['pack'], 'sort-new': ['pack'], 'ccheck-new': ['ccheck'], 'scrap-new': ['yard'], bales: ['pack_view', 'yard', 'sales_view'], 'bale-new': ['yard'],
  stockall: ['stock_all'], so: ['sales_view', 'sales', 'sales_invoice', 'sales_payment', 'sales_do'], 'so-new': ['sales'], 'so-view': ['sales_view', 'sales', 'sales_invoice', 'sales_payment', 'sales_do'],
  'proc-setup': ['proc_setup'],
};
const canRoute = (k) => !ROUTE_PERMS[k] || ROUTE_PERMS[k].some(p => p === '__super' ? isAdmin() : canDo(p));

// ---------- layout ----------
function renderNav() {
  const bar = document.getElementById('topbar');
  bar.hidden = !state.me;
  document.getElementById('pagebar').hidden = !state.me;
  document.body.classList.toggle('signed-in', !!state.me);
  document.body.classList.remove('side-open');
  if (!state.me) return;
  document.getElementById('brandName').textContent = state.settings.company_name || 'MUMUKSH IMPEX LLP';
  const who = state.me.name || state.me.username;
  document.getElementById('whoName').textContent = who;
  document.getElementById('whoRole').textContent = state.me.role_label || '';
  document.getElementById('avatar').textContent = who.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  document.getElementById('todayChip').textContent = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const cur = location.hash.split('/')[1] || homeRoute();
  const nav = document.getElementById('nav');
  // Sidebar: one section per module. The module you are in is open; the others show only their name.
  const mod = moduleOf(cur), mods = myModules();
  const links = {
    downtime: [['dt', '+ New stop'], ['dt-list', 'Entries'], ['dt-report', 'Report'],
      ['dt-faults', canDo('fault_approve') ? 'Fault requests' : 'Request a fault'], ['dt-import', 'Import from Excel']],
    rm: [['new', '+ New order'], ['slips', 'Orders & slips'], ['consumption', 'Consumption']],
    people: [['roster', 'Shift roster']],
    inv: [['ind', 'Indents'], ['po', 'Purchase orders'], ['gate', 'Gate entry'], ['grn', 'Inward (GRN)'], ['qc', 'QC'], ['bills', 'Bill match'], ['stock', 'RM stock'], ['sreg', 'Stock register (date-wise)'],
      ['sissue', 'Issue to machine'], ['preg', 'Purchase register'], ['smove', 'Transfers & adjustments'], ['simport', 'Import stock sheet'], ['inv-masters', 'Suppliers & setup']],
    plan: [['plans', 'Monthly & confirmed plans']],
    prod: [['prr-new', '+ Production report'], ['prr', 'Shift reports'], ['prd-new', '+ Production entry (old)'], ['prd', 'Entries'], ['prd-report', 'Report'], ['cons', 'RM consumption'], ['pmrec', 'Packing material check']],
    pack: [['pkr-new', '+ Packing report'], ['pkr', 'Packing, sorting & yard'], ['ccheck-new', 'C grade check'], ['scrap-new', '+ Scrap entry'], ['bales', 'Bales'], ['stockall', 'Stock as on date']],
    fg: [['fg', 'FG stock'], ['fgdocs', 'Dispatch & movements'], ['fg-pack', 'Pack sizes'], ['stockall', 'Stock as on date']],
    sales: [['so-new', '+ Sales order'], ['so', 'Orders & dispatch']],
    masters: [['masters', 'Lines & people'], ['bom', 'BOM'], ['materials', 'Materials'], ['proc-setup', 'Process setup'], ['users', 'Users & access'], ['activity', 'Activity'], ['settings', 'Settings']],
  };
  for (const k in links) links[k] = links[k].filter(l => canRoute(l[0]));
  let pageLabel = '';
  const icon = (k) => { const s = h('span', { class: 'mi' }); s.innerHTML = MOD_ICON[k]; return s; };
  const items = [h('a', { href: '#/home', class: 'navtop' + (cur === 'home' ? ' active' : '') }, icon('home'), 'Dashboard'),
    h('a', { href: '#/approvals', class: 'navtop' + (cur === 'approvals' ? ' active' : '') }, icon('approvals'), 'Approvals', h('span', { class: 'navbadge', id: 'apprBadge', hidden: !state.apprCount }, String(state.apprCount || '')))];
  for (const k of mods) {
    const open = k === mod;
    items.push(h('a', { href: '#/' + modHome(k), class: 'modhead' + (open ? ' open' : ''), style: `--mc:${MOD_COLOR[k][0]};--mcl:${MOD_COLOR[k][1]}` },
      icon(k), MODULES[k].label,
      k === 'downtime' && canDo('fault_approve') && !open ? h('span', { class: 'navbadge', id: 'faultReqBadge', hidden: !state.faultReqs }, String(state.faultReqs || '')) : null));
    if (open) {
      const sub = h('div', { class: 'modlinks', style: `--mc:${MOD_COLOR[k][0]}` });
      for (const l of links[k].filter(Boolean)) {
        const on = cur === l[0] || (l[0] === 'slips' && ['slip', 'issue', 'return', 'move'].includes(cur)) || NAV_PARENT[cur] === l[0];
        if (on) pageLabel = l[1].replace('+ ', '');
        sub.append(h('a', { href: '#/' + l[0], class: on ? 'active' : '' }, l[1],
          l[0] === 'dt-faults' && canDo('fault_approve') ? h('span', { class: 'navbadge', id: 'faultReqBadge', hidden: !state.faultReqs }, String(state.faultReqs || '')) : null));
      }
      items.push(sub);
    }
  }
  nav.replaceChildren(...items);
  document.getElementById('crumb').replaceChildren(...(mod
    ? [h('span', { class: 'muted' }, MODULES[mod].label), pageLabel ? h('span', { class: 'muted' }, ' / ') : null, pageLabel ? h('b', {}, pageLabel) : null]
    : [h('b', {}, cur === 'home' ? 'Dashboard' : '')]).filter(Boolean));
  document.getElementById('pwLink').hidden = !isAdmin();
  document.getElementById('dlBtn').hidden = isInstalled();
  // Approvals waiting for this person (checked at most once a minute).
  if (!state.apprAt || Date.now() - state.apprAt > 60000) {
    state.apprAt = Date.now();
    api('GET', '/api/proc/approvals/count').then(r => { state.apprCount = r.n; const b = document.getElementById('apprBadge'); if (b) { b.hidden = !r.n; b.textContent = String(r.n || ''); } }).catch(() => {});
  }
}
document.getElementById('burger').addEventListener('click', () => document.body.classList.add('side-open'));
document.getElementById('sideClose').addEventListener('click', () => document.body.classList.remove('side-open'));
document.getElementById('scrim').addEventListener('click', () => document.body.classList.remove('side-open'));

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await api('POST', '/api/logout', {}).catch(() => {});
  state.me = null; location.hash = '#/'; route();
});

// ---------- router ----------
const routes = {
  home: viewHome,
  slips: viewSlips, new: viewNew, slip: viewSlip, password: viewPassword, install: viewInstall, consumption: viewConsumption, activity: viewActivity,
  bom: viewBom, materials: viewMaterials, users: viewUsers, settings: viewSettings, masters: viewMasters,
  issue: (id) => viewMoveNew('issue', id), return: (id) => viewMoveNew('return', id), move: viewMove,
};
const rmRoutes = new Set(['slips', 'new', 'slip', 'issue', 'return', 'move', 'consumption']);
// Operators and supervisors land on the Downtime Log; RM roles on their orders.
// ---------- ERP modules ----------
// Each module has its own screens; shared masters and admin live in their own section.
const MODULES = {
  downtime: { label: 'Downtime Log', home: 'dt', routes: ['dt', 'dt-list', 'dt-report', 'dt-faults', 'dt-import'], can: () => MODULES.downtime.routes.some(canRoute),
    text: 'Machine stops by line and shift, live timer, Pareto and downtime % reports.' },
  rm: { label: 'RM Issue', home: 'slips', routes: ['slips', 'new', 'slip', 'issue', 'return', 'move', 'consumption'], can: () => MODULES.rm.routes.some(canRoute),
    text: 'Production orders, raw-material issue and return slips, consumption and BOM reconciliation.' },
  people: { label: 'People', home: 'roster', routes: ['roster'], can: () => canRoute('roster'),
    text: 'Shift roster: who works which shift and line each day.' },
  inv: { label: 'Purchase & Inventory', home: 'stock', routes: ['ind', 'ind-new', 'ind-view', 'po', 'po-new', 'po-view', 'grn', 'grn-new', 'grn-view', 'qc', 'stock', 'item', 'preg', 'smove', 'smove-new', 'smove-view', 'inv-masters', 'sreg', 'sissue', 'simport',
    'gate', 'bills', 'bill-new', 'bill-view', 'qcr', 'ind-plan'],
    can: () => MODULES.inv.routes.some(canRoute), text: 'Indent → PO → supplier PI → GRN → QC → roll-wise RM stock, purchase register, transfers.' },
  plan: { label: 'Planning', home: 'plans', routes: ['plans', 'plan-new', 'plan-view'], can: () => MODULES.plan.routes.some(canRoute),
    text: 'Monthly tentative plan, confirmed plans, GM Operations approval and shift allotment.' },
  prod: { label: 'Production', home: 'prr', routes: ['prr', 'prr-new', 'floor', 'cons', 'pmrec', 'prd-new', 'prd', 'prd-view', 'prd-report'], can: () => MODULES.prod.routes.some(canRoute),
    text: 'Shift production report: TPC, GPC, B, C, start-up waste, downtime and RM consumed against BOM × TPC.' },
  pack: { label: 'Packing & Yard', home: 'pkr', routes: ['pkr', 'pkr-new', 'mpack-new', 'sort-new', 'ccheck-new', 'scrap-new', 'bales', 'bale-new', 'stockall'], can: () => MODULES.pack.routes.some(canRoute),
    text: 'Packing report, packing hold, manual packing, sorting, C grade check, scrap and bales.' },
  sales: { label: 'Sales', home: 'so', routes: ['so', 'so-new', 'so-view'], can: () => MODULES.sales.routes.some(canRoute),
    text: 'Order, PI, loading, invoice and e-way bill, payment, DO and dispatch.' },
  fg: { label: 'Finished Goods', home: 'fg', routes: ['fg', 'fg-led', 'fgdocs', 'fgdoc-new', 'fgdoc', 'fg-pack'], can: () => MODULES.fg.routes.some(canRoute),
    text: 'FG stock by godown in cartons, packets and pieces; dispatch, transfer and opening stock.' },
  masters: { label: 'Masters & admin', home: 'masters', routes: ['masters', 'bom', 'materials', 'proc-setup', 'users', 'activity', 'settings', 'password'], can: () => ['masters', 'bom', 'materials', 'proc-setup', 'users', 'activity', 'settings'].some(canRoute),
    text: 'Shared lists used by every module: lines, shifts, employees, faults, materials, BOM. Users and settings.' },
};
const myModules = () => Object.keys(MODULES).filter(k => MODULES[k].can());
const moduleOf = (key) => Object.keys(MODULES).find(k => MODULES[k].routes.includes(key)) || null;
// Someone with one module goes straight into it; with more, they choose on the home screen.
// A module opens on its usual first screen, or the first one this person may use.
const modHome = (k) => canRoute(MODULES[k].home) ? MODULES[k].home : (MODULES[k].routes.find(r => canRoute(r) && r !== 'password') || MODULES[k].home);
const homeRoute = () => { const m = myModules(); return m.length > 1 ? 'home' : m.length ? modHome(m[0]) : 'home'; };
// Module icons (fixed SVG, no user data).
const MOD_ICON = {
  downtime: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/></svg>',
  rm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
  masters: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="18" cy="18" r="2"/></svg>',
};
MOD_ICON.people = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17 14.6c2.3.2 4 1.8 4.5 4.4"/></svg>';
MOD_ICON.home = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>';
const MOD_COLOR = { downtime: ['#C62828', '#FDECEC'], rm: ['#0E5A61', '#E7F1F1'], people: ['#B26A00', '#FFF3DC'], masters: ['#8A2BB5', '#F5ECFA'],
  inv: ['#1D4F91', '#E3EEFB'], prod: ['#2E7D32', '#E6F4EC'], fg: ['#AD1457', '#FCE4EF'], plan: ['#5E35B1', '#EEE8FA'], pack: ['#00796B', '#E0F2F1'], sales: ['#E65100', '#FFF0E0'] };
MOD_ICON.plan = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M7 13h4M7 17h7"/></svg>';
MOD_ICON.pack = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M7.5 5.5l9 5"/></svg>';
MOD_ICON.sales = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 3h4l2.7 12.4a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.6L22 7H6"/><circle cx="10" cy="21" r="1"/><circle cx="18" cy="21" r="1"/></svg>';
MOD_ICON.approvals = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9"/></svg>';
MOD_ICON.inv = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21V9l9-5 9 5v12"/><path d="M7 21v-7h10v7M7 17h10"/></svg>';
MOD_ICON.prod = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 20h20M4 20V10l5 3V10l5 3V6h6v14"/></svg>';
MOD_ICON.fg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="1.5"/><path d="M3 11h18M9 7V4h6v3"/></svg>';
// Pages that open from a menu link (keeps that link highlighted). Modules add to this.
const NAV_PARENT = { 'ind-new': 'ind', 'ind-view': 'ind', 'po-new': 'po', 'po-view': 'po', 'grn-new': 'grn', 'grn-view': 'grn', item: 'stock',
  'smove-new': 'smove', 'smove-view': 'smove', 'prd-view': 'prd', 'fg-led': 'fg', 'fgdoc-new': 'fgdocs', fgdoc: 'fgdocs',
  'bill-new': 'bills', 'bill-view': 'bills', qcr: 'qc', 'ind-plan': 'ind', 'plan-new': 'plans', 'plan-view': 'plans', floor: 'prr', 'mpack-new': 'pkr', 'sort-new': 'pkr', 'bale-new': 'bales', 'so-view': 'so' };
async function viewHome() {
  const m = myModules();
  const hr = new Date().getHours();
  const hello = `${hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'}, ${(state.me.name || state.me.username).split(' ')[0]}`;
  const t = today(), monthStart = t.slice(0, 8) + '01';
  const kpi = (label, cls = '') => { const v = h('b', {}, '—'), s = h('small', {}, ''); return { el: h('div', { class: 'kpi ' + cls }, h('span', {}, label), v, s), v, s }; };
  const k1 = kpi('Downtime this month'), k2 = kpi('Minutes lost today'), k3 = kpi('Lines stopped now'), k4 = kpi('Open RM orders');
  const kpis = [canDo('downtime_reports') ? k1.el : null, canDo('downtime_reports') ? k2.el : null, canDo('downtime') ? k3.el : null, canDo('rm') ? k4.el : null].filter(Boolean);
  const topCard = h('div', { class: 'card' }, h('h2', {}, 'Top faults this month'), h('p', { class: 'muted' }, 'Loading…'));
  const trendCard = h('div', { class: 'card' }, h('h2', {}, 'Daily downtime – last 14 days'), h('p', { class: 'muted' }, 'Loading…'));
  const tiles = m.map(k => {
    const ic = h('div', { class: 'ic' }); ic.innerHTML = MOD_ICON[k];
    return h('a', { class: 'modtile', href: '#/' + modHome(k), style: `--mc:${MOD_COLOR[k][0]};--mcl:${MOD_COLOR[k][1]}` },
      ic, h('b', {}, MODULES[k].label), h('span', { class: 'muted' }, MODULES[k].text), h('div', { class: 'stat' }, h('span', {}, 'Open module'), h('i', {}, '→')));
  });
  const reqNote = h('div', {});
  if (typeof invNotices === 'function') invNotices(reqNote);
  api('GET', '/api/proc/approvals/count').then(r => { if (r.n) reqNote.prepend(h('a', { class: 'notice', href: '#/approvals' }, h('b', {}, `${r.n} approval${r.n > 1 ? 's' : ''} waiting for you`), h('span', {}, 'Open →'))); }).catch(() => {});
  if (canDo('fault_approve')) dtPendingFaults().then(n => { if (n) reqNote.replaceChildren(h('a', { class: 'notice', href: '#/dt-faults' },
    h('b', {}, `${n} fault request${n > 1 ? 's' : ''} waiting for your approval`), h('span', {}, 'Review →'))); });
  render(h('div', { class: 'hero' }, h('div', {}, h('p', { class: 'hello' }, hello), h('p', { class: 'sub', style: 'margin:0' }, 'Here is how the plant is doing.')),
      canDo('downtime') ? h('a', { class: 'btn', href: '#/dt' }, '+ New stop') : canDo('plan') ? h('a', { class: 'btn', href: '#/new' }, '+ New order') : null),
    reqNote, kpis.length ? h('div', { class: 'kpirow' }, kpis) : null,
    canDo('downtime_reports') ? h('div', { class: 'dash2' }, topCard, trendCard) : null,
    m.length ? [h('h2', { class: 'sect' }, 'Modules'), h('div', { class: 'modgrid' }, tiles)] : h('div', { class: 'card err' }, 'Your role has no modules yet. Ask the admin.'));

  // Fill the numbers (each part works on its own).
  if (canDo('downtime_reports')) {
    api('GET', `/api/downtime/report?from=${monthStart}&to=${t}`).then(r => {
      k1.v.textContent = (r.totals.pct * 100).toFixed(1) + '%'; k1.el.classList.toggle('bad', r.totals.pct > 0.2);
      k1.s.textContent = `${r.totals.minutes.toLocaleString('en-IN')} min · ${r.totals.stops} stops`;
      const top = r.pareto.slice(0, 5), mx = top[0] ? top[0].minutes : 1;
      topCard.replaceChildren(...[h('h2', {}, 'Top faults this month'), top.length ? top.map(p => h('div', { class: 'hbar' },
        h('span', { class: 'nm' }, p.no ? `${p.no} · ${p.name}` : p.name), h('div', { class: 'tr' }, h('div', { class: 'fl', style: `width:${(p.minutes / mx * 100).toFixed(1)}%` })),
        h('span', { class: 'v' }, `${p.minutes.toLocaleString('en-IN')} min`))) : h('p', { class: 'muted' }, 'No stops recorded this month yet.'),
        h('a', { class: 'more', href: '#/dt-report' }, 'Full report →')].flat());
    }).catch(() => { k1.v.textContent = '—'; });
    api('GET', `/api/downtime/report?from=${t}&to=${t}`).then(r => { k2.v.textContent = r.totals.minutes.toLocaleString('en-IN'); k2.s.textContent = `${r.totals.stops} stop${r.totals.stops === 1 ? '' : 's'} today`; }).catch(() => {});
    const from14 = new Date(Date.now() - 13 * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    api('GET', `/api/downtime/report?from=${from14}&to=${t}`).then(r => {
      const days = []; for (let i = 13; i >= 0; i--) days.push(new Date(Date.now() - i * 864e5 - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10));
      const by = Object.fromEntries(r.daily.map(d => [d.date, d])); const mx = Math.max(...r.daily.map(d => d.pct), 0.01);
      trendCard.replaceChildren(h('h2', {}, 'Daily downtime – last 14 days'),
        h('div', { class: 'spark' }, days.map(d => { const x = by[d];
          return h('div', { title: x ? `${dmy(d)}: ${(x.pct * 100).toFixed(1)}% · ${x.minutes} min` : `${dmy(d)}: no stops` },
            h('span', { class: x ? '' : 'none', style: `height:${x ? Math.max(4, x.pct / mx * 100) : 3}%` }), h('i', {}, d.slice(8))); })),
        h('p', { class: 'muted', style: 'margin:8px 0 0;font-size:13px' }, r.daily.length ? `Highest day ${(mx * 100).toFixed(1)}% of available time` : 'No stops in the last 14 days.'));
    }).catch(() => {});
  }
  if (canDo('downtime')) api('GET', '/api/downtime/running').then(r => {
    k3.v.textContent = r.length; k3.el.classList.toggle('bad', r.length > 0);
    k3.s.textContent = r.length ? r.map(x => x.machine).join(', ') : 'All lines running';
  }).catch(() => {});
  if (canDo('rm')) api('GET', '/api/slips').then(r => {
    const list = Array.isArray(r) ? r : (r.orders || r.slips || []);
    k4.v.textContent = list.filter(x => x.status === 'Planned' || x.status === 'Issued').length;
    k4.s.textContent = `${list.filter(x => x.status === 'Completed').length} completed`;
  }).catch(() => {});
}

async function route() {
  if (!state.me) {
    try { state.me = await (await fetch('/api/me', { credentials: 'same-origin' })).json(); if (!state.me.id) state.me = null; }
    catch { state.me = null; }
    if (state.me) state.settings = await api('GET', '/api/settings').catch(() => ({}));
  }
  renderNav();
  const k0 = location.hash.split('/')[1];
  if (!state.me) return k0 === 'install' ? viewInstall() : viewLogin();
  const [, key = homeRoute(), arg] = location.hash.split('/');
  if (!canRoute(key)) {
    if (key === homeRoute()) { render(h('div', { class: 'card err' }, 'You have no access yet. Ask the admin to tick what you need under Users & access.')); return; }
    location.hash = '#/' + homeRoute(); return; }
  render(h('p', { class: 'muted' }, 'Loading…'));
  try { await (routes[key] || routes[homeRoute()])(arg); }
  catch (e) { render(h('div', { class: 'card err' }, e.message)); }
}
window.addEventListener('hashchange', route);
// The installed app (home-screen icon) always opens on the dashboard. Older installs had the RM Issue page as their start page.
try { if ((matchMedia('(display-mode: standalone)').matches || navigator.standalone) && !sessionStorage.getItem('erp_started')) {
  sessionStorage.setItem('erp_started', '1'); if (location.hash !== '#/') history.replaceState(null, '', '#/'); } } catch {}

// ---------- login ----------
function viewLogin() {
  const err = h('div', { class: 'err' });
  const u = h('input', { autocomplete: 'username', required: true });
  const p = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      try {
        await api('POST', '/api/login', { username: u.value, password: p.value });
        state.me = await api('GET', '/api/me');
        state.settings = await api('GET', '/api/settings');
        if (!location.hash || location.hash === '#/') location.hash = '#/' + homeRoute();
        route();
      } catch (ex) { err.textContent = ex.message; }
    },
  },
    h('label', { class: 'f' }, 'Username', u), h('br'),
    h('label', { class: 'f' }, 'Password', p), h('br'),
    err, h('button', { class: 'btn', type: 'submit', style: 'width:100%;justify-content:center' }, 'Log in'));
  render(h('div', { class: 'login' },
    h('img', { src: '/logo.png', alt: 'Mumuksh Impex LLP' }), h('h1', {}, 'Mumuksh ERP'), h('div', { class: 'card' }, form),
    isInstalled() ? null : h('div', { class: 'dlcard' },
      h('div', {}, h('b', {}, 'Get the app'), h('div', { class: 'muted' }, 'Phone, Windows PC or Mac')),
      h('button', { class: 'btn ghost', onclick: downloadApp }, '⬇ Download app'))));
  u.focus();
}

// ---------- lists: production orders, issue slips, return slips ----------
const statusPill = (st) => h('span', { class: 'pill st-' + String(st || '').toLowerCase() }, st || '');
const typePill = (t) => h('span', { class: 'pill ' + (t === 'issue' ? 'ty-issue' : 'ty-return') }, t === 'issue' ? 'Issue' : 'Return');

async function viewSlips(tab) {
  tab = ['issue', 'return'].includes(tab) ? tab : 'orders';
  const tabs = h('div', { class: 'tabs' },
    [['orders', 'Production orders'], ['issue', 'Issue slips'], ['return', 'Return slips']].map(([k, l]) =>
      h('a', { href: k === 'orders' ? '#/slips' : '#/slips/' + k, class: tab === k ? 'on' : '' }, l)));
  const q = h('input', { placeholder: tab === 'orders' ? 'Search order no., product, machine, Brand/SKU…' : 'Search slip no., person, order no., machine…', style: 'max-width:340px' });
  const stSel = h('select', { style: 'max-width:180px' }, ['', 'Planned', 'Issued', 'Completed', 'Cancelled'].map(x => h('option', { value: x }, x || 'All statuses')));
  stSel.addEventListener('change', () => load());
  const head = h('tr'), body = h('tbody');
  const pcs = (v) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-IN'));
  const load = async () => {
    if (tab === 'orders') {
      const rows = await api('GET', '/api/slips?q=' + encodeURIComponent(q.value) + '&status=' + encodeURIComponent(stSel.value));
      head.replaceChildren(...['Order No.', 'Date', 'Shift', 'Product', 'Brand / SKU', 'Machine', 'Planned pcs', 'Good pcs', 'Issue / Return', 'Status', '']
        .map((x, i) => h('th', { class: i === 6 || i === 7 ? 'num' : '' }, x)));
      body.replaceChildren(...(rows.length ? rows.map(r => {
        const open = r.status === 'Planned' || r.status === 'Issued';
        return h('tr', {},
          h('td', {}, h('a', { href: '#/slip/' + r.id }, r.slip_no)), h('td', {}, dmy(r.slip_date)), h('td', {}, r.shift),
          h('td', {}, `${r.product_name}${r.size ? ' · ' + r.size : ''}`), h('td', {}, r.brand_sku), h('td', {}, r.machine),
          h('td', { class: 'num' }, pcs(r.planned_qty)), h('td', { class: 'num' }, pcs(r.good_pcs)),
          h('td', { class: 'muted', style: 'font-size:12px' }, `${r.issues || 0} / ${r.returns || 0}`),
          h('td', {}, statusPill(r.status)),
          h('td', { class: 'num', style: 'white-space:nowrap' },
            canDo('issue') && open ? h('a', { class: 'btn small', href: '#/issue/' + r.id }, '+ Issue') : null, ' ',
            canDo('issue') && r.status !== 'Cancelled' && r.issues ? h('a', { class: 'btn small ghost', href: '#/return/' + r.id }, '+ Return') : null, ' ',
            h('a', { class: 'btn small ghost', href: '#/slip/' + r.id }, 'Open')));
      }) : [h('tr', {}, h('td', { colspan: 11, class: 'empty' }, canDo('plan') ? 'No production orders yet. Click “+ New order”.' : 'No production orders yet. The Plant Manager creates them.'))]));
    } else {
      const rows = await api('GET', `/api/movements?type=${tab}&q=` + encodeURIComponent(q.value));
      head.replaceChildren(...['Slip No.', 'Date', 'Time', tab === 'issue' ? 'Issued to' : 'Returned by', 'Order No.', 'Product', 'Machine', 'Materials', 'Status', '']
        .map(x => h('th', {}, x)));
      body.replaceChildren(...(rows.length ? rows.map(r => h('tr', {},
        h('td', {}, h('a', { href: '#/move/' + r.id }, r.doc_no)), h('td', {}, dmy(r.doc_date)), h('td', {}, r.doc_time),
        h('td', {}, r.person), h('td', {}, h('a', { href: '#/slip/' + r.order_id }, r.slip_no)),
        h('td', {}, `${r.product_name}${r.size ? ' · ' + r.size : ''}`), h('td', {}, r.machine), h('td', { class: 'muted' }, r.line_count),
        h('td', {}, r.cancelled_at ? statusPill('Cancelled') : h('span', { class: 'pill' }, 'Done'), r.edit_count ? editedPill(r.edit_count) : null),
        h('td', { class: 'num', style: 'white-space:nowrap' }, h('a', { class: 'btn small ghost', href: '#/move/' + r.id }, 'Open'), ' ',
          printBtn('/print-move.html?id=' + r.id))))
        : [h('tr', {}, h('td', { colspan: 10, class: 'empty' }, `No ${tab} slips yet. Open a production order and click “+ ${tab === 'issue' ? 'Issue' : 'Return'} slip”.`))]));
    }
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(
    h('div', { class: 'row' }, h('div', {}, h('h1', {}, 'Production orders & slips'),
      h('p', { class: 'sub' }, 'Each production order can have many issue slips and return slips. Order status: Planned → Issued → Completed, or Cancelled.')),
      h('span', { class: 'spacer' }), canDo('plan') ? h('a', { class: 'btn', href: '#/new' }, '+ New order') : null),
    tabs,
    h('div', { class: 'card', style: 'border-top-left-radius:0' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q, tab === 'orders' ? stSel : null),
      h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', {}, head), body))));
  await load();
}

// ---------- Brand / SKU picker: type part of the brand or code, pick from the list ----------
function skuPicker(skus, { value = null, disabled = false, productId = () => null, onPick = () => {} } = {}) {
  const label = (k) => (k ? (k.brand ? `${k.brand} — ${k.code}` : k.code) : '');
  let cur = skus.find(k => k.id === value) || null;
  const input = h('input', { value: label(cur), placeholder: 'Type brand or SKU code…', disabled, autocomplete: 'off' });
  const list = h('div', { class: 'combo-list', hidden: true });
  let hits = [], idx = -1;
  const show = () => {
    const pid = Number(productId()) || null;
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    hits = skus.filter(k => (!pid || !k.product_id || k.product_id === pid) &&
      words.every(w => `${label(k)} ${k.product_name || ''} ${k.size || ''}`.toLowerCase().includes(w))).slice(0, 40);
    idx = hits.length ? 0 : -1;
    list.replaceChildren(...(hits.length ? hits.map((k, i) => h('div', { class: 'combo-item' + (i === idx ? ' on' : ''),
      onmousedown: (e) => { e.preventDefault(); pick(k); } }, h('b', {}, k.code), k.brand ? ' · ' + k.brand : '',
        k.product_name ? h('span', { class: 'muted' }, `  —  ${k.product_name}${k.size ? ' · ' + k.size : ''}`) : ''))
      : [h('div', { class: 'combo-empty' }, !skus.length ? 'No SKUs yet — Admin adds them to each product in the BOM master'
        : pid ? 'No SKU for this product in the BOM master' : 'No matching SKU')]));
    list.hidden = false;
  };
  const pick = (k) => { cur = k; input.value = label(k); list.hidden = true; onPick(k); };
  input.addEventListener('focus', show);
  input.addEventListener('input', () => { cur = null; show(); });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); idx = Math.max(0, Math.min(hits.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)));
      [...list.children].forEach((c, i) => c.classList.toggle('on', i === idx));
      if (list.children[idx]) list.children[idx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); if (hits[idx]) pick(hits[idx]); }
    else if (e.key === 'Escape') list.hidden = true;
  });
  input.addEventListener('blur', () => { list.hidden = true; if (!cur) input.value = ''; });
  return { el: h('div', { class: 'combo' }, input, list), get: () => (cur ? cur.id : ''), clear: () => { cur = null; input.value = ''; },
    set: (v) => { cur = skus.find(k => k.id === Number(v)) || null; input.value = label(cur); },
    current: () => cur };
}

// ---------- shared: production plan fields ----------
// Order No. is automatic, location is always RM Store, time is recorded automatically on each issue / return slip.
function planFields(s, editable, masters, { productId = () => null, onSku = () => {} } = {}) {
  const machines = masters.machines.slice();
  if (s.machine_id && !machines.some(m => m.id === s.machine_id)) machines.push({ id: s.machine_id, name: s.machine + ' (hidden)' });
  const skus = masters.skus.slice();
  if (s.sku_id && !skus.some(k => k.id === s.sku_id)) skus.push({ id: s.sku_id, code: s.brand_sku + ' (hidden)', brand: '', product_id: null });
  const date = h('input', { type: 'date', value: s.slip_date || today(), disabled: !editable });
  const shiftNames = (masters.shifts || []).map(x => x.name);
  if (s.shift && !shiftNames.includes(s.shift)) shiftNames.push(s.shift); // an older order keeps its shift
  const shift = h('select', { disabled: !editable }, ['', ...shiftNames].map(x => h('option', { value: x }, x || '— Choose —')));
  shift.value = s.shift || '';
  const mach = h('select', { disabled: !editable }, h('option', { value: '' }, machines.length ? '— Choose machine —' : '— No machines yet —'),
    machines.map(m => h('option', { value: m.id }, m.name)));
  mach.value = s.machine_id ? String(s.machine_id) : '';
  if (!s.machine_id && s.machine) mach.append(h('option', { value: '', selected: true }, s.machine)); // older order typed by hand
  const sku = skuPicker(skus, { value: s.sku_id || null, disabled: !editable, productId, onPick: onSku });
  if (!s.sku_id && s.brand_sku) sku.el.querySelector('input').value = s.brand_sku;
  // Operator comes from the Employees master; an older order keeps the name that was typed.
  const emps = (masters.employees || []).slice();
  if (s.operator_id && !emps.some(e => e.id === s.operator_id)) emps.push({ id: s.operator_id, name: s.operator + ' (hidden)' });
  const op = h('select', { disabled: !editable });
  const fillOps = () => { const keep = op.value; dtSet(op, h('option', { value: '' }, emps.length ? '— Choose operator —' : '— No employees yet —'),
    ...operatorOptions(emps, mach.value, mach.selectedOptions[0] && mach.selectedOptions[0].textContent)); op.value = keep; };
  fillOps(); mach.addEventListener('change', fillOps);
  op.value = s.operator_id ? String(s.operator_id) : '';
  const typedOp = !s.operator_id && s.operator ? s.operator : '';
  if (typedOp) { op.append(h('option', { value: '__typed' }, typedOp)); op.value = '__typed'; }
  const fixed = (v) => h('input', { value: v, disabled: true });
  const grid = h('div', { class: 'grid' },
    h('label', { class: 'f' }, 'Prod. Order No.', fixed(s.slip_no || 'Automatic on save')),
    h('label', { class: 'f' }, 'Date', date), h('label', { class: 'f' }, 'Shift', shift),
    h('label', { class: 'f' }, 'Machine No. / Name', mach),
    h('label', { class: 'f' }, 'Location', fixed('RM Store')),
    h('label', { class: 'f' }, 'Brand / SKU', sku.el),
    h('label', { class: 'f' }, 'Operator / Supervisor', op));
  const values = () => ({ slip_date: date.value, shift: shift.value, machine_id: mach.value, sku_id: sku.get(),
    ...(op.value === '__typed' ? { operator_id: '', operator: typedOp } : { operator_id: op.value }) });
  return { grid, values, sku };
}

// ---------- new production order ----------
async function viewNew() {
  const [products, masters] = await Promise.all([api('GET', '/api/products'), api('GET', '/api/masters')]);
  const sel = h('select', {}, h('option', { value: '' }, '— Choose product —'));
  for (const c of [...new Set(products.map(p => p.category))]) {
    sel.append(h('optgroup', { label: c }, products.filter(p => p.category === c).map(p =>
      h('option', { value: p.id, disabled: !p.bom_count }, `${p.name}${p.size ? ' · ' + p.size : ''}${p.bom_count ? '' : ' (no BOM)'}`))));
  }
  const qty = h('input', { type: 'number', min: 1, step: 1, placeholder: 'e.g. 16000' });
  const plan = planFields({}, true, masters, {
    productId: () => null, // every SKU is offered; picking one chooses its product
    onSku: (k) => { if (k.product_id && String(k.product_id) !== sel.value && [...sel.options].some(o => o.value === String(k.product_id) && !o.disabled)) { sel.value = String(k.product_id); preview(); } },
    // With a product chosen, the list shows only its SKUs; clearing the product shows all again.
  });
  sel.addEventListener('change', () => { const k = plan.sku.current(); if (k && k.product_id && String(k.product_id) !== sel.value) plan.sku.clear(); });
  const err = h('div', { class: 'err' });
  const previewBody = h('tbody'), previewHead = h('tr');
  const previewNote = h('p', { class: 'muted', style: 'margin-top:-6px;font-size:13px' });
  const previewCard = h('div', { class: 'card', hidden: true }, h('h2', {}, 'Raw material required'), previewNote,
    h('div', { class: 'tablewrap' }, h('table', { class: 't' }, h('thead', {}, previewHead), previewBody)));
  const saveBtn = h('button', { class: 'btn', disabled: true }, 'Save production order');

  let t;
  async function preview() {
    err.textContent = '';
    if (!sel.value || !(Number(qty.value) > 0)) { previewCard.hidden = true; saveBtn.disabled = true; return; }
    try {
      const { lines, extra_pct } = await api('POST', '/api/slips/preview', { product_id: sel.value, planned_qty: qty.value });
      const kgSum = (f) => lines.filter(l => l.unit === 'kg').reduce((a, l) => a + (l[f] || 0), 0);
      previewHead.replaceChildren(...['Sr', 'Material', 'GSM', 'Width (mm)', 'Unit', 'Qty required (BOM)', `Qty to issue (+${extra_pct}%)`]
        .map((x, i) => h('th', { class: i >= 5 ? 'num' : '' }, x)));
      previewBody.replaceChildren(...lines.map(l => h('tr', {},
        h('td', { class: 'muted' }, l.sr), h('td', {}, l.material_name), h('td', {}, l.gsm), h('td', {}, l.width_mm),
        h('td', {}, l.unit), h('td', { class: 'num' }, fmt(l.qty_required, l.unit === 'kg' ? 2 : 0)),
        h('td', { class: 'calc' }, fmt(l.qty_to_issue, l.unit === 'kg' ? 2 : 0)))),
        h('tr', {}, h('td', { colspan: 5, style: 'text-align:right;font-weight:700;color:var(--navy)' }, 'Total (kg items)'),
          h('td', { class: 'num', style: 'font-weight:700' }, fmt(kgSum('qty_required'))), h('td', { class: 'calc' }, fmt(kgSum('qty_to_issue')))));
      previewNote.textContent = `The Store Manager sees only “Qty to issue” (Qty required + ${extra_pct}%).`;
      previewCard.hidden = false; saveBtn.disabled = false;
    } catch (e) { err.textContent = e.message; previewCard.hidden = true; saveBtn.disabled = true; }
  }
  sel.addEventListener('change', preview);
  qty.addEventListener('input', () => { clearTimeout(t); t = setTimeout(preview, 300); });

  saveBtn.addEventListener('click', async () => {
    saveBtn.disabled = true; err.textContent = '';
    try {
      const { id } = await api('POST', '/api/slips', { product_id: sel.value, planned_qty: qty.value, ...plan.values() });
      toast('Production order saved');
      location.hash = '#/slip/' + id;
    } catch (e) { err.textContent = e.message; saveBtn.disabled = false; }
  });

  render(
    h('h1', {}, 'New production order'),
    h('p', { class: 'sub' }, 'Plan one machine for one shift. Raw material is calculated from the BOM; the store then issues it on separate issue slips.'),
    h('div', { class: 'card' }, h('h2', {}, 'Product'),
      h('p', { class: 'muted', style: 'margin-top:-6px;font-size:13px' }, 'Type the Brand / SKU — its product and BOM are chosen automatically.'),
      h('div', { class: 'grid' }, plan.sku.el.parentElement, h('label', { class: 'f' }, 'Product / size', sel), h('label', { class: 'f' }, 'Planned qty (pcs)', qty))),
    h('div', { class: 'card' }, h('h2', {}, 'Production plan details'), plan.grid),
    previewCard, err, h('div', { class: 'row' }, saveBtn, h('a', { class: 'btn ghost', href: '#/slips' }, 'Cancel')));
}

// ---------- one production order ----------
async function viewSlip(id) {
  const [s, masters] = await Promise.all([api('GET', '/api/slips/' + id), api('GET', '/api/masters')]);
  const cancelled = s.status === 'Cancelled';
  const P = canDo('plan') && !cancelled && (canDo('unlock') || s.status !== 'Completed');
  const SR = canDo('see_required'); // Admin and Plant Manager also see the original Qty required
  const I = canDo('issue') && !cancelled;
  const plan = planFields(s, P, masters, { productId: () => s.product_id });
  const planned = h('input', { type: 'number', min: 1, step: 1, value: s.planned_qty, disabled: !P });
  const plannedNote = h('div', { class: 'check warn', hidden: true }, 'Qty required for every material will be recalculated from the BOM when you save. Issue and return slips already made stay as they are.');
  planned.addEventListener('input', () => { plannedNote.hidden = Number(planned.value) === Number(s.planned_qty); });

  const rows = s.lines.map(l => {
    const d = l.unit === 'kg' ? 2 : 0;
    const r = { id: l.id,
      waste: h('input', { type: 'number', step: 'any', min: 0, value: l.qty_waste ?? '', style: 'width:90px', disabled: !I }),
      remarks: h('input', { value: l.remarks || '', style: 'min-width:120px', disabled: !I }) };
    const bal = l.balance;
    r.tr = h('tr', {}, h('td', { class: 'muted' }, l.sr), h('td', {}, l.material_name), h('td', {}, l.gsm), h('td', {}, l.width_mm), h('td', {}, l.unit),
      SR ? h('td', { class: 'num muted' }, fmt(l.qty_required, d)) : null,
      h('td', { class: 'num', style: 'font-weight:700;color:var(--navy)' }, fmt(l.qty_to_issue, d)),
      h('td', { class: 'num' }, l.issued ? fmt(l.issued, d) : '–'), h('td', { class: 'num' }, l.returned ? fmt(l.returned, d) : '–'),
      h('td', { class: 'num', style: bal < -1e-9 ? 'color:var(--danger);font-weight:700' : '' }, bal === null ? '' : bal < -1e-9 ? `over ${fmt(-bal, d)}` : fmt(bal, d)),
      h('td', { class: 'calc' }, l.issued ? fmt(l.net, d) : ''), h('td', {}, r.waste), h('td', {}, r.remarks));
    return r;
  });
  const good = h('input', { type: 'number', min: 0, step: 1, value: s.good_pcs ?? '', disabled: !I });
  const rej = h('input', { type: 'number', min: 0, step: 1, value: s.rejected_pcs ?? '', disabled: !I });
  const remarks = h('textarea', { disabled: !I }, s.remarks || '');
  const err = h('div', { class: 'err' });
  let busy = false;
  const save = async () => {
    if (busy) return; busy = true; err.textContent = '';
    const body = { updated_at: s.updated_at };
    if (P) Object.assign(body, plan.values(), { planned_qty: planned.value });
    if (I) Object.assign(body, { good_pcs: good.value, rejected_pcs: rej.value, remarks: remarks.value,
      lines: rows.map(r => ({ id: r.id, qty_waste: r.waste.value, remarks: r.remarks.value })) });
    try {
      const r = await api('PUT', '/api/slips/' + s.id, body);
      toast(r.unchanged ? 'Nothing changed' : 'Saved');
      route();
    } catch (e) {
      err.replaceChildren(e.message, /Reload/.test(e.message) ? h('button', { class: 'btn small ghost', style: 'margin-left:10px', onclick: route }, 'Reload') : '');
    } finally { busy = false; }
  };

  const active = s.movements.filter(m => !m.cancelled_at);
  const canIssueNow = I && (s.status !== 'Completed' || canDo('unlock'));
  const canReturnNow = I && active.some(m => m.type === 'issue');
  const moveTable = s.movements.length ? h('div', { class: 'tablewrap' }, h('table', { class: 't' },
    h('thead', {}, h('tr', {}, ['Slip No.', 'Type', 'Date', 'Time', 'Issued to / Returned by', 'Materials', 'Status', ''].map(x => h('th', {}, x)))),
    h('tbody', {}, s.movements.map(m => h('tr', { style: m.cancelled_at ? 'opacity:.6' : '' },
      h('td', {}, h('a', { href: '#/move/' + m.id }, m.doc_no)), h('td', {}, typePill(m.type)), h('td', {}, dmy(m.doc_date)), h('td', {}, m.doc_time),
      h('td', {}, m.person), h('td', { class: 'muted' }, m.line_count),
      h('td', {}, m.cancelled_at ? statusPill('Cancelled') : h('span', { class: 'pill' }, 'Done'), m.edit_count ? editedPill(m.edit_count) : null),
      h('td', { class: 'num' }, printBtn('/print-move.html?id=' + m.id, 'Print', 'btn small ghost')))))))
    : h('p', { class: 'muted' }, canIssueNow ? 'No issue slips yet. Click “+ Issue slip” to issue material.' : 'No issue slips yet.');

  const cancelBtn = canDo('cancel') && !cancelled && (canDo('unlock') || s.status === 'Planned')
    ? h('button', { class: 'btn danger', onclick: async () => {
      const reason = prompt(`Cancel production order ${s.slip_no}? Write the reason:`);
      if (reason === null) return;
      try { await api('POST', `/api/slips/${s.id}/cancel`, { reason }); toast('Order cancelled'); route(); } catch (e) { toast(e.message, true); }
    } }, 'Cancel order') : null;
  const cancelHint = canDo('cancel') && !canDo('unlock') && !cancelled && s.status !== 'Planned'
    ? h('span', { class: 'muted', style: 'font-size:12px' }, 'Material is already issued, so only Admin can cancel this order.') : null;
  const restoreBtn = canDo('unlock') && cancelled ? h('button', { class: 'btn ghost', onclick: async () => {
    try { await api('POST', `/api/slips/${s.id}/restore`, {}); toast('Order restored'); route(); } catch (e) { toast(e.message, true); }
  } }, 'Restore order') : null;
  const del = canDo('delete') ? h('button', { class: 'btn danger', onclick: async () => {
    if (!confirm(`Delete production order ${s.slip_no} for good, with all its issue and return slips? This cannot be undone, and its number will be given to the next new order. (Cancelling keeps the order and its number — use that unless it was made by mistake.)`)) return;
    try { await api('DELETE', '/api/admin/slips/' + s.id); toast('Order deleted'); location.hash = '#/slips'; } catch (e) { toast(e.message, true); }
  } }, 'Delete order') : null;
  const who = (txt, mine) => h('span', { class: 'pill' + (mine ? '' : ' off'), style: 'margin-left:8px;text-transform:none;letter-spacing:0' }, mine ? 'You can edit' : txt);

  const hist = h('div', { class: 'muted' }, 'Loading…');
  const histCard = h('details', { class: 'card' }, h('summary', { style: 'cursor:pointer;font-weight:700;color:var(--navy)' }, 'History — who changed what'), hist);
  histCard.addEventListener('toggle', async () => {
    if (!histCard.open || hist.dataset.done) return;
    const hr = await api('GET', `/api/slips/${s.id}/history`); hist.dataset.done = '1';
    hist.replaceChildren(hr.length ? h('div', { class: 'tablewrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['When', 'Who', 'What', 'Details'].map(x => h('th', {}, x)))),
      h('tbody', {}, hr.map(r => h('tr', {}, h('td', { style: 'white-space:nowrap' }, when(r.at)), h('td', {}, r.username),
        h('td', {}, ACTIONS[r.action] || r.action), h('td', { style: 'font-size:12px' }, r.details)))))) : 'No history yet.');
  });

  const ok = P || I;
  render(
    h('div', { class: 'row' },
      h('div', {}, h('h1', {}, `Production order ${s.slip_no} `, statusPill(s.status)),
        h('p', { class: 'sub' }, `${s.product_name}${s.size ? ' · ' + s.size : ''} · ${s.category} · made ${when(s.created_at)}${s.created_by_name ? ' by ' + s.created_by_name : ''}`)),
      h('span', { class: 'spacer' }),
      canIssueNow ? h('a', { class: 'btn', href: '#/issue/' + s.id }, '+ Issue slip') : null,
      canReturnNow ? h('a', { class: 'btn ghost', href: '#/return/' + s.id }, '+ Return slip') : null,
      printBtn('/print.html?id=' + s.id, 'Print order', 'btn ghost')),
    cancelled ? h('div', { class: 'check warn', style: 'margin-bottom:16px' },
      h('b', {}, 'Cancelled'), ` on ${when(s.cancelled_at)} by ${s.cancelled_by_name || '—'}: ${s.cancel_reason || ''}. `,
      'It is left out of the Consumption report and cannot be edited.') : null,
    !cancelled && canDo('plan') && !canDo('unlock') && s.status === 'Completed'
      ? h('div', { class: 'check', style: 'margin-bottom:16px' }, 'This order is completed, so the plan is locked. Ask Admin if it needs a change.') : null,
    h('div', { class: 'card' }, h('h2', {}, 'Production plan', who('Plant Manager fills this', P)),
      h('div', { class: 'grid', style: 'margin-bottom:12px' }, h('label', { class: 'f' }, 'Planned qty (pcs)', planned)),
      plannedNote, h('div', { style: 'height:10px' }), plan.grid),
    h('div', { class: 'card' }, h('h2', {}, 'Issue & return slips', h('span', { class: 'pill off', style: 'margin-left:8px;text-transform:none;letter-spacing:0' }, 'Store Manager makes these')),
      moveTable),
    h('div', { class: 'card' }, h('h2', {}, 'Raw material', who('Store Manager fills waste', I)),
      h('p', { class: 'muted', style: 'margin-top:-6px' }, (SR ? `Qty to issue = Qty required + ${s.extra_pct ?? 0}% (the Store Manager sees only Qty to issue). ` : '') +
        'Issued and Returned add up the issue and return slips. Net consumed = issued − returned. Waste can’t be more than net consumed.'),
      h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['Sr', 'Material', 'GSM', 'Width', 'Unit'].concat(SR ? ['Qty required (BOM)'] : [],
          ['Qty to issue', 'Issued', 'Returned', 'Balance to issue', 'Net consumed', 'Rejection / waste', 'Remarks'])
          .map((x, i, arr) => h('th', { class: i >= 5 && i < arr.length - 1 ? 'num' : '' }, x)))),
        h('tbody', {}, rows.map(r => r.tr))))),
    h('div', { class: 'card' }, h('h2', {}, 'Production report', who('Store Manager fills this', I)),
      h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Good pcs produced', good), h('label', { class: 'f' }, 'Rejected pcs', rej)),
      h('br'), h('label', { class: 'f' }, 'Remarks', remarks)),
    histCard, err,
    h('div', { class: 'row' }, ok ? h('button', { class: 'btn', onclick: save }, 'Save') : null,
      h('span', { class: 'spacer' }), cancelHint, cancelBtn, restoreBtn, del));
}

// ---------- new issue / return slip ----------
async function viewMoveNew(type, orderId) {
  const s = await api('GET', '/api/slips/' + orderId);
  const isIssue = type === 'issue';
  if (s.status === 'Cancelled') throw new Error('This order is cancelled.');
  const person = h('input', { placeholder: isIssue ? 'Name of the person taking the material' : 'Name of the person returning the material' });
  const slipRemarks = h('input', { placeholder: 'Optional' });
  const err = h('div', { class: 'err' });
  const rows = s.lines.map(l => {
    const d = l.unit === 'kg' ? 2 : 0;
    const avail = isIssue ? Math.max(l.balance || 0, 0) : Math.max(l.net || 0, 0);
    const q = h('input', { type: 'number', step: l.unit === 'kg' ? 'any' : 1, min: 0, style: 'width:100px' });
    const lot = h('input', { style: 'width:120px', placeholder: isIssue ? 'Roll / lot' : '' });
    const rmk = h('input', { style: 'min-width:140px' });
    const warn = h('div', { class: 'muted', style: 'font-size:11px;color:var(--danger)' });
    q.addEventListener('input', () => {
      const v = Number(q.value || 0);
      warn.textContent = isIssue && v > avail + 1e-9 ? 'More than balance — write the reason in Remarks' : (!isIssue && v > avail + 1e-9 ? `Max ${fmt(avail, d)}` : '');
    });
    const off = !isIssue && !(l.net > 0);
    if (off) [q, lot, rmk].forEach(x => { x.disabled = true; });
    return { l, avail, d, q, lot, rmk, tr: h('tr', { style: off ? 'opacity:.5' : '' },
      h('td', { class: 'muted' }, l.sr), h('td', {}, l.material_name), h('td', {}, l.gsm), h('td', {}, l.width_mm), h('td', {}, l.unit),
      h('td', { class: 'num' }, fmt(l.qty_to_issue, d)), h('td', { class: 'num' }, l.issued ? fmt(l.issued, d) : '–'),
      isIssue ? h('td', { class: 'num' }, l.returned ? fmt(l.returned, d) : '–') : null,
      h('td', { class: 'calc' }, fmt(avail, d)),
      h('td', {}, h('div', { class: 'ivlotcell' }, lot, typeof invRollPick === 'function' ? invRollPick(l, lot, q, type, s.id) : null)), h('td', {}, q, warn), h('td', {}, rmk)) };
  });
  const fillAll = h('button', { class: 'btn small ghost', onclick: () => {
    rows.forEach(r => { if (!r.q.disabled && r.avail > 0) { r.q.value = r.l.unit === 'kg' ? +r.avail.toFixed(3) : Math.floor(r.avail); r.q.dispatchEvent(new Event('input')); } });
  } }, isIssue ? 'Fill full balance' : 'Fill everything issued');
  const saveBtn = h('button', { class: 'btn' }, isIssue ? 'Save & print issue slip' : 'Save & print return slip');
  saveBtn.addEventListener('click', async () => {
    err.textContent = ''; saveBtn.disabled = true;
    const lines = rows.filter(r => r.q.value !== '' && Number(r.q.value) > 0)
      .map(r => ({ order_line_id: r.l.id, qty: r.q.value, roll_lot: r.lot.value, remarks: r.rmk.value }));
    try {
      const { id } = await api('POST', `/api/slips/${s.id}/movements`, { type, person: person.value, remarks: slipRemarks.value, lines });
      toast(isIssue ? 'Issue slip saved' : 'Return slip saved');
      printDoc('/print-move.html?id=' + id);
      location.hash = '#/move/' + id;
    } catch (e) { err.textContent = e.message; saveBtn.disabled = false; }
  });
  const now24 = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  render(
    h('p', {}, h('a', { href: '#/slip/' + s.id }, `← Production order ${s.slip_no}`)),
    h('h1', {}, isIssue ? 'New issue slip' : 'New return slip'),
    h('p', { class: 'sub' }, `${s.product_name}${s.size ? ' · ' + s.size : ''} · ${s.machine || 'no machine'} · ${s.shift || ''} shift · ${s.brand_sku || ''}`),
    h('div', { class: 'card' }, h('h2', {}, 'Slip details'),
      h('div', { class: 'grid' },
        h('label', { class: 'f' }, isIssue ? 'Issue No.' : 'Return No.', h('input', { value: 'Automatic on save', disabled: true })),
        h('label', { class: 'f' }, 'Date & time (24-hr)', h('input', { value: `${dmy(today())} ${now24} — set automatically on save`, disabled: true })),
        h('label', { class: 'f' }, isIssue ? 'From' : 'To', h('input', { value: 'RM Store', disabled: true })),
        h('label', { class: 'f' }, 'Machine', h('input', { value: s.machine || '', disabled: true })),
        h('label', { class: 'f' }, isIssue ? 'Issued to *' : 'Returned by *', person),
        h('label', { class: 'f' }, 'Remarks', slipRemarks))),
    h('div', { class: 'card' },
      h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h2', { style: 'margin:0' }, 'Materials'), h('span', { class: 'spacer' }), fillAll),
      h('p', { class: 'muted', style: 'margin-top:0;font-size:13px' }, isIssue
        ? 'Enter only what you are issuing now. Leave the rest blank — you can make more issue slips later.'
        : 'Enter what is coming back to the store. You can’t return more than was issued and not yet returned.'),
      h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['Sr', 'Material', 'GSM', 'Width', 'Unit', 'Qty to issue', 'Issued so far'].concat(isIssue ? ['Returned so far', 'Balance to issue'] : ['Can return'],
          [isIssue ? 'Roll / Lot No.' : 'Roll / Lot No.', isIssue ? 'Qty issuing now' : 'Qty returning now', 'Remarks'])
          .map(x => h('th', {}, x)))),
        h('tbody', {}, rows.map(r => r.tr))))),
    err, h('div', { class: 'row' }, saveBtn, h('a', { class: 'btn ghost', href: '#/slip/' + s.id }, 'Back')));
  person.focus();
}

// ---------- view one issue / return slip (and edit it, with reason) ----------
async function viewMove(id) {
  const m = await api('GET', '/api/movements/' + id);
  const isIssue = m.type === 'issue';
  const o = m.order || {};
  const kg = m.lines.filter(l => l.unit === 'kg').reduce((a, l) => a + l.qty, 0);
  const allowed = canDo('issue') && !m.cancelled_at && o.status !== 'Cancelled' && (canDo('unlock') || (m.doc_date === today() && o.status !== 'Completed'));
  const canCancel = allowed;
  const cancelBtn = canCancel ? h('button', { class: 'btn danger', onclick: async () => {
    const reason = prompt(`Cancel ${m.doc_no}? Its quantities will be taken off the order. Write the reason:`);
    if (reason === null) return;
    try { await api('POST', `/api/movements/${m.id}/cancel`, { reason }); toast('Slip cancelled'); route(); } catch (e) { toast(e.message, true); }
  } }, 'Cancel slip') : null;
  const kv = (k, v) => h('div', {}, h('div', { class: 'kvk' }, k), h('div', { class: 'kvv' }, v || '—'));

  // Edit history: who, when, why and what changed.
  const histCard = m.edits && m.edits.length ? h('div', { class: 'card', style: 'border-left:4px solid #C77700' },
    h('h2', {}, `Edited ${m.edits.length} time${m.edits.length > 1 ? 's' : ''}`),
    h('div', { class: 'tablewrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['#', 'When (24-hr)', 'Edited by', 'Reason', 'What was changed'].map(x => h('th', {}, x)))),
      h('tbody', {}, m.edits.map((e, i) => h('tr', {}, h('td', { class: 'muted' }, i + 1), h('td', { style: 'white-space:nowrap' }, when(e.edited_at)),
        h('td', {}, e.edited_by_name || '—'), h('td', { style: 'font-weight:700' }, e.reason),
        h('td', { style: 'font-size:13px' }, e.changes.split('\n').map(c => h('div', {}, c))))))))) : null;

  // Edit form (hidden until "Edit slip" is clicked).
  let editCard = null, editBtn = null;
  if (allowed) {
    const s = await api('GET', '/api/slips/' + o.id);
    const mine = new Map(m.lines.map(l => [l.order_line_id, l]));
    const person = h('input', { value: m.person });
    const rem = h('input', { value: m.remarks || '' });
    const reason = h('textarea', { placeholder: 'Why is this slip being changed? (required — shows on the slip)', style: 'min-height:54px' });
    const err = h('div', { class: 'err' });
    const rows = s.lines.map(l => {
      const d = l.unit === 'kg' ? 2 : 0, cur = mine.get(l.id);
      const curQ = cur ? cur.qty : 0;
      // What this slip could hold: everything else on the order stays as it is.
      const room = isIssue ? Math.max((l.balance || 0) + curQ, 0) : Math.max((l.net || 0) + curQ, 0);
      const q = h('input', { type: 'number', step: l.unit === 'kg' ? 'any' : 1, min: 0, style: 'width:100px', value: cur ? cur.qty : '' });
      const lot = h('input', { style: 'width:120px', value: cur ? cur.roll_lot : '' });
      const rmk = h('input', { style: 'min-width:140px', value: cur ? cur.remarks : '' });
      const warn = h('div', { style: 'font-size:11px;color:var(--danger)' });
      q.addEventListener('input', () => {
        const v = Number(q.value || 0);
        warn.textContent = v > room + 1e-9 ? (isIssue ? 'More than balance — write the reason in Remarks' : `Max ${fmt(room, d)}`) : '';
      });
      const off = !isIssue && !cur && !(l.net > 0);
      if (off) [q, lot, rmk].forEach(x => { x.disabled = true; });
      return { l, q, lot, rmk, tr: h('tr', { style: off ? 'opacity:.5' : '' },
        h('td', { class: 'muted' }, l.sr), h('td', {}, l.material_name), h('td', {}, l.unit),
        h('td', { class: 'num' }, cur ? fmt(curQ, d) : '–'), h('td', { class: 'num' }, fmt(room, d)),
        h('td', {}, q, warn), h('td', {}, h('div', { class: 'ivlotcell' }, lot, typeof invRollPick === 'function' ? invRollPick(l, lot, q, m.type, s.id) : null)), h('td', {}, rmk)) };
    });
    const save = h('button', { class: 'btn' }, 'Save changes');
    save.addEventListener('click', async () => {
      err.textContent = '';
      if (reason.value.trim().length < 3) { err.textContent = 'Write the reason for editing.'; reason.focus(); return; }
      save.disabled = true;
      try {
        await api('PUT', '/api/movements/' + m.id, { edit_count: m.edit_count || 0, reason: reason.value, person: person.value, remarks: rem.value,
          lines: rows.filter(r => !r.q.disabled).map(r => ({ order_line_id: r.l.id, qty: r.q.value, roll_lot: r.lot.value, remarks: r.rmk.value })) });
        toast('Slip updated — the change and reason are recorded');
        route();
      } catch (e) { err.textContent = e.message; save.disabled = false; }
    });
    editCard = h('div', { class: 'card', hidden: true, style: 'border:2px solid var(--navy)' },
      h('h2', {}, `Edit ${m.doc_no}`),
      h('p', { class: 'muted', style: 'margin-top:-6px;font-size:13px' },
        'Change the quantities, names or remarks. The old and new values, your name, the time and the reason are saved and shown on this slip and its printout. Clear a quantity to take that material off this slip.'),
      h('div', { class: 'grid', style: 'margin-bottom:14px' },
        h('label', { class: 'f' }, isIssue ? 'Issued to *' : 'Returned by *', person), h('label', { class: 'f' }, 'Remarks', rem)),
      h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['Sr', 'Material', 'Unit', 'On this slip now', isIssue ? 'Can issue (balance)' : 'Can return', 'New qty', 'Roll / Lot No.', 'Remarks']
          .map(x => h('th', {}, x)))),
        h('tbody', {}, rows.map(r => r.tr)))),
      h('label', { class: 'f', style: 'margin-top:14px' }, 'Reason for editing *', reason),
      err,
      h('div', { class: 'row', style: 'margin-top:10px' }, save,
        h('button', { class: 'btn ghost', onclick: () => { editCard.hidden = true; editBtn.hidden = false; } }, 'Close without saving')));
    editBtn = h('button', { class: 'btn ghost', onclick: () => { editCard.hidden = false; editBtn.hidden = true; editCard.scrollIntoView({ block: 'start' }); } }, '✎ Edit slip');
  }

  render(
    h('p', {}, h('a', { href: '#/slip/' + o.id }, `← Production order ${o.slip_no}`)),
    h('div', { class: 'row' }, h('h1', {}, `${isIssue ? 'Issue' : 'Return'} slip ${m.doc_no} `, m.cancelled_at ? statusPill('Cancelled') : typePill(m.type),
      m.edit_count ? ' ' : null, m.edit_count ? editedPill(m.edit_count) : null),
      h('span', { class: 'spacer' }), editBtn, printBtn('/print-move.html?id=' + m.id, 'Print', 'btn')),
    m.cancelled_at ? h('div', { class: 'check warn', style: 'margin:10px 0 16px' }, h('b', {}, 'Cancelled'),
      ` on ${when(m.cancelled_at)} by ${m.cancelled_by_name || '—'}: ${m.cancel_reason || ''}. Its quantities are not counted.`) : null,
    editCard,
    h('div', { class: 'card' }, h('div', { class: 'kv' },
      kv('Date', dmy(m.doc_date)), kv('Time (24-hr)', m.doc_time), kv(isIssue ? 'Issued to' : 'Returned by', m.person),
      kv(isIssue ? 'Issued by' : 'Received by', m.created_by_name), kv(isIssue ? 'From' : 'To', 'RM Store'),
      kv('Production order', o.slip_no), kv('Machine', o.machine), kv('Shift', o.shift),
      kv('Product', `${o.product_name || ''}${o.size ? ' · ' + o.size : ''}`), kv('Brand / SKU', o.brand_sku), kv('Remarks', m.remarks))),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Sr', 'Material', 'GSM', 'Width', 'Unit', 'Roll / Lot No.', isIssue ? 'Qty issued' : 'Qty returned', 'Remarks']
        .map((x, i) => h('th', { class: i === 6 ? 'num' : '' }, x)))),
      h('tbody', {}, m.lines.map((l, i) => h('tr', {}, h('td', { class: 'muted' }, i + 1), h('td', {}, l.material_name), h('td', {}, l.gsm),
        h('td', {}, l.width_mm), h('td', {}, l.unit), h('td', {}, l.roll_lot), h('td', { class: 'calc' }, fmt(l.qty, l.unit === 'kg' ? 2 : 0)),
        h('td', {}, l.remarks)))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 6, style: 'text-align:right' }, 'Total (kg items)'), h('td', { class: 'num' }, fmt(kg)), h('td', {})))))),
    histCard,
    h('div', { class: 'row' }, h('span', { class: 'spacer' }), cancelBtn,
      !allowed && canDo('issue') && !canDo('unlock') && !m.cancelled_at ? h('span', { class: 'muted', style: 'font-size:12px' }, 'Only slips made today (before the production report) can be edited or cancelled by the store. Ask Admin for older ones.') : null));
}

const ACTIONS = { slip_created: 'Order created', slip_changed: 'Order changed', slip_cancelled: 'Order cancelled', slip_restored: 'Order restored',
  slip_deleted: 'Order deleted', issue_created: 'Issue slip', return_created: 'Return slip', issue_cancelled: 'Issue slip cancelled',
  return_cancelled: 'Return slip cancelled', issue_edited: 'Issue slip edited', return_edited: 'Return slip edited', machine_added: 'Machine added', machine_changed: 'Machine changed', sku_added: 'SKU added',
  sku_changed: 'SKU changed', bom_saved: 'BOM saved', product_deleted: 'Product deleted', user_added: 'User added',
  user_changed: 'User changed', password_changed: 'Password changed', material_added: 'Material added',
  material_changed: 'Material changed', settings_changed: 'Settings changed', backup_downloaded: 'Backup downloaded' };
// Server times are UTC; show them in the viewer's local time.
const when = (t) => { if (!t) return ''; const d = new Date(t.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? t : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); };

// ---------- activity log (admin) ----------
async function viewActivity() {
  const q = h('input', { placeholder: 'Search user, slip no., action…', style: 'max-width:340px' });
  const body = h('tbody');
  const load = async () => {
    const rows = await api('GET', '/api/admin/activity?q=' + encodeURIComponent(q.value));
    body.replaceChildren(...(rows.length ? rows.map(r => h('tr', {}, h('td', { style: 'white-space:nowrap' }, when(r.at)), h('td', {}, r.username),
      h('td', {}, ACTIONS[r.action] || r.action),
      h('td', {}, r.slip_id && r.action !== 'slip_deleted' ? h('a', { href: '#/slip/' + r.slip_id }, r.slip_no) : r.slip_no),
      h('td', { style: 'font-size:12px' }, r.details))) : [h('tr', {}, h('td', { colspan: 5, class: 'empty' }, 'Nothing yet.'))]));
  };
  let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 250); });
  render(h('h1', {}, 'Activity log'),
    h('p', { class: 'sub' }, 'Every change to orders, issue and return slips, BOMs, materials, machines, SKUs, users and settings — newest first. Deleted orders stay listed here.'),
    lockNote('Admin only.'),
    h('div', { class: 'card' }, h('div', { class: 'row', style: 'margin-bottom:12px' }, q),
      h('div', { class: 'tablewrap' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['When', 'Who', 'What', 'Slip', 'Details'].map(x => h('th', {}, x)))), body))));
  await load();
}

// ---------- consumption & reconciliation ----------
async function viewConsumption() {
  const filters = await api('GET', '/api/reports/filters');
  const t = today();
  const from = h('input', { type: 'date', value: t.slice(0, 8) + '01' });
  const to = h('input', { type: 'date', value: t });
  const prod = h('select', {}, h('option', { value: '' }, 'All products'),
    filters.products.map(p => h('option', { value: JSON.stringify([p.name, p.size]) }, `${p.name}${p.size ? ' · ' + p.size : ''}`)));
  const shift = h('select', {}, ['', 'Day', 'Night'].map(x => h('option', { value: x }, x || 'All shifts')));
  const mach = h('select', {}, h('option', { value: '' }, 'All machines'), filters.machines.map(m => h('option', { value: m }, m)));
  const out = h('div');
  let last = null;

  const quick = (label, f) => h('button', { class: 'btn small ghost', onclick: () => { f(); load(); } }, label);
  const setRange = (a, b) => { from.value = a; to.value = b; };
  const monthStart = (d) => d.slice(0, 8) + '01';
  const lastMonth = () => { const d = new Date(t + 'T00:00:00'); d.setDate(0); const e = d.toISOString().slice(0, 10); return [monthStart(e), e]; };

  async function load() {
    const q = new URLSearchParams({ from: from.value, to: to.value, shift: shift.value, machine: mach.value });
    if (prod.value) { const [nm, sz] = JSON.parse(prod.value); q.set('product', nm); q.set('size', sz); }
    out.replaceChildren(h('p', { class: 'muted' }, 'Loading…'));
    const r = last = await api('GET', '/api/reports/consumption?' + q);
    drawReport(r);
  }

  const vClass = (pct, over) => (pct === null || pct === undefined ? '' : over ? 'var-bad' : pct > 0 ? 'var-warn' : 'var-ok');
  const sign = (v, d = 2) => (v === null || v === undefined ? '' : (v > 0 ? '+' : '') + fmt(v, d));

  function drawReport(r) {
    const R = r.reconcile;
    const kg = r.materials.filter(m => m.unit === 'kg');
    const tot = (f) => kg.reduce((a, m) => a + (m[f] || 0), 0);
    const tile = (label, val, sub) => h('div', { class: 'tile' }, h('div', { class: 'tl' }, label), h('div', { class: 'tv' }, val), sub ? h('div', { class: 'ts' }, sub) : null);
    const pcs = (v) => Number(v || 0).toLocaleString('en-IN');

    const SR = canDo('see_required');
    const head = ['Material', 'Unit'].concat(SR ? ['Required (BOM)'] : [], ['To issue', 'Issued', 'Returned', 'Waste', 'Net consumed'])
      .concat(R ? ['Standard for good pcs', 'Allowed (+ wastage)', 'Actual (completed slips)', 'Variance', 'Variance %'] : []);
    const matRows = r.materials.map(m => {
      const d = m.unit === 'kg' ? 2 : 0;
      const over = R && m.reconciled && m.actual > m.allowed + 1e-9;
      const cells = [h('td', {}, m.material), h('td', { class: 'muted' }, m.unit), SR ? h('td', { class: 'num' }, fmt(m.required, d)) : null,
        h('td', { class: 'num' }, fmt(m.to_issue, d)), h('td', { class: 'num' }, fmt(m.issued, d)), h('td', { class: 'num' }, fmt(m.returned, d)), h('td', { class: 'num' }, fmt(m.waste, d)),
        h('td', { class: 'calc' }, fmt(m.net, d))];
      if (R) cells.push(...(m.reconciled ? [h('td', { class: 'num' }, fmt(m.std, d)), h('td', { class: 'num' }, fmt(m.allowed, d)),
        h('td', { class: 'num' }, fmt(m.actual, d)), h('td', { class: 'num ' + vClass(m.variance_pct, over) }, sign(m.variance, d)),
        h('td', { class: 'num ' + vClass(m.variance_pct, over) }, m.variance_pct === null ? '' : sign(m.variance_pct, 1) + '%')]
        : [h('td', { colspan: 5, class: 'muted', style: 'font-size:12px' }, 'No completed slips yet')]));
      return h('tr', {}, cells.filter(Boolean));
    });
    const totPct = R && tot('std') ? (tot('actual') - tot('std')) / tot('std') * 100 : null;
    const foot = [h('td', { colspan: 2 }, 'Total (kg items)'), SR ? h('td', { class: 'num' }, fmt(tot('required'))) : null,
      h('td', { class: 'num' }, fmt(tot('to_issue'))), h('td', { class: 'num' }, fmt(tot('issued'))),
      h('td', { class: 'num' }, fmt(tot('returned'))), h('td', { class: 'num' }, fmt(tot('waste'))), h('td', { class: 'num' }, fmt(tot('net')))];
    if (R) foot.push(h('td', { class: 'num' }, fmt(tot('std'))), h('td', { class: 'num' }, fmt(tot('allowed'))), h('td', { class: 'num' }, fmt(tot('actual'))),
      h('td', { class: 'num ' + vClass(totPct, tot('actual') > tot('allowed')) }, sign(tot('actual') - tot('std'))),
      h('td', { class: 'num ' + vClass(totPct, tot('actual') > tot('allowed')) }, totPct === null ? '' : sign(totPct, 1) + '%'));

    const sHead = ['Slip', 'Date', 'Shift', 'Product', 'Machine', 'Planned', 'Good', 'Rejected', 'Status', 'RM consumed (kg)']
      .concat(R ? ['Standard (kg)', 'Variance (kg)', 'Variance %'] : []);
    const sRows = r.slips.map(x => {
      const over = x.allowed_kg !== undefined && x.net_kg > x.allowed_kg + 1e-9;
      const c = [h('td', {}, h('a', { href: '#/slip/' + x.id }, x.slip_no)), h('td', {}, dmy(x.slip_date)), h('td', {}, x.shift),
        h('td', {}, `${x.product}${x.size ? ' · ' + x.size : ''}`), h('td', {}, x.machine), h('td', { class: 'num' }, pcs(x.planned)),
        h('td', { class: 'num' }, x.good === null ? '' : pcs(x.good)), h('td', { class: 'num' }, x.rejected === null ? '' : pcs(x.rejected)),
        h('td', {}, statusPill(x.status)), h('td', { class: 'num' }, x.net_kg === null ? '' : fmt(x.net_kg))];
      if (R) c.push(h('td', { class: 'num' }, x.std_kg === undefined ? '' : fmt(x.std_kg)),
        h('td', { class: 'num ' + vClass(x.variance_pct, over) }, x.variance_kg === undefined ? '' : sign(x.variance_kg)),
        h('td', { class: 'num ' + vClass(x.variance_pct, over) }, x.variance_pct === undefined || x.variance_pct === null ? '' : sign(x.variance_pct, 1) + '%'));
      return h('tr', {}, c);
    });

    const T = r.totals;
    out.replaceChildren(...[
      h('div', { class: 'tiles' },
        tile('Slips', pcs(T.slips), `${T.completed} completed${T.cancelled ? ` · ${T.cancelled} cancelled (left out)` : ''}`), tile('Planned pcs', pcs(T.planned)), tile('Good pcs', pcs(T.good)),
        tile('Rejected pcs', pcs(T.rejected), T.good + T.rejected ? fmt(T.rejected / (T.good + T.rejected) * 100, 1) + '% of output' : null),
        tile('RM consumed', fmt(T.net_kg) + ' kg', 'issued − returned'),
        R && tot('std') ? tile('BOM variance', sign(totPct, 1) + '%', `${sign(tot('actual') - tot('std'))} kg vs standard`) : null),
      R ? h('div', { class: 'check', style: 'margin-bottom:14px;font-size:13px' },
        h('b', {}, 'How reconciliation works: '),
        'only Completed slips (production report entered) are reconciled. Standard = good pcs × BOM per pc. Allowed = standard + BOM wastage %. ',
        'Variance = actual net consumed − standard. ', h('span', { class: 'var-bad' }, 'Red'), ' = more than allowed, ',
        h('span', { class: 'var-warn' }, 'amber'), ' = above standard but within wastage, ', h('span', { class: 'var-ok' }, 'green'), ' = at or below standard.') : null,
      h('div', { class: 'card' }, h('h2', {}, R ? 'Material consumption & BOM reconciliation' : 'Material consumption'),
        r.materials.length ? h('div', { class: 'tablewrap' }, h('table', { class: 't' },
          h('thead', {}, h('tr', {}, head.map((x, i) => h('th', { class: i >= 2 ? 'num' : '' }, x)))),
          h('tbody', {}, matRows), h('tfoot', {}, h('tr', {}, foot.filter(Boolean))))) : h('p', { class: 'empty' }, 'No slips in this period.')),
      r.slips.length ? h('div', { class: 'card' }, h('h2', {}, 'Slip-wise'),
        h('div', { class: 'tablewrap' }, h('table', { class: 't' },
          h('thead', {}, h('tr', {}, sHead.map((x, i) => h('th', { class: i >= 5 && i !== 8 ? 'num' : '' }, x)))), h('tbody', {}, sRows)))) : null].filter(Boolean));
  }

  function csv() {
    if (!last) return;
    const R = last.reconcile;
    // Text starting with = + - @ would run as a formula in Excel: prefix it with ' (numbers are left alone).
    const q = (v) => { let s = v === null || v === undefined ? '' : String(v);
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [[`Consumption ${last.from} to ${last.to}`]];
    const SR = canDo('see_required');
    lines.push([], ['Material', 'Unit'].concat(SR ? ['Required (BOM)'] : [], ['To issue', 'Issued', 'Returned', 'Waste', 'Net consumed'],
      R ? ['Standard', 'Allowed', 'Actual', 'Variance', 'Variance %'] : []));
    for (const m of last.materials) lines.push([m.material, m.unit].concat(SR ? [m.required] : [], [m.to_issue, m.issued, m.returned, m.waste, m.net],
      R ? [m.std, m.allowed, m.actual, m.variance, m.variance_pct] : []));
    lines.push([], ['Slip', 'Date', 'Shift', 'Product', 'Size', 'Machine', 'Planned', 'Good', 'Rejected', 'Status', 'RM consumed kg']
      .concat(R ? ['Standard kg', 'Variance kg', 'Variance %'] : []));
    for (const x of last.slips) lines.push([x.slip_no, x.slip_date, x.shift, x.product, x.size, x.machine, x.planned, x.good, x.rejected, x.status, x.net_kg]
      .concat(R ? [x.std_kg, x.variance_kg, x.variance_pct] : []));
    const blob = new Blob(['﻿' + lines.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `consumption-${last.from}-to-${last.to}.csv` });
    document.body.append(a); a.click(); a.remove();
  }

  [from, to, prod, shift, mach].forEach(el => el.addEventListener('change', load));
  render(
    h('div', { class: 'row' }, h('div', {}, h('h1', {}, 'Consumption'),
      h('p', { class: 'sub' }, canDo('reconcile') ? 'Raw material used, and how it compares with the BOM.' : 'Raw material planned, issued, returned and consumed.')),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn ghost noprint', onclick: csv }, '⬇ Excel (CSV)'), h('button', { class: 'btn ghost noprint', onclick: () => window.print() }, 'Print')),
    h('div', { class: 'card noprint' },
      h('div', { class: 'grid' }, h('label', { class: 'f' }, 'From', from), h('label', { class: 'f' }, 'To', to),
        h('label', { class: 'f' }, 'Product', prod), h('label', { class: 'f' }, 'Shift', shift), h('label', { class: 'f' }, 'Machine', mach)),
      h('div', { class: 'row', style: 'margin-top:12px' },
        quick('Today', () => setRange(t, t)), quick('This month', () => setRange(monthStart(t), t)),
        quick('Last month', () => setRange(...lastMonth())))),
    h('p', { class: 'printonly' }, `${state.settings.company_name || ''} · Consumption ${dmy(from.value)} to ${dmy(to.value)}`),
    out);
  await load();
}

// ---------- my password ----------
function viewPassword() {
  const cur = h('input', { type: 'password', autocomplete: 'current-password' });
  const nw = h('input', { type: 'password', autocomplete: 'new-password' });
  const nw2 = h('input', { type: 'password', autocomplete: 'new-password' });
  const err = h('div', { class: 'err' });
  render(h('h1', {}, 'My password'), h('p', { class: 'sub' }, 'Change your own admin password. Other users’ passwords are set under Users → Edit.'),
    h('div', { class: 'card', style: 'max-width:420px' },
      h('label', { class: 'f' }, 'Current password', cur), h('br'),
      h('label', { class: 'f' }, 'New password (6+ characters)', nw), h('br'),
      h('label', { class: 'f' }, 'Repeat new password', nw2), h('br'), err,
      h('button', { class: 'btn', onclick: async () => {
        err.textContent = '';
        if (nw.value !== nw2.value) { err.textContent = 'New passwords do not match'; return; }
        try { await api('POST', '/api/me/password', { current: cur.value, next: nw.value }); toast('Password changed'); cur.value = nw.value = nw2.value = ''; }
        catch (e) { err.textContent = e.message; }
      } }, 'Change password')));
}

// ================= ADMIN =================
const lockNote = (text = 'Admin only. Plant and Store Managers never see these figures — they only see the calculated quantities on each slip.') =>
  h('div', { class: 'lock' }, '🔒', h('span', {}, text));

// ---------- BOM helpers: paste from Excel ----------
const ALIASES = [[/\bcons\b\.?/g, 'construction'], [/\bglue\b/g, 'hot melt'], [/\bpulp\b/g, 'fluff pulp'],
  [/\bcuff\b/g, 'leg cuff'], [/^elastic$/, 'spandex elastic'], [/\bsap\b/g, 'sap']];
const tokens = (s, alias) => {
  let t = String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (alias) for (const [re, to] of ALIASES) t = t.replace(re, to);
  return new Set(t.split(' ').filter(Boolean));
};
// Best existing material for a pasted name, or null when nothing fits well.
function matchMaterial(name, materials) {
  const exact = materials.find(m => m.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (exact) return exact;
  const p = tokens(name, true);
  let best = null, bestScore = 0;
  for (const m of materials.filter(x => x.active)) {
    const q = tokens(m.name, false);
    const hit = [...p].filter(x => q.has(x)).length;
    if (!hit) continue;
    const contain = hit / p.size, jac = hit / new Set([...p, ...q]).size;
    const score = contain + jac / 10;
    if (contain >= 0.5 && score > bestScore) { best = m; bestScore = score; }
  }
  return best;
}
const toNum = (c) => { const t = String(c).replace(/,/g, '').trim(); return /^-?\d*\.?\d+$/.test(t) ? Number(t) : null; };
const metres = (v) => (v === null ? null : v > 5 ? v / 1000 : v); // 165 (mm) → 0.165 m

// Each pasted row: Sr | Material | … | GSM | Width (m) | Length (m) | Weight per pc (g)  — or just Material … Weight.
function parseBomPaste(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    const cells = line.split('\t');
    const mi = cells.findIndex(c => /[a-z]/i.test(c) && toNum(c) === null);
    if (mi < 0) continue;
    const name = cells[mi].trim();
    if (/^(sr|s\.?\s*no|material|total|grand total)\b/i.test(name)) continue;
    const nums = cells.slice(mi + 1).map(toNum).filter(n => n !== null);
    if (!nums.length) continue;
    let gsm = null, w = null, l = null, weight = null;
    if (nums.length >= 3) { [gsm, w, l] = nums; weight = nums.length >= 4 ? nums[3] : null; w = metres(w); l = metres(l); }
    else weight = nums[nums.length - 1];
    const calc = gsm && w && l ? gsm * w * l : null;
    rows.push({ name, gsm, width_m: w, length_m: l, per_pc: calc ?? weight,
      mismatch: calc !== null && weight !== null && Math.abs(calc - weight) > 0.001 * Math.max(1, weight) ? weight : null });
  }
  return rows;
}
const g4 = (n) => (n === null || n === undefined || n === '' ? '' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 4 }));

async function viewBom(arg) {
  const [products, materialsIn] = await Promise.all([api('GET', '/api/admin/products'), api('GET', '/api/admin/materials')]);
  const materials = materialsIn;
  const selId = arg === 'new' ? 'new' : Number(arg) || (products[0] && products[0].id) || 'new';
  const p = selId === 'new' ? { category: 'Baby Pant', name: '', size: '', format_no: 'RM/F-02', std_weight_g: '', active: 1, bom: [] }
    : products.find(x => x.id === selId);
  if (!p) { location.hash = '#/bom'; return; }
  const unitOf = (mid) => (materials.find(m => m.id === Number(mid)) || {}).unit || '';
  const n = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

  // product list
  const list = h('div', { class: 'card plist' }, h('a', { href: '#/bom/new', class: selId === 'new' ? 'sel' : '' }, h('b', {}, '+ Add product')));
  for (const c of [...new Set(products.map(x => x.category))]) {
    list.append(h('div', { class: 'grp' }, c));
    products.filter(x => x.category === c).forEach(x => list.append(
      h('a', { href: '#/bom/' + x.id, class: x.id === selId ? 'sel' : '' },
        h('span', {}, `${x.name}${x.size ? ' · ' + x.size : ''}`),
        x.active ? h('span', { class: 'muted' }, x.bom.length) : h('span', { class: 'pill off' }, 'off'))));
  }

  // product fields
  const cat = h('input', { value: p.category, list: 'cats' });
  const cats = h('datalist', { id: 'cats' }, ['Baby Pant', 'Baby Diaper', 'Adult Pant', 'Adult Diaper', 'Period Panty', ...products.map(x => x.category)]
    .filter((v, i, a) => a.indexOf(v) === i).map(c => h('option', { value: c })));
  const name = h('input', { value: p.name, placeholder: 'e.g. Baby Pant' });
  const size = h('input', { value: p.size, placeholder: 'e.g. M' });
  const formatNo = h('input', { value: p.format_no, placeholder: 'RM/F-02' });
  const std = h('input', { type: 'number', step: 'any', min: 0, value: p.std_weight_g ?? '' });
  const active = h('select', {}, h('option', { value: '1' }, 'Active'), h('option', { value: '0' }, 'Inactive (hidden from slips)'));
  active.value = p.active ? '1' : '0';

  // BOM lines, kept per piece: grams for kg items, pieces for pcs items
  const toLine = (b) => ({ material_id: b.material_id, gsm: b.gsm || '', width_m: b.width_m ?? (b.width_mm ? Number(b.width_mm) / 1000 : ''),
    length_m: b.length_m ?? '', wastage_pct: b.wastage_pct ?? 0,
    per_pc: unitOf(b.material_id) === 'kg' ? b.qty_per_1000 : (b.qty_per_1000 ?? 0) / 1000 });
  const lines = p.bom.map(toLine);
  const calcOf = (l) => { const g = n(l.gsm), w = n(l.width_m), le = n(l.length_m); return g && w && le ? g * w * le : null; };
  const perPc = (l) => calcOf(l) ?? n(l.per_pc);

  const tbody = h('tbody');
  const totalCell = h('td', { class: 'calc' });
  const check = h('div', { class: 'check' });
  const drawCheck = () => {
    const g = lines.filter(l => unitOf(l.material_id) === 'kg').reduce((a, l) => a + (perPc(l) || 0), 0);
    totalCell.textContent = g4(g) + ' g';
    const target = Number(std.value);
    check.className = 'check' + (target && Math.abs(g - target) / target > 0.05 ? ' warn' : '');
    check.textContent = `Total weight per pc: ${g4(g)} g (kg items, before wastage)` +
      (target ? ` · Standard weight: ${g4(target)} g · Difference ${g4(g - target)} g` : ' · Tip: enter the standard weight above to compare');
  };
  const matSelect = (curId) => {
    const s = h('select', { style: 'min-width:230px' }, h('option', { value: '' }, '— material —'),
      materials.filter(m => m.active || m.id === curId).map(m => h('option', { value: m.id }, `${m.name} (${m.unit})`)));
    s.value = curId || ''; return s;
  };
  const draw = () => {
    tbody.replaceChildren(...lines.map((l, i) => {
      const inp = (key, w, ph) => {
        const el = h('input', { type: 'number', step: 'any', min: 0, value: l[key] ?? '', style: `width:${w}px`, placeholder: ph || '' });
        el.addEventListener('input', () => { l[key] = el.value; refresh(); });
        return el;
      };
      const m = matSelect(l.material_id);
      const unit = h('td', { class: 'muted' });
      const gsm = inp('gsm', 64), wid = inp('width_m', 74, 'm'), len = inp('length_m', 74, 'm');
      const pp = inp('per_pc', 90), was = inp('wastage_pct', 64);
      const per1000 = h('td', { class: 'muted num' });
      const refresh = () => {
        const u = unitOf(l.material_id); unit.textContent = u;
        const c = calcOf(l);
        pp.disabled = c !== null;
        if (c !== null) pp.value = +c.toFixed(6);
        pp.title = c !== null ? 'GSM × Width × Length' : '';
        const v = perPc(l);
        per1000.textContent = v === null ? '' : u === 'kg' ? fmt(v) + ' kg' : fmt(v * 1000, 0) + ' ' + u;
        drawCheck();
      };
      m.addEventListener('change', () => { l.material_id = Number(m.value) || null; refresh(); });
      refresh();
      const mv = (d) => { const j = i + d; if (j < 0 || j >= lines.length) return; [lines[i], lines[j]] = [lines[j], lines[i]]; draw(); };
      return h('tr', {}, h('td', { class: 'muted' }, i + 1), h('td', {}, m), unit, h('td', {}, gsm), h('td', {}, wid), h('td', {}, len),
        h('td', {}, pp), h('td', {}, was), per1000,
        h('td', { style: 'white-space:nowrap' }, h('button', { class: 'icon', title: 'Move up', onclick: () => mv(-1) }, '↑'), ' ',
          h('button', { class: 'icon', title: 'Move down', onclick: () => mv(1) }, '↓'), ' ',
          h('button', { class: 'icon', title: 'Remove', onclick: () => { lines.splice(i, 1); draw(); } }, '✕')));
    }));
    drawCheck();
  };
  std.addEventListener('input', drawCheck);

  // ----- paste from Excel -----
  const pasteBox = h('textarea', { placeholder: 'Copy the BOM rows in Excel (Sr, Material, GSM, Width, Length, Weight) and paste here — Ctrl+V / Cmd+V', style: 'min-height:110px;font-family:monospace;font-size:12px' });
  const pvBody = h('tbody');
  const pvNote = h('div', { class: 'muted', style: 'font-size:12px;margin:8px 0' });
  let parsed = [];
  const NEW = '__new__';
  const renderPreview = () => {
    parsed = parseBomPaste(pasteBox.value);
    pvNote.textContent = parsed.length ? `${parsed.length} material rows found. Check the “Use as” column, then add them.` :
      (pasteBox.value.trim() ? 'No material rows found. Copy whole rows from Excel, including the material name column.' : '');
    pvBody.replaceChildren(...parsed.map(r => {
      const hit = matchMaterial(r.name, materials);
      const sel = h('select', {},
        h('option', { value: NEW }, `+ New material: ${r.name}`),
        materials.filter(m => m.active).map(m => h('option', { value: m.id }, m.name)));
      sel.value = hit ? String(hit.id) : NEW;
      r.sel = sel;
      return h('tr', {}, h('td', {}, r.name), h('td', { class: 'num' }, g4(r.gsm)), h('td', { class: 'num' }, g4(r.width_m)),
        h('td', { class: 'num' }, g4(r.length_m)),
        h('td', { class: 'calc' }, g4(r.per_pc), r.mismatch !== null ? h('div', { style: 'font-weight:400;font-size:11px;color:#8a4b00' }, `sheet says ${g4(r.mismatch)}`) : null),
        h('td', {}, sel));
    }));
    pvWrap.hidden = !parsed.length;
  };
  pasteBox.addEventListener('input', renderPreview);
  const pvWrap = h('div', { hidden: true },
    h('div', { class: 'tablewrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Pasted name', 'GSM', 'Width (m)', 'Length (m)', 'g per pc', 'Use as'].map(x => h('th', {}, x)))), pvBody)));
  const applyPaste = async (replace) => {
    if (!parsed.length) return;
    if (replace && lines.length && !confirm('Replace all BOM lines below with the pasted rows?')) return;
    const newNames = parsed.filter(r => r.sel.value === NEW).map(r => ({ name: r.name, unit: 'kg' }));
    let ids = {};
    if (newNames.length) {
      ids = (await api('POST', '/api/admin/materials/bulk', { items: newNames })).ids;
      for (const [nm, id] of Object.entries(ids)) if (!materials.find(m => m.id === id)) materials.push({ id, name: nm, unit: 'kg', active: 1 });
    }
    const rows = parsed.map(r => ({
      material_id: r.sel.value === NEW ? ids[r.name] : Number(r.sel.value),
      gsm: r.gsm ?? '', width_m: r.width_m ?? '', length_m: r.length_m ?? '', per_pc: r.per_pc ?? '', wastage_pct: 0,
    }));
    if (replace) lines.splice(0, lines.length, ...rows); else lines.push(...rows);
    pasteBox.value = ''; renderPreview(); pasteCard.hidden = true; draw();
    toast(`${rows.length} lines added — check them and click Save BOM`);
  };
  const pasteCard = h('div', { class: 'card', hidden: true, style: 'border:2px dashed #9db3d9' },
    h('h2', {}, 'Paste from Excel'),
    h('p', { class: 'muted', style: 'margin-top:-6px;font-size:13px' },
      'Sheets and film: GSM, Width (m) and Length (m) — weight per pc is worked out as GSM × Width × Length. SAP, pulp, glue, elastic: just the grams per pc. Width/length in mm also work. Blank rows and the total row are skipped.'),
    pasteBox, pvNote, pvWrap,
    h('div', { class: 'row', style: 'margin-top:12px' },
      h('button', { class: 'btn', onclick: () => applyPaste(true) }, 'Replace BOM with these'),
      h('button', { class: 'btn ghost', onclick: () => applyPaste(false) }, 'Add below existing lines'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn ghost', onclick: () => { pasteCard.hidden = true; } }, 'Close')));

  const copyFrom = h('select', {}, h('option', { value: '' }, 'Copy BOM from…'),
    products.filter(x => x.id !== selId && x.bom.length).map(x => h('option', { value: x.id }, `${x.category} — ${x.name}${x.size ? ' · ' + x.size : ''}`)));
  copyFrom.addEventListener('change', () => {
    const src = products.find(x => x.id === Number(copyFrom.value));
    if (src && (!lines.length || confirm('Replace the lines below with a copy?'))) { lines.splice(0, lines.length, ...src.bom.map(toLine)); draw(); }
    copyFrom.value = '';
  });

  // Brand / SKU names sold from this BOM. Picking one on a production order chooses this product.
  const skus = (p.skus || []).map(k => ({ ...k }));
  const skuBody = h('tbody');
  const drawSkus = () => {
    skuBody.replaceChildren(...skus.map((k, i) => {
      const b = h('input', { value: k.brand || '', placeholder: 'Brand name' }); b.addEventListener('input', () => { k.brand = b.value; });
      const c = h('input', { value: k.code || '', placeholder: 'SKU code' }); c.addEventListener('input', () => { k.code = c.value; });
      // Pack size: pcs in one packet × packets in one carton = pcs in one carton.
      const tot = h('td', { class: 'num' });
      const showTot = () => { tot.textContent = k.pcs_per_pkt && k.pkt_per_ctn ? String(Number(k.pcs_per_pkt) * Number(k.pkt_per_ctn)) : ''; };
      const pp = h('input', { type: 'number', min: 1, step: 1, value: k.pcs_per_pkt ?? '', placeholder: 'pcs', style: 'width:80px' }); pp.addEventListener('input', () => { k.pcs_per_pkt = pp.value; showTot(); });
      const pc = h('input', { type: 'number', min: 1, step: 1, value: k.pkt_per_ctn ?? '', placeholder: 'packets', style: 'width:80px' }); pc.addEventListener('input', () => { k.pkt_per_ctn = pc.value; showTot(); });
      showTot();
      return h('tr', {}, h('td', { class: 'muted' }, i + 1), h('td', {}, b), h('td', {}, c), h('td', {}, pp), h('td', {}, pc), tot,
        h('td', { class: 'muted' }, k.used ? `${k.used} orders` : ''),
        h('td', { class: 'num' }, h('button', { class: 'icon', title: 'Remove', onclick: () => { skus.splice(i, 1); drawSkus(); } }, '✕')));
    }));
    if (!skus.length) skuBody.append(h('tr', {}, h('td', { colspan: 8, class: 'muted' }, 'No Brand / SKU yet. Add every brand and SKU code made with this BOM.')));
  };
  drawSkus();
  const skuCard = h('div', { class: 'card' },
    h('div', { class: 'row', style: 'margin-bottom:12px' }, h('h2', { style: 'margin:0' }, 'Brand / SKU made with this BOM'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn small ghost', onclick: () => { skus.push({ brand: '', code: '' }); drawSkus(); skuBody.querySelector('tr:last-child input').focus(); } }, '+ Add SKU')),
    h('p', { class: 'muted', style: 'margin-top:-4px;font-size:13px' }, 'On a production order, typing the SKU chooses this product and its BOM. The pack size turns a plan in cartons into pcs, and the pcs into raw material with this BOM. Removing an SKU used by old orders only hides it. Click Save BOM to keep changes.'),
    h('div', { class: 'tablewrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Sr', 'Brand name', 'SKU code', 'Pcs in 1 packet', 'Packets in 1 carton', 'Pcs in 1 carton', 'Used in', ''].map(x => h('th', {}, x)))), skuBody)));

  const err = h('div', { class: 'err' });
  const save = async () => {
    err.textContent = '';
    if (lines.some(l => !l.material_id)) { err.textContent = 'Choose a material on every BOM line (or remove empty lines).'; return; }
    const bom = lines.map(l => {
      const v = perPc(l) || 0;
      return { material_id: l.material_id, gsm: l.gsm === '' || l.gsm === null ? '' : String(l.gsm), width_m: n(l.width_m), length_m: n(l.length_m),
        wastage_pct: n(l.wastage_pct) || 0, qty_per_1000: unitOf(l.material_id) === 'kg' ? v : v * 1000 };
    });
    const body = { category: cat.value, name: name.value, size: size.value, format_no: formatNo.value, std_weight_g: std.value,
      active: active.value === '1', bom, skus: skus.map(k => ({ id: k.id, code: k.code, brand: k.brand, pcs_per_pkt: k.pcs_per_pkt, pkt_per_ctn: k.pkt_per_ctn })) };
    try {
      const r = selId === 'new' ? await api('POST', '/api/admin/products', body) : await api('PUT', '/api/admin/products/' + selId, body);
      toast('BOM saved');
      if (selId === 'new') location.hash = '#/bom/' + r.id; else route();
    } catch (e) { err.textContent = e.message; }
  };
  const del = selId === 'new' ? null : h('button', { class: 'btn danger', onclick: async () => {
    if (!confirm(`Delete ${p.name} ${p.size}? Old slips stay as they are.`)) return;
    await api('DELETE', '/api/admin/products/' + selId); toast('Product deleted'); location.hash = '#/bom';
  } }, 'Delete product');

  render(
    h('h1', {}, 'BOM master'), h('p', { class: 'sub' }, 'Material needed per piece for each product and size.'),
    lockNote(),
    h('div', { class: 'split' }, list,
      h('div', {},
        h('div', { class: 'card' }, h('h2', {}, selId === 'new' ? 'New product' : 'Product'),
          h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Category', cat, cats), h('label', { class: 'f' }, 'Product name', name),
            h('label', { class: 'f' }, 'Size', size), h('label', { class: 'f' }, 'Format No. (on slip)', formatNo),
            h('label', { class: 'f' }, 'Standard weight per pc (g)', std), h('label', { class: 'f' }, 'Status', active))),
        skuCard,
        pasteCard,
        h('div', { class: 'card' },
          h('div', { class: 'row', style: 'margin-bottom:12px' }, h('h2', { style: 'margin:0' }, 'Bill of materials (per pc)'), h('span', { class: 'spacer' }),
            h('button', { class: 'btn small', onclick: () => { pasteCard.hidden = false; pasteBox.focus(); } }, '📋 Paste from Excel'),
            copyFrom.options.length > 1 ? h('div', { style: 'width:230px' }, copyFrom) : null),
          h('div', { class: 'tablewrap' }, h('table', { class: 't' },
            h('thead', {}, h('tr', {}, ['Sr', 'Material', 'Unit', 'GSM', 'Width (m)', 'Length (m)', 'Weight per pc (g)', 'Wastage %', 'Per 1,000 pcs', '']
              .map(x => h('th', {}, x)))), tbody,
            h('tfoot', {}, h('tr', {}, h('td', { colspan: 6, style: 'text-align:right' }, 'Total weight per pc'), totalCell, h('td', { colspan: 3 }))))),
          h('div', { class: 'row', style: 'margin-top:12px' },
            h('button', { class: 'btn ghost small', onclick: () => { lines.push({ material_id: null, gsm: '', width_m: '', length_m: '', per_pc: '', wastage_pct: 0 }); draw(); } }, '+ Add material line'),
            h('span', { class: 'muted', style: 'font-size:12px' }, 'Fill GSM, Width and Length for sheets and film — weight is worked out. For SAP, pulp, glue and elastic type the grams. For pcs items (poly bags) type pieces per pc, e.g. 1 ÷ 42 = 0.0238.')),
          h('br'), check),
        err, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: save }, 'Save BOM'), h('span', { class: 'spacer' }), del))));
  draw();
}


async function viewMaterials() {
  const mats = await api('GET', '/api/admin/materials');
  const nm = h('input', { placeholder: 'New material name' });
  const un = h('select', {}, ['kg', 'pcs', 'mtr', 'roll'].map(u => h('option', { value: u }, u)));
  const err = h('div', { class: 'err' });
  const rows = mats.map(m => {
    const n = h('input', { value: m.name }); const u = h('select', {}, ['kg', 'pcs', 'mtr', 'roll'].map(x => h('option', { value: x }, x))); u.value = m.unit;
    return h('tr', {}, h('td', {}, n), h('td', { style: 'width:100px' }, u),
      h('td', {}, m.used ? `${m.used} BOM${m.used > 1 ? 's' : ''}` : h('span', { class: 'muted' }, 'not used')),
      h('td', {}, m.active ? h('span', { class: 'pill' }, 'Active') : h('span', { class: 'pill off' }, 'Hidden')),
      h('td', { class: 'num', style: 'white-space:nowrap' },
        h('button', { class: 'btn small ghost', onclick: async () => { try { await api('PUT', '/api/admin/materials/' + m.id, { name: n.value, unit: u.value }); toast('Saved'); } catch (e) { toast(e.message, true); } } }, 'Save'), ' ',
        h('button', { class: 'btn small ghost', onclick: async () => { await api('PUT', '/api/admin/materials/' + m.id, { active: !m.active }); route(); } }, m.active ? 'Hide' : 'Show')));
  });
  render(h('h1', {}, 'Materials'), h('p', { class: 'sub' }, 'The list of raw materials you can use in a BOM. Renaming here updates every BOM; old slips keep the name they were printed with.'),
    lockNote(),
    h('div', { class: 'card' }, h('h2', {}, 'Add material'),
      h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:220px' }, nm), h('div', { style: 'width:100px' }, un),
        h('button', { class: 'btn', onclick: async () => { err.textContent = ''; try { await api('POST', '/api/admin/materials', { name: nm.value, unit: un.value }); toast('Material added'); route(); } catch (e) { err.textContent = e.message; } } }, 'Add')), err),
    h('div', { class: 'card' }, h('div', { class: 'tablewrap' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['Material', 'Unit', 'Used in', 'Status', ''].map(x => h('th', {}, x)))), h('tbody', {}, rows)))));
}

// ---------- Users & access: one person at a time, a grid of ticks per module ----------
const UA = { sel: null, draft: null, q: '', fStatus: '', fTpl: '', collapsed: new Set(), effective: false, meta: null, users: [] };
const uaStatus = (u) => !u.active ? 'disabled' : (u.is_super || u.perms.length) ? 'access' : 'none';
const uaInitials = (u) => (u.name || u.username).split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
const uaSame = (a, b) => a.is_super === b.is_super && [...a.perms].sort().join() === [...b.perms].sort().join();
const uaDirty = () => !!(UA.draft && UA.sel && !uaSame(UA.draft, UA.sel));
const ACTS = ['view', 'add', 'edit', 'delete'];

async function viewUsers(arg) {
  let keep = null;
  if (uaDirty() && Number(arg) !== UA.sel.id) {
    if (confirm(`You have unsaved access changes for ${UA.sel.name || UA.sel.username}. Leave without saving?`)) UA.draft = null;
    else { keep = UA.draft; arg = String(UA.sel.id); history.replaceState(null, '', '#/users/' + arg); }
  }
  const [users, meta] = await Promise.all([api('GET', '/api/admin/users'), UA.meta ? UA.meta : api('GET', '/api/admin/permissions')]);
  UA.meta = meta; UA.users = users;
  const pick = users.find(u => u.id === Number(arg)) || (UA.sel && users.find(u => u.id === UA.sel.id)) || users.find(u => u.id === state.me.id) || users[0];
  UA.sel = pick; UA.draft = keep || { is_super: pick.is_super, perms: [...pick.perms] };

  const q = h('input', { type: 'search', placeholder: 'Search name or username', value: UA.q, oninput: () => { UA.q = q.value; drawList(); } });
  const fs = h('select', { onchange: () => { UA.fStatus = fs.value; drawList(); } },
    [['', 'All status'], ['access', 'Has access'], ['none', 'No access'], ['disabled', 'Disabled']].map(([v, l]) => h('option', { value: v }, l)));
  fs.value = UA.fStatus;
  const ft = h('select', { onchange: () => { UA.fTpl = ft.value; drawList(); } }, h('option', { value: '' }, 'All templates'),
    meta.templates.map(t => h('option', { value: t.key }, t.label)), h('option', { value: 'custom' }, 'Custom access'));
  ft.value = UA.fTpl;
  const listBox = h('div', { class: 'ualist' });
  const count = h('div', { class: 'uacount muted' });
  const panel = h('div', { class: 'uapanel card' });

  function drawList() {
    const term = UA.q.trim().toLowerCase();
    const shown = users.filter(u => (!term || `${u.name} ${u.username}`.toLowerCase().includes(term))
      && (!UA.fStatus || uaStatus(u) === UA.fStatus) && (!UA.fTpl || u.template === UA.fTpl));
    count.textContent = `${shown.length} of ${users.length} users`;
    listBox.replaceChildren(...(shown.length ? shown.map(u => {
      const st = uaStatus(u);
      return h('a', { href: '#/users/' + u.id, class: 'uaitem' + (u.id === UA.sel.id ? ' on' : '') },
        h('span', { class: 'uaav' + (u.is_super ? ' sup' : '') }, uaInitials(u)),
        h('span', { class: 'uawho' }, h('b', {}, u.name || u.username, u.id === state.me.id ? h('span', { class: 'muted' }, ' (you)') : null),
          h('small', {}, `@${u.username} · ${u.template_label}`)),
        h('span', { class: 'uabadge ' + (u.is_super ? 'sup' : st) }, u.is_super && u.active ? 'Super Admin' : st === 'access' ? 'Has access' : st === 'none' ? 'No access' : 'Disabled'));
    }) : [h('p', { class: 'muted', style: 'padding:12px' }, 'No one matches.')]));
  }

  function drawPanel() {
    const u = UA.sel, d = UA.draft, self = u.id === state.me.id, superMe = isAdmin();
    const has = (p) => d.is_super || d.perms.includes(p);
    const set = (p, on) => { const s = new Set(d.perms); on ? s.add(p) : s.delete(p); d.perms = [...s]; };
    const setRow = (r, a, on) => {
      set(r[a], on);
      // Add / edit / delete need the screen to be visible; taking View away takes the rest of that row with it.
      if (on && a !== 'view' && r.view) set(r.view, true);
      if (!on && a === 'view') ACTS.slice(1).forEach(x => r[x] && set(r[x], false));
    };
    const locked = d.is_super;
    const lockedReason = !superMe && u.is_super ? 'Only a Super Admin can change another Super Admin.' : null;
    const redraw = () => drawPanel();

    const sw = h('input', { type: 'checkbox', checked: d.is_super, disabled: !superMe || self, onchange: () => { d.is_super = sw.checked; if (!sw.checked && !d.perms.length) d.perms = []; redraw(); } });
    const tplSel = h('select', { disabled: locked || !!lockedReason, onchange: () => {
      const t = meta.templates.find(x => x.key === tplSel.value); if (!t) return;
      if (t.key === 'admin') { if (superMe && !self) { d.is_super = true; } else { toast('Only a Super Admin can give Super Admin', true); } }
      else d.perms = [...t.perms];
      redraw(); } }, h('option', { value: '' }, 'Apply template…'), meta.templates.filter(t => t.key !== 'admin' || superMe).map(t => h('option', { value: t.key }, t.label)));
    const allPerms = meta.modules.flatMap(m => m.rows.flatMap(r => ACTS.map(a => r[a]).filter(Boolean)));
    const dirty = uaDirty();
    const err = h('div', { class: 'err' });

    const colAll = (rows, a) => {
      const ps = rows.map(r => r[a]).filter(Boolean);
      if (!ps.length) return h('span', { class: 'muted' }, '');
      const box = h('input', { type: 'checkbox', title: 'Tick / untick the whole column', disabled: locked || !!lockedReason,
        checked: ps.every(has), onchange: () => { rows.forEach(r => r[a] && setRow(r, a, box.checked)); redraw(); } });
      box.indeterminate = !locked && ps.some(has) && !ps.every(has);
      return h('label', { class: 'uaall' }, box, 'all');
    };
    const body = [];
    for (const m of meta.modules) {
      const rows = UA.effective ? m.rows.filter(r => ACTS.some(a => r[a] && has(r[a]))) : m.rows;
      if (!rows.length) continue;
      const closed = UA.collapsed.has(m.module);
      const n = m.rows.flatMap(r => ACTS.map(a => r[a]).filter(Boolean)), on = n.filter(has).length;
      body.push(h('tr', { class: 'uamod' },
        h('td', {}, h('button', { class: 'uachev', type: 'button', onclick: () => { closed ? UA.collapsed.delete(m.module) : UA.collapsed.add(m.module); redraw(); } }, closed ? '▸' : '▾'),
          h('b', {}, m.module), h('span', { class: 'uacnt' + (on ? ' on' : '') }, `${on}/${n.length}`)),
        ...ACTS.map(a => h('td', { class: 'c' }, colAll(m.rows, a)))));
      if (closed) continue;
      for (const r of rows) body.push(h('tr', {}, h('td', { class: 'uasub' }, r.label),
        ...ACTS.map(a => h('td', { class: 'c' }, r[a] ? (() => {
          const b = h('input', { type: 'checkbox', checked: has(r[a]), disabled: locked || !!lockedReason, title: `${m.module} › ${r.label} › ${a}`,
            onchange: () => { setRow(r, a, b.checked); redraw(); } });
          return b; })() : h('span', { class: 'uana' }, '—')))));
    }

    // Account details (name, status, password) save on their own button.
    const nm = h('input', { value: u.name });
    const pw = h('input', { type: 'password', placeholder: 'New password (6+), blank = keep', autocomplete: 'new-password' });
    const act = h('input', { type: 'checkbox', checked: u.active, disabled: self });
    const aerr = h('div', { class: 'err' });

    panel.replaceChildren(...[
      h('div', { class: 'uahead' },
        h('span', { class: 'uaav big' + (u.is_super ? ' sup' : '') }, uaInitials(u)),
        h('div', { style: 'flex:1;min-width:0' }, h('h2', { style: 'margin:0' }, u.name || u.username),
          h('div', { class: 'muted' }, `@${u.username} · ${d.is_super ? 'Super Admin' : u.template_label}${u.active ? '' : ' · Disabled'}`)),
        dirty ? h('span', { class: 'uadirty' }, '● Unsaved') : null,
        h('button', { class: 'btn', type: 'button', disabled: !dirty, onclick: async () => {
          err.textContent = '';
          try {
            await api('PUT', '/api/admin/users/' + u.id, d.is_super ? { is_super: true } : { is_super: false, perms: d.perms });
            toast('Access saved'); UA.draft = null;
            if (self) state.me = null; route();
          } catch (e) { err.textContent = e.message; }
        } }, 'Save')),
      lockedReason ? h('div', { class: 'lock' }, lockedReason) : null,
      h('div', { class: 'uatools' },
        h('label', { class: 'dtswitch' + (!superMe || self ? ' dis' : ''), title: self ? 'You can’t remove your own Super Admin' : !superMe ? 'Only a Super Admin can change this' : '' },
          sw, h('span', {}, h('b', {}, 'Super Admin'), ' – everything, in every module')),
        tplSel,
        h('button', { class: 'btn small ghost', type: 'button', disabled: locked || !!lockedReason, onclick: () => { d.perms = [...allPerms]; redraw(); } }, 'Grant all'),
        h('button', { class: 'btn small ghost', type: 'button', disabled: locked || !!lockedReason, onclick: () => { d.perms = []; redraw(); } }, 'Revoke all'),
        h('button', { class: 'btn small ghost' + (UA.effective ? ' on' : ''), type: 'button', title: 'Show only what this person can do', onclick: () => { UA.effective = !UA.effective; redraw(); } },
          UA.effective ? 'Show all rows' : 'Effective view'),
        dirty ? h('button', { class: 'link', type: 'button', onclick: () => { UA.draft = { is_super: u.is_super, perms: [...u.perms] }; redraw(); } }, 'Undo changes') : null),
      d.is_super ? h('div', { class: 'infobox' }, 'Super Admin can do everything below, in every module, including anything added later. Turn the switch off to choose ticks one by one.') : null,
      err,
      h('div', { class: 'tablewrap' }, h('table', { class: 't uagrid' + (locked ? ' locked' : '') },
        h('thead', {}, h('tr', {}, h('th', {}, 'Module / screen'), ...ACTS.map(a => h('th', { class: 'c', 'data-s': a[0].toUpperCase() }, a.toUpperCase())))),
        h('tbody', {}, body.length ? body : [h('tr', {}, h('td', { colspan: 5, class: 'muted' }, 'No access ticked yet.'))]))),
      h('p', { class: 'muted', style: 'font-size:12px;margin:8px 0 0' }, 'Ticking Add, Edit or Delete also ticks View. Changes apply on the person’s next click – no need to log them out.'),
      h('details', { class: 'uaacct' }, h('summary', {}, 'Account – name, password, enable / disable'),
        h('div', { class: 'grid', style: 'margin-top:10px' }, h('label', { class: 'f' }, 'Name', nm), h('label', { class: 'f' }, 'Reset password', pw)),
        h('label', { class: 'dtswitch' + (self ? ' dis' : ''), style: 'margin-top:10px' }, act, h('span', {}, h('b', {}, 'Can log in'), self ? ' – you can’t disable yourself' : ' – untick to disable (logs them out)')),
        aerr,
        h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
          aerr.textContent = '';
          const b = { name: nm.value }; if (!self) b.active = act.checked;
          if (pw.value) { if (self) { aerr.textContent = 'Use “Password” in the sidebar for your own password.'; return; } b.password = pw.value; }
          try { await api('PUT', '/api/admin/users/' + u.id, b); toast('Account saved'); UA.draft = null; route(); } catch (e) { aerr.textContent = e.message; }
        } }, 'Save account')))].filter(Boolean));
    drawList();
  }

  const top = h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
    h('button', { class: 'btn', type: 'button', onclick: () => uaAddUser(meta) }, '+ Add user'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => uaTemplates(meta) }, 'Role templates'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => uaBulk(meta, users) }, 'Bulk apply'),
    canDo('activity') ? h('a', { class: 'btn ghost', href: '#/activity' }, 'Audit log') : null);
  render(h('div', { class: 'uatop' }, h('div', {}, h('h1', {}, 'Users & access'),
    h('p', { class: 'sub' }, 'Choose a person, tick what they can view, add, edit and delete in each module, then Save.')), top),
    h('div', { class: 'uam' }, h('div', { class: 'uaside card' }, q, h('div', { class: 'row', style: 'gap:6px;margin-top:8px' }, fs, ft), count, listBox), panel));
  drawPanel();
  if (arg && window.innerWidth < 900) panel.scrollIntoView({ block: 'start' });
}
window.addEventListener('beforeunload', (e) => { if (location.hash.startsWith('#/users') && uaDirty()) { e.preventDefault(); e.returnValue = ''; } });

function uaAddUser(meta) {
  const un = h('input', { placeholder: 'e.g. ramesh', autocomplete: 'off' });
  const nm = h('input', { placeholder: 'Full name' });
  const pw = h('input', { type: 'password', placeholder: '6+ characters', autocomplete: 'new-password' });
  const tpl = h('select', {}, meta.templates.filter(t => t.key !== 'admin' || isAdmin()).map(t => h('option', { value: t.key }, t.label)), h('option', { value: 'custom' }, 'No access yet (tick later)'));
  tpl.value = 'operator';
  const err = h('div', { class: 'err' });
  const dlg = dtModal(h('h2', {}, 'Add user'),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Username', un), h('label', { class: 'f' }, 'Name', nm),
      h('label', { class: 'f' }, 'Password', pw), h('label', { class: 'f' }, 'Start from template', tpl)),
    h('p', { class: 'muted', style: 'font-size:12px' }, 'You can adjust the ticks right after adding.'), err,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:10px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        err.textContent = '';
        try { const r = await api('POST', '/api/admin/users', { username: un.value, name: nm.value, password: pw.value, template: tpl.value });
          toast('User added'); dlg.close(); UA.draft = null; location.hash = '#/users/' + r.id; } catch (e) { err.textContent = e.message; }
      } }, 'Add user')));
  un.focus();
}

function uaTemplates(meta) {
  const label = (p) => { for (const m of meta.modules) for (const r of m.rows) for (const a of ACTS) if (r[a] === p) return `${r.label} (${a})`; return p; };
  const dlg = dtModal(h('h2', {}, 'Role templates'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, 'A template is a starting set of ticks. Apply it to a person, then add or remove ticks for that person only.'),
    h('div', { style: 'max-height:60vh;overflow:auto' }, meta.templates.map(t => h('div', { class: 'uatpl' }, h('b', {}, t.label),
      h('div', { class: 'muted' }, t.key === 'admin' ? 'Everything, in every module.' : meta.modules.map(m => {
        const ps = t.perms.filter(p => m.rows.some(r => ACTS.some(a => r[a] === p)));
        return ps.length ? `${m.module}: ${ps.map(label).join(', ')}` : null; }).filter(Boolean).join(' · ') || 'Nothing')))),
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Close')));
}

function uaBulk(meta, users) {
  const tpl = h('select', {}, meta.templates.filter(t => t.key !== 'admin').map(t => h('option', { value: t.key }, t.label)));
  const pickable = users.filter(u => !u.is_super && u.id !== state.me.id);
  const boxes = pickable.map(u => ({ u, b: h('input', { type: 'checkbox' }) }));
  const err = h('div', { class: 'err' });
  const dlg = dtModal(h('h2', {}, 'Bulk apply a template'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, 'Replaces the ticks of every chosen person with the template. Super Admins are not listed.'),
    h('label', { class: 'f' }, 'Template', tpl),
    h('div', { class: 'uabulk' }, pickable.length ? boxes.map(({ u, b }) => h('label', {}, b, ` ${u.name || u.username} `, h('span', { class: 'muted' }, `@${u.username} · ${u.template_label}`)))
      : h('p', { class: 'muted' }, 'No one to change.')), err,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn', type: 'button', onclick: async (e) => {
        const chosen = boxes.filter(x => x.b.checked).map(x => x.u);
        if (!chosen.length) { err.textContent = 'Tick at least one person.'; return; }
        const t = meta.templates.find(x => x.key === tpl.value);
        if (!confirm(`Give ${chosen.length} ${chosen.length > 1 ? 'people' : 'person'} exactly the ${t.label} ticks?`)) return;
        e.target.disabled = true;
        try { for (const u of chosen) await api('PUT', '/api/admin/users/' + u.id, { perms: t.perms });
          toast(`${t.label} applied to ${chosen.length}`); dlg.close(); UA.draft = null; route(); }
        catch (x) { err.textContent = x.message; e.target.disabled = false; }
      } }, 'Apply')));
}

// ---------- Employees: helpers shared by the master screen and the operator dropdowns ----------
const DESIGNATIONS = ['Operator', 'Asst. Operator', 'RM Operator', 'Shift In-charge', 'Supervisor', 'Helper', 'Line Checker', 'Lab Asst.', 'QC Manager', 'Maintenance', 'Store In-charge'];
const empLineIds = (e) => { try { return JSON.parse(e.line_ids || '[]').map(Number); } catch { return []; } };
const empLinesText = (e, machines) => [Number(e.all_lines) ? 'All lines' : empLineIds(e).map(id => (machines.find(m => m.id === id) || {}).name).filter(Boolean).join(', '), e.work_area].filter(Boolean).join(' · ');
const empOnLine = (e, machineId) => !!machineId && (Number(e.all_lines) === 1 || empLineIds(e).includes(Number(machineId)));
// Operator dropdown: people usual on the chosen line first, then other production people, then everyone else.
// roster: [{employee_id, machine_id}] of people rostered on this date and shift (optional).
function operatorOptions(emps, machineId, lineName, roster) {
  const label = (e) => `${e.name}${e.plant_role && e.plant_role !== 'Operator' ? ' · ' + e.plant_role : ''}`;
  const prod = (e) => e.department ? /production/i.test(e.department) : /operator|in-?charge|supervisor/i.test(e.plant_role || '');
  const sorted = emps.slice().sort((a, b) => a.name.localeCompare(b.name));
  const R = new Map((roster || []).map(r => [r.employee_id, r.machine_id]));
  const rosHere = sorted.filter(e => R.has(e.id) && (!machineId || R.get(e.id) === Number(machineId) || R.get(e.id) == null));
  const rosElse = sorted.filter(e => R.has(e.id) && !rosHere.includes(e));
  const others = sorted.filter(e => !R.has(e.id));
  const onLine = others.filter(e => empOnLine(e, machineId)), rest = others.filter(e => !empOnLine(e, machineId));
  const groups = [[`On roster${lineName ? ' · ' + lineName : ''}`, rosHere], ['On roster · other lines', rosElse],
    [machineId ? `Usually on ${lineName || 'this line'}` : '', onLine], [onLine.length || R.size ? 'Other production' : 'Production', rest.filter(prod)], ['Everyone else', rest.filter(e => !prod(e))]];
  const used = groups.filter(g => g[1].length);
  if (used.length < 2) return sorted.map(e => h('option', { value: e.id }, label(e)));
  return used.map(([t, list]) => h('optgroup', { label: t }, list.map(e => h('option', { value: e.id }, label(e)))));
}
function empEdit(e, { machines, deptSel, route }) {
  e = e || { name: '', code: '', plant_role: 'Operator', department_id: null, line_ids: '[]', all_lines: 0, work_area: '', mobile: '' };
  const nm = h('input', { value: e.name, placeholder: 'Full name' });
  const ds = h('input', { value: e.plant_role || '', list: 'desigList', placeholder: 'e.g. Operator' }), dp = deptSel(e.department_id);
  // A new person's code is made by the server: the next number of the department's prefix. Shown here as a preview.
  const cd = h('input', { value: e.code || '', placeholder: 'e.g. PR-022', disabled: !e.id, title: e.id ? 'Change only to correct a mistake' : 'Made automatically' });
  const showNext = async () => { if (e.id) return; try { const r = await api('GET', '/api/admin/employees/next-code?department_id=' + (dp.value || '')); cd.value = r.code + '  (auto)'; } catch { cd.value = 'auto'; } };
  dp.addEventListener('change', showNext); showNext();
  const all = h('input', { type: 'checkbox', checked: Number(e.all_lines) === 1 });
  const ids = new Set(empLineIds(e));
  const boxes = machines.map(m => { const b = h('input', { type: 'checkbox', checked: ids.has(m.id) }); return { m, b }; });
  const lineBox = h('div', { class: 'emplines' }, h('label', { class: 'chk' }, all, ' All lines'), boxes.map(({ m, b }) => h('label', { class: 'chk' }, b, ' ' + m.name)));
  const syncAll = () => boxes.forEach(({ b }) => { b.disabled = all.checked; }); all.addEventListener('change', syncAll); syncAll();
  const wa = h('input', { value: e.work_area || '', placeholder: 'optional, e.g. Packaging, Lab' }), mb = h('input', { value: e.mobile || '', placeholder: 'optional' });
  const err = h('div', { class: 'err' });
  const dlg = dtModal(h('h2', {}, e.id ? `Edit ${e.name}` : 'Add employee'),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Code', cd), h('label', { class: 'f' }, 'Name', nm), h('label', { class: 'f' }, 'Designation', ds),
      h('label', { class: 'f' }, 'Department', dp), h('label', { class: 'f' }, 'Work area (not a machine)', wa), h('label', { class: 'f' }, 'Mobile', mb)),
    h('div', { class: 'f', style: 'margin-top:10px' }, h('span', { style: 'font-weight:600;font-size:13px' }, 'Usual line(s)'), lineBox), err,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn', type: 'button', onclick: async () => {
        err.textContent = '';
        const body = { ...(e.id ? { code: cd.value } : {}), name: nm.value, plant_role: ds.value, department_id: dp.value, all_lines: all.checked,
          line_ids: boxes.filter(x => x.b.checked).map(x => x.m.id), work_area: wa.value, mobile: mb.value };
        try { const r = await api(e.id ? 'PUT' : 'POST', '/api/admin/employees' + (e.id ? '/' + e.id : ''), body); toast(e.id ? 'Saved' : `${nm.value.trim()} added as ${r.code}`); dlg.close(); route(); }
        catch (x) { err.textContent = x.message; }
      } }, e.id ? 'Save' : 'Add employee')));
  (e.id ? ds : nm).focus();
}
function empLeft(e) {
  const dt = h('input', { type: 'date', value: today(), max: today() });
  const err = h('div', { class: 'err' });
  const dlg = dtModal(h('h2', {}, `Mark ${e.name} as left`),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, `They disappear from the operator dropdowns. Their old entries stay, and code ${e.code || '—'} is never given to anyone else.`),
    h('label', { class: 'f' }, 'Left on', dt), err,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        try { await api('PUT', '/api/admin/employees/' + e.id, { active: false, left_on: dt.value }); toast(`${e.name} marked as left`); dlg.close(); route(); }
        catch (x) { err.textContent = x.message; }
      } }, 'Mark left')));
}
// Paste the employee table from Excel → preview (who is new, who is updated) → save.
function empPaste(machines) {
  const ta = h('textarea', { placeholder: 'Code\tName\tDesignation\tDepartment\tUsual line(s)\nPR-001\tKamal Mujalde\tOperator\tProduction\tLine 3', style: 'min-height:160px;font-family:monospace;width:100%' });
  const out = h('div', {}), err = h('div', { class: 'err' });
  const go = h('button', { class: 'btn', type: 'button' }, 'Check');
  let P = null;
  const mName = (id) => (machines.find(m => m.id === id) || {}).name || '?';
  const drawPreview = () => {
    const nNew = P.rows.filter(r => !r.match_id).length, nUpd = P.rows.length - nNew;
    const unknown = [...new Set(P.rows.flatMap(r => r.unknown_lines))];
    dtSet(out, h('p', {}, h('b', {}, `${P.rows.length} rows: ${nNew} new, ${nUpd} update someone already in the list.`),
        P.departments_new.length ? ` New departments: ${P.departments_new.join(', ')}.` : ''),
      unknown.length ? h('p', { class: 'infobox' }, `Not in Machines / lines: ${unknown.join(', ')}. Add those lines first, or they are left out.`) : null,
      h('div', { class: 'tablewrap', style: 'max-height:50vh;overflow:auto' }, h('table', { class: 't' },
        h('thead', {}, h('tr', {}, ['Code', 'Name', 'Designation', 'Department', 'Lines / area', 'Saves as'].map(x => h('th', {}, x)))),
        h('tbody', {}, P.rows.map(r => {
          const sel = h('select', { onchange: () => { r.match_id = sel.value ? Number(sel.value) : null; drawPreview(); } }, h('option', { value: '' }, 'New person'),
            P.candidates.map(c => h('option', { value: c.id }, `Update “${c.name}”${c.active ? '' : ' (left)'}`)),
            r.match_id && !P.candidates.some(c => c.id === r.match_id) ? h('option', { value: r.match_id }, `Update ${r.match_name} (${r.match_how})`) : null);
          sel.value = r.match_id ? String(r.match_id) : '';
          return h('tr', {}, h('td', {}, r.code || h('span', { class: 'muted' }, 'auto')), h('td', {}, r.name), h('td', {}, r.designation), h('td', {}, r.department || '—'),
            h('td', {}, [r.all_lines ? 'All lines' : r.line_ids.map(mName).join(', '), r.work_area].filter(Boolean).join(' · ') || '—'),
            h('td', {}, sel, r.match_id && r.match_how.startsWith('short') ? h('div', { class: 'muted', style: 'font-size:11px' }, 'matched by first name – check') : null));
        })))),
      h('p', { class: 'muted', style: 'font-size:12px' }, 'Short names already in the list (from the downtime entries) are completed with the full name, code and details, so their old entries stay linked. Change “Saves as” where a match is wrong.'));
    go.textContent = `Save ${P.rows.length} employees`;
  };
  go.onclick = async () => {
    err.textContent = '';
    try {
      if (!P) { P = await api('POST', '/api/admin/employees/bulk', { text: ta.value, preview: true });
        if (!P.rows.length) { P = null; throw new Error('No rows found. Copy the columns from Excel including the header row.'); }
        ta.style.display = 'none'; drawPreview(); return; }
      const r = await api('POST', '/api/admin/employees/bulk', { text: ta.value, rows: P.rows });
      toast(`${r.added} added, ${r.updated} updated`); dlg.close(); route();
    } catch (x) { err.textContent = x.message; }
  };
  const dlg = dtModal(h('h2', {}, 'Paste employees from Excel'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, 'Copy the table from Excel with its header row: Code, Name, Designation, Department, Usual line(s) (Mobile optional). “Line 1, 2, 3” and “All lines” are understood; anything that isn’t a line, like Packaging or Lab, becomes the work area.'),
    ta, out, err,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'), go));
  dlg.classList.add('wide');
  ta.focus();
}

// ---------- Shared masters (admin): machines / lines, shifts, employees, fault list ----------
// Every ERP module reads these lists. Hide or switch off an entry instead of deleting it — old records keep it.
const MASTER_TABS = [['machines', 'Machines / lines'], ['shifts', 'Shifts'], ['departments', 'Departments'], ['employees', 'Employees'], ['faults', 'Fault list']];
const guard = (fn) => async () => { try { await fn(); } catch (e) { toast(e.message, true); } };
const activePill = (on, off = 'Hidden') => on ? h('span', { class: 'pill' }, 'Active') : h('span', { class: 'pill off' }, off);
const table = (heads, rows) => h('div', { class: 'tablewrap' }, h('table', { class: 't' },
  h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows)));
// Paste-from-Excel box used by Employees and Fault list.
function pasteCard(title, hint, url, what) {
  const ta = h('textarea', { placeholder: hint, style: 'min-height:110px;font-family:monospace' });
  const out = h('div', { class: 'muted', style: 'margin-top:8px' });
  return h('details', { class: 'card' }, h('summary', { style: 'cursor:pointer;font-weight:700;color:var(--navy)' }, title),
    h('p', { class: 'muted', style: 'font-size:12px' }, 'Copy the columns from Excel and paste them here. Rows already in the list are skipped.'),
    ta, h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: guard(async () => {
      const r = await api('POST', url, { text: ta.value });
      toast(`${r.added} ${what} added`);
      out.textContent = r.skipped.length ? `Skipped (already in the list): ${r.skipped.join(', ')}` : '';
      if (r.added) setTimeout(route, 400);
    }) }, 'Add pasted rows')), out);
}

async function viewMasters(tab) {
  tab = MASTER_TABS.some(t => t[0] === tab) ? tab : 'machines';
  const tabs = h('div', { class: 'tabs' }, MASTER_TABS.map(([k, l]) => h('a', { href: '#/masters/' + k, class: tab === k ? 'on' : '' }, l)));
  const head = [h('h1', {}, 'Lines & people'), h('p', { class: 'sub' }, 'Shared lists used by every part of Mumuksh ERP. Enter each once; everyone else picks from dropdowns.'),
    lockNote('Admin only. Hide or switch off an entry instead of deleting it — old records keep the name they were made with.'), tabs];

  if (tab === 'machines') {
    const machines = await api('GET', '/api/admin/machines');
    const mName = h('input', { placeholder: 'e.g. Line 1 / Pant machine 1' });
    const rows = machines.map(m => {
      const n = h('input', { value: m.name }), c = h('input', { value: m.code || '', placeholder: 'L1', style: 'width:80px' });
      const sp = h('input', { type: 'number', min: 0, step: 'any', value: m.rated_ppm ?? '', placeholder: 'pcs/min', style: 'width:100px' });
      return h('tr', {}, h('td', {}, n), h('td', {}, c), h('td', {}, sp), h('td', { class: 'muted' }, m.used ? `${m.used} orders` : 'not used'),
        h('td', {}, activePill(m.active)),
        h('td', { class: 'num', style: 'white-space:nowrap' },
          h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/machines/' + m.id, { name: n.value, code: c.value, rated_ppm: sp.value }); toast('Saved'); }) }, 'Save'), ' ',
          h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/machines/' + m.id, { active: !m.active }); route(); }) }, m.active ? 'Hide' : 'Show')));
    });
    return render(head, h('div', { class: 'card' }, h('h2', {}, 'Machines / production lines'),
      h('p', { class: 'muted', style: 'font-size:12px;margin-top:-6px' }, 'Each machine is one production line. Code is the short name (L1, L2 …); rated speed is used later for efficiency.'),
      h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'flex:1;min-width:220px' }, mName),
        h('button', { class: 'btn', onclick: guard(async () => { await api('POST', '/api/admin/machines', { name: mName.value }); toast('Machine added'); route(); }) }, 'Add machine')),
      machines.length ? table(['Machine / line name', 'Code', 'Rated speed (pcs/min)', 'Used in', 'Status', ''], rows)
        : h('p', { class: 'muted' }, 'No machines yet. Add each machine once.')));
  }

  if (tab === 'shifts') {
    const shifts = await api('GET', '/api/admin/shifts');
    const nm = h('input', { placeholder: 'e.g. General' }), st = h('input', { type: 'time', value: '09:00' }), ln = h('input', { type: 'number', min: 60, max: 1440, value: 480 });
    const rows = shifts.map(x => {
      const t = h('input', { type: 'time', value: x.start_time }), l = h('input', { type: 'number', min: 60, max: 1440, value: x.length_min, style: 'width:100px' });
      return h('tr', {}, h('td', {}, h('b', {}, x.name)), h('td', {}, t), h('td', {}, l), h('td', {}, activePill(x.active)),
        h('td', { class: 'num', style: 'white-space:nowrap' },
          h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/shifts/' + x.id, { start_time: t.value, length_min: l.value }); toast('Saved'); }) }, 'Save'), ' ',
          h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/shifts/' + x.id, { active: !x.active }); route(); }) }, x.active ? 'Hide' : 'Show')));
    });
    return render(head, h('div', { class: 'card' }, h('h2', {}, 'Shifts'),
      h('p', { class: 'muted', style: 'font-size:12px;margin-top:-6px' }, 'Times are 24-hour. A Night shift that runs past midnight stays under the date it started. A shift name can’t be changed because old orders store it — add a new shift and hide the old one.'),
      table(['Shift', 'Starts', 'Length (min)', 'Status', ''], rows),
      h('div', { class: 'grid', style: 'margin-top:16px' }, h('label', { class: 'f' }, 'New shift name', nm), h('label', { class: 'f' }, 'Starts', st), h('label', { class: 'f' }, 'Length (min)', ln)),
      h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: guard(async () => { await api('POST', '/api/admin/shifts', { name: nm.value, start_time: st.value, length_min: ln.value }); toast('Shift added'); route(); }) }, 'Add shift'))));
  }

  if (tab === 'departments') {
    const depts = await api('GET', '/api/admin/departments');
    const nm = h('input', { placeholder: 'e.g. Production' });
    const rows = depts.map(d => { const n = h('input', { value: d.name }), px = h('input', { value: d.prefix, style: 'width:90px;text-transform:uppercase', maxlength: 6 });
      return h('tr', {}, h('td', {}, n), h('td', {}, px), h('td', { class: 'muted' }, d.next_code), h('td', { class: 'num' }, d.people || ''), h('td', {}, activePill(d.active)),
        h('td', { class: 'num', style: 'white-space:nowrap' },
          h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/departments/' + d.id, { name: n.value, code_prefix: px.value }); toast('Saved'); route(); }) }, 'Save'), ' ',
          h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/departments/' + d.id, { active: !d.active }); route(); }) }, d.active ? 'Hide' : 'Show'))); });
    return render(head, h('div', { class: 'card' }, h('h2', {}, 'Add department'),
      h('div', { class: 'row', style: 'gap:8px;align-items:flex-end;flex-wrap:wrap' }, h('label', { class: 'f', style: 'min-width:240px' }, 'Name', nm),
        h('button', { class: 'btn', onclick: guard(async () => { await api('POST', '/api/admin/departments', { name: nm.value }); toast('Department added'); route(); }) }, 'Add department')),
      h('p', { class: 'muted', style: 'font-size:12px' }, 'Departments are also created automatically when you paste employees from Excel.')),
      h('div', { class: 'card' }, h('h2', {}, `Departments (${depts.filter(d => d.active).length})`),
        h('p', { class: 'muted', style: 'font-size:12px;margin-top:-6px' }, 'New employees get the next code of their department’s prefix automatically (PR-022, PR-023 … no upper limit). Codes of people who left are never given again.'),
        depts.length ? table(['Department', 'Code prefix', 'Next code', 'People', 'Status', ''], rows) : h('p', { class: 'muted' }, 'No departments yet.')));
  }

  if (tab === 'employees') {
    const [emps, machines, depts] = await Promise.all([api('GET', '/api/admin/employees'), api('GET', '/api/admin/machines'), api('GET', '/api/admin/departments')]);
    const activeM = machines.filter(m => m.active);
    const dl = h('datalist', { id: 'desigList' }, [...new Set([...DESIGNATIONS, ...emps.map(e => e.plant_role).filter(Boolean)])].map(x => h('option', { value: x })));
    const deptSel = (v) => { const s = h('select', {}, h('option', { value: '' }, '—'), depts.filter(d => d.active || d.id === v).map(d => h('option', { value: d.id }, d.name))); s.value = v ? String(v) : ''; return s; };
    const F = { q: '', dept: '', st: 'working' };
    const listBox = h('div', {});
    const draw = () => {
      const term = F.q.trim().toLowerCase();
      const shown = emps.filter(e => (F.st === 'all' || (F.st === 'left') === !e.active) && (!term || `${e.code} ${e.name} ${e.plant_role}`.toLowerCase().includes(term)) && (!F.dept || String(e.department_id || '') === F.dept || (F.dept === 'none' && !e.department_id)));
      dtSet(listBox, shown.length ? table(['Code', 'Name', 'Designation', 'Department', 'Usual line(s)', 'Used in', 'Status', ''], shown.map(e => h('tr', { class: e.active ? '' : 'dim' },
        h('td', {}, h('b', {}, e.code || '—')), h('td', {}, e.name, e.mobile ? h('div', { class: 'muted', style: 'font-size:12px' }, e.mobile) : null),
        h('td', {}, e.plant_role), h('td', {}, e.department || h('span', { class: 'muted' }, '—')),
        h('td', {}, empLinesText(e, machines) || h('span', { class: 'muted' }, '—')),
        h('td', { class: 'muted', style: 'font-size:12px' }, [e.stops ? `${e.stops} stops` : '', e.used ? `${e.used} orders` : ''].filter(Boolean).join(' · ')),
        h('td', {}, e.active ? activePill(1) : h('span', { class: 'pill off' }, e.left_on ? `Left ${dmy(e.left_on)}` : 'Left')),
        h('td', { class: 'num', style: 'white-space:nowrap' }, h('button', { class: 'btn small ghost', onclick: () => empEdit(e, { machines: activeM, deptSel, route }) }, 'Edit'), ' ',
          e.active ? h('button', { class: 'btn small ghost', onclick: () => empLeft(e) }, 'Mark left')
            : h('button', { class: 'btn small ghost', onclick: guard(async () => { if (!confirm(`Bring ${e.name} back? They keep code ${e.code || '—'}.`)) return; await api('PUT', '/api/admin/employees/' + e.id, { active: true }); toast(`${e.name} is back`); route(); }) }, 'Bring back')))))
        : h('p', { class: 'muted' }, emps.length ? 'No one matches.' : 'No employees yet.'));
    };
    const q = h('input', { type: 'search', placeholder: 'Search code, name or designation', oninput: () => { F.q = q.value; draw(); } });
    const nLeft = emps.filter(e => !e.active).length;
    const fs = h('select', { onchange: () => { F.st = fs.value; draw(); } }, h('option', { value: 'working' }, `Working (${emps.length - nLeft})`), h('option', { value: 'left' }, `Left (${nLeft})`), h('option', { value: 'all' }, `All (${emps.length})`));
    const fd = h('select', { onchange: () => { F.dept = fd.value; draw(); } }, h('option', { value: '' }, 'All departments'), depts.map(d => h('option', { value: d.id }, d.name)), h('option', { value: 'none' }, 'No department'));
    draw();
    const byDept = depts.filter(d => d.people).map(d => `${d.name} ${d.people}`).join(' · ');
    return render(head, dl, h('div', { class: 'card' }, h('div', { class: 'row', style: 'justify-content:space-between;flex-wrap:wrap;gap:8px' },
        h('div', {}, h('h2', { style: 'margin:0' }, `Employees (${emps.filter(e => e.active).length} active)`), byDept ? h('div', { class: 'muted', style: 'font-size:12px' }, byDept) : null),
        h('div', { class: 'row', style: 'gap:8px' }, h('button', { class: 'btn', onclick: () => empEdit(null, { machines: activeM, deptSel, route }) }, '+ Add employee'),
          h('button', { class: 'btn ghost', onclick: () => empPaste(machines) }, 'Paste from Excel'))),
      h('div', { class: 'row', style: 'gap:8px;margin:12px 0;flex-wrap:wrap' }, h('div', { style: 'flex:2;min-width:200px' }, q), h('div', { style: 'flex:1;min-width:160px' }, fd), h('div', { style: 'flex:1;min-width:140px' }, fs)),
      listBox,
      h('p', { class: 'muted', style: 'font-size:12px;margin-top:10px' }, 'These people fill the Operator dropdowns in RM Issue and the Downtime Log; people usual on the chosen line come first. This list is separate from app logins (Users & access).')));
  }

  // Fault list
  const faults = await api('GET', '/api/admin/faults');
  const catNames = [...new Set(faults.map(f => (f.category || '').trim()).filter(Boolean))].sort();
  const dl = h('datalist', { id: 'faultCats' }, [...new Set([...catNames, ...FAULT_CATS.map(c => c[0])])].map(c => h('option', { value: c })));
  const nm = h('input', { placeholder: 'e.g. Glue issue' }), cat = h('input', { placeholder: 'optional, e.g. Glue & sealing', list: 'faultCats' }), rm = h('input', { placeholder: 'optional' });
  const rows = faults.map(f => {
    const n = h('input', { value: f.name }), c = h('input', { value: f.category || '', style: 'width:160px', list: 'faultCats' }), r = h('input', { value: f.remarks || '' });
    return h('tr', {}, h('td', {}, h('b', {}, f.no)), h('td', {}, n), h('td', {}, c), h('td', {}, r), h('td', {}, activePill(f.active, 'Off')),
      h('td', { class: 'num', style: 'white-space:nowrap' },
        h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/faults/' + f.no, { name: n.value, category: c.value, remarks: r.value }); toast('Saved'); }) }, 'Save'), ' ',
        h('button', { class: 'btn small ghost', onclick: guard(async () => { await api('PUT', '/api/admin/faults/' + f.no, { active: !f.active }); route(); }) }, f.active ? 'Switch off' : 'Switch on')));
  });
  render(head, dl, faultCatCard(faults, catNames), h('div', { class: 'card' }, h('h2', {}, 'Add fault'),
    h('div', { class: 'grid' }, h('label', { class: 'f' }, 'Fault name', nm), h('label', { class: 'f' }, 'Category', cat), h('label', { class: 'f' }, 'Remarks', rm)),
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'btn', onclick: guard(async () => {
      const r = await api('POST', '/api/admin/faults', { name: nm.value, category: cat.value, remarks: rm.value }); toast(`Fault ${r.no} added`); route(); }) }, 'Add fault'))),
    pasteCard('Paste the fault list from Excel', '1\tPower cut\tPower cut\n2\tLeackage\tflap leackage', '/api/admin/faults/bulk', 'faults'),
    h('div', { class: 'card' }, h('h2', {}, `Fault list (${faults.filter(f => f.active).length} active)`),
      h('p', { class: 'muted', style: 'font-size:12px;margin-top:-6px' }, 'Used by the Downtime Log. Fault numbers never change; switch a fault off instead of deleting it.'),
      faults.length ? table(['No.', 'Fault name', 'Category', 'Remarks', 'Status', ''], rows) : h('p', { class: 'muted' }, 'No faults yet. Paste them from the Downtime Excel’s Fault List sheet.')));
}

// ---------- Fault categories ----------
// Suggested groups, matched on the fault name. Only a suggestion: the admin sees every one before it is saved.
const FAULT_CATS = [
  ['Power & air', /\bpower\b|air issue|air pressure|compressor/i],
  ['Planned stop', /maintenance|machine stop|clean|sampling|trial|holiday|festival/i],
  ['Changeover & setup', /change|set ?up|setting|ready/i],
  ['Raw material', /\brm\b|raw material|pulp|material/i],
  ['Cutters', /cutter|knife/i],
  ['Mechanical', /bearing|ring belt|gear|chain/i],
  ['Line break & jam', /break|jam|wrap|wound/i],
  ['Glue & sealing', /glue|weld|seal|gun temp|wetness|hot melt/i],
  ['Electrical & controls', /servo|cpu|plc|solenoid|electric|alarm|sensor|motor|hmi|vfd/i],
  ['People & quality', /manpower|operator|quality|qc/i],
];
const suggestCat = (f) => (FAULT_CATS.find(([, re]) => re.test(f.name)) || ['Mechanical'])[0];
function faultCatCard(faults, catNames) {
  const empty = faults.filter(f => !(f.category || '').trim());
  const counts = catNames.map(c => [c, faults.filter(f => (f.category || '').trim() === c).length]);
  const nos = h('input', { placeholder: 'e.g. 3-7, 37, 38' }), cc = h('input', { placeholder: 'Category', list: 'faultCats' });
  const err = h('div', { class: 'err' });
  const parseNos = (txt) => { const out = new Set(); for (const part of txt.split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part); if (!m) throw new Error(`“${part}” is not a fault number or range`);
    const a = Number(m[1]), b = Number(m[2] || m[1]); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i); }
    return [...out].filter(n => faults.some(f => f.no === n)); };
  return h('div', { class: 'card' }, h('h2', {}, 'Fault categories'),
    h('p', { class: 'muted', style: 'margin-top:-8px;font-size:13px' }, 'The Downtime report groups lost time by these categories. Each fault has one category.'),
    counts.length ? h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;margin-bottom:10px' }, counts.map(([c, n]) => h('span', { class: 'pill' }, `${c} · ${n}`)),
      empty.length ? h('span', { class: 'pill off' }, `No category · ${empty.length}`) : null)
      : h('p', { class: 'infobox' }, `None of the ${faults.length} faults has a category yet.`),
    h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;align-items:flex-end' },
      empty.length ? h('button', { class: 'btn', type: 'button', onclick: () => faultSuggest(empty) }, `Suggest categories for ${empty.length} fault${empty.length > 1 ? 's' : ''}`) : null,
      h('label', { class: 'f', style: 'min-width:160px' }, 'Fault numbers', nos), h('label', { class: 'f', style: 'min-width:180px' }, 'Category', cc),
      h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
        err.textContent = '';
        try { const list = parseNos(nos.value); if (!list.length) throw new Error('Type fault numbers, e.g. 3-7, 37');
          if (!cc.value.trim()) throw new Error('Type the category');
          const r = await api('POST', '/api/admin/faults/categories', { items: list.map(no => ({ no, category: cc.value.trim() })) });
          toast(`${r.changed} fault${r.changed > 1 ? 's' : ''} set to ${cc.value.trim()}`); route(); } catch (e) { err.textContent = e.message; }
      } }, 'Set category for these')), err);
}
function faultSuggest(list) {
  const all = [...new Set(FAULT_CATS.map(c => c[0]))];
  const picks = list.map(f => { const s = h('select', {}, h('option', { value: '' }, '– leave empty –'), all.map(c => h('option', { value: c }, c))); s.value = suggestCat(f); return { f, s }; });
  const err = h('div', { class: 'err' });
  const dlg = dtModal(h('h2', {}, 'Suggested categories'),
    h('p', { class: 'muted', style: 'margin-top:-8px' }, 'Guessed from each fault’s name. Change any that are wrong, then Save. You can rename or add categories later in the list below.'),
    h('div', { class: 'tablewrap', style: 'max-height:55vh;overflow:auto' }, h('table', { class: 't' },
      h('thead', {}, h('tr', {}, ['No.', 'Fault', 'Category'].map(x => h('th', {}, x)))),
      h('tbody', {}, picks.map(({ f, s }) => h('tr', {}, h('td', {}, h('b', {}, f.no)), h('td', {}, f.name, f.remarks ? h('div', { class: 'muted', style: 'font-size:12px' }, f.remarks) : null), h('td', {}, s)))))),
    err,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:12px' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'),
      h('button', { class: 'btn', type: 'button', onclick: async (e) => {
        const items = picks.filter(p => p.s.value).map(p => ({ no: p.f.no, category: p.s.value }));
        if (!items.length) { err.textContent = 'Nothing chosen.'; return; }
        e.target.disabled = true;
        try { const r = await api('POST', '/api/admin/faults/categories', { items }); toast(`Categories saved for ${r.changed} faults`); dlg.close(); route(); }
        catch (x) { err.textContent = x.message; e.target.disabled = false; }
      } }, 'Save categories')));
}

async function viewSettings() {
  const s = await api('GET', '/api/settings');
  const cn = h('input', { value: s.company_name }); const cl = h('input', { value: s.company_line }); const pf = h('input', { value: s.slip_prefix });
  const ex = h('input', { type: 'number', min: 0, max: 100, step: 'any', value: s.extra_issue_pct ?? 10 });
  render(h('h1', {}, 'Settings'), h('p', { class: 'sub' }, 'What prints at the top of every slip.'),
    lockNote('Admin only.'),
    h('div', { class: 'card' }, h('h2', {}, 'Slip header'),
      h('div', { class: 'grid', style: 'grid-template-columns:1fr' },
        h('label', { class: 'f' }, 'Company name', cn), h('label', { class: 'f' }, 'Line under the name (address · GSTIN · phone)', cl),
        h('label', { class: 'f', style: 'max-width:260px' }, 'Production order number prefix', pf),
        h('label', { class: 'f', style: 'max-width:260px' }, 'Extra to issue on top of Qty required (%)', ex),
        h('p', { class: 'muted', style: 'font-size:12px;margin:0' }, 'New slips use this %. Existing slips keep the % they were made with. The Store Manager sees only the total to issue, never this %.')),
      h('br'), h('button', { class: 'btn', onclick: async () => {
        state.settings = await api('PUT', '/api/admin/settings', { company_name: cn.value, company_line: cl.value, slip_prefix: pf.value, extra_issue_pct: ex.value });
        renderNav(); toast('Settings saved');
      } }, 'Save settings')),
    h('div', { class: 'card' }, h('h2', {}, 'Backup'),
      h('p', { class: 'muted' }, 'Download a copy of all data (BOMs, slips, users). Keep it somewhere safe — do this weekly.'),
      h('a', { class: 'btn ghost', href: '/api/admin/backup' }, 'Download backup')));
}

// ---------- install as an app (phone, PC, Mac) ----------
let deferredPrompt = null;
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; if (location.hash.startsWith('#/install')) route(); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; toast('App installed — open it from your home screen, Start menu or Dock'); renderNav(); });
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

async function downloadApp() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    if (outcome === 'accepted') return;
  }
  location.hash = '#/install';
  if (!state.me) route();
}
document.getElementById('dlBtn').addEventListener('click', downloadApp);

function viewInstall() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const mac = /Macintosh/.test(ua) && !ios;
  const steps = (title, list, mine) => h('div', { class: 'card', style: mine ? 'border:2px solid var(--navy)' : '' },
    h('h2', {}, title, mine ? h('span', { class: 'pill', style: 'margin-left:8px' }, 'This device') : null),
    h('ol', { style: 'margin:0;padding-left:20px;line-height:1.9' }, list.map(x => h('li', {}, x))));
  const one = deferredPrompt ? h('div', { class: 'card' }, h('h2', {}, 'One-click download'),
    h('p', { class: 'muted' }, 'This browser can install the app directly.'),
    h('button', { class: 'btn', onclick: async () => { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; route(); } }, '⬇ Download Mumuksh ERP')) : null;
  render(...[
    state.me ? null : h('p', {}, h('a', { href: '#/' }, '← Back to log in')),
    h('h1', {}, 'Download the app'),
    h('p', { class: 'sub' }, isInstalled() ? 'You are already using the installed app.' :
      'Install once on each phone or computer. It gets its own icon and opens in its own window. It always shows the latest slips and BOMs from the server.'),
    one,
    steps('Android phone (Chrome)', ['Open this page in Chrome.', 'Tap the ⋮ menu (top right).', 'Tap “Install app” or “Add to Home screen”.', 'Open “Mumuksh ERP” from your home screen.'], android),
    steps('iPhone / iPad (Safari)', ['Open this page in Safari.', 'Tap the Share button (square with an arrow).', 'Tap “Add to Home Screen”, then “Add”.', 'Open “Mumuksh ERP” from your home screen.'], ios),
    steps('Windows PC (Chrome or Edge)', ['Open this page in Chrome or Edge.', 'Click the install icon (⊕) at the right end of the address bar, or ⋮ menu → “Cast, save and share” → “Install page as app”.', 'Click “Install”. The app goes into the Start menu and can be pinned to the taskbar.'], !android && !ios && !mac),
    steps('Mac', ['Safari: File menu → “Add to Dock”.', 'Chrome: click the install icon (⊕) in the address bar → “Install”.', 'The app opens from the Dock or Launchpad.'], mac),
  ].filter(Boolean));
}

// Start once every module's script has loaded.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', route); else route();
