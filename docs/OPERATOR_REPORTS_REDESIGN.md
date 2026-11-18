# Operator app — reports redesign plan

Owner ask (18 Nov 2026): reports in the operator app are broken. Downloading the daily trip
sheet says to add a template on the web, even though one template serves every company. Any
report must work for one company **or all companies**. Redesign the reports area properly.
Fuel entry and the other entry forms come after.

## What was wrong (root cause)

- The single template is saved as a **shared** format (`ReportTemplate.customerId = null`).
- `resolveRun` in `reportTemplateController.ts` refused to fill a shared format for a date
  range: *"A shared format can only be filled from an invoice"* (HTTP 400). That covers the
  daily and monthly sheets.
- The phone hid that reason. Every failure showed *"Couldn't make the file. Check the layout
  on the web."*
- The web had the same rule and disabled Download on shared layouts.
- No endpoint could build a sheet for **every** customer. `customerId` was required
  everywhere, even though `fetchTripRows` already supported running without one.

## Phase 1 — done in this change

| Area | Change |
|---|---|
| API `POST /report-templates/:id/generate` | Shared trips layout + date range now fills for `customerId` in the body, or for **all customers** when none is sent. A customer's own layout still runs only for that customer. |
| API `POST /report-templates/standard/trips` | `customerId` optional (none = all customers). Statement and rates still need a customer (400 `NO_CUSTOMER`). |
| API `POST /report-templates/summary` | `customerId` optional. With none, it returns the trip count and total for the whole company. |
| Operator app `/report-sheets` | Rebuilt as **Trip sheets**. Customer defaults to **All customers**. Periods are Today / Yesterday / Pick a day / This month / Last month. One big **Download Excel** button uses the best layout: the customer's own, then the shared one, then Mercon standard. Other layouts sit underneath. Statement only shows once a customer is picked. Shows the trip count and SAR total before download. Warns when the period has no trips. |
| Operator app errors | `reportError()` decodes the server's JSON message from the binary response, so the toast says what actually failed (module off, signed out, no connection, the server's message). |
| Operator app `/reports` | Trip sheets shelf moved to the top. Removed the "layouts are uploaded on the web" footer. |
| Web Customer › Excel exports | Shared **trips** layouts can now be downloaded for a period (they fill with that customer's trips). |
| Test | `npm run test:shared-trip-sheet` (needs `DATABASE_URL`): one customer, all customers, standard export, statement still needs a customer. It fails on the old code with the exact production error. |

## Phase 2 — reports hub redesign (proposed, not built)

Goal: one tap to the file people actually send, every day.

1. **Quick downloads on top of `/reports`.** One row: *Yesterday's trip sheet · all
   customers* and *Today so far*, each with its own Download button. The share sheet opens
   without going through a second screen.
2. **One filter bar for every report.** Customer (All / one), Period, and where it applies
   Driver / Truck. The selection is kept when moving between Trip sheet, Delays and Profit,
   so "JDL, last month" is picked once.
3. **Same "file card" everywhere.** Count, total, layout name and one Download button. The
   delay and profit screens get the same card as Trip sheets, so every download looks and
   behaves the same.
4. **Delay and profit reports per customer.** The delay report already filters by
   `customer_id` (`transitDelayReport.ts`), so that part is UI only. The profit reports are
   per customer / truck / route but don't take a customer filter yet. That needs an API change.
5. **Leaner hub.** Today it fires 6 queries on open (transit ×2, profit, unpriced, fuel
   overview…). Load the "glance" card first and the cues lazily, so the screen opens fast
   on a weak connection.
6. **Hub states.** Clear empty, offline and module-off states instead of blank cards.

## Phase 3 — entry forms (fuel, cost, maintenance)

The owner says the fuel entry UI/UX is broken too. Needed before starting: **screenshots or
a short list of what goes wrong** (layout broken on a given phone? keyboard covering fields?
save failing? wrong totals?). From the code, `FuelAddScreen`, `CostAddScreen` and
`MaintenanceAddScreen` share `features/costs/formUi.tsx`. Fixing that shared kit (keyboard
handling, field sizes, sticky save bar, validation messages) fixes all three forms at once.
Then go through each form.

## Open questions for the owner

1. Should the all-customers trip sheet be **one sheet** (current: all rows together, with a
   Customer column) or **one tab per customer** in the same file?
2. Do statement/rates also need a shared layout? Today a shared layout is used for trips only.
