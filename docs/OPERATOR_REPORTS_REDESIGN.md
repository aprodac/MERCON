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

## Phase 2 + 3 — done (18 Nov, second pass)

Owner asks: preview before every download; reports hub and entry forms in the app's own look
(like Create trip); dropdowns instead of chips; the truck picker shows the truck photo and,
quietly, its driver; less scrolling.

| Area | Change |
|---|---|
| Preview | `ReportPreview.tsx`: full-screen sheet with the file's real columns and rows (first 200), a tab per sheet, then Download Excel → share sheet. API: `POST /report-templates/:id/preview` and `/standard/:source/preview` return `sheets`; `GET /reports/delays/transit/export` and `/reports/profit/:kind/export` take `?preview=1` and return the built workbook read back (`workbookPreview.ts`), so the preview is exactly the file. |
| Reports hub | Dark "yesterday" card (trips, on-time bar, late / avg / worst) with two quick buttons: Trip sheet · All customers and Delay report, each straight to its preview. To-fix strip. Trip sheets / Delays / Profit as white sections with icon tiles and status cues. |
| Trip sheets | Create trip layout: Customer, Sheet, Period, Day and Layout as dropdowns; trips + total in the bottom bar; "Preview & download". |
| Delay / Profit / Fuel log | Shared kit `reportUi.tsx` restyled: cool grey page, white 16-radius cards, filters as grey dropdown fields (coral when set), table without column letters, pill tabs, no MERCON letterhead or shouting labels. |
| Fuel / Cost / Maintenance forms | Create trip measurements (`formUi.tsx`): white header + subtitle, compact sections, bottom bar with the money summary. Every choice is a dropdown: truck (`TruckField`: photo, plate, type, driver photo + first name), cost type, part, status, payment, Day + Time. Short lists open without a search box. |
| Fixes found on the way | `DriverAvatar` re-render loop in the web build (unstable image source / handlers); CORS did not allow the app's `X-Client` header (web build only — phones don't do CORS). |

Checked in the web build at phone size against a local API with sample data; the share sheet
itself only exists on a phone, so the last step (WhatsApp / Files) needs a device test.

## Columns + orange design — done (20 Nov)

Owner asks: choose the columns in the daily / monthly report; use the orange-header Excel design
from the web dashboard.

| Area | Change |
|---|---|
| API | `POST /report-templates/standard/:source` and `/preview` take `columns` (field keys, kept in that order). Unknown or internal keys (driver payout, balance) are dropped, and none left is a 400 `NO_COLUMNS`. |
| Excel | The Mercon sheet uses the web's `exportExcelTable` design: title, subtitle, MERCON-orange (`#E8450F`) header with white bold text, zebra rows, light borders, money as `SAR`, a totals row (trips), frozen header, filters, landscape fit-to-width. The web's standard export gets the same look. |
| App | The Mercon sheet is the first (default) trip-sheet layout. A **Columns** field under Layout opens a checklist (All / Basic / None). The choice is kept on the phone and used by the Reports hub's quick "Trip sheet · All customers" too. Uploaded layouts keep their own columns. |

## Next

1. Device test on iPhone + Android: preview → Download → share sheet; dropdown sheets; keyboard
   over the litres / amount fields.
2. Costs list (`/costs`): show the truck photo on each row (same `images=1` links).
3. Profit reports: a customer filter (API change).

## Open questions for the owner

1. Should the all-customers trip sheet be **one sheet** (current: all rows together, with a
   Customer column) or **one tab per customer** in the same file?
2. Do statement/rates also need a shared layout? Today a shared layout is used for trips only.
