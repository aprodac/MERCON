# Operator app — UI / UX upgrade plan

Owner, 21 Nov: "an overall UI and UX upgrade — UX from Lazin's responses and where
else we need it; UI where it is slop / average. Trip details is the best balanced."

Status (21 Nov, branch `ilan`): **phase 1 built · phase 2 built · phase 3 built for Trips, Drivers, Vehicles, Monthly sets · phase 4 started (bottom bar labels, nested buttons on trip / driver / truck cards)**. Not yet shown to Lazin or in a build.
Before screenshots (Expo web, local test data): `docs/screenshots/2026-11-21-ui-audit/`.

---

## What Lazin keeps telling us (UX)

From his ~25 requests since 11 Nov (WhatsApp, request log):

| Pattern | Examples |
|---|---|
| Too many hops for one job | Check time → go to Notifications to send it (#9164); save → back to list → open next (#10092); Check stop times inside To do (#9933) |
| Wording that alarms or confuses | "Trips to forward" (#10076), "truck isn't sending its location" / "1h ago" on the customer page (#9888–9901), "Starting late" next to "Started 18:11" |
| He changes his mind once he uses it | no auto-jump (#10055) → auto-jump (#10092) |
| What matters first | Monthly / Extra as the main block, alerts on top (#9642); old trips out of the way |
| Drivers struggle | install link (#9297), "Always" location (#9294), Finish blocked (#9570) |

**Rules that follow**

1. *Finish the job where you started it.* The next step is one tap away on the same screen.
2. *Plain words, no alarm.* Say what to do ("Photos to send"), not system state.
3. *Show before polishing.* A TestFlight / screenshot round with Lazin before a flow is final.
4. *Now first, old later.* Anything stale folds away; it never tops a live list.
5. *One warning, not fourteen.* Summaries instead of the same red line on every row.
6. *Show, don't describe* (owner, 21 Nov: "less descriptions, good visual cues fully"). Every
   card is read at a glance:
   - **faces**: driver photo with the customer's logo on its corner (as Check timestamp /
     Notifications already do) — never a name in a sentence where a face fits;
   - **tags with icons** for what a trip *is*: Monthly / Extra, 10 h / 12 h duty, Round trip /
     One-way, truck size, 3PL — one `TripTag` look everywhere;
   - **time as a visual**: clock chip ("18:11"), "in 20 min" / "40 min late" as a coloured pill,
     a progress bar for stops done, a ring for on-time %;
   - **one line of text at most** under a title; no explanatory sentences on cards or sheets
     (help text only in empty states).
   Phase 1 kit gets `Faces`, `TripTag`, `TimeChip`, `ProgressDots`; phases 2–4 apply them.

## Where the UI is average (audit, 21 Nov)

Measured in `frontend/mobile-app/operator-app/src`:
- **31 files** define their own `INK` / `MUTED` colours; ~25 near-identical greys in use.
- **Two status palettes**: `TONE` (trip details) and `PILL` (notifications) — same meaning, different colours.
- **Headers differ**: icon tile only on titles listed in `pageCues` (Reports, Monthly sets… have none);
  Transit times draws its own centred header; ☰ vs ← chosen per screen.
- **Lists**: Drivers / Vehicles are tall cards with mostly empty grey boxes (≈3 per screen);
  every driver row repeats "Not ready · not logged in".
- **Status words differ** per screen ("Not started — past start time", "Starting late", "34 d 0 h late").
- **Nested buttons** (tap inside a tappable card): `home/LiveTrips.tsx:299`, `CustomerOverflowMenu.tsx:68` —
  can fire the wrong action on a phone.
- Good references: **Trip details** (hierarchy, one job per card, bottom action bar) and
  **Reports / Delay report** (dark summary card, ring, table + download).

---

## Phases

### Phase 1 — Design system (foundation) ← now
`operator-app/src/ui/`, modelled on trip details:
- `tokens.ts` — the colours (ink, muted, faint, line, page, surface, brand orange, WhatsApp green),
  **one tone palette** (red / amber / green / blue / gray / violet / sky: bg · fg · dot),
  radius, spacing, type scale. `TONE` and `PILL` read from it.
- Components: `StatusPill`, `Card`, `ListRow` (compact: leading avatar/icon, title, sub, trailing),
  `SectionLabel`, `EmptyState`, `BottomBar` (fixed action bar like trip details), `Screen`
  (safe area + `AppTopBar` + standard padding).
- `AppTopBar`: every page gets its icon tile (Reports, Monthly sets, Transit, Delay report, …).
- `/ui-kit` (dev builds only): every component on one page, for review and screenshots.
- No screen redesign yet — only shared pieces and the header; existing screens keep working.

### Phase 2 — Lazin's daily flows
1. Check timestamp → send (done 21 Nov; polish with the kit).
2. Photos to send: open, choose, send, next — on one screen. ✅ 21 Nov: Send opens the WhatsApp sheet directly; next set / next trip one tap after.
3. Delayed / not started trip: see it → write the reason → tell the customer. ✅ 21 Nov: Notify asks the reason first when none is logged (on the last stop reached — the API takes a reason only on a reached stop), then the message opens with it filled in; new ETA filled from the truck's position when known.

### Phase 3 — Lists
Trips (Now: stale trips into "Needs cleanup"; one status vocabulary), Drivers (compact rows,
one "14 drivers haven't installed the app" summary), Vehicles (compact rows), Monthly sets
(empty state, picker label, no disabled hero button), Notifications.

### Phase 4 — Navigation & consistency
Bottom nav labels; ☰ only on top-level pages, ← on pages opened from another; fix nested buttons.

### Phase 5 — Driver app
Big buttons, fewer words, the "Always" location step, clearer install / update.

Each phase: screenshots (Expo web) in `docs/screenshots/`, Lazin sees it before it is final,
then an operator build.
