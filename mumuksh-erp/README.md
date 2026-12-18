# Mumuksh ERP — MUMUKSH IMPEX LLP

One app and one database for the whole business, built module by module. Every module reads the same
**shared masters**, so a line, a shift, an employee or a fault is entered once and means the same thing everywhere.

| Part | Status |
| --- | --- |
| Shared masters: machines / lines, shifts, employees, fault list (Admin → **Lines & people**), materials, products, BOM | Done |
| Module 1: RM Issue — production orders, issue / return slips, consumption, reconciliation | Done (below) |
| Module 2: Downtime Log — stops per line and shift, Pareto, downtime % | Done (below) |
| Module 3: Purchase & Inventory — indent, PO, supplier PI, GRN, QC, roll-wise RM stock, purchase register | Done (below) |
| Module 4: Production — A / B / bulk / C / scrap per line and shift, sorting & packing | Done (below) |
| Module 5: Finished Goods — FG stock by godown, dispatch, transfer, opening stock | Done (below) |

### Shared masters

- **Machines / lines** — name, short code (L1, L2 …) and rated speed (pcs/min, for efficiency later).
- **Shifts** — name, start time (24-hour) and length in minutes. Starts with Day 07:30 and Night 19:30, 720 min each.
  A shift name can't be renamed because orders store it: add a new one and hide the old one.
- **Employees** — name, role in the plant, code, usual line, mobile. They fill the Operator dropdown. Separate from
  app logins (Users). Many names can be pasted from Excel (Name ⇥ Role).
- **Fault list** — fixed numbers and names, used by the Downtime Log. Paste the Downtime Excel's Fault List sheet
  (No ⇥ Name ⇥ Remarks) to load it; the header row and "Fault 58"-style placeholders are skipped.

Nothing in a master is deleted: hide it, switch it off or mark the person as left, and old records keep the name.
Production orders made before these masters keep their typed operator name.

## Module 2: Downtime Log

Menu **Downtime**: New stop · Entries · Report (Admin also: **Import downtime**).

- **New stop** — date, operator, shift and line are chosen once; then as many stops as needed (fault, start, end, remarks).
  Fault boxes are searchable by number or name. Or switch to **Live timer**: tap when the line stops; the line card at the top
  turns red with a running clock; tap **Running again** and choose the fault.
- **Warnings** before saving: overlap with another stop on the same line and shift (possible double entry), a time outside the
  shift (12-hour typing), over 6 hours, 0 minutes. Each can be saved anyway.
- **Whole shift shut down** (holiday, planned maintenance) — supervisors mark it; it is reported separately.
- **Entries** — filter by dates, line, shift, many faults at once, text; "only entries with problems". Supervisors edit or delete.
- **Report** — downtime %, Pareto by minutes (red = 80 % of downtime), most repeated faults, line × shift table, daily chart.
  A switch includes or excludes whole-shift shutdowns; a second tab reports shutdowns alone. **Excel** downloads everything.
- **Fault requests** — anyone who enters downtime can ask for a missing fault (from the menu, or "Ask admin to add …" in the
  fault box). The admin sees a red count in the menu and on the dashboard, can correct the spelling, and approves (the fault gets
  the next number) or rejects with a reason. The person who asked sees the status.
- **Import downtime** (Admin) — load the Downtime Excel or the Excel from the old Downtime Log page. Lines in the file must match a
  machine name or code. Importing the same file twice adds nothing.

Rules: minutes = end − start across midnight; a Night stop after midnight stays under the date the shift started;
a shift counts as worked when it has at least one stop over 0 minutes and is not shut down;
downtime % = downtime minutes ÷ (shifts worked × shift length).

| Downtime | Admin | Plant Manager | Supervisor | Operator | Store Manager |
| --- | --- | --- | --- | --- | --- |
| Enter stops, live timer | Yes | Yes | Yes | Yes | No |
| Edit / delete stops, mark shift shut down, add operator names | Yes | Yes | Yes | No | No |
| Entries and report | Yes | Yes | Yes | Yes | No |
| Import from Excel | Yes | No | No | No | No |

Operators and Supervisors see only the Downtime menu; RM Issue screens and data stay with RM roles.

