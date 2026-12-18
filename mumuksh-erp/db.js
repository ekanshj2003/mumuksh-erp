// Database layer. Works with:
//   - Postgres (e.g. Neon free plan) when DATABASE_URL is set
//   - a local SQLite file otherwise (data/app.db)
// Queries use "?" placeholders; they are converted for Postgres.

const path = require('path');
const fs = require('fs');

const SCHEMA = (pg) => {
  const id = pg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const real = pg ? 'DOUBLE PRECISION' : 'REAL';
  const big = pg ? 'BIGINT' : 'INTEGER';
  return [
    `CREATE TABLE IF NOT EXISTS users (
      id ${id}, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
      role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at ${big} NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS materials (
      id ${id}, name TEXT NOT NULL UNIQUE, unit TEXT NOT NULL DEFAULT 'kg', active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS products (
      id ${id}, category TEXT NOT NULL, name TEXT NOT NULL, size TEXT NOT NULL DEFAULT '', format_no TEXT NOT NULL DEFAULT '',
      std_weight_g ${real}, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS bom_lines (
      id ${id}, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      material_id INTEGER NOT NULL REFERENCES materials(id), sort INTEGER NOT NULL DEFAULT 0,
      qty_per_1000 ${real} NOT NULL DEFAULT 0, wastage_pct ${real} NOT NULL DEFAULT 0,
      gsm TEXT NOT NULL DEFAULT '', width_mm TEXT NOT NULL DEFAULT '', width_m ${real}, length_m ${real})`,
    `CREATE TABLE IF NOT EXISTS slips (
      id ${id}, slip_no TEXT NOT NULL UNIQUE, product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      category TEXT NOT NULL, product_name TEXT NOT NULL, size TEXT NOT NULL DEFAULT '', format_no TEXT NOT NULL DEFAULT '',
      std_weight_g ${real}, planned_qty INTEGER NOT NULL, slip_date TEXT NOT NULL, shift TEXT NOT NULL DEFAULT '',
      time_of_issue TEXT NOT NULL DEFAULT '', machine TEXT NOT NULL DEFAULT '', issued_from TEXT NOT NULL DEFAULT '',
      brand_sku TEXT NOT NULL DEFAULT '', batch_no TEXT NOT NULL DEFAULT '', operator TEXT NOT NULL DEFAULT '',
      good_pcs INTEGER, rejected_pcs INTEGER, remarks TEXT NOT NULL DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS slip_lines (
      id ${id}, slip_id INTEGER NOT NULL REFERENCES slips(id) ON DELETE CASCADE, sr INTEGER NOT NULL,
      material_name TEXT NOT NULL, unit TEXT NOT NULL, gsm TEXT NOT NULL DEFAULT '', width_mm TEXT NOT NULL DEFAULT '',
      roll_lot TEXT NOT NULL DEFAULT '', qty_required ${real}, qty_issued ${real}, qty_returned ${real}, qty_waste ${real},
      remarks TEXT NOT NULL DEFAULT '', std_per_pc ${real}, wastage_pct ${real})`,
    `CREATE TABLE IF NOT EXISTS audit_log (
      id ${id}, at TEXT NOT NULL, user_id INTEGER, username TEXT NOT NULL DEFAULT '', slip_id INTEGER, slip_no TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '')`,
    // Masters picked from dropdowns on the production order.
    `CREATE TABLE IF NOT EXISTS machines (id ${id}, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS skus (
      id ${id}, code TEXT NOT NULL UNIQUE, brand TEXT NOT NULL DEFAULT '', product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      active INTEGER NOT NULL DEFAULT 1)`,
    // Issue and return slips: many per production order (slips = production orders).
    `CREATE TABLE IF NOT EXISTS movements (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, order_id INTEGER NOT NULL REFERENCES slips(id) ON DELETE CASCADE,
      type TEXT NOT NULL, doc_date TEXT NOT NULL, doc_time TEXT NOT NULL DEFAULT '', person TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL,
      cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS movement_lines (
      id ${id}, movement_id INTEGER NOT NULL REFERENCES movements(id) ON DELETE CASCADE, order_line_id INTEGER NOT NULL,
      material_name TEXT NOT NULL, unit TEXT NOT NULL, roll_lot TEXT NOT NULL DEFAULT '', qty ${real} NOT NULL,
      remarks TEXT NOT NULL DEFAULT '')`,
    // Every change to an issue / return slip: who, when, why and what changed.
    `CREATE TABLE IF NOT EXISTS movement_edits (
      id ${id}, movement_id INTEGER NOT NULL REFERENCES movements(id) ON DELETE CASCADE, edited_by INTEGER, edited_at TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '', changes TEXT NOT NULL DEFAULT '')`,
    // ===== Shared ERP masters (used by every module) =====
    `CREATE TABLE IF NOT EXISTS shifts (
      id ${id}, name TEXT NOT NULL UNIQUE, start_time TEXT NOT NULL, length_min INTEGER NOT NULL DEFAULT 720,
      sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS employees (
      id ${id}, code TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, plant_role TEXT NOT NULL DEFAULT 'Operator',
      machine_id INTEGER REFERENCES machines(id) ON DELETE SET NULL, mobile TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS departments (
      id ${id}, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    // People: shift roster, one row per person per day.
    `CREATE TABLE IF NOT EXISTS shift_roster (
      id ${id}, roster_date TEXT NOT NULL, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'work', shift TEXT NOT NULL DEFAULT '', machine_id INTEGER REFERENCES machines(id) ON DELETE SET NULL,
      created_by INTEGER, created_at TEXT NOT NULL, UNIQUE (roster_date, employee_id))`,
    `CREATE TABLE IF NOT EXISTS faults (
      no INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1)`,
    // ===== Module 2: Downtime Log =====
    // One row per machine stop. A running timer has status 'running' and no end time yet.
    `CREATE TABLE IF NOT EXISTS downtime_stops (
      id ${id}, stop_date TEXT NOT NULL, shift TEXT NOT NULL, machine_id INTEGER NOT NULL REFERENCES machines(id),
      fault_no INTEGER REFERENCES faults(no), start_time TEXT NOT NULL, end_time TEXT, minutes INTEGER,
      status TEXT NOT NULL DEFAULT 'done', started_at TEXT, operator_id INTEGER REFERENCES employees(id) ON DELETE SET NULL,
      operator TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'typed',
      created_by INTEGER, created_at TEXT NOT NULL, edited_by INTEGER, edited_at TEXT, deleted_by INTEGER, deleted_at TEXT)`,
    // A whole shift that did not run (holiday, planned maintenance). Reported separately.
    `CREATE TABLE IF NOT EXISTS shift_shutdowns (
      id ${id}, stop_date TEXT NOT NULL, shift TEXT NOT NULL, machine_id INTEGER NOT NULL REFERENCES machines(id),
      reason TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL, UNIQUE (stop_date, shift, machine_id))`,
    // A request from the floor to add a fault to the fault list; the admin approves or rejects it.
    `CREATE TABLE IF NOT EXISTS fault_requests (
      id ${id}, name TEXT NOT NULL, remarks TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
      fault_no INTEGER, requested_by INTEGER NOT NULL, requested_at TEXT NOT NULL,
      decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '')`,
    // ===== Module 3: Purchase & Inventory (raw and packing material) =====
    `CREATE TABLE IF NOT EXISTS inv_locations (
      id ${id}, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'rm', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS suppliers (
      id ${id}, name TEXT NOT NULL UNIQUE, gstin TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    // A category (Non Woven, PE Back Sheet, Pulp …) says which details are written for every lot and every roll / bag / box.
    `CREATE TABLE IF NOT EXISTS rm_categories (
      id ${id}, name TEXT NOT NULL UNIQUE, pkg_name TEXT NOT NULL DEFAULT 'Roll', fields TEXT NOT NULL DEFAULT '[]',
      show_mfg INTEGER NOT NULL DEFAULT 1, show_exp INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS indents (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, doc_date TEXT NOT NULL, needed_by TEXT, department TEXT NOT NULL DEFAULT '',
      requested_by TEXT NOT NULL DEFAULT '', priority TEXT NOT NULL DEFAULT 'Normal', remarks TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', created_by INTEGER, created_at TEXT NOT NULL,
      decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS indent_lines (
      id ${id}, indent_id INTEGER NOT NULL REFERENCES indents(id) ON DELETE CASCADE, material_id INTEGER NOT NULL REFERENCES materials(id),
      qty ${real} NOT NULL, approved_qty ${real}, unit TEXT NOT NULL DEFAULT 'kg', spec TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS purchase_orders (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, doc_date TEXT NOT NULL, supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
      delivery_date TEXT, payment_terms TEXT NOT NULL DEFAULT '', delivery_terms TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft', issued_at TEXT, issued_by INTEGER,
      pi_no TEXT NOT NULL DEFAULT '', pi_date TEXT, pi_amount ${real}, pi_remarks TEXT NOT NULL DEFAULT '', pi_status TEXT NOT NULL DEFAULT '',
      pi_by INTEGER, pi_at TEXT, created_by INTEGER, created_at TEXT NOT NULL,
      cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT, closed_at TEXT, close_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS po_lines (
      id ${id}, po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE, indent_line_id INTEGER,
      material_id INTEGER NOT NULL REFERENCES materials(id), qty ${real} NOT NULL, unit TEXT NOT NULL DEFAULT 'kg',
      rate ${real}, gst_pct ${real}, spec TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '')`,
    // GRN = material received (kind 'grn'), or opening stock entered once (kind 'opening', no QC).
    `CREATE TABLE IF NOT EXISTS grns (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'grn', doc_date TEXT NOT NULL, supplier_id INTEGER REFERENCES suppliers(id),
      po_id INTEGER REFERENCES purchase_orders(id), invoice_no TEXT NOT NULL DEFAULT '', invoice_date TEXT, vehicle_no TEXT NOT NULL DEFAULT '',
      transporter TEXT NOT NULL DEFAULT '', location_id INTEGER, remarks TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'qc_pending',
      created_by INTEGER, created_at TEXT NOT NULL, qc_by INTEGER, qc_at TEXT, qc_remarks TEXT NOT NULL DEFAULT '',
      cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS grn_lines (
      id ${id}, grn_id INTEGER NOT NULL REFERENCES grns(id) ON DELETE CASCADE, po_line_id INTEGER, material_id INTEGER NOT NULL REFERENCES materials(id),
      unit TEXT NOT NULL DEFAULT 'kg', lot_no TEXT NOT NULL DEFAULT '', mfg_date TEXT, exp_date TEXT, attrs TEXT NOT NULL DEFAULT '{}',
      rate ${real}, coa_file_id INTEGER, coa_ok INTEGER NOT NULL DEFAULT 0, remarks TEXT NOT NULL DEFAULT '')`,
    // One row per roll / bag / box (or a group of bags entered together). Its balance is the sum of rm_ledger.
    `CREATE TABLE IF NOT EXISTS stock_items (
      id ${id}, code TEXT NOT NULL UNIQUE, parent_id INTEGER, material_id INTEGER NOT NULL REFERENCES materials(id),
      grn_id INTEGER, grn_line_id INTEGER, supplier_id INTEGER, location_id INTEGER, pkg_no TEXT NOT NULL DEFAULT '',
      pkg_count ${real} NOT NULL DEFAULT 1, qty_in ${real} NOT NULL DEFAULT 0, attrs TEXT NOT NULL DEFAULT '{}',
      qc_status TEXT NOT NULL DEFAULT 'pending', qc_note TEXT NOT NULL DEFAULT '', qc_by INTEGER, qc_at TEXT, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS rm_ledger (
      id ${id}, stock_item_id INTEGER NOT NULL REFERENCES stock_items(id), qty ${real} NOT NULL, ref_type TEXT NOT NULL, ref_id INTEGER,
      ref_no TEXT NOT NULL DEFAULT '', doc_date TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS stock_docs (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, doc_date TEXT NOT NULL, from_location_id INTEGER, to_location_id INTEGER,
      reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'done', created_by INTEGER, created_at TEXT NOT NULL,
      decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS stock_doc_lines (
      id ${id}, doc_id INTEGER NOT NULL REFERENCES stock_docs(id) ON DELETE CASCADE, stock_item_id INTEGER NOT NULL,
      qty ${real} NOT NULL, new_item_id INTEGER, remarks TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS inv_files (
      id ${id}, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL, created_by INTEGER, created_at TEXT NOT NULL)`,
    // ===== Module 4: Production and Module 5: Finished goods =====
    // kind 'production' (from a line) or 'sorting' (bulk sorted and packed). Lines: grade A / B (packed, pcs),
    // BULK (pcs, packed later), C and SCRAP (kg); BULK_IN on a sorting entry is the bulk taken.
    `CREATE TABLE IF NOT EXISTS prod_entries (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'production', doc_date TEXT NOT NULL, shift TEXT NOT NULL DEFAULT '',
      machine_id INTEGER, order_id INTEGER, product_id INTEGER NOT NULL REFERENCES products(id), operator TEXT NOT NULL DEFAULT '',
      location_id INTEGER, remarks TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL,
      cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS prod_lines (
      id ${id}, entry_id INTEGER NOT NULL REFERENCES prod_entries(id) ON DELETE CASCADE, grade TEXT NOT NULL, sku_id INTEGER, product_id INTEGER,
      ctn ${real} NOT NULL DEFAULT 0, pkt ${real} NOT NULL DEFAULT 0, pcs ${real} NOT NULL DEFAULT 0, qty ${real} NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS fg_docs (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, doc_date TEXT NOT NULL, from_location_id INTEGER, to_location_id INTEGER,
      party TEXT NOT NULL DEFAULT '', invoice_no TEXT NOT NULL DEFAULT '', vehicle_no TEXT NOT NULL DEFAULT '', remarks TEXT NOT NULL DEFAULT '',
      created_by INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS fg_doc_lines (
      id ${id}, doc_id INTEGER NOT NULL REFERENCES fg_docs(id) ON DELETE CASCADE, grade TEXT NOT NULL, sku_id INTEGER, product_id INTEGER,
      ctn ${real} NOT NULL DEFAULT 0, pkt ${real} NOT NULL DEFAULT 0, pcs ${real} NOT NULL DEFAULT 0, qty ${real} NOT NULL DEFAULT 0, remarks TEXT NOT NULL DEFAULT '')`,
    // Finished-goods stock: A / B / BULK in pieces, C / SCRAP in kg, per location.
    `CREATE TABLE IF NOT EXISTS fg_ledger (
      id ${id}, grade TEXT NOT NULL, sku_id INTEGER, product_id INTEGER, location_id INTEGER NOT NULL, qty ${real} NOT NULL,
      ref_type TEXT NOT NULL, ref_id INTEGER, ref_no TEXT NOT NULL DEFAULT '', doc_date TEXT NOT NULL, created_at TEXT NOT NULL)`,
    // One import of a stock sheet (Excel): everything it made carries its id, so it can be undone.
    `CREATE TABLE IF NOT EXISTS inv_imports (
      id ${id}, file_name TEXT NOT NULL DEFAULT '', category_id INTEGER, opening_date TEXT, summary TEXT NOT NULL DEFAULT '{}',
      created_by INTEGER, created_at TEXT NOT NULL, undone_at TEXT, undone_by INTEGER)`,
    // ===== Process modules (17-12-2026): approvals, gate, bills, QC checklist, planning, shop floor, yard, sales =====
    // Who may approve each kind of approval (Super Admin always may). The admin changes this any time.
    `CREATE TABLE IF NOT EXISTS approvers (id ${id}, kind TEXT NOT NULL, user_id INTEGER NOT NULL, UNIQUE (kind, user_id))`,
    // One request for approval (emergency issue before QC, issue above the limit, bill difference, no-PO unloading …).
    `CREATE TABLE IF NOT EXISTS approvals (
      id ${id}, kind TEXT NOT NULL, ref_type TEXT NOT NULL, ref_id INTEGER, ref_no TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER, requested_at TEXT NOT NULL,
      decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS producers (id ${id}, name TEXT NOT NULL UNIQUE, country TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS scrap_types (id ${id}, name TEXT NOT NULL UNIQUE, how TEXT NOT NULL DEFAULT 'bale', sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    // QC checklist: parameters per RM category, or per material (a material's own list replaces its category's).
    `CREATE TABLE IF NOT EXISTS qc_params (
      id ${id}, category_id INTEGER, material_id INTEGER, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'number', unit TEXT NOT NULL DEFAULT '',
      min_val ${real}, max_val ${real}, req INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE IF NOT EXISTS qc_reports (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, grn_id INTEGER NOT NULL, results TEXT NOT NULL DEFAULT '[]', verdict TEXT NOT NULL DEFAULT 'pass',
      remarks TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS gate_entries (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, doc_date TEXT NOT NULL, doc_time TEXT NOT NULL DEFAULT '', vehicle_no TEXT NOT NULL DEFAULT '',
      driver TEXT NOT NULL DEFAULT '', supplier_id INTEGER, po_id INTEGER, invoice_no TEXT NOT NULL DEFAULT '', packages TEXT NOT NULL DEFAULT '',
      remarks TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', approval_id INTEGER, grn_id INTEGER,
      created_by INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS bills (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, supplier_id INTEGER, po_id INTEGER, bill_no TEXT NOT NULL, bill_date TEXT, amount ${real},
      status TEXT NOT NULL DEFAULT 'passed', remarks TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL,
      decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '', cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS bill_lines (
      id ${id}, bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE, grn_line_id INTEGER, material_id INTEGER, qty ${real} NOT NULL DEFAULT 0,
      rate ${real}, gst_pct ${real}, po_rate ${real}, grn_qty ${real}, rate_diff ${real}, qty_diff ${real})`,
    // Planning: a tentative monthly plan, confirmed plans taken out of it, and the shift allotment of a confirmed plan.
    `CREATE TABLE IF NOT EXISTS plans (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'tentative', month TEXT NOT NULL DEFAULT '', parent_id INTEGER,
      period_from TEXT, period_to TEXT, status TEXT NOT NULL DEFAULT 'draft', remarks TEXT NOT NULL DEFAULT '',
      created_by INTEGER, created_at TEXT NOT NULL, sent_at TEXT, decided_by INTEGER, decided_at TEXT, decision_note TEXT NOT NULL DEFAULT '',
      cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS plan_lines (
      id ${id}, plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE, parent_line_id INTEGER, sku_id INTEGER, product_id INTEGER,
      ctn ${real} NOT NULL DEFAULT 0, pcs ${real} NOT NULL DEFAULT 0, remarks TEXT NOT NULL DEFAULT '')`,
    `CREATE TABLE IF NOT EXISTS allotments (
      id ${id}, plan_id INTEGER NOT NULL, plan_line_id INTEGER NOT NULL, alot_date TEXT NOT NULL, shift TEXT NOT NULL, machine_id INTEGER NOT NULL,
      pcs ${real} NOT NULL, remarks TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT)`,
    // Shop floor documents: production report (PRR-), packing report (PKR-), manual packing (MPK-), sorting (SOR-),
    // C grade check (CCK-), scrap entry (SCR-), bale made (BLM-), bale moved (BLT-). Details in data (JSON), lines in floor_lines.
    `CREATE TABLE IF NOT EXISTS floor_docs (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, doc_date TEXT NOT NULL, shift TEXT NOT NULL DEFAULT '', machine_id INTEGER,
      ref_doc_id INTEGER, location_id INTEGER, to_location_id INTEGER, person TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}',
      remarks TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT NOT NULL, edited_by INTEGER, edited_at TEXT,
      cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS floor_lines (
      id ${id}, doc_id INTEGER NOT NULL REFERENCES floor_docs(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'out', sku_id INTEGER, product_id INTEGER,
      material_id INTEGER, scrap_type_id INTEGER, bale_id INTEGER, ctn ${real} NOT NULL DEFAULT 0, pkt ${real} NOT NULL DEFAULT 0, pcs ${real} NOT NULL DEFAULT 0,
      kg ${real} NOT NULL DEFAULT 0, data TEXT NOT NULL DEFAULT '{}')`,
    // Bales: one running number for every product (C grade, nonwoven scrap, plastic scrap …).
    `CREATE TABLE IF NOT EXISTS bales (
      id ${id}, bale_no INTEGER NOT NULL UNIQUE, kind TEXT NOT NULL, product_id INTEGER, scrap_type_id INTEGER, kg ${real} NOT NULL,
      made_on TEXT NOT NULL, doc_id INTEGER, status TEXT NOT NULL DEFAULT 'in_stock', sale_id INTEGER, remarks TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL)`,
    // Scrap by type (kg) and bales (kg, one bale_id) by godown. Loose C grade stays in fg_ledger (grade C).
    `CREATE TABLE IF NOT EXISTS yard_ledger (
      id ${id}, kind TEXT NOT NULL, scrap_type_id INTEGER, product_id INTEGER, bale_id INTEGER, location_id INTEGER NOT NULL, kg ${real} NOT NULL,
      ref_type TEXT NOT NULL, ref_id INTEGER, ref_no TEXT NOT NULL DEFAULT '', doc_date TEXT NOT NULL, created_at TEXT NOT NULL)`,
    // Sales: order → PI → loading → invoice + e-way bill → payment → DO → dispatch.
    `CREATE TABLE IF NOT EXISTS sales_orders (
      id ${id}, doc_no TEXT NOT NULL UNIQUE, doc_date TEXT NOT NULL, party TEXT NOT NULL, party_gstin TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'goods', from_location_id INTEGER, status TEXT NOT NULL DEFAULT 'order', remarks TEXT NOT NULL DEFAULT '',
      pi_no TEXT NOT NULL DEFAULT '', pi_date TEXT, pi_amount ${real}, pi_by INTEGER, pi_at TEXT,
      vehicle_no TEXT NOT NULL DEFAULT '', transporter TEXT NOT NULL DEFAULT '', loaded_by INTEGER, loaded_at TEXT,
      invoice_no TEXT NOT NULL DEFAULT '', invoice_date TEXT, invoice_value ${real}, ewb_no TEXT NOT NULL DEFAULT '', invoice_by INTEGER, invoice_at TEXT,
      payment_mode TEXT NOT NULL DEFAULT '', payment_ref TEXT NOT NULL DEFAULT '', payment_by INTEGER, payment_at TEXT,
      do_no TEXT NOT NULL DEFAULT '', do_by INTEGER, do_at TEXT, dispatched_by INTEGER, dispatched_at TEXT, dispatch_date TEXT,
      created_by INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT)`,
    `CREATE TABLE IF NOT EXISTS sales_lines (
      id ${id}, order_id INTEGER NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'goods', grade TEXT NOT NULL DEFAULT 'A',
      sku_id INTEGER, product_id INTEGER, scrap_type_id INTEGER, bale_id INTEGER, ctn ${real} NOT NULL DEFAULT 0, pkt ${real} NOT NULL DEFAULT 0,
      pcs ${real} NOT NULL DEFAULT 0, kg ${real} NOT NULL DEFAULT 0, qty ${real} NOT NULL DEFAULT 0, rate ${real},
      loaded_ctn ${real}, loaded_pkt ${real}, loaded_pcs ${real}, loaded_kg ${real}, loaded_qty ${real}, remarks TEXT NOT NULL DEFAULT '')`,
    `CREATE INDEX IF NOT EXISTS yl_key ON yard_ledger(kind, scrap_type_id, bale_id, location_id)`,
    `CREATE INDEX IF NOT EXISTS yl_ref ON yard_ledger(ref_type, ref_id)`,
    `CREATE INDEX IF NOT EXISTS fl_doc ON floor_lines(doc_id)`,
    `CREATE INDEX IF NOT EXISTS fd_kind ON floor_docs(kind, doc_date)`,
    `CREATE INDEX IF NOT EXISTS al_plan ON allotments(plan_id)`,
    `CREATE INDEX IF NOT EXISTS rml_item ON rm_ledger(stock_item_id)`,
    `CREATE INDEX IF NOT EXISTS rml_ref ON rm_ledger(ref_type, ref_id)`,
    `CREATE INDEX IF NOT EXISTS si_mat ON stock_items(material_id)`,
    `CREATE INDEX IF NOT EXISTS fgl_ref ON fg_ledger(ref_type, ref_id)`,
    `CREATE INDEX IF NOT EXISTS fgl_key ON fg_ledger(grade, product_id, sku_id, location_id)`,
    `CREATE INDEX IF NOT EXISTS dt_date ON downtime_stops(stop_date)`,
    `CREATE INDEX IF NOT EXISTS dt_machine ON downtime_stops(machine_id, stop_date)`,
    `CREATE INDEX IF NOT EXISTS move_edits ON movement_edits(movement_id)`,
    `CREATE INDEX IF NOT EXISTS mov_order ON movements(order_id)`,
    `CREATE INDEX IF NOT EXISTS movl_mov ON movement_lines(movement_id)`,
    `CREATE INDEX IF NOT EXISTS movl_line ON movement_lines(order_line_id)`,
    `CREATE INDEX IF NOT EXISTS audit_slip ON audit_log(slip_id)`,
    `CREATE INDEX IF NOT EXISTS bom_product ON bom_lines(product_id)`,
    `CREATE INDEX IF NOT EXISTS lines_slip ON slip_lines(slip_id)`,
  ];
};

// Columns added after the first version (safe to run every start).
const MIGRATIONS = (pg) => [
  `ALTER TABLE bom_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}width_m ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE bom_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}length_m ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  // Per-piece BOM rate copied onto each slip line, so reconciliation stays right after the BOM changes.
  `ALTER TABLE slip_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}std_per_pc ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE slip_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}wastage_pct ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE slip_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}material_id INTEGER`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}updated_at TEXT`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}cancelled_at TEXT`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}cancelled_by INTEGER`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}cancel_reason TEXT`,
  // Extra % added on top of Qty required to get Qty to issue (kept per slip).
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}extra_pct ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}machine_id INTEGER`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}sku_id INTEGER`,
  `ALTER TABLE movements ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}edit_count INTEGER NOT NULL DEFAULT 0`,
  // ERP: machines double as production lines.
  `ALTER TABLE machines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}code TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE machines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}rated_ppm ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}operator_id INTEGER`,
  // Per-person access: Super Admin switch + the list of ticked permissions (JSON).
  `ALTER TABLE users ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}is_super INTEGER NOT NULL DEFAULT 0`,
  // Employees: department, several usual lines (or all lines), and a work area for places that aren't a machine.
  `ALTER TABLE employees ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}department_id INTEGER`,
  `ALTER TABLE employees ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}line_ids TEXT NOT NULL DEFAULT '[]'`,
  `ALTER TABLE employees ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}all_lines INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE employees ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}work_area TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE employees ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}left_on TEXT`,
  // Downtime: why the machine stopped and what was done about it.
  `ALTER TABLE downtime_stops ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}root_cause TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE downtime_stops ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}action_taken TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE departments ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}code_prefix TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE users ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}access TEXT`,
  // Inventory: each material belongs to an RM category and can have a minimum stock.
  `ALTER TABLE materials ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}category_id INTEGER`,
  `ALTER TABLE materials ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}min_stock ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  // What a material is counted in (Roll, Bag, Box …; blank = its category's) and the usual weight of one, to work out counts from kg.
  `ALTER TABLE materials ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}stock_unit TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE materials ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}pkg_wt ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  // Issue / return slip lines: which stock roll they came from (filled by the inventory module).
  `ALTER TABLE movement_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}stock_note TEXT NOT NULL DEFAULT ''`,
  // Finished goods: pack size of each Brand / SKU.
  // Direct issue / return to a machine (no production order), and stock-sheet imports.
  `ALTER TABLE stock_docs ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}machine_id INTEGER`,
  `ALTER TABLE stock_docs ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}person TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE stock_docs ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}import_id INTEGER`,
  `ALTER TABLE grns ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}import_id INTEGER`,
  `ALTER TABLE skus ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}pcs_per_pkt INTEGER`,
  `ALTER TABLE skus ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}pkt_per_ctn INTEGER`,
  `ALTER TABLE skus ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}colour TEXT NOT NULL DEFAULT ''`,
  // Process modules (17-12-2026)
  `ALTER TABLE suppliers ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}vendor_code TEXT NOT NULL DEFAULT ''`,
  // Most that may be issued above the BOM need of a shift allotment (in the material's unit), and the kind of packing material.
  `ALTER TABLE materials ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}extra_limit ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE materials ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}pm_kind TEXT NOT NULL DEFAULT ''`,
  // Packing material: pcs in 1 kg for this lot (stock kept in kg and pcs). A roll-to-roll file (PDF / Excel) with the GRN line.
  `ALTER TABLE grn_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}pcs_per_kg ${pg ? 'DOUBLE PRECISION' : 'REAL'}`,
  `ALTER TABLE grn_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}rolls_file_id INTEGER`,
  `ALTER TABLE grns ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}gate_id INTEGER`,
  `ALTER TABLE grns ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}qc_report_id INTEGER`,
  // Issue to machine: the shift, the shift allotment it is for, and approval when it needs one.
  `ALTER TABLE stock_docs ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}shift TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE stock_docs ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}allotment_id INTEGER`,
  `ALTER TABLE stock_docs ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}payload TEXT`,
  `ALTER TABLE slips ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}allotment_id INTEGER`,
  // Downtime entered in a production report.
  `ALTER TABLE downtime_stops ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}report_id INTEGER`,
  // Size of an indent line (GSM, width …), so a PO made from it carries the size.
  `ALTER TABLE indent_lines ADD COLUMN ${pg ? 'IF NOT EXISTS ' : ''}attrs TEXT NOT NULL DEFAULT '{}'`,
];
// Roles: the first version had admin/staff only.
const ROLE_FIXES = [`UPDATE users SET role = 'plant_manager' WHERE role = 'staff'`];

const TABLES = ['settings', 'users', 'materials', 'products', 'bom_lines', 'machines', 'shifts', 'departments', 'employees', 'shift_roster', 'faults', 'skus',
  'slips', 'slip_lines', 'movements', 'movement_lines', 'movement_edits', 'downtime_stops', 'shift_shutdowns', 'fault_requests', 'audit_log',
  'inv_locations', 'suppliers', 'rm_categories', 'indents', 'indent_lines', 'purchase_orders', 'po_lines', 'grns', 'grn_lines', 'stock_items',
  'rm_ledger', 'stock_docs', 'stock_doc_lines', 'inv_files', 'prod_entries', 'prod_lines', 'fg_docs', 'fg_doc_lines', 'fg_ledger', 'inv_imports',
  'approvers', 'approvals', 'producers', 'scrap_types', 'qc_params', 'qc_reports', 'gate_entries', 'bills', 'bill_lines', 'plans', 'plan_lines', 'allotments',
  'floor_docs', 'floor_lines', 'bales', 'yard_ledger', 'sales_orders', 'sales_lines'];

// Postgres returns COUNT/BIGINT as strings — turn numeric-looking id/count fields into numbers.
const NUMERIC_KEYS = new Set(['n', 'm', 'used', 'stops', 'employee_id', 'machine_id', 'department_id', 'all_lines', 'people', 'bom_count', 'expires_at', 'id', 'line_count', 'order_id', 'order_line_id', 'movement_id', 'edit_count',
  'material_id', 'supplier_id', 'location_id', 'category_id', 'stock_item_id', 'grn_id', 'grn_line_id', 'po_id', 'po_line_id', 'indent_id',
  'indent_line_id', 'parent_id', 'sku_id', 'product_id', 'entry_id', 'doc_id', 'from_location_id', 'to_location_id', 'item_count', 'line_count2',
  'pending_items', 'ref_id', 'import_id', 'coa_file_id', 'pcs_per_pkt', 'pkt_per_ctn', 'new_item_id', 'cnt',
  'user_id', 'requested_by', 'decided_by', 'approval_id', 'gate_id', 'bill_id', 'plan_id', 'plan_line_id', 'parent_line_id', 'allotment_id', 'report_id',
  'ref_doc_id', 'scrap_type_id', 'bale_id', 'bale_no', 'sale_id', 'rolls_file_id', 'qc_report_id', 'producer_id', 'created_by']);
function fixRow(r) {
  if (!r) return r;
  for (const k of Object.keys(r)) if (NUMERIC_KEYS.has(k) && typeof r[k] === 'string') r[k] = Number(r[k]);
  return r;
}

async function open() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? false : { rejectUnauthorized: false },
      max: 5,
    });
    // Neon closes idle connections; without this an idle-connection error would stop the app.
    pool.on('error', (e) => console.error('Database connection dropped (will reconnect):', e.message));
    const conv = (sql) => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); };
    const make = (runner) => ({
      all: async (sql, p = []) => (await runner.query(conv(sql), p)).rows.map(fixRow),
      get: async (sql, p = []) => fixRow((await runner.query(conv(sql), p)).rows[0]),
      run: async (sql, p = []) => {
        const r = await runner.query(conv(sql), p);
        return { changes: r.rowCount, id: r.rows[0] ? Number(r.rows[0].id) : undefined };
      },
    });
    const api = make(pool);
    api.kind = 'postgres';
    api.tx = async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(make(client));
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally { client.release(); }
    };
    for (const s of SCHEMA(true)) await pool.query(s);
    for (const s of MIGRATIONS(true)) await pool.query(s);
    await pool.query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
    for (const s of ROLE_FIXES) await pool.query(s);
    return api;
  }

  let Database;
  try { Database = require('better-sqlite3'); }
  catch (e) {
    throw new Error('DATABASE_URL is not set. On Render, add DATABASE_URL (your Neon connection string) under Environment, then redeploy.');
  }
  const file = process.env.DB_PATH || path.join(__dirname, 'data', 'app.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  for (const s of SCHEMA(false)) db.exec(s);
  for (const s of MIGRATIONS(false)) { try { db.exec(s); } catch (e) { /* column already there */ } }
  // SQLite can't drop a CHECK rule, so rebuild the users table once if it still limits roles to admin/staff.
  const usersSql = (db.prepare("SELECT sql FROM sqlite_master WHERE name = 'users'").get() || {}).sql || '';
  if (/CHECK\s*\(\s*role/i.test(usersSql)) {
    db.pragma('foreign_keys = OFF');
    db.exec(`BEGIN;
      CREATE TABLE users_new (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
      INSERT INTO users_new SELECT id, username, name, password_hash, role, active, created_at FROM users;
      DROP TABLE users;
      ALTER TABLE users_new RENAME TO users;
      COMMIT;`);
    db.pragma('foreign_keys = ON');
  }
  for (const s of ROLE_FIXES) db.exec(s);
  const api = {
    kind: 'sqlite',
    all: async (sql, p = []) => db.prepare(sql).all(...p),
    get: async (sql, p = []) => db.prepare(sql).get(...p),
    run: async (sql, p = []) => {
      const st = db.prepare(sql);
      if (/\bRETURNING\b/i.test(sql)) { const row = st.get(...p); return { changes: row ? 1 : 0, id: row && row.id }; }
      const r = st.run(...p);
      return { changes: r.changes, id: Number(r.lastInsertRowid) };
    },
  };
  // better-sqlite3 is synchronous, so a transaction of awaited calls cannot interleave with other requests.
  api.tx = async (fn) => {
    db.exec('BEGIN');
    try { const out = await fn(api); db.exec('COMMIT'); return out; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };
  return api;
}

module.exports = { open, TABLES };
