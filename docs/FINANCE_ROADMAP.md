# Finance & Accounting — Gap Plan

Owner ask (26 Nov 2026): "find what all are missing in finance and accounting … sales return and
stuff like that … features and UI/UX that make their life easier". This is the build plan from that
review. Status markers: ⬜ not started · 🔄 in progress · ✅ built (verified in code).

Track progress here **and** in `PROGRESS.md` (Rule 0.5).

---

## Phase 1 — Fix the dead ends (the app tells users to do things it can't do)

| # | Item | Status |
|---|---|---|
| 1.1 | **Sales return → customer credit → refund.** Credit notes work on *paid* invoices too; whatever the invoice no longer owes becomes customer credit that can be **refunded** (Dr receivable / Cr bank) or **used on another invoice** of the same customer. Credit notes & refunds list page, customer statement shows credit notes and refunds. | ✅ 2026-11-26 |
| 1.2 | **Reverse a recorded payment** (invoice payments and bill payments). Reversal = void the payment's journal entry (mirror entry posted), remove the payment, restore balance and status; reason required, kept in the activity; blocked while the bank line is reconciled. | ✅ 2026-11-26 |
| 1.3 | **Supplier debit note / purchase return** on bills (mirror of credit notes: Dr payable / Cr expense / Cr VAT input), with supplier credit that can be used on the next bill or received back as a refund. | ✅ 2026-11-26 |
| 1.4 | **Bill detail page** (like the invoice record): activity, accounting tab, supplier invoice attachment, VAT rate per line. | ✅ 2026-11-26 (VAT stays per bill, not per line — see note) |

## Phase 2 — Receivables that match how customers really pay

| # | Item | Status |
|---|---|---|
| 2.1 | One customer receipt split across several invoices (oldest first, or by hand). | ✅ already existed — "Collect payment" sheet (invoice → Record payment): one amount, oldest first; missed in the first review |
| 2.2 | Overpayment becomes customer credit instead of being rejected. | ✅ 2026-11-26 — extra kept as a customer advance in the same step |
| 2.3 | Write-offs: bad debt and small differences (bank charges, rounding) with a configured account. | ⬜ |
| 2.4 | Debit note (charge more after issue — waiting time, detention); ZATCA debit-note type. | ⬜ |
| 2.5 | Refund of an unapplied customer **advance** (same refund flow as 1.1). | ✅ 2026-11-26 — refund / money back on any advance, and undo a use |
| 2.6 | Customer credit limit with a warning on new trips / invoices. | ⬜ |
| 2.7 | Customer and supplier opening balances (go-live figures). | ⬜ |

## Phase 3 — Payables

| # | Item | Status |
|---|---|---|
| 3.1 | Pay several bills in one payment run. | ✅ already existed — "Pay bills" sheet (Payables / AP ageing → select bills → Pay); missed in the first review |
| 3.2 | Supplier statement (mirror of customer statement). | ⬜ |
| 3.3 | Approval limit: Operator drafts, Admin approves above a set amount (backend + UI). | ⬜ |
| 3.4 | Recurring bills (rent, insurance) and recurring invoices (monthly dedicated-truck contracts). | ⬜ |
| 3.5 | Turn a pending expense into a bill / one "Spend" inbox so bills vs expenses is not a guess. | ⬜ |

## Phase 4 — Banking

| # | Item | Status |
|---|---|---|
| 4.1 | Bank statement import (CSV / Excel) with auto-match in reconciliation. | ⬜ |
| 4.2 | Post-dated cheques received / issued with maturity alerts. | ⬜ |
| 4.3 | Petty cash and driver out-of-pocket claims (reimbursement). | ⬜ |
| 4.4 | Quick bank-charge entry. | ⬜ |

## Phase 5 — Accounting depth

| # | Item | Status |
|---|---|---|
| 5.1 | Fixed assets register + monthly depreciation posted to the ledger (trucks, trailers). | ⬜ |
| 5.2 | Recurring / template journal entries (accruals). | ⬜ |
| 5.3 | Budgets vs actuals. | ⬜ |
| 5.4 | Cost centres / tags on lines (branch, contract) in the P&L. | ⬜ |
| 5.5 | Exchange rates and FX gain/loss for non-SAR documents. | ⬜ |

## Phase 6 — UX that saves time

| # | Item | Status |
|---|---|---|
| 6.1 | Finance home (`/finance`): cash, receivable/overdue, bills due this week, unbilled trips, VAT due, to-do list. | ⬜ |
| 6.2 | Bulk actions on invoices/bills (issue, send, export, mark paid). | ⬜ |
| 6.3 | Month-end billing: invoice unbilled trips for many customers at once. | ⬜ |
| 6.4 | PDFs for payment receipts, refund and payment vouchers. | ⬜ |
| 6.5 | Excel export on every finance list and report. | ⬜ |
| 6.6 | "Why can't I?" errors carry the fix as a button (e.g. Void blocked → Reverse payments). | ⬜ |
| 6.7 | Real email sending of invoices/reminders with the PDF attached; scheduled overdue reminders. | ⬜ |
| 6.8 | Same flows in the operator app (credit notes, refunds, payment reversal). | ⬜ |

