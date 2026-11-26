# Plan — Check timestamp auto-next + iMile delay report mockup

Status: **§1 built 2026-11-21 (branch `ilan`)** — §2 (iMile report mockup) still a plan.
Source: Lazin, 21 Nov 17:52 — team group #10091 (video), #10092, #10093 (voice notes).
Builds on release #391 / operator build 160 (Check timestamp: first flow back).

---

## 1. Check timestamp: go to the next screenshot after a save (#10092)

### What he said
Build 160 works ("the UI is ready"), but after he sets a time and saves, the sheet
closes back to the trip's list and he has to tap the next one. He wants it to move
to the next photo automatically.

This reverses #10055 (20–21 Nov: "once we save one the next opens automatically —
confusing which one we are doing"). The confusion then came from the old runner
jumping **trip after trip** with no sense of position; build 160 now has the
numbered boxes at the top of the sheet, so position is always visible.

### Behaviour to build
1. **Within one trip:** Save (and Mark as repeat, Remove) opens the trip's **next
   unchecked** screenshot in the same sheet, in send order, wrapping to earlier
   unchecked ones. The numbered boxes show ✓ on the one just saved and highlight
   the new one. A short green line under the boxes says what was saved
   ("✓ #2 saved · Load 20:08 · Muhayil").
2. **Last one on the trip:** the sheet closes back to the trip page; the bottom bar
   shows "All checked on TRP-… · Next: <customer> TRP-… · N" (already built).
   The next **trip** still opens only when he taps it — no trip-after-trip jump.
3. **Save & send:** after the WhatsApp share sheet closes, reopen the check on the
   next unchecked screenshot (same rule), so checking and sending stay one flow.
4. He can still tap any box to jump, or close the sheet to stop.

### Code (operator app)
- `src/features/trips/details/components/DutyTimeline.tsx`
  - `DutyReview.finish()` — instead of `onClose()`, call `onNext(rest)`-style
    advance: compute the next unchecked id after the current one (rows after it,
    then before it); if none, `onClose()`.
  - Keep `onSaved` (bottom-bar / list "saved" line) and add the saved line inside
    the sheet under the boxes.
  - Rows/queue must refresh after `onDone()` reload so the saved one shows ✓ —
    advance on the queue we hold, not on stale `rows`.
- `src/features/trips/details/TripDetailsScreen.tsx`
  - After the share sheet closes (`sendLogEntry` flow), re-open the review on the
    next unchecked send via `setReviewAsk({ doc })` if any are left.
- Update `docs/screenshots/…` and `PROGRESS.md`.

### Small fix seen in his video (#10091)
After **Remove** on #1 the bar said "#1 saved · Screenshot removed" and the button
"Check #1 · 6 left" — numbers shift after a removal. Say "Screenshot removed"
without a number, and keep the next-button number from the current list.

### Test
- Trip with 5 sends, 1 checked: open → #2; Save → #3 opens; Save ×3 → sheet closes,
  "All checked · Next: …" bar.
- Tap box #5 from #2, save → goes to #3 (next unchecked), not #6.
- Remove #1 → next unchecked opens; labels have no stale number.
- Save & send → share sheet → next screenshot reopens.
- Photo trip (Shipa) behaves the same.

---

## 2. iMile daily delay report — UI mockup first (#10093)

### What he said (translation garbled)
"…prepare and show the UI for that S reporter of Start With email delivery
logistics?" — read as **start with the iMile Delivery Logistics report**: the
daily delay report (request list item 19), iMile first. He wants to **see the UI
before it is built**. Confirm with Lazin if the mockup misses.

### Mockup to make (no code yet)
Operator app, Reports → "Daily delay report", filtered to **iMile Delivery Saudi
Logistics**, one day:
- Header: date picker (default yesterday), customer chip (iMile), totals —
  trips, on time %, late count, average delay.
- One row per trip: trip no., truck plate, driver, route, **planned vs actual**
  loading / offloading time, **delay** (min, red over transit time), delay reason.
- Filters: driver / truck / route (same as the web Delay report).
- **Export Excel** in the web export design (orange header, frozen header).
- Uses existing data: `GET /reports/delays` and `/reports/delays/transit` (+ `/export`) + on-time % from
  the Profit reports work (17 Nov).

Deliver as 2–3 phone screenshots (Expo web, fake data) for the owner to forward.

---

## Order
1. Auto-next within a trip + Remove label fix → operator build.
2. iMile report mockup → owner / Lazin feedback → then build.
