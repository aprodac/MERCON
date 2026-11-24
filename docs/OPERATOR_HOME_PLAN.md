# Operator app — Home plan

Owner, 22 Nov: "if you look at the page, it's just repetition" · "the page lacks life — maybe
one more colour was needed" · "fleet utilisation is not useful, use the profile pics".

Status: **plan** — the first cut is on `ilan` (ca99b07: section icons, Fleet = free to book,
Today chips removed). Not in a build (build 162 has none of it). Decisions below are the owner's.

---

## 1. Rule: one question per block

Home is read in a few seconds, many times a day. Every block answers **one** question, and no
fact appears twice. If a fact already has a home, a second block may only *link* to it.

| Question | Block |
|---|---|
| Is something on fire? | Emergency strip (only when open) |
| What must I do? | Needs you |
| How is today's plan going, per customer? | Today (Monthly & Extra) |
| Where are the trucks on the road? | Live trips |
| What can I book now? | Fleet |
| How did we do? | Yesterday (+ 7 days) |

## 2. Audit — Home as it is (build 162 + `ilan`)

| # | Block | Shows | Repeats |
|---|---|---|---|
| 1 | Greeting + "Live · updated" | name, date, data age | — |
| 2 | Emergency strip | an open driver emergency, Call / Handled | — |
| 3 | Needs you (4 dark tiles) | Check timestamp · Photos to send · Delayed · Expiring documents (+ Not started, No GPS… when present) | **Delayed** = Live trips → Late |
| 4 | Yesterday line | trips · % on time · late, bar | the Reports hub hero (fine — different page) |
| 5 | Monthly & Extra | Monthly: per customer done/total, state bar, **drivers' faces ringed by trip status**. Extra: **today's extra trips, one row each with status** | **Running trips again** (faces + status) = Live trips |
| 6 | Live trips | every truck on the road: map, route, next stop, driver, Open / Track | — |
| 7 | Fleet (`ilan`) | ring 2/12 working, % used, free-to-book faces, workshop / no-driver plates | (fixed: on-trip faces removed) |
| — | Assistant bubble (99+) | floats over the bottom-right of Live trips / Fleet | covers content |

**The real repetition is #5 vs #6**: a running Extra trip shows as a row in Extra *and* as a card
in Live trips; a running Monthly trip shows as a face in Monthly *and* as a card in Live trips.
#3 Delayed vs Live trips → Late is a smaller overlap (one is the to-do, one is the live view).

## 3. Target Home (top → bottom)

```
Good morning, Ilan                       Sun 22 Nov
● Live · updated just now

[ Emergency — only when open ]

🔔 Needs you                              All 12 to do ›
[ Check timestamp 5 ] [ Photos to send 2 ]
[ Delayed 1         ] [ Expiring docs 0  ]

🗓 Today · Sun 22 Nov                          Monthly sets ›
  Monthly  [JE] JDL   ███████░░  7/10   ● 2 on road · 1 to start
           [IM] iMile ████░░░░░  4/9    ● 3 on road · 2 to start
  Extra    6 today   ██░░░  2 done · 3 on road · 1 to start
  Starting soon  09:30 TRP-0341 Riyadh→Dammam  [face]   ← new, the only per-trip rows here

➤ Live trips  2                       Map · All on the road ›
  [ map card ] [ map card ] →

🚚 Fleet                                       All trucks ›
  ( ring 2/12 )  17% used today  [Today|Week|Month]
  Free to book  (faces) →
  Workshop · 1 [plate]   No driver · 1 [plate]

⏱ Yesterday  3 trips · 100% on time · 0 late ›     ← moves to the bottom: review, not action
```

Changes:
1. **Today (was Monthly & Extra)** shows *progress per customer* only — logo, done / total, one
   state bar, "2 on road · 1 to start". **No driver faces, no per-trip rows for running trips**
   (that is Live trips' job). Extra collapses to one summary row; tap → Trips (Extra).
2. **Starting soon** (new, inside Today): trips not started whose loading is in the next 2 h —
   time, ref, route, driver face, customer logo. The only per-trip rows in Today, and nowhere
   else on Home (late-to-start ones are already in Needs you → Not started, so they're excluded).
   Data: `inbox.scheduled` (already loaded, unused on Home).
3. **Live trips** unchanged — the one place for trucks on the road.
4. **Fleet** as on `ilan` — free to book only.
5. **Yesterday** moves to the bottom and gains the 7-day on-time strip (same as the Reports hub),
   tap → delay report. Morning review, not the first thing under the to-do.
6. **Assistant bubble**: smaller, docked above the bottom bar's right edge, and the page gets
   bottom padding so it never covers a card.

## 4. Colour — the "life" (owner: "maybe one more colour")

The brand is two colours: **orange** (actions) and **charcoal** (text, dark tiles). Home adds a
third, **blue**, for *live / moving*, and uses status colours only as small signals:

| Colour | Means | Where on Home |
|---|---|---|
| Orange `#FA634E` | do something | + button, links, primary buttons |
| Charcoal | text, Needs tiles | — |
| **Blue** `tone.blue` | live / on the road | Live trips icon + count, "on road" in Today, Fleet ring's on-trip arc, "% used" |
| Green | free / on time / done | Fleet free faces + arc, done segments |
| Red | late / emergency | Needs you icon, late pills |
| Violet | monthly | Today icon, Monthly label |
| Amber | needs attention soon | workshop, expiring |

Rules: one tinted icon tile per section heading (done on `ilan`); colour only on numbers / dots /
small fills, never on whole cards; Needs tiles stay dark so the to-do is the heaviest block.

## 5. Build order

1. **Today block** — strip faces and running rows from `BillingSplitCard`, Extra → one summary
   row; add **Starting soon** (model function + test: next 2 h, not started, not late).
2. **Yesterday** to the bottom + 7-day strip (reuse the Reports hub `Trend`, move it to a shared file).
3. **Assistant bubble** position / size; bottom padding.
4. Screenshots (Expo web, morning / midday / evening data) → owner + Lazin → then build 163.

Each step: typecheck, lint, Expo web screenshots, `PROGRESS.md`.

## 6. Owner's decisions (22 Nov) and what was built

- **Monthly & Extra: unchanged** ("perfect and needed"). **Live trips: unchanged.** §3 change 1 is dropped.
- **KPI cards** (Needs you): kept, design polished — each card has its own colour (Check timestamp sky,
  Photos green, Delayed red, Expiring amber): solid icon + soft corner glow while it has work, dimmed at 0,
  "2 now" pill when urgent. ✅
- **Starting soon**: yes — its own block after Live trips (`StartingSoon.tsx`, rule `startingSoon.ts` + test 6/6);
  a free truck with a trip coming says "Booked 10:32" in Fleet. ✅
- **Yesterday**: bottom, as "How we did" + the 7-day strip (shared `reports/WeekTrend.tsx`). ✅
- **Delayed**: keep both the tile and Live trips' Late chip. ✅
- Rest = balance: section icons, Fleet = free to book only, no Today chips, assistant bubble smaller (46 px) and nearer the edge. ✅

Home order now: greeting → emergency → Needs you → Monthly & Extra → Live trips → Starting soon → Fleet → How we did.