## People: shift roster

**People → Shift roster** plans who works which shift and line, a week at a time (Mon–Sun).
Each cell is Day or Night (with a line, or no line), Off or Leave. Tick several people to set the same shift on chosen days;
**Copy last week**, or **Copy last week, swap Day ↔ Night** for weekly rotation; **Clear week**; **● Unsaved** until **Save**.
A head count per day shows how many people are on each shift and line. **Day view** lists one day by shift and line
(good on a phone or printed for the notice board). The Downtime Log and RM orders list rostered people first.
Access: "People › Shift roster" view / edit in Users & access (Plant Manager and Supervisor templates can edit; Operator and Viewer can view).

## Employees and departments

**Masters → Lines & people → Departments**: Production, Packaging, Quality … (also created automatically from a paste).

**Employees** have Code, Name, Designation (free text with suggestions), Department, Usual line(s) (several lines, or
All lines), a Work area for places that aren't a machine (Packaging, Lab, Bubble Machine), and Mobile.
**Paste from Excel** takes the table with its header row (Code, Name, Designation, Department, Usual line(s)); "Line 1, 2, 3"
and "All lines" are understood. A preview shows who is new and who updates someone already listed: same code, same
name, or a short name from the downtime entries ("Kamal" → "Kamal Mujalde"), so old entries stay linked.
**Codes are automatic**: a new person gets the next number of their department's prefix (Production and Packaging PR,
Quality QC, Maintenance M, Engineering Store ES; set under Departments). No upper limit (PR-999 → PR-1000). A code is never
given again, even after the person leaves. **Mark left** asks for the date they left; the list has a Working / Left / All filter.
Operator dropdowns list people usual on the chosen line first, then other production staff, then everyone else.

## Downtime by category

Each fault in **Masters → Lines & people → Fault list** has a category (Cutters, Glue & sealing, Changeover & setup …).
**Suggest categories** guesses one for every fault without a category from its name; the admin checks the list and saves.
**Set category for these** sets one category for several fault numbers at once (e.g. `3-7, 37, 38`).

The Downtime report shows **Downtime by category** (minutes, share, number of stops; tap a category to see its faults),
a **Category** filter that narrows the whole report, and a **By Category** sheet in the Excel download.
Faults without a category show as "Not categorised"; shutdowns, when included, show as "Whole-shift shutdown".

## Module 3: Purchase & Inventory

Menu **Purchase & Inventory**: Indents · Purchase orders · Inward (GRN) · QC · RM stock · Purchase register · Transfers & adjustments · Suppliers & setup.

**The flow**

1. **Indent** (IND-0001) — who needs which material, how much and by when (Normal / Urgent). The approver can lower quantities, approve or reject with a reason.
2. **Purchase order** (PUR-0001) — made from approved indents (or directly): supplier, rate, GST %, delivery date, terms. Save as draft or send to the supplier; print the PO.
   More than the approved indent quantity needs a reason. Production orders keep their own PO- numbers; purchase orders use PUR-.
3. **Supplier PI** — on the PO, write the supplier's PI number, date and amount, then **Accept PI** (status: PI accepted) or **PI not OK** with what is wrong.
4. **GRN** (GRN-0001) — material received against the PO: invoice / challan, vehicle, where it is kept. Each material has its **lot details** once (lot no., mfg date,
   GSM, width, quality …) and one row per **roll / bag / box** (roll no., weight, length …). Rows can be pasted from the supplier's packing list in Excel.
   Every row gets its own **stock code** (RM26-00001) and a printable label with a barcode. The details of the last receipt of the same material are filled in to save typing.
   Without a PO, a reason is required. More than 10 % above the PO's pending quantity needs a reason.
5. **QC** — each roll is **Accepted** (can be issued), **Rejected** (goes out of stock, back to the supplier) or **On hold**. Attach the **COA copy** (PDF or photo, under 5 MB) and tick
   "COA received and checked". QC can be changed until the roll is used.
6. **RM stock** — accepted stock per material (with what is still in QC and the minimum stock), and the list of rolls with lot, supplier, age, location and balance.
   Each roll has a **ledger**: received, issued to which production order, returned, moved, adjusted.