---

## 1.1 design — Sales return & refund (built)

**Accounting.** A credit note always posts Dr revenue · Dr VAT output · Cr receivable (unchanged).
What it does to invoices is now tracked separately as *applications*:

- On issue, the note is applied to its own invoice up to what that invoice still owes. The rest is
  **customer credit** (`CreditNote.remaining_amount`) — the receivable account carries it as a credit
  balance for that customer.
- **Use on another invoice** (`CreditNoteApplication`): lowers that invoice's balance. No journal
  entry — it is receivable against receivable for the same customer.
- **Refund** (`CustomerRefund`): Dr receivable / Cr bank or cash. Voiding reverses the entry and
  puts the credit back.
- A credit note can't take back more than its invoice's total minus earlier credit notes on it.
- Voiding a credit note needs its refunds voided first (a button for that is next to it); its
  applications are removed automatically and each invoice gets its balance back.

**Schema** (migration `20261128130000_credit_note_refunds`): `CreditNote.applied_amount`,
`refunded_amount`, `remaining_amount`; new `CreditNoteApplication`, `CustomerRefund`. Existing
issued credit notes are backfilled as fully applied to their own invoice, so nothing changes for
them.

**API** (`/invoices`, Admin + Operator, finance module):
`POST /:id/credit-notes` (now also on Paid invoices) · `GET /credit-notes?open_credit=1&customer_id=`
· `GET /credit-notes/:noteId` · `POST /credit-notes/:noteId/apply` · `DELETE
/credit-applications/:applicationId` · `POST /credit-notes/:noteId/refunds` · `GET /refunds` ·
`POST /refunds/:refundId/void`.

**UI upgrade (26 Nov, per `docs/finance-redesign/DESIGN.md`).** Credit note record page
`/finance/credit-notes/:id`; list on the §4.0a shell with export, "New credit note" picker and keyboard
keys; credit spread over several invoices oldest first; AlertDialog confirmations showing the reversing
entry; printable refund voucher.

**Web.** Credit note sheet shows how much comes off the balance and how much becomes customer credit;
invoice record lists each note with Refund / Use on invoice / Void and its refunds; an invoice with a
balance shows the customer's available credit with "Use"; new page **Sales → Credit notes &
refunds** (`/finance/credit-notes`); customer statement shows credit notes and refunds.

## 1.3 + 1.4 notes (built 26 Nov)

- **Supplier credit** (`SupplierCredit`, `DN-` numbers): Dr payable · Cr each line's cost account · Cr VAT
  input. Comes off its bill first, rest is supplier credit → use on another bill of the same supplier
  (same provider, or same payee name when there is no provider) or record money back (`SupplierRefund`,
  `SR-`, Dr bank · Cr payable). Counts in the VAT return as a negative purchase adjustment.
  `Bill.credited_amount`; bill balance = total − paid − credited (bill payments and advance applications
  now subtract it too). A bill with credit on it can't be voided until the credit is taken back.
- **Bill page** `/finance/bills/:id`: status bar, lines with accounts, totals (paid / credited), supplier's
  invoice number + attachment (`Bill.supplier_ref`, `Bill.attachment_url`, editable at any status),
  payments with reverse, supplier credits, balance hero, journal, activity (`GET /bills/:id/activity`).
  Approve / Record payment / Supplier credit / Void with confirmations.
- `GET /bills?status=unpaid|overdue` now works (the advance apply sheet already asked for `unpaid` and failed).
- **Not done — owner decision:** VAT per bill *line*. Bills keep one VAT amount; changing that touches
  bill create/approve maths and every existing bill. Supplier credit lines do carry their own VAT rate.
- Migration `20261128140000_supplier_credits`.

## 2.2 + 2.5 notes (built 26 Nov)

- **Overpayment:** the Collect payment sheet no longer blocks an amount above the open invoices: "Keep
  the extra as an advance" (on by default) records the invoices' payments and a customer advance for the
  rest from the same bank deposit (Will post shows Dr bank · Cr AR · Cr customer advances).
- **Advances:** `POST /advances/:id/return` — refund a customer's unused advance (Dr customer advances ·
  Cr bank) or record a provider / employee paying one back (Dr bank · Cr their advance). Stored as an
  AdvanceApplication with no document (no schema change); counts as used.
  `POST /advances/applications/:id/reverse { reason }` — undo a use on an invoice / bill (contra entry
  reversed, document owes again) or a refund. Uses inside a driver pay settlement are undone by voiding
  the settlement. Advance void now says how to get unstuck. Advance page: "Refund to customer" /
  "Money back" button, ⋯ → Reverse on each use, status bar shows the right step, use links open the
  invoice / bill page.

## Audit fixes (2 Dec)

- Chart of accounts live balance now counts voided entries with their reversals (it showed a voided
  invoice's receivable as minus its total).
- Invoice issue runs the books' checks (`checkInvoiceIssuable`) before the invoice goes to ZATCA.
- Trip extra charges (waiting, labour, extra stops…) are billed as lines under each trip, ticked by
  default and can be left off per charge (web + operator app; `InvoiceLine.tripChargeId`).
- Open: 2027 accounting periods are created by hand.
