// Sales and dispatch (17-12-2026), Step 15 of the Claude Doc "Mumuksh ERP – end-to-end process flow":
// order (SO-) → PI entered → loading against the PI → invoice no. + e-way bill no. → payment confirmation (or credit approved)
// → DO issued / released → dispatch. No step can be skipped. On dispatch the stock goes down by itself:
// finished goods (A / B cartons) from FG, C grade bales from where the bale is, scrap by type from the scrap yard.
// The invoice and e-way bill are only recorded here (numbers, date, value); there is no GST portal link.

const STEPS = ['order', 'pi', 'loaded', 'invoiced', 'paid', 'do', 'dispatched'];
const STEP_LABEL = { order: 'Order', pi: 'PI entered', loaded: 'Loaded', invoiced: 'Invoice & e-way bill', paid: 'Payment confirmed', do: 'DO released', dispatched: 'Dispatched', cancelled: 'Cancelled' };
const STEP_ACTION = { pi: ['order', 'pi', 'sales'], load: ['pi', 'loaded', 'sales'], invoice: ['loaded', 'invoiced', 'sales_invoice'], payment: ['invoiced', 'paid', 'sales_payment'], do: ['paid', 'do', 'sales_do'], dispatch: ['do', 'dispatched', 'sales_do'] };