7. **Issue and return** — on the RM Issue slips, the **📦 Pick** button next to Roll / Lot lists the accepted rolls of that material; tick them and the quantity.
   The slip then holds e.g. `RM26-00012:250, RM26-00013:300` and the stock of those rolls goes down. A return slip's **📦 Rolls** lists the rolls this order took, and the
   balance goes back onto the same roll. Editing or cancelling a slip corrects the stock. Text that is not a stock code is kept as before (not from stock), until
   **Setup → Settings → Issue only from stock** is switched on.
8. **Purchase register** — everything received in a date range, by category, with that category's own columns; **roll to roll** or **combined** (one row per lot,
   with accepted / rejected quantity and amount). **Excel** or **Print / PDF**.
9. **Transfers** (TRF-) move rolls between stores; part of a lot (e.g. 10 of 40 SAP bags) becomes a new stock code at the new place.
   **Adjustments** (ADJ-) after a physical count: write the counted quantity and the reason; without "approve adjustments" access it waits for approval.
10. **Opening stock** (OPN-) — what is already in the godown when you start, roll by roll or pasted from Excel. No QC.

**RM categories and their fields** (Setup → RM categories & fields). Every material belongs to a category; the category decides what is written at the GRN.
Supplier, lot no., roll / bag / box no., quantity and COA are always asked. Starting categories (from the notebook pages):

| Category | Counted as | Lot details | Each roll / bag / box |
| --- | --- | --- | --- |
| Non Woven (also PPF, ADL Non Woven, S-Cut Side Tape Non Woven, Frontal Tape) | Roll | Uses (SKU), kind (Spunbond / SAT-ADL / PPF), quality, type (SS / SSS / SMS / SSMMS), HO / HI / Laminated, GSM, width, Plain / Design / Bubble, supplier's product name, our product name, mfg date | Length |
| PE Back Sheet | Roll | Uses (SKU), breathable, colour, GSM, width, supplier's product name, our product name, mfg date | Length |
| Pulp | Roll | Producer, grade, brand, GSM, width, mfg and expiry date | Length, gross weight, ADMT weight |
| SAP | Bag | Producer, brand, grade | (bag no., weight; many bags can be one row with a count) |
| Spandex | Box | Producer, brand, Dtex, grade | Length, weight per spool, no. of spools |
| Glue | Box | Producer, brand, grade, type (Construction / Elastic / Wetness indicator), mfg and expiry date | Pkt per box, weight per pkt |
| Hook, Magic Tape, PP Tape | Roll | Producer, supplier's product name, our product name, width, colour | Length |
| Packing material | Bundle | Size, print / brand | |

