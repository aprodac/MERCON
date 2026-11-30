# Linaul modules — plan (draft for owner review)

Status: **ideas only, nothing built.** Written 2026-11-25 from the current code.
Mercon and Linaul are separate deployments of the same code (separate apps,
servers, databases). Anything here must leave Mercon exactly as it is today.

## 1. What exists today

- **Module list**: `MODULE_KEYS` in `packages/shared-types/src/index.ts` (21 keys:
  dashboard, quotations, trips, drivers, vehicles, customers, locations,
  taxonomy, expenses, documents, reports, company-reports, report-builder,
  maintenance, third-party, invoices, aprodac-documents, learning, recycle-bin,
  finance, zatca).
- **Stored per deployment**: `Settings.enabledModules` / `hiddenModules`
  (singleton row, one per database). Edited in the web page
  `/settings` → Module Governance (`ModuleGovernancePage.tsx`).
- **Enforced**: web nav + `RequireModule`; backend `requireModuleEnabled()` on
  finance, documents, expenses, invoices, maintenance, reports,
  company-reports, recycle-bin, zatca routes.
- **Gaps**
  1. Modules are whole pages only. Features *inside* a page (customer-app
     screenshot check, ICCES GPS, customer tracking link, duty trips, round
     trips, fuel log, vehicle P&L) can't be switched off.
  2. The **driver and operator apps ignore modules** — they show everything.
  3. The seed's `backfillNewModuleKeys()` turns every **new** key **on** in every
     database. Fine for Mercon, wrong for an optional Linaul-only module: it needs
     a "default off" list.
  4. Job/truck vocabulary is Mercon's (vehicle class `3-4 TON … 40 FEET`, line
     type `Single / Round / 10 h / 12 h duty` — `docs/TAXONOMY_DEFINITIONS.md`).
     A Linaul customer with tankers or tippers needs different lists
     (`Settings.taxonomyConfig` exists and can hold them).

## 2. Idea: business-type packs

At onboarding the superadmin picks **what kind of transport company** this is.
A pack is just a preset: which modules are on, which job types and truck types
appear in pickers, which units prices use. Everything stays editable afterwards.

| Pack | Typical company | Job types | Trucks | Pricing | Extra modules |
|---|---|---|---|---|---|
| **Contract / last-mile** (= Mercon today) | Carriers for iMile, JDL, e-commerce | Single, Round, 10 h / 12 h duty, multi-drop | 3–4 t, 5 t, 8 t, 10 t | Monthly + Extra, per trip / per day | Customer-app check, duty trips, customer tracking |
| **Long-haul FTL** | Intercity / GCC freight | Single, Round, return load | 20 t, 40 ft flatbed, curtain | Per trip, per ton, per km | Driver advances on the road, border/transit docs |
| **Container haulage** | Port ↔ yard ↔ warehouse | Import, export, empty return, shifting | Tractor + 20 / 40 ft chassis | Per move | Container no. + seal, port appointment, demurrage / detention clock |
| **Bulk / construction** | Sand, aggregate, cement, asphalt | Many loads a day on one site | Tipper, bulk trailer | Per ton, per load | Weighbridge tickets (gross/tare/net), site daily sheet |
| **Tanker** | Fuel, water, chemicals | Delivery, multi-drop | Tanker (litres, compartments) | Per litre / per trip | Litres loaded vs delivered, seals, ADR/hazmat docs |
| **Cold chain** | Food, pharma | Multi-drop | Reefer | Per trip / per day | Temperature log + alarms per trip |
| **Equipment rental** | Cranes, low-beds, forklifts | Hourly / daily hire | Crane, low-bed, forklift | Per hour / per day | Timesheets signed by the client, operator hours |

## 3. Idea: new module keys (grouped)

**Job types** (each adds its fields to Create trip, the driver flow and reports)
- `duty-trips` — 10 h / 12 h rounds of Load → Offload (exists, becomes switchable)
- `container-jobs` — container number, size, seal, port/yard, empty return, free-time clock
- `weighbridge` — gross/tare/net ticket photo per load, per-ton billing from net weight
- `tanker-jobs` — litres, compartments, seals, shortage at delivery
- `equipment-hire` — timesheet (start/stop/breaks), client signature, per-hour billing
- `cold-chain` — temperature readings per stop (driver entry or telematics)

**Trucks**
- `trailers` — trailer pool apart from tractors (today a trailer is fields on `Vehicle`)
- `tyres` — tyre positions, changes, cost per km
- `fuel-log` — exists under expenses; switchable on its own
- `vehicle-pnl` — exists; switchable on its own
- `telematics` — GPS provider per deployment (ICCES today; WASL / others later)

**Customers**
- `customer-app-check` — the iMile/JDL screenshot + check-timestamp flow (`DriverWorkflow.EXTERNAL_APP`)
- `customer-tracking` — the public tracking link (exists)
- `customer-portal` — customers log in to see their trips and invoices (new, would need an owner decision — no new roles without asking)

**Saudi compliance** (already partly here)
- `zatca` (exists), `naql-permits` (TGA trip/vehicle permits, operating cards), driver Iqama/licence expiry (exists in documents)

## 4. How it would be built (order)