function register(app, deps) {
  const { db, auth, need, wrap, bad, log, str, isDate, now, todayIST, nextNo, qty, round3, can } = deps;
  const needAny = (...perms) => (req, res, next) => (perms.some(p => can(req.user, p)) ? next() : res.status(403).json({ error: "You don't have access to this. Ask the admin." }));
  const id = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
  const nameOf = async (uid) => (uid ? ((await db.get('SELECT name, username FROM users WHERE id = ?', [uid])) || {}).name || '' : '');
  const dateOrNull = (v, label) => { const s = str(v, 10); if (!s) return null; if (!isDate(s)) throw bad(`${label}: wrong date`); return s; };
  const ready = (async () => { for (const k of ['so_seq', 'do_seq']) await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING', [k, '0']); })();
  app.use('/api/sales', (req, res, next) => ready.then(() => next(), next));

  const baleAt = async (q, baleId) => (await q.get('SELECT location_id, SUM(kg) AS kg FROM yard_ledger WHERE bale_id = ? GROUP BY location_id HAVING SUM(kg) > 0.0005', [baleId])) || null;
  async function cleanLines(t, list) {
    const out = [];
    for (const [n, l] of (Array.isArray(list) ? list.slice(0, 100) : []).entries()) {
      const kind = ['goods', 'bale', 'scrap'].includes(l.kind) ? l.kind : 'goods', label = `Line ${n + 1}`;
      const rate = qty(l.rate, `${label}: rate`, 1e7);
      if (kind === 'goods') {
        const ctn = qty(l.ctn, `${label}: cartons`, 1e6, true) || 0, pkt = qty(l.pkt, `${label}: packets`, 1e7, true) || 0, pcs = qty(l.pcs, `${label}: pcs`, 1e8, true) || 0;
        if (!ctn && !pkt && !pcs) continue;
        const k = await t.get('SELECT * FROM skus WHERE id = ?', [id(l.sku_id)]); if (!k) throw bad(`${label}: choose the Brand / SKU`);
        if ((ctn && !(k.pcs_per_pkt && k.pkt_per_ctn)) || (pkt && !k.pcs_per_pkt)) throw bad(`${k.code}: set its pack size (BOM master → Brand / SKU: pcs in 1 packet, packets in 1 carton)`);
        const grade = l.grade === 'B' ? 'B' : 'A';
        out.push({ kind, grade, sku_id: k.id, product_id: k.product_id, ctn, pkt, pcs, kg: 0, qty: ctn * k.pkt_per_ctn * k.pcs_per_pkt + pkt * (k.pcs_per_pkt || 0) + pcs, rate, remarks: str(l.remarks, 120), k });
      } else if (kind === 'bale') {
        const b = await t.get('SELECT * FROM bales WHERE id = ?', [id(l.bale_id)]); if (!b) throw bad(`${label}: choose the bale`);
        if (out.some(x => x.bale_id === b.id)) throw bad(`Bale ${b.bale_no} is twice in this order`);
        out.push({ kind, grade: 'BALE', bale_id: b.id, product_id: b.product_id, scrap_type_id: b.scrap_type_id, ctn: 0, pkt: 0, pcs: 0, kg: b.kg, qty: b.kg, rate, remarks: str(l.remarks, 120) });
      } else {
        const kg = qty(l.kg, `${label}: kg`); if (!kg) continue;
        const st = await t.get('SELECT * FROM scrap_types WHERE id = ?', [id(l.scrap_type_id)]); if (!st) throw bad(`${label}: choose the scrap type`);
        out.push({ kind, grade: 'SCRAP', scrap_type_id: st.id, ctn: 0, pkt: 0, pcs: 0, kg, qty: kg, rate, remarks: str(l.remarks, 120) });
      }
    }
    if (!out.length) throw bad('Add at least one line (goods, bale or scrap)');
    return out;
  }
  const insertLines = async (t, oid, lines) => { for (const l of lines) await t.run(`INSERT INTO sales_lines (order_id, kind, grade, sku_id, product_id, scrap_type_id, bale_id, ctn, pkt, pcs, kg, qty, rate, remarks)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [oid, l.kind, l.grade, l.sku_id || null, l.product_id || null, l.scrap_type_id || null, l.bale_id || null, l.ctn, l.pkt, l.pcs, l.kg, l.qty, l.rate, l.remarks]); };
  async function orderFull(q, oid) {
    const o = await q.get('SELECT o.*, l.name AS from_name FROM sales_orders o LEFT JOIN inv_locations l ON l.id = o.from_location_id WHERE o.id = ?', [oid]);
    if (!o) return null;
    o.lines = await q.all(`SELECT sl.*, k.code AS sku_code, k.brand, k.pcs_per_pkt, k.pkt_per_ctn, p.name AS product_name, p.size, st.name AS scrap_type, b.bale_no, b.status AS bale_status
      FROM sales_lines sl LEFT JOIN skus k ON k.id = sl.sku_id LEFT JOIN products p ON p.id = COALESCE(sl.product_id, k.product_id) LEFT JOIN scrap_types st ON st.id = sl.scrap_type_id
      LEFT JOIN bales b ON b.id = sl.bale_id WHERE sl.order_id = ? ORDER BY sl.id`, [o.id]);
    // What is in stock now at the godown, for each line.
    for (const l of o.lines) {
      if (l.kind === 'goods') l.in_stock = round3(Number((await q.get("SELECT COALESCE(SUM(qty),0) AS q FROM fg_ledger WHERE grade = ? AND sku_id = ? AND location_id = ?", [l.grade, l.sku_id, o.from_location_id || 0])).q) || 0);
      else if (l.kind === 'scrap') l.in_stock = round3(Number((await q.get("SELECT COALESCE(SUM(kg),0) AS q FROM yard_ledger WHERE kind = 'SCRAP' AND scrap_type_id = ? AND location_id = ?", [l.scrap_type_id, o.from_location_id || 0])).q) || 0);
      else { const at = await baleAt(q, l.bale_id); l.in_stock = at ? round3(Number(at.kg)) : 0; l.bale_location_id = at ? at.location_id : null; }
    }
    for (const k of ['created_by', 'pi_by', 'loaded_by', 'invoice_by', 'payment_by', 'do_by', 'dispatched_by', 'cancelled_by']) o[k + '_name'] = await nameOf(o[k]);
    o.total = Math.round(o.lines.reduce((a, l) => a + (l.rate ? l.rate * (l.kind === 'goods' ? (l.loaded_qty ?? l.qty) : (l.loaded_kg ?? l.kg)) : 0), 0) * 100) / 100;
    o.step_label = STEP_LABEL[o.status];
    return o;
  }
  app.get('/api/sales/orders', auth, needAny('sales_view', 'sales', 'sales_invoice', 'sales_payment', 'sales_do'), wrap(async (req, res) => {
    const st = str(req.query.status, 20), q = `%${str(req.query.q, 60).toLowerCase()}%`;
    const rows = await db.all(`SELECT o.*, (SELECT COUNT(*) FROM sales_lines x WHERE x.order_id = o.id) AS line_count, (SELECT COALESCE(SUM(x.ctn),0) FROM sales_lines x WHERE x.order_id = o.id) AS cartons,
        (SELECT COALESCE(SUM(x.kg),0) FROM sales_lines x WHERE x.order_id = o.id) AS kg
      FROM sales_orders o WHERE (lower(o.doc_no) LIKE ? OR lower(o.party) LIKE ? OR lower(o.pi_no) LIKE ? OR lower(o.invoice_no) LIKE ?) ${st === 'open' ? "AND o.status NOT IN ('dispatched','cancelled')" : st ? 'AND o.status = ?' : ''}
      ORDER BY o.id DESC LIMIT 300`, st && st !== 'open' ? [q, q, q, q, st] : [q, q, q, q]);
    res.json(rows.map(r => ({ ...r, step_label: STEP_LABEL[r.status] })));
  }));
  app.get('/api/sales/orders/:id', auth, needAny('sales_view', 'sales', 'sales_invoice', 'sales_payment', 'sales_do'), wrap(async (req, res) => {
    const o = await orderFull(db, id(req.params.id));
    if (!o) return res.status(404).json({ error: 'Not found' });
    res.json({ ...o, steps: STEPS.map(s => ({ key: s, label: STEP_LABEL[s] })) });
  }));
  async function orderBody(t, b) {
    const party = str(b.party, 120); if (party.length < 2) throw bad('Write the party / customer name');
    const lines = await cleanLines(t, b.lines);
    let from = null;
    if (lines.some(l => l.kind !== 'bale')) {
      from = await t.get('SELECT * FROM inv_locations WHERE id = ? AND active = 1', [id(b.from_location_id)]);
      if (!from) throw bad('Choose the godown the goods / scrap go from');
    }
    return { party, lines, from, kind: lines.every(l => l.kind === 'goods') ? 'goods' : lines.every(l => l.kind !== 'goods') ? 'scrap' : 'mixed' };
  }
  app.post('/api/sales/orders', auth, need('sales'), wrap(async (req, res) => {
    const b = req.body;
    res.json({ id: await db.tx(async (t) => {
      const o = await orderBody(t, b);
      const no = await nextNo(t, 'so_seq', 'SO-', 'sales_orders', 'doc_no');
      const r = await t.run(`INSERT INTO sales_orders (doc_no, doc_date, party, party_gstin, address, kind, from_location_id, status, remarks, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
        [no, todayIST(), o.party, str(b.party_gstin, 20).toUpperCase(), str(b.address, 400), o.kind, o.from ? o.from.id : null, 'order', str(b.remarks, 400), req.user.id, now()]);
      await insertLines(t, r.id, o.lines);
      await log(t, req.user, 'sales_order', `${no} · ${o.party} · ${o.lines.length} line(s)`);
      return r.id;
    }) });
  }));
  app.put('/api/sales/orders/:id', auth, need('sales'), wrap(async (req, res) => {
    const old = await db.get('SELECT * FROM sales_orders WHERE id = ?', [id(req.params.id)]);
    if (!old) return res.status(404).json({ error: 'Not found' });
    if (!['order', 'pi'].includes(old.status)) throw bad('The order can be changed only before loading');
    await db.tx(async (t) => {
      const o = await orderBody(t, req.body);
      await t.run('UPDATE sales_orders SET party = ?, party_gstin = ?, address = ?, kind = ?, from_location_id = ?, remarks = ? WHERE id = ?', [o.party, str(req.body.party_gstin, 20).toUpperCase(), str(req.body.address, 400), o.kind, o.from ? o.from.id : null, str(req.body.remarks, 400), old.id]);
      await t.run('DELETE FROM sales_lines WHERE order_id = ?', [old.id]);
      await insertLines(t, old.id, o.lines);
      await log(t, req.user, 'sales_order_changed', `${old.doc_no} · ${o.party}`);
    });
    res.json({ ok: true });
  }));
  // Post a dispatch: stock goes down. Returns the things that would go below zero.
  async function postDispatch(t, o, date) {
    for (const l of o.lines) {
      if (l.kind === 'goods') {
        const q = Number(l.loaded_qty ?? l.qty); if (!q) continue;
        await t.run('INSERT INTO fg_ledger (grade, sku_id, product_id, location_id, qty, ref_type, ref_id, ref_no, doc_date, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [l.grade, l.sku_id, l.product_id || null, o.from_location_id, -q, 'sale', o.id, o.doc_no, date, now()]);
      } else if (l.kind === 'scrap') {
        const kg = Number(l.loaded_kg ?? l.kg); if (!kg) continue;
        await t.run('INSERT INTO yard_ledger (kind, scrap_type_id, location_id, kg, ref_type, ref_id, ref_no, doc_date, created_at) VALUES (?,?,?,?,?,?,?,?,?)', ['SCRAP', l.scrap_type_id, o.from_location_id, -kg, 'sale', o.id, o.doc_no, date, now()]);
      } else {
        const b = await t.get('SELECT * FROM bales WHERE id = ?', [l.bale_id]);
        if (!b || b.status !== 'in_stock') throw bad(`Bale ${b ? b.bale_no : ''} is not in stock`);
        const at = await baleAt(t, b.id); if (!at) throw bad(`Bale ${b.bale_no} is not in any godown`);
        await t.run('INSERT INTO yard_ledger (kind, bale_id, product_id, scrap_type_id, location_id, kg, ref_type, ref_id, ref_no, doc_date, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', ['BALE', b.id, b.product_id, b.scrap_type_id, at.location_id, -Number(at.kg), 'sale', o.id, o.doc_no, date, now()]);
        await t.run("UPDATE bales SET status = 'sold', sale_id = ? WHERE id = ?", [o.id, b.id]);
      }
    }
    await deps.floorChecks.checkFg(t, 'sale', o.id);
    await deps.floorChecks.checkYard(t, 'sale', o.id);
  }
  app.post('/api/sales/orders/:id/step/:step', auth, wrap(async (req, res) => {
    const A = STEP_ACTION[req.params.step]; if (!A) throw bad('Unknown step');
    const [from, to, perm] = A;
    if (!can(req.user, perm)) throw bad("You don't have access to this step. Ask the admin.", 403);
    const b = req.body;
    await db.tx(async (t) => {
      const o = await orderFull(t, id(req.params.id));
      if (!o) throw bad('Not found', 404);
      if (o.status === 'cancelled') throw bad('This order is cancelled');
      if (o.status !== from) throw bad(`Next step for this order is "${STEP_LABEL[STEPS[STEPS.indexOf(o.status) + 1]] || '—'}". Steps can't be skipped.`);
      const at = now(), u = req.user.id;
      if (to === 'pi') {
        const pi = str(b.pi_no, 60); if (!pi) throw bad('Write the PI number');
        await t.run('UPDATE sales_orders SET pi_no = ?, pi_date = ?, pi_amount = ?, pi_by = ?, pi_at = ?, status = ? WHERE id = ?', [pi, dateOrNull(b.pi_date, 'PI date') || todayIST(), qty(b.pi_amount, 'PI amount', 1e10), u, at, to, o.id]);
      } else if (to === 'loaded') {
        const veh = str(b.vehicle_no, 30).toUpperCase(); if (veh.length < 4) throw bad('Write the vehicle number');
        const given = new Map((Array.isArray(b.lines) ? b.lines : []).map(x => [id(x.id), x]));
        for (const l of o.lines) {
          const g = given.get(l.id) || {};
          if (l.kind === 'goods') {
            const k = { pcs_per_pkt: l.pcs_per_pkt, pkt_per_ctn: l.pkt_per_ctn };
            const ctn = 'ctn' in g ? qty(g.ctn, 'cartons', 1e6, true) || 0 : l.ctn, pkt = 'pkt' in g ? qty(g.pkt, 'packets', 1e7, true) || 0 : l.pkt, pcs = 'pcs' in g ? qty(g.pcs, 'pcs', 1e8, true) || 0 : l.pcs;
            const q = ctn * (k.pkt_per_ctn || 0) * (k.pcs_per_pkt || 0) + pkt * (k.pcs_per_pkt || 0) + pcs;
            if (q > l.in_stock + 1e-6) throw bad(`${l.sku_code}: only ${l.in_stock} pcs in stock at ${o.from_name}`);
            await t.run('UPDATE sales_lines SET loaded_ctn = ?, loaded_pkt = ?, loaded_pcs = ?, loaded_qty = ? WHERE id = ?', [ctn, pkt, pcs, q, l.id]);
          } else if (l.kind === 'scrap') {
            const kg = 'kg' in g ? qty(g.kg, 'kg') || 0 : l.kg;
            if (kg > l.in_stock + 1e-6) throw bad(`${l.scrap_type}: only ${l.in_stock} kg at ${o.from_name}`);
            await t.run('UPDATE sales_lines SET loaded_kg = ?, loaded_qty = ? WHERE id = ?', [kg, kg, l.id]);
          } else {
            if (l.bale_status !== 'in_stock' || !l.in_stock) throw bad(`Bale ${l.bale_no} is not in stock`);
            await t.run('UPDATE sales_lines SET loaded_kg = ?, loaded_qty = ? WHERE id = ?', [l.in_stock, l.in_stock, l.id]);
          }
        }
        await t.run('UPDATE sales_orders SET vehicle_no = ?, transporter = ?, loaded_by = ?, loaded_at = ?, status = ? WHERE id = ?', [veh, str(b.transporter, 80), u, at, to, o.id]);
      } else if (to === 'invoiced') {
        const inv = str(b.invoice_no, 60); if (!inv) throw bad('Write the invoice number');
        const ewb = str(b.ewb_no, 30); if (!ewb) throw bad('Write the e-way bill number (or "Not needed" with the reason in remarks)');
        await t.run('UPDATE sales_orders SET invoice_no = ?, invoice_date = ?, invoice_value = ?, ewb_no = ?, invoice_by = ?, invoice_at = ?, status = ? WHERE id = ?',
          [inv, dateOrNull(b.invoice_date, 'Invoice date') || todayIST(), qty(b.invoice_value, 'Invoice value', 1e10), ewb, u, at, to, o.id]);
      } else if (to === 'paid') {
        const mode = ['received', 'credit'].includes(b.payment_mode) ? b.payment_mode : null; if (!mode) throw bad('Choose: payment received, or credit approved');
        const ref = str(b.payment_ref, 120); if (ref.length < 2) throw bad(mode === 'received' ? 'Write the payment reference (UTR / cheque no.)' : 'Write who approved the credit and the terms');
        await t.run('UPDATE sales_orders SET payment_mode = ?, payment_ref = ?, payment_by = ?, payment_at = ?, status = ? WHERE id = ?', [mode, ref, u, at, to, o.id]);
      } else if (to === 'do') {
        const no = str(b.do_no, 40) || await nextNo(t, 'do_seq', 'DO-', 'sales_orders', 'do_no');
        await t.run('UPDATE sales_orders SET do_no = ?, do_by = ?, do_at = ?, status = ? WHERE id = ?', [no, u, at, to, o.id]);
      } else if (to === 'dispatched') {
        const date = dateOrNull(b.dispatch_date, 'Dispatch date') || todayIST(); if (date > todayIST()) throw bad('The dispatch date is in the future');
        const fresh = await orderFull(t, o.id);
        await postDispatch(t, fresh, date);
        await t.run('UPDATE sales_orders SET dispatch_date = ?, dispatched_by = ?, dispatched_at = ?, status = ? WHERE id = ?', [date, u, at, to, o.id]);
      }
      await log(t, req.user, 'sales_' + to, `${o.doc_no} · ${o.party}`);
    });
    res.json({ ok: true });
  }));
  app.post('/api/sales/orders/:id/cancel', auth, need('sales_cancel'), wrap(async (req, res) => {
    const o = await db.get('SELECT * FROM sales_orders WHERE id = ?', [id(req.params.id)]);
    if (!o) return res.status(404).json({ error: 'Not found' });
    if (o.status === 'cancelled') throw bad('Already cancelled');
    const reason = str(req.body.reason, 300); if (reason.length < 3) throw bad('Write the reason');
    await db.tx(async (t) => {
      if (o.status === 'dispatched') {
        // Goods come back into stock.
        await t.run("DELETE FROM fg_ledger WHERE ref_type = 'sale' AND ref_id = ?", [o.id]);
        await t.run("DELETE FROM yard_ledger WHERE ref_type = 'sale' AND ref_id = ?", [o.id]);
        await t.run("UPDATE bales SET status = 'in_stock', sale_id = NULL WHERE sale_id = ?", [o.id]);
      }
      await t.run("UPDATE sales_orders SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?", [now(), req.user.id, reason, o.id]);
      await log(t, req.user, 'sales_cancelled', `${o.doc_no} · ${reason}`);
    });
    res.json({ ok: true });
  }));
}

module.exports = { register };