**Units.** Weight (kg, or pcs for packing material) stays the unit of the BOM, indents, purchase orders, rates and issue / return slips.
Stock is also **counted** in each material's own unit: Non Woven, PE, Pulp and tapes in rolls, SAP in bags, Spandex and Glue in boxes, packing material in bundles.
Setup → Materials → **Counted in** changes it per material (Roll, Bag, Box, Bundle, Carton, Drum, Spool, Pcs, Kg; blank = the category's unit), and **Qty in one**
(e.g. 25 kg per SAP bag) makes indents and POs show "≈ 40 bags". RM stock shows e.g. "36 bags (1 part used) · 895 kg"; a part-used roll or bag counts as one.

The admin can rename fields, change choices, add or remove fields and categories at any time. Old receipts keep what was written.
Existing materials were put into a category from their name; check them under Setup → Materials (also the minimum stock per material).

### Issue to machine, stock register, stock sheet import

- **Issue to machine** (ISU-) and **Return from machine** (RTN-) — the store's daily slips by date and line, without a production order
  (production-order issue / return slips stay under RM Issue). Choose a material, write the quantity against each roll, repeat, save once.
  Entries older than 7 days need "approve adjustments" access. A slip can be cancelled with a reason (same day, or later by an approver).
- **Stock register (date-wise)** — the stock sheet in the ERP: for a category and dates, one line per material + supplier + specification
  (GSM, width, SSS / SSMMS, HO / HI, sizes …), grouped by section and material, with **opening**, **inward per date**, inward total, **issue per date**,
  issue total, returned, other (QC rejections, adjustments), **closing**, and today's stock per location. **Stock as on** a date shows the closing of that day.
  Excel and Print / PDF.
- **Import stock sheet** (needs "approve adjustments") — reads a month's stock sheet in the store's Excel layout:
  Product Name (where used, written once per group; a row with only a name is a section such as "Baby Pullup") · supplier · Size / Specification
  (e.g. `13 GSM X 158 MM ( SSS/HI )`) · sizes · KGS opening · near machine · inward by day (1–31) · KGS · issue by day · KGS · returns · KGS closing.
  Supplier notes in brackets are dropped ("Vision(BUBBLE)" → Vision, with Plain / Design / Bubble = Bubble); spellings of one supplier are joined
  (Eximus / Eximius / EXIMUS). Each "Product Name" is matched to a material (changeable in the preview). The preview checks every line's closing against
  the sheet's own closing column and lists lines below zero. Importing makes the opening entry on the 1st (OPN-), one GRN per inward date and supplier
  (QC accepted), and issue / return slips on their dates (first in, first out). Lines from a sheet have no roll count; they show as lots.
  One import per category and month; **Undo** (Earlier imports) removes all of it while nothing else has used that stock.

## Module 4: Production

- **Production entry** (PRD-0001) — one line and shift: optionally the production order (fills product, line, shift; shows planned vs made so far),
  **A grade** and **B grade** packed per Brand / SKU in cartons, packets and loose pieces, **Bulk** pieces (not yet packed), **C grade** kg and **Scrap** kg.
  Packed goods, bulk, C grade and scrap go into finished-goods stock at the chosen godown at once.
- **Sorting & packing** (SRT-0001) — bulk pieces taken, and what came out: A / B packed, C grade kg, scrap kg. Packed can't be more than taken; the difference is shown.
- **Report** — by product, line, and date + shift: A, B, bulk, C, scrap, sorted A / B, A % on the line, bulk left to sort. Excel.
- Cancelling an entry (with reason) takes its goods out of stock again, if they are still there.

## Module 5: Finished Goods

- **Pack sizes** — pcs per packet and packets per carton (and colour / variant) for every Brand / SKU. Brand / SKU names are still added in the BOM master.
- **FG stock** — tabs A grade · B grade · Bulk · C grade · Scrap. A and B in the Godown No. 14 format: category, product, brand, colour, pcs / pkt, pkt / ctn, size,
  cartons, loose packets, loose pieces, total pieces, with product and category totals. All godowns together or each godown separately. Excel (one sheet per grade) and print.
  Click a SKU for its ledger.
- **Dispatch** (DSP-) with party, invoice and vehicle (prints a delivery challan), **Transfer** between godowns (FTR-), **Opening stock** (FOP-), **Adjustment** (FAD-, reason required).
  Stock can never go below zero.
- Locations / godowns are kept in Purchase & Inventory → Suppliers & setup → Locations (raw material, finished goods or both). Starting list: RM Store, Production floor, FG Store, Godown No. 14.

## Process modules (17-12-2026)

Built from the Claude Doc **"Mumuksh ERP – end-to-end process flow"** (https://claude.ai/artifact/T3wscer7bSACZNXN32jZUY). All inside this one app, same database and login.

| Step | Where | What it does |
| --- | --- | --- |
| Approvals | Sidebar → **Approvals** | One list of everything waiting for an authoriser. The admin sets who approves each kind under Masters → **Process setup → Who approves**. Super Admins can always approve. |
| Vendor code | Suppliers | V0001, V0002 … given automatically; shown on lists and forms. |
| GRN fields | RM categories | As in "Raw Material Fields.xlsx". Producer and "Our product name" are dropdowns (producer master, materials of the category). Old GRNs were changed once to the new choices (HO (hydrophobic) → HO, Breathable → Yes, 1 colour → 1, Wetness indicator → Wetness, SAT / ADL → ADL); a used old choice with no new match stays in the list, and a filled old field not in the new list is kept, marked (old). |
| Size-wise RM | RM stock → **By size & supplier**; plans; indents; POs | Stock of each material per size (GSM × width from the lot, or its key details) and per supplier. A plan's raw material need is worked out per size from the BOM line (GSM, width), and so are stock, QC, near machine, on order, already indented and short. The indent made from a plan has one line per size (GSM × width in the specification), and the PO made from it carries GSM and width on each line. |
| Gate entry (GTE-) | Purchase & Inventory → Gate entry | Vehicle checked against an open PO before unloading; without a PO it waits for approval. **Make GRN** opens the GRN filled from it. |
| GRN | Inward (GRN) | New: gate entry, roll-to-roll file (PDF / Excel), combined quantity, **pcs in 1 kg** for packing material (pouch, inner pouch, outer bag), required. |
| QC report (QCR-) | GRN → **QC checklist & report** | Checklist per RM category (or per material) under Process setup → QC checklists. A value outside min / max needs a remark to pass. **Submit and approve the whole GRN** accepts every roll still pending. Prints. |
| Emergency issue before QC | Issue to machine | Tick "Show rolls still on QC hold"; write the reason. The slip waits for approval (no stock moves) unless the person issuing is an authoriser. Rolls later rejected by QC are listed by `/api/proc/qc-flags`. |
| Bill match (BIL-) | Bill match | Bill rate vs PO rate, bill qty vs GRN accepted qty. A difference waits for approval (rate / qty). |
| Planning (PLN-, CPL-) | **Planning** | Pack size of each SKU (pcs in 1 packet, packets in 1 carton) is entered in the **BOM master** with the SKU. Super Admins make the monthly tentative plan (cartons or pcs, SKU-wise; cartons become pcs with the pack size; the plan page shows the raw material needed from the BOM) and confirm parts of it (period, SKU and qty editable). The GM Operations approves and allots date + shift + line (never more than confirmed). **Indent from this plan** suggests need − stock − QC − near machine − on order. |
| Issue against allotment | Issue to machine | Choose the shift allotment: shows the BOM need, issued so far, extra limit. Issue above need + the material's **extra limit** (Suppliers & setup → Materials) needs approval. Setting "Issue to machine only against a shift allotment" makes it compulsory. Issue slips now have a shift. |
| Production report (PRR-) | Production → + Production report | One per date + shift + line: shift details (standard fields until the format comes), SKU-wise TPC = GPC + B + C (checked), C kg → pcs with the SKU weight, start-up waste, downtime (goes into the downtime log, marked from the report), RM consumed = opening at machine + issued − returned − left, against BOM × TPC. Correct with a reason. |
| Packing report (PKR-) | **Packing & Yard** | From a production report: packed cartons (to the packing hold), bulk kg and sorting kg (→ pcs with the SKU weight), B and C checked against the report. |
| Packing hold → FG | Finished Goods → Dispatch & movements → Transfer | Cartons move from the packing hold to the FG godown. |
| Manual packing (MPK-) | Packing & Yard | Bulk → A cartons; B unpacked → B cartons, into FG. |
| Sorting (SOR-) | Packing & Yard | Sorting stock → A (back to bulk, to be packed), B unpacked, C kg, until sorting stock is 0. |
| C grade check (CCK-) | Packing & Yard → C grade check | Weighed by someone other than who wrote the report; loose C grade stock becomes the weighed kg. |
| Scrap (SCR-) | Packing & Yard → + Scrap entry | By scrap type (Process setup → Scrap types), kg, loose / tied. |
| Bales (BLM-, BLT-) | Packing & Yard → Bales | One running bale number for every product; weight required; labels with barcode; move between godowns. |
| Sales (SO-, DO-) | **Sales** | Order → PI → loading (vehicle, loaded qty) → invoice + e-way bill → payment received / credit approved → DO → dispatch. No skipping. Dispatch takes stock out of FG (A / B cartons), the bale's godown, or the scrap yard. Cancelling a dispatched order brings the stock back. Prints the DO. |
| Stock as on date | Packing & Yard / Finished Goods → Stock as on date | Every stage up to the end of a date: RM free / QC hold, packing material in pcs, near machines, packing hold, FG A / B, bulk, sorting, B unpacked, loose C, scrap, bales. Excel. |
| Reports | Production → RM consumption, Packing material check | Consumption vs BOM × TPC; pouches / outer bags used (pcs, each lot at its own pcs per kg) vs packets / cartons packed. |

New godown kinds: packing hold, bale area, selling area, scrap yard (one of each is added if none exists). New FG grades: **SORT** (sorting stock) and **BLOOSE** (B grade unpacked), in pcs.

### Before going live (process modules)
1. Masters → Process setup → **Who approves**: tick the people for each kind of approval.
2. Process setup → **Producers** and **Scrap types**; **QC checklists** per RM category.
3. Suppliers & setup → Materials: **Extra limit** per material, and mark pouches / inner pouches / outer bags as **Packing material**.
4. BOM master: the **standard weight (g per pc)** of each product (needed to turn kg into pcs).
5. Users & access: give the new templates — GM Operations, Accounts, Packing, C grade / scrap handler, Sales.
6. When planning is in use: Suppliers & setup → Settings → "Issue to machine only against a shift allotment".

## Access for the new modules

**17-12-2026:** new rows Gate entry, Bill match, QC checklists, Planning, Shift production report, RM consumption, Packing & Yard, Sales, Process setup. New templates: **GM Operations**, **Accounts**,
**Packing**, **C grade / scrap handler**, **Sales**. Existing templates got the matching views (Plant Manager, Store Manager — gate entry, Purchase Manager, FG Store, Supervisor — production report, Viewer).

New rows in **Users & access**: Purchase & Inventory, Production, Finished Goods. New templates: **Purchase Manager**, **QC Inspector**, **FG Store**.
Existing templates got: Plant Manager — indents, view POs / GRN / stock, production entries and report, FG view; Store Manager — indents, GRN, stock, opening stock
and transfers; Supervisor — production entries and sorting; Viewer — view everything new. Adjust per person as needed.

## Users & access (per person)

**Masters & admin → Users & access** works person by person, like a permission matrix:

- Left: everyone, with search and filters (Has access / No access / Disabled, and by template).
- Right: the chosen person. A grid of every module and screen with **View / Add / Edit / Delete** ticks,
  an **all** tick per column for each module, and collapsible module groups.
- **Super Admin** switch = everything in every module, including screens added later. Only a Super Admin can give or
  take it, and there must always be at least one active Super Admin.
- **Apply template…** fills the ticks from a role (Plant Manager, Store Manager, Supervisor, Operator, Viewer); then
  adjust ticks for that person only. **Grant all / Revoke all**, **Effective view** (only what they can do),
  **● Unsaved** until you press **Save**. **Bulk apply** gives one template to many people at once.
- Every change is written to the Activity (audit) log as "granted … / removed …".
- Changes apply on the person's next click; disabling or a new password logs them out.

When this version first starts, existing users keep exactly what they had: Admins become Super Admin and everyone
else gets the ticks of their old role. The role tables in this README describe the templates.

## Module 1: RM Issue

Admin keeps a **BOM master** for every product and size. Staff choose a product and planned quantity; the app
calculates the raw material required from the BOM and prints the **RM Issue Slip** (A4, one page) with the
"Qty required" column filled in.

## How the work flows

1. **Plant Manager** makes a **production order** for one machine and one shift: type the Brand / SKU (this picks
   the product and its BOM), planned qty, machine (dropdown), operator. The order number (e.g. PO-0001) is automatic and the
   location is always **RM Store**.
2. **Store Manager** issues material against the order on **issue slips** (ISS-0001, ISS-0002 …) as many times as
   needed. Each slip records who it was **issued to**, and the date and time are set automatically (24-hour).
   Each issue slip prints on its own.
3. Leftover material comes back on **return slips** (RET-0001 …), also as many as needed, with **returned by**.
4. At the end the Store Manager enters waste per material and the production report (good / rejected pcs).
   The order then shows **Completed**.

The order page adds up all issue and return slips: issued, returned, balance to issue and net consumed.

## Who can do what

| | Admin | Plant Manager | Store Manager |
| --- | --- | --- | --- |
| BOM master (incl. Brand / SKU names), materials, machines, settings, activity log | Yes | No | No |
| Users: add, edit, change role, disable, set passwords | Yes | No | No |
| Create a production order; change plan and planned qty | Yes | Until Completed | No |
| Make issue slips | Yes | No | Until the order is Completed |
| Make return slips | Yes | No | Yes |
| Edit an issue / return slip (reason required; old → new is shown on the slip and printout) | Any time | No | Same day, before Completed |
| Cancel an issue / return slip (reason required) | Any time | No | Same day, before Completed |
| Enter waste and the production report | Yes | No | Yes |
| Cancel an order (reason required) | Any time | Only before any issue slip | No |
| Restore a cancelled order, delete an order | Yes | No | No |
| See and print orders and slips | Yes | Yes | Yes |
| Consumption tab | Yes | Yes | No |
| See Qty required (BOM) and the extra % | Yes | Yes | No |
| BOM-vs-actual reconciliation | Yes | No | No |

Permissions are checked on the server, so nobody can get around them from the browser.

Safeguards:
- Every change is recorded (who, when, what). Each order has a History panel; Admin sees everything under **Activity**.
- Issue: more than the balance to issue needs a reason in Remarks. Return: never more than issued and not yet returned.
- Waste can't be more than net consumed; the production report needs at least one issue slip.
- An edited slip keeps its number and time. It shows **Edited** with a list of every change: who, when, the reason and old → new values. An issue slip can't be edited below what was already returned.
- Print buttons print straight from the same window; no new window opens.
- An issue slip whose material was already returned can't be cancelled until the return slip is cancelled.
- Numbers: a deleted order's number goes to the next new order. Cancelled orders and cancelled slips keep their numbers.
- If two people save the same order at once, the second is stopped with "Reload".
- There is always at least one active Admin. Login locks a username for 15 minutes after 10 wrong passwords.

## Brand / SKU names

Brand / SKU names are added in the **BOM master**, on each product's page ("Brand / SKU made with this BOM").
A product can have many SKUs; each SKU code belongs to one product only. On a new production order, typing the
SKU chooses its product and BOM. Removing an SKU that old orders used only hides it; those orders keep the name.

## Upgrading from the earlier version

On first start, the new version moves issued / returned quantities typed straight onto older orders into one issue
slip and one return slip per order (marked "entered before issue slips"), and turns typed machine names into
entries in the machine list. SKUs made earlier on the separate SKU list stay linked to their product; one that
was not linked to a product comes back when you type the same code on a product's BOM page. Existing order numbers (e.g. RMI-0001) stay; change the prefix for new orders under
Settings (new installs use PO-).

## Qty required and Qty to issue

```
Qty required = Planned pcs ÷ 1,000 × Qty per 1,000 pcs × (1 + BOM wastage %)
Qty to issue = Qty required × (1 + Extra to issue %)      (Settings, default 10 %)
```

- **Store Manager** sees only *Qty to issue* — on the order, the issue form, the printouts and the Consumption tab — and never the extra %.
- **Admin and Plant Manager** see both *Qty required (BOM)* and *Qty to issue*.
- Each slip keeps the extra % in force when it was made; changing the setting affects new slips only.
- Pieces (poly bags, cartons) are rounded up to whole numbers.
- The printed order shows only *Qty to issue*, because it goes to the store.

## Consumption and reconciliation

The **Consumption** tab totals, for any date range, product, shift or machine: qty required, issued, returned,
waste and net consumed per material, plus slip-wise figures. Download as CSV (opens in Excel) or print.

Admins also see the **reconciliation** for Completed slips:

```
Standard  = good pcs × BOM per pc
Allowed   = standard × (1 + BOM wastage %)
Variance  = actual net consumed (issued − returned) − standard
```

Red = used more than allowed, amber = above standard but within wastage, green = at or below standard.
Each slip keeps the BOM rate it was made with, so changing a BOM later doesn't change old reconciliations.

## How the calculation works

```
Qty required = Planned pcs ÷ 1,000 × Qty per 1,000 pcs × (1 + Wastage % ÷ 100)
```

- **kg items:** enter kg per 1,000 pcs. This equals grams per piece (7.8 kg per 1,000 pcs = 7.8 g per pc).
- **pcs items** (poly bags, cartons): enter pieces per 1,000 pcs. For a 42-pc pack that is 1,000 ÷ 42 = 23.81. These are rounded up to whole numbers on the slip.

The BOM screen shows the BOM weight per piece next to your standard weight, so you can spot a typing mistake.

## Install as an app on phone, PC and Mac

The app installs from the browser — no app store needed. Each device gets an **RM Issue** icon and the app opens
in its own window, like any installed app. Everyone sees the same live slips and BOMs from the server.

| Device | How to install |
| --- | --- |
| Android | Chrome → ⋮ menu → **Install app** |
| iPhone / iPad | Safari → Share → **Add to Home Screen** |
| Windows PC | Chrome or Edge → install icon (⊕) in the address bar → **Install** |
| Mac | Safari → File → **Add to Dock**, or Chrome → install icon (⊕) → **Install** |

The app also has an **Install app** page in its menu with these steps for the device you're on.

**Installing needs the app to be online at an `https://` address** (see "Run it online" below). Phones and other
computers can't install it from a plain `http://192.168…` office-network address — browsers only allow that for
`localhost` on the server computer itself.

## Run it on an office computer (simplest)

1. Install **Node.js 18 or newer** from https://nodejs.org.
2. Download this folder, open a terminal in it and run:
   ```
   npm install
   npm start
   ```
3. The first start prints the admin username and a random password in the terminal. Write them down.
4. Open http://localhost:3000 on that computer. Other PCs on the same network open `http://<that-computer's-IP>:3000`.
5. Log in as admin → **My password** to change it → **Users** to add staff logins → **BOM master** to enter your BOMs.

To set the first admin password yourself, start it with `ADMIN_PASSWORD=yourpassword npm start`
(on Windows PowerShell: `$env:ADMIN_PASSWORD="yourpassword"; npm start`).

## Run it online for free (access from anywhere)

| Part | Service | Free plan |
| --- | --- | --- |
| Database (BOMs, slips, users) | [Neon](https://neon.com) Postgres | 1 GB storage, does not expire |
| App | [Render](https://render.com) web service | sleeps after 15 min idle; first open then takes about a minute |

1. Neon: create a project, copy its **connection string** (starts with `postgresql://`).
2. Render: **New → Web Service** → this repo → Build `npm install`, Start `npm start`, Instance **Free**.
3. Environment variables: `DATABASE_URL` = the Neon connection string, `ADMIN_PASSWORD` = your first admin password.

With `DATABASE_URL` set, the app stores everything in Neon, so nothing is lost when Render restarts or sleeps.
Without it, the app uses a local file (`data/app.db`) — fine on an office computer, but not on Render's free plan.

## Backups

Admin → **Settings** → **Download backup** saves the whole database (BOMs, slips, users) as one JSON file. Do this every week.

## Files

| File | What it is |
| --- | --- |
| `server.js` | Server, login and all calculations |
| `db.js` | Database: Neon/Postgres when `DATABASE_URL` is set, else a local file |
| `render.yaml` | Optional one-click Render setup (free plan) |
| `public/app.js` | The screens (slips, BOM master, users, settings) |
| `public/print.html` | Printable production order |
| `public/print-move.html` | Printable issue slip / return slip |
| `inventory.js`, `public/inventory.js` | Purchase & Inventory (server, screens) |
| `production.js`, `public/production.js` | Production and Finished Goods (server, screens) |
| `public/print-inv.html` | Printable PO, indent, GRN, roll labels, delivery challan, production report, QC report, bale labels, shift report, DO |
| `process.js` | Approvals, process setup, gate entry, bill match, QC report, planning and shift allotment (server) |
| `floor.js` | Production report window, packing report, manual packing, sorting, C grade check, scrap, bales, consumption, stock as on date (server) |
| `sales.js` | Sales order → PI → loading → invoice → payment → DO → dispatch (server) |
| `public/process.js` | The screens of all of these |
| `public/logo.png` | Company logo printed on the slip |
| `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` | What makes it installable as an app |
| `data/app.db` | Local database file when running without `DATABASE_URL` (not in Git) |