1. **Module registry v2** in `shared-types`: each key gets a group, a label,
   `defaultOn` (Mercon-era keys true, new optional ones false), and which apps
   it affects. Seed backfill only turns on `defaultOn` keys → Mercon unchanged.
2. **Mobile apps read modules** (`GET /settings` already returns them) and hide
   tabs/actions for off modules; backend checks stay the real gate.
3. **Packs** = presets in `shared-types`; the Module Governance page gets
   "Apply pack" (fills modules + `taxonomyConfig` job/truck lists).
4. Make existing in-page features switchable (`duty-trips`,
   `customer-app-check`, `customer-tracking`, `fuel-log`, `vehicle-pnl`,
   `telematics`) — no schema change.
5. New job-type modules one at a time (each needs a migration → production
   change, so owner sign-off per module). Suggested first: `container-jobs` or
   `weighbridge`, whichever matches the first real Linaul customer.

Steps 1–4 need **no schema change**.

## 5. MMT (Maal Amal Mudun) — first Linaul client

Source: owner's PDF "MMT – Specific Modules" (MMT Operations Platform proposal,
Sept 2026, "Powered by Aprodac"). Tagline *Transport. People. Equipment.* — MMT
sells **multi-service orders**, not just trucks. Their customers in the mock-ups:
Othaim, SABIC, Red Sea Global, Ma'aden, Royal Commission, SEC. (The code's
"MTL" placeholder is assumed to be MMT — owner to confirm.)

| MMT screen (PDF) | What it needs | In the code today | Module key |
|---|---|---|---|
| **Create Order — multi-service** | One order → many services (Transport ×3, Equipment ×1, Manpower ×5); requested-by, **division**, order ref `ORD-OTH-2026-00921`; own fleet / 3PL per service; quotation picked per service; co-driver; live financial summary | Trips only (one trip = one transport job). Quotation pick, own/3PL, co-driver, billing − payout margin **exist** at trip level. No Order, no Equipment, no Manpower, no division | `orders` (new), `equipment-services`, `manpower-services` |
| **Order & multi-service ledger** | Orders list with child services/fulfilments, quotation / cost / margin per line, status per line | Trips list + vehicle/route P&L exist; no order grouping | `orders` |
| **Order details — service overview** | Services table with waybill no., arrived / unloading-finish times, operating cost, billing, margin; multi-stop route progress; documents tab; key dates | Trip detail has stops, timestamps, documents, financials — per trip, not per order | `orders` |
| **Service configuration & custom service types** | Catalogue (Transport, Crane, Manpower, Packaging, Courier, Loading/Unloading, Other) → service types → **custom specification fields** (dropdown / number / yes-no, required); fulfilment model (own team / 3PL / service provider); allowed operation types (Single, Daily, Monthly, Extra, Contract) | Taxonomy page (fixed lists: vehicle class, line type, billing type). No catalogue, no custom fields | `service-catalogue` |
| **Live trip changes** | Change destination mid-trip → distance / ETA / rate recalculated, change history, driver notified | Edit stops (operator app), ETA engine, driver push exist; no rate recalculation or change log | `live-changes` |
| **Waybill & execution documents** | Generated waybill (barcode, MMT letterhead) + delivery note; per-trip document checklist (signed DN, POD, driver/vehicle docs) with status and "request from driver" | `DocType.Waybill` exists, documents + POD photos exist; no generated waybill PDF, no per-trip checklist | `waybills` |
| **Driver availability & leave** | Week/month calendar of drivers × trips × leave; leave requests approve/reject; blocks assignment on leave | `DriverStatus` = Available / OnTrip / OffDuty / Inactive; availability conflict check on trip create exists; no leave records | `driver-leave` |
| **Finance (cover page)** | Trips → revenue & invoices → expenses → resources → costs/settlements → profitability | Finance, invoices, expenses, settlements, vehicle/route P&L **exist** | (existing `finance`, `invoices`, `expenses`) |
| Other hints | Branch switcher "Riyadh (Head Office)"; Reefer temperature (-18 °C) on trip; truck types Frozen Dyna, Flatbed, Reefer, Box, Tanker, Curtain side | `AssetType` = Flatbed / Reefer / Box / Tanker only; no branches; no temperature | `branches`, `cold-chain` |

**Suggested order for MMT** (each new table = migration = owner sign-off):
1. Module registry v2 + mobile apps respect modules (§4 steps 1–2) — no schema.
2. `driver-leave` — small, self-contained, MMT and Mercon-style ops both benefit.
3. `service-catalogue` (services, types, custom spec fields) — foundation for 4.
4. `orders` with Transport lines = existing trips; then `equipment-services` and
   `manpower-services` as new line kinds.
5. `waybills` (generated PDF + checklist), `live-changes`, `branches`.

## 6. Open questions for the owner

1. **MMT**: is the code's "MTL" placeholder MMT? Is the PDF the full scope, or
   are there more pages (it says "Finance module proposal" on the cover, but only
   operations pages are included)?
2. Which other companies are lined up for Linaul, and their type of work?
3. Should Mercon keep every current module on (assumed yes)?
4. Customer portal: wanted? (It touches the "three roles only" rule.)
