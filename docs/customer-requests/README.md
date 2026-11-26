# Lazin’s requests — every fix and feature, with his words and screenshots

Everything Lazin asked for in the customer WhatsApp group (“Mercon Software discussions”, 14 Oct – 14 Nov 2026), plus the owner’s own notes from “Mercon history”. Each request has his messages (voice notes translated from Malayalam), the screenshots he sent, and where it stands.

**Last updated:** 15 Nov 2026. Phone numbers, email addresses and tracking links are removed from the quotes, and covered in the screenshots (a driver’s login, Gmail addresses, the customer’s phone).

## Where it stands

| Status | Count | Meaning |
|---|---|---|
| ✅ Done | 40 | Built. “Merged into dev” means not on production or phones yet |
| 🟡 Partly / not confirmed | 14 | Partly built, or built but never confirmed live |
| 🔴 Open | 7 | Not built yet |
| ❓ Waiting on us | 5 | Needs an answer or decision from us |

### Done this week (merged into `dev`, waiting for release)

| PR | What | Lazin’s messages |
|---|---|---|
| [#368](https://github.com/aprodac/MERCON/pull/368) | Check stop times: Remove keeps the stop, Load stop placed next to its stop, duty numbers in order | B11, B12 (#9579, #9581) |
| [#369](https://github.com/aprodac/MERCON/pull/369) | Driver app: company + transit time · Third-party trips: partner link, Add their update, 3PL quiet to-do | A18, A19, F1 (#9571–72, #9380, #9504) |
| [#370](https://github.com/aprodac/MERCON/pull/370) | Operator app: third-party driver name / phone / truck shown again | F1 |
| [#371](https://github.com/aprodac/MERCON/pull/371) | Create trip: Load or Offload at each added stop | D15 (#8135) |

**To reach Lazin:** release `dev` → `main` (server + web), then upload a new **operator** build and a new **driver** build (the driver build also carries the Iqama label, A16). Android goes through closed testing, 2–3 days.

### Still open, most important first

1. **A15** “Finish TRP-0308 first” and **B13** trips stuck in Check stop times — need the production query (`prod-diagnosis.sql`) output.
2. **B9** One Check-timestamp flow for every customer.
3. **B10** Share to WhatsApp sends only the photo — need Lazin’s phone and build.
4. **C4** JD-style report export.
5. **A17** Location “Always” — decision.
6. **D3** on-time from actual loading, **C5** iMile tracking link, **B5** seconds wheel, **A8** add-stop position.

Questions waiting on us: **E7** testers, **C3** monthly expenses split, **C6** monthly-extra type, **E3** Farman Ali.

---

## A. Driver app — trip flow

| # | Request | Status |
|---|---|---|
| [A1](#a1) | Round trips: the return leg won’t close | ✅ Done |
| [A2](#a2) | Return loading at Najran marked done overnight before any photo | ✅ Done |
| [A3](#a3) | Nouman: “Arrived” does nothing / photo screen missing | ✅ Done |
| [A4](#a4) | Customer-app (iMile / JDL) flow | ✅ Done |
| [A5](#a5) | One flow: “Idea 1 · next stop” with Arrived on top | ✅ Done |
| [A6](#a6) | Grey out Arrived once tapped | ✅ Done |
| [A7](#a7) | Say Load / Offload instead of Pickup / Drop-off | ✅ Done |
| [A8](#a8) | “Add a stop” should ask after which stop | 🟡 Partly / not confirmed |
| [A9](#a9) | The same flow for every company | ✅ Done |
| [A10](#a10) | Screenshots / Finish landing on the wrong trip | ✅ Done |
| [A11](#a11) | 10 h / 12 h duty trips as rounds of Load → Offload | ✅ Done |
| [A12](#a12) | “Add stop” → send screenshot does nothing | 🟡 Partly / not confirmed |
| [A13](#a13) | Local Riyadh trips: book as duty, not round trip | ✅ Done |
| [A14](#a14) | Umair can’t finish his duty trip | ✅ Done |
| [A15](#a15) | “Finish TRP-0308 first” blocks the next trip | 🟡 Partly / not confirmed |
| [A16](#a16) | Login label: “Password or Iqama number” | ✅ Done |
| [A17](#a17) | Location permission “Always” | ❓ Waiting on us |
| [A18](#a18) | Show the driver which company’s load it is | ✅ Done |
| [A19](#a19) | Show the driver a short transit time | ✅ Done |
| [A20](#a20) | See each driver’s app version | 🟡 Partly / not confirmed |
| [A21](#a21) | Hours remaining and date on the next-stop card | 🟡 Partly / not confirmed |
| [A22](#a22) | “This trip is already finished” on Start (TRP-0092/0093) | 🟡 Partly / not confirmed |

### A1

**Round trips: the return leg won’t close** — ✅ Done  
<sub>Messages: #755–765, #872–873</sub>

**What he asked:** On round trips (Shahbaz, Nouman, TRP-0038) the return leg could not be finished; at Khamis the app jumped back to “Picking up at Khamis”.

**In the chat:**

> **Lazin** · 2026-10-18 · #755: 🎤 “Assalamu Alaikum brother, today, man, that application is not getting approved; it's not getting completed. I went there and it got approved from there, and I came back. When I brought the return from Najran, it is not getting approved here now; it's not completing.”  
> **Lazin** · 2026-10-18 · #758: 🎤 “Three of them are done in this, and now that I have reached Khamis, it is not getting marked as done there. Three are already completed from here, that is done. Khamis to Najran was done, that went fine. And”  
> **Lazin** · 2026-10-18 · #759: 🎤 “Look, this is for the driver named Shahbaz. When he clicks on final upload and verify from Najran to Khamis, it is again showing 'Picking up at Khamis Mushait' from the beginning. Then he clicked on everything at the end and somehow uploaded it. But there is some issue shown there, please check what it is.”  
> **Lazin** · 2026-10-18 · #760: 🎤 “This is the problem, brother. Brother, after coming back, it is not getting completed. From there, it was completed. Up there, you can see three tick marks, right? That is done. This last one is not getting done, please arrange something for it. Either complete it from there, or make some arrangement. It is not getting completed, man.”  
> **Lazin** · 2026-10-18 · #761: 🎤 “On the first day it was completed so well, man, now it's not getting completed.”  
> **Lazin** · 2026-10-18 · #762: “https://mercon.tech/uploads/files-[number removed].mp4”  
> **Lazin** · 2026-10-18 · #763: “Inile workflow”  
> **Lazin** · 2026-10-18 · #765: 🎤 “Yes, brother, it's done. It's completed. It was hard to do, but it's done.”  
> **Lazin** · 2026-10-19 · #872: “Shahbaz facing issue in closing the trip today and yesterday same issue”  
> **Lazin** · 2026-10-19 · #873: 🎤 “Yes brother, please check. I had approved two last night, meaning from Khamis to Najran, and then left it because the vehicle gets unloaded in the morning, right? It was unloaded just this morning, and then it has to go from Najran to Khamis, but this Najran got approved beforehand, even before I did it. Please organize this a bit, meaning it should only happen when I upload the photo. It gets done automatically.”  

**Screenshots he sent:**

<p><img src="img/756.jpg" width="230" alt="#756 from Lazin, 2026-10-18"> <img src="img/757.jpg" width="230" alt="#757 from Lazin, 2026-10-18"> <img src="img/764.jpg" width="230" alt="#764 from Lazin, 2026-10-18"></p>

**Where it stands:** Fixed in PR #296; server live 19 Oct. Drivers need the newer app.

### A2

**Return loading at Najran marked done overnight before any photo** — ✅ Done  
<sub>Messages: #873</sub>

**What he asked:** The return loading stop showed as done during the night, before the driver sent a photo.

**In the chat:**

> **Lazin** · 2026-10-19 · #873: 🎤 “Yes brother, please check. I had approved two last night, meaning from Khamis to Najran, and then left it because the vehicle gets unloaded in the morning, right? It was unloaded just this morning, and then it has to go from Najran to Khamis, but this Najran got approved beforehand, even before I did it. Please organize this a bit, meaning it should only happen when I upload the photo. It gets done automatically.”  

**Where it stands:** Same fix as A1 (PR #296).

### A3

**Nouman: “Arrived” does nothing / photo screen missing** — ✅ Done  
<sub>Messages: #281–282, #3127</sub>

**What he asked:** Tapping Arrived did nothing for one driver and the photo screen sometimes did not appear.

**In the chat:**

> **Lazin** · 2026-10-15 · #281: 🎤 “Assalamu Alaikum brother, how are you? Are you doing well? Okay brother, yesterday when I reached there from Riyadh and loaded, uh, unloaded, I opened the location, uh, opened the application, and it asked for three photos. After uploading all three pictures and pressing OK, it was done. Now, when I loaded in Riyadh tonight, that photo option isn't appearing at all. Now that I've arrived here, I'm pressing 'Arrived', brother. The location opens up or some other screen appears, but there's no photo option. What is the issue?”  
> **Lazin** · 2026-10-15 · #282: 🎤 “Earlier, when they clicked OK on arrive, the location would come... uh, along with the location, the photo used to appear. Three photo options used to show up. Now that photo option isn't appearing at all. I don't know what the issue is.”  
> **Lazin** · 2026-10-23 · #3127: 🎤 “Wa Alaikum Assalam, brother, I am totally fine. Thank God. Brother, when I open the application, sometimes that photo appears, sometimes that photo doesn't appear. And when I click OK on 'Arrived', it doesn't click at all, it just doesn't get accepted. That is why I am not using the application.”  

**Where it stands:** Cause: an old app version (#3135). Updating the app fixed it.

### A4

**Customer-app (iMile / JDL) flow** — ✅ Done  
<sub>Messages: #722–732, #1858</sub>

**What he asked:** For customers whose own app records the trip: Start, tap the stop reached, send the screenshot — no confirm pickup / delivery steps.

**In the chat:**

> **Lazin** · 2026-10-18 · #722: 🎤 “How is this? Is it a new workflow now? Hit Start Trip, hit Riyadh upon reaching Riyadh, hit Taif upon reaching Taif. Then hit set screenshot, select the screenshot, and send it. Is that how it is?”  
> **Ilan** · 2026-10-18 · #724: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-18 · #725: 🎤 “Instead of how it is now, where you press start trip, then confirm pickup, send screenshot, then confirm delivery, send screenshot; change it to press start trip, press whichever location you have reached, and upload the screenshot. Isn't that right?”  
> **Lazin** · 2026-10-18 · #726: 🎤 “Actually, this is much more convenient for them than the other one. They just need to post it like they do on WhatsApp. No need for uploads or confirmations. The operator can just edit the time and enter it, right? But then, it will be different for Gmail and JD, and then for other companies like Shippie and Origin, it will be different, right?”  
> **Lazin** · 2026-10-18 · #728: 🎤 “So, won't it be confusing for them if the same driver, like an extra driver, drives that vehicle sometimes and drives this one the next day, switching back and forth between them?”  
> **Ilan** · 2026-10-18 · #730: *(voice note — no translation yet)*  
> **Ilan** · 2026-10-18 · #731: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-18 · #732: 🎤 “How will the operator understand this now? Because for the other one, the stops are shown between Riyadh and Jeddah, and the screen photo appears between Jeddah to Riyadh. That's how it appears, right? So when this comes, how will the operator differentiate it?”  
> **Lazin** · 2026-10-20 · #1858: 🎤 “Hey, it's enough to take screenshots of the email in parts and keep adding them one by one, right? Nothing else, right?”  

**Where it stands:** Built.

### A5

**One flow: “Idea 1 · next stop” with Arrived on top** — ✅ Done  
<sub>Messages: #3090, #3099–3108</sub>

**What he asked:** Lazin chose the “next stop” layout: a big Arrived button on top; Send screenshot stays grey until Arrived is tapped.

**In the chat:**

> **Lazin** · 2026-10-23 · #3099: 🎤 “For example, we can provide another box like this, just like 'Send screenshot on mobile', we can give a similar small box at the top once more. And what should they be able to do when they click there? They should be able to upload a screenshot. Click that, upload the screenshot. Click that, upload the screenshot. Understood?”  
> **Lazin** · 2026-10-23 · #3100: 🎤 “If it is like that, there won't be much confusion. They will get it in a single one, right? Otherwise, what they might do is, they are pressing 'arrived' in the next one as well. Especially those who mess it up. So we can do it like that as well. What is this?”  
> **Lazin** · 2026-10-23 · #3101: 🎤 “Once this flow is set, run a trial for one day. If that goes well, what should we do? Add four more drivers. Those four drivers and the current four drivers, making it a total trial of about 8 to 10 drivers for around three days. Then around the 27th or 28th, have all drivers download it. And then, what should we do? Have everyone run under this. Run the trial.”  
> **Ilan** · 2026-10-23 · #3102: “Mugalil entha ?”  
> **Ilan** · 2026-10-23 · #3103: “Arrived ?”  
> **Ilan** · 2026-10-23 · #3104 (team group): “@… check lazi latest images and voices”  
> **Ilan** · 2026-10-23 · #3105 (team group): “*Lazin, 23 Oct evening* (₹0.37 to translate) *He picked the flow: Idea 1, "Next stop"* (#3090, "Confirm this flow"). One big card for the next stop with a single _Send screenshot at <stop>_ button, plus _Not at X? Add a stop_. He wants it *ready today* (#3095), and you said yes. *His change (#3098 image + #3099/#3100):* he circled the *Planned time + Directions* area. He wants a *small "Reached / Send screenshot" box at the top* of the card. The driver taps it and uploads, tap and upload, with no separate _Arrived_ button. Otherwise drivers who get confused press _Arrived_ on the next stop too. *#3097:* use the *same flow for the other companies too*, not only iMile/JDL. *Rollout plan (#3101):* 1. Flow ready → *1-day trial* 2. Then *8–10 drivers* (current 4 + 4 more) for *3 days* 3. *27–28 Oct:* all drivers download it → everyone runs on it (in time for 1 Nov) Still open: your "Mugalil entha? Arrived?" (#3102/#3103) has no reply from him yet. Also remember his earlier "Offload instead of Drop-off" (#2725). Want me to write the build plan for Idea 1 with his changes?”  
> **Lazin** · 2026-10-23 · #3106: 🎤 “Yeah, 'Arrived' is enough. Now, suppose it's a round trip from Khamis to Muhayil. In that case, when loading from Khamis, instead of 'Drop off' at the top, it will show 'Load'. It will show 'Khamis'. If they press 'Arrived', what they can do is upload the screenshot. Then similarly for Muhayil, when reaching Muhayil, write it showing 'Offload' instead of 'Drop off'. Write 'Offload', press 'Arrived', and upload the screenshot. Then when taking it back from Muhayil, while loading, show 'Load'. Step three, okay? Show 'Load', send screenshot, like that, one by one. 'Arrived', send screenshot. Pickup and this, just make it 'Load' and 'Offload'.”  
> **Lazin** · 2026-10-23 · #3107: 🎤 “I think it won't be much of an issue even if it's given like that for JD or Ime. Anyway, just send a photo of that workflow. It will probably be the same, but still, just send it. Let me just ask, like whether that should be added too, or if we should just send a screenshot and take our own time to sort it all out, I need to ask.”  
> **Lazin** · 2026-10-23 · #3108: 🎤 “"Arrived" will appear at the top. Only when you click on that "Arrived", can you do that screenshot thing. Show this like a disabled option. It is when you click on that "Arrived" first, then they will understand that they need to click on "Arrived". As soon as "Arrived" is clicked, what should be done is show the option to upload the screenshot.”  

**Screenshots he sent:**

<p><img src="img/3090.jpg" width="230" alt="#3090 from Lazin, 2026-10-23"></p>

**Where it stands:** PR #309 (driver 1.2.3).

### A6

**Grey out Arrived once tapped** — ✅ Done  
<sub>Messages: #3139</sub>

**What he asked:** After Arrived, the button should look done.

**In the chat:**

> **Lazin** · 2026-10-23 · #3139: 🎤 “And after pressing that 'Arrived', let 'Arrived' remain enabled, I mean disabled. Just like the screenshot remains disabled in that first step. After pressing 'Arrived', only the screenshot needs to be uploaded, right? So there won't be any confusion. They will just click that.”  

**Where it stands:** PR #311.

### A7

**Say Load / Offload instead of Pickup / Drop-off** — ✅ Done  
<sub>Messages: #2717, #2725, #3106</sub>

**What he asked:** Drivers understand Load and Offload, not Pickup and Drop-off.

**In the chat:**

> **Lazin** · 2026-10-22 · #2717: 🎤 “So is it made like this because Khamis's pin is saved? No problem, didn't I mention Idea 2? That 'better' option is fine. In that itself, instead of drop-off, I think it's enough to change it to offload. Sometimes when we say drop-off, drivers might get confused. Loading, offloading. Now loading in Muhayil, offloading in Muhayil. No, loading from Khamis, uh offloading in Muhayil. Then after that, loading in Muhayil, offloading in Khamis, like that.”  
> **Lazin** · 2026-10-22 · #2725: 🎤 “Yeah, in this, instead of 'drop-off', just change it to 'offload'. That way, they won't have much of an issue. Uh, loading, first loading, then offloading at Muhayil. Then, loading return at Muhayil. Then at Khamis, uh, offload return.”  
> **Lazin** · 2026-10-23 · #3106: 🎤 “Yeah, 'Arrived' is enough. Now, suppose it's a round trip from Khamis to Muhayil. In that case, when loading from Khamis, instead of 'Drop off' at the top, it will show 'Load'. It will show 'Khamis'. If they press 'Arrived', what they can do is upload the screenshot. Then similarly for Muhayil, when reaching Muhayil, write it showing 'Offload' instead of 'Drop off'. Write 'Offload', press 'Arrived', and upload the screenshot. Then when taking it back from Muhayil, while loading, show 'Load'. Step three, okay? Show 'Load', send screenshot, like that, one by one. 'Arrived', send screenshot. Pickup and this, just make it 'Load' and 'Offload'.”  

**Where it stands:** Done across the driver app.

### A8

**“Add a stop” should ask after which stop** — 🟡 Partly / not confirmed  
<sub>Messages: #2720, #2730, #2433</sub>

**What he asked:** When a driver adds a stop it should ask where in the route it goes, and the driver should be able to tap or scroll to switch stop.

**In the chat:**

> **Lazin** · 2026-10-22 · #2720: 🎤 “Also, like this, if a stop comes anywhere in between, just provide an option saying 'Add a stop' for where it can be given, like where and after what.”  
> **Lazin** · 2026-10-22 · #2730: 🎤 “There's no problem even if we give this. It won't be shown this big, right? Then in this, if we click on 'Noted Muheil', and if there is an option where we can tap and select any other among those four, or if an option like scrolling is given within it itself, then it will be easy for us to select.”  
> **Lazin** · 2026-10-22 · #2433: 🎤 “Hey, can't that be changed to any stop? Now, to second, second, third, fourth, fifth, can't it be changed to any? Everything is going back to four at once, right?”  

**Where it stands:** Partly: “Somewhere else? → Add this stop” exists; choosing the position does not.

### A9

**The same flow for every company** — ✅ Done  
<sub>Messages: #3097, #5636–5667</sub>

**What he asked:** Use the customer-app flow for all companies to avoid confusing drivers.

**In the chat:**

> **Lazin** · 2026-10-23 · #3097: 🎤 “Let them do the same for the remaining companies as well, okay?”  
> **Lazin** · 2026-10-30 · #5636: “Ee workflow matydg ale”  
> **Ilan** · 2026-10-30 · #5637: “?? Athanu normal workflow for uploading images and stuff , Ath naseebullah okke use akine”  
> **Ilan** · 2026-10-30 · #5638: “Total 3 workflows ind”  
> **Lazin** · 2026-10-30 · #5639: “Elum ore pole akan alenyo viyarche”  
> **Lazin** · 2026-10-30 · #5659: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-30 · #5660: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-30 · #5661: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-30 · #5663: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-30 · #5667: “To avoid confusion”  

**Where it stands:** “Updated everything” in driver 1.2.5 (#5699, #5715).

### A10

**Screenshots / Finish landing on the wrong trip** — ✅ Done  
<sub>Messages: #2465–2474</sub>

**What he asked:** Screenshots and Finish went to another trip; a second trip could be started while one was on the road.

**In the chat:**

> **Lazin** · 2026-10-22 · #2465: 🎤 “I created a trip, this one. I have sent the data of the created trip. Below that, it's not showing under 'To Start' now. Similarly, there is nothing in 'On the Road'. One trip is showing in 'Completed' for today's date, but I don't understand which one it is. Could you please check what it is and let me know? The driver is unable to start it.”  
> **Lazin** · 2026-10-22 · #2466: 🎤 “I had only added it yesterday. Around three to four estimates for today. So when it said none was showing, what I did was, I created another four or five estimates similarly today. After creating that, it's still not showing for today. So what did I do, I again created single ones for today. That is also not showing. Then I created single ones once more. Still not showing. I created single ones twice. Then I created in bulk twice. But today's ones are not showing now.”  
> **Ilan** · 2026-10-22 · #2467: “Nokette 5 min”  
> **Ilan** · 2026-10-22 · #2468: “Chaudhary elle”  
> **Lazin** · 2026-10-22 · #2469: 🎤 “Got it, I have received the task, it has arrived. I will OK it from here now.”  
> **Lazin** · 2026-10-22 · #2470: 🎤 “The task assigned to the driver is not showing up in the India section.”  
> **Ilan** · 2026-10-22 · #2471: “Ith old ?”  
> **Lazin** · 2026-10-22 · #2472: 🎤 “If that's the case, I have created about four or five trips. Could you please delete them then?”  
> **Lazin** · 2026-10-22 · #2473: 🎤 “This is new. Just made it now. Did they approve and send what I made?”  
> **Lazin** · 2026-10-22 · #2474: 🎤 “Since it wasn't showing already, about four or five were created in one go. But there was no trouble creating them; they all got created. However, on my end, it's not showing 'On the road' or 'To start'. But he says he got the trip on his end.”  

**Where it stands:** PR #304 blocks a second trip on the road.

### A11

**10 h / 12 h duty trips as rounds of Load → Offload** — ✅ Done  
<sub>Messages: #5429–5434</sub>

**What he asked:** Duty trips: rounds of Load then Offload, the next round appears by itself, up to about 6, Finish any time, Arrived on each.

**In the chat:**

> **Ilan** · 2026-10-29 · #5429 (team group): 🎤 “Most probably, locally there are usually two to three trips. Mostly. But occasionally they make us do four or five. Since it's nearby places, calling back and forth, they might have to do four rounds or five rounds. So let this go on an unlimited basis like this. As long as they get the option to upload photos like this until they tap 'finish trip', that's enough.”  
> **Ilan** · 2026-10-29 · #5430 (team group): 🎤 “Also, in this, it's not showing 'Arrived' like this. There's only the screenshot option. Only if 'Arrived' is checked, the operator will understand whether they have reached or not.”  
> **Ilan** · 2026-10-29 · #5432 (team group): 🎤 “First thing, this is an item where 'add stop' has been clicked. So when I click 'add screenshot' in 'add stop', nothing is happening; it just stays the same, okay? Just check that out. Another thing is, if they see two or three options like this with 'location', 'drop', etc., they might get confused. So it's enough to do the other one itself. Which one? Until they click 'finish trip', just give them multiple options like 'loading', 'off-loading', 'loading', 'off-loading', 'loading', 'off-loading' like that. At maximum, there will only be five or six. If not, what you do is provide around six. After providing six, they should be able to click finish when it reaches four, or click finish when it reaches five—make it like that. There won't be a need to make it unlimited.”  
> **Ilan** · 2026-10-29 · #5433 (team group): 🎤 “If needed, it can be shown just like this. Which one? Just like showing only two initially. Then after these two are done, show the next two. Then after the next two, show two more. That way, they won't be that confused either.”  
> **Ilan** · 2026-10-29 · #5434 (team group): 🎤 “No, won't it automatically do something after these two rounds? Like automatically showing the round three item. It will automatically show rounds three and four. Like automatically showing five and six after round four.”  

**Where it stands:** Duty screen live (seen in #6991).

### A12

**“Add stop” → send screenshot does nothing** — 🟡 Partly / not confirmed  
<sub>Messages: #5432</sub>

**What he asked:** On a duty trip, adding a stop and sending a screenshot had no effect.

**In the chat:**

> **Ilan** · 2026-10-29 · #5432 (team group): 🎤 “First thing, this is an item where 'add stop' has been clicked. So when I click 'add screenshot' in 'add stop', nothing is happening; it just stays the same, okay? Just check that out. Another thing is, if they see two or three options like this with 'location', 'drop', etc., they might get confused. So it's enough to do the other one itself. Which one? Until they click 'finish trip', just give them multiple options like 'loading', 'off-loading', 'loading', 'off-loading', 'loading', 'off-loading' like that. At maximum, there will only be five or six. If not, what you do is provide around six. After providing six, they should be able to click finish when it reaches four, or click finish when it reaches five—make it like that. There won't be a need to make it unlimited.”  

**Where it stands:** In plan 150; not confirmed fixed.

### A13

**Local Riyadh trips: book as duty, not round trip** — ✅ Done  
<sub>Messages: #6564–6568, #6605</sub>

**What he asked:** Drivers do 2–3 runs a day locally.

**In the chat:**

> **Ilan** · 2026-10-31 · #6564 (team group): 🎤 “This is the local one that Abrar is running. He started the trip and now after four stops, the screenshot option is not showing on his app. For the local one, we had said that the screenshot option should be shown there as unlimited. Meaning, you can upload as many screenshots as you want, and finally click finish trip. But they are not getting it like that now. So, just check what it is and let me know.”  
> **Ilan** · 2026-10-31 · #6565 (team group): 🎤 “I also tried on that, the location opens up from there. The map opens up.”  
> **Ilan** · 2026-10-31 · #6566 (team group): 🎤 “Even when I asked them to try tapping on 'Somewhere else', it is going to the location. It's not coming to that screenshot-taking option. Otherwise, will they get it within this itself now? Or will we have to send a new update link and make them install it again? How will it work?”  
> **Ilan** · 2026-10-31 · #6568 (team group): 🎤 “Brother, when clicked on 'somewhere else', this option comes up next, this location one.”  
> **Lazin** · 2026-10-31 · #6605: 🎤 “I would say there is no need to look for a round trip in places like Riyadh. Because sometimes they might combine two or three trips.”  

**Where it stands:** Booking advice, no code needed.

### A14

**Umair can’t finish his duty trip** — ✅ Done  
<sub>Messages: #9031, #9138–9139, #9170</sub>

**What he asked:** Umair’s duty trip (TRP-0222) refused to finish with “status change not allowed” / “you’ve entered a new one”.

**In the chat:**

> **Lazin** · 2026-11-11 · #9138: 🎤 “Brother, that has been done, it's done. Please finish it from there, it's not finishing because you have entered a new one. Have you entered today's trip or not? Please finish that, it's not happening from here. Do it from there, today we will open it and I will enter the invoice.”  
> **Lazin** · 2026-11-11 · #9139: 🎤 “This is Umair's. Didn't we talk about this the other day? That he couldn't finish the trip. Just like that, it's showing today as well, he's unable to finish it. Now I have completed it and sent it over. Please just check that, okay?”  
> **Lazin** · 2026-11-11 · #9170: 🎤 “Also, please just check why the driver is unable to finish this, okay?”  

**Screenshots he sent:**

<p><img src="img/9031.jpg" width="230" alt="#9031 from Lazin, 2026-11-09"></p>

**Where it stands:** Server fix f353d90e, live on production 11 Nov 22:39. Umair’s last report came before that release.

### A15

**“Finish TRP-0308 first” blocks the next trip** — 🟡 Partly / not confirmed  
<sub>Messages: #9570</sub>

**What he asked:** On 14 Nov TRP-0340 (14:00 Riyadh → Riyadh) was refused because of TRP-0308, while Home showed TRP-0340 as next.

**Screenshots he sent:**

<p><img src="img/9570.jpg" width="230" alt="#9570 from Lazin, 2026-11-14"></p>

**Where it stands:** Live on production since 26 Nov 01:36 UTC (PR #413). Not yet confirmed by Lazin on a real trip. Cause: a trip marked Delayed because it was late to start counted as “on the road”, so two late, unstarted trips blocked each other and Home showed the wrong one. Same report again on 25 Nov for TRP-0392. Server-only fix, no new app build.

### A16

**Login label: “Password or Iqama number”** — ✅ Done  
<sub>Messages: #9133–9134</sub>

**What he asked:** Three drivers were locked out because the label did not say Iqama.

**In the chat:**

> **Lazin** · 2026-11-11 · #9134: 🎤 “And when the driver logs in, it shows 'phone number, password, or license number', right? Instead of that, please just change it to 'phone number, password, or Iqama number'. Both license number and Iqama number are the same, but today, about three people got logged out and messaged me saying they couldn't log in. They don't understand that it's the Iqama number. So just make it 'Iqama number'. It's not a major issue, but just for the drivers to understand.”  

**Screenshots he sent:**

<p><img src="img/9133.jpg" width="230" alt="#9133 from Lazin, 2026-11-11"></p>

**Where it stands:** In code since 11 Nov; needs a new driver build uploaded.

### A17

**Location permission “Always”** — ❓ Waiting on us  
<sub>Messages: #9294–9295</sub>

**What he asked:** Tracking should keep working when the app is closed.

**In the chat:**

> **Lazin** · 2026-11-12 · #9295: 🎤 “Also, when logging into the app, under 'allow location', it shows 'choose while using the app, location is only used sharing during a trip'. So instead of 'while using the app', can you make it an option for 'always'? It sh- it should be allowed like that directly. Because the thing is, if they close this app, it can't be tracked now.”  

**Screenshots he sent:**

<p><img src="img/9294.jpg" width="230" alt="#9294 from Lazin, 2026-11-12"></p>

**Where it stands:** Decision needed: “Always” triggers a Google Play background-location review. Suggestion: keep “While using the app” and change the setup text.

### A18

**Show the driver which company’s load it is** — ✅ Done  
<sub>Messages: #9571</sub>

**What he asked:** The driver should see whose load it is.

**In the chat:**

> **Lazin** · 2026-11-14 · #9571: 🎤 “Also, when showing it to the driver, it should show which company's load it is, okay?”  

**Where it stands:** PR #369 (merged into dev 14 Nov): Home trip card and trip details show the customer. Needs a driver build.

### A19

**Show the driver a short transit time** — ✅ Done  
<sub>Messages: #9572</sub>

**What he asked:** A short “transit 2 h” on the trip.

**In the chat:**

> **Lazin** · 2026-11-14 · #9572: 🎤 “Similarly, just give a small transit time.”  

**Where it stands:** PR #369: “Transit 2 h” on Home, scheduled cards and trip details (from planned times; hidden on duty trips). Needs a driver build.

### A20

**See each driver’s app version** — 🟡 Partly / not confirmed  
<sub>Messages: #1543</sub>

**What he asked:** To chase only drivers on an old version.

**In the chat:**

> **Lazin** · 2026-10-20 · #1543: 🎤 “Can we see in the app which version each driver has? Then wouldn't it be enough to just tell those drivers to okay it?”  

**Where it stands:** Shown per driver in Driver activity; no all-drivers list yet.

### A21

**Hours remaining and date on the next-stop card** — 🟡 Partly / not confirmed  
<sub>Messages: #5578</sub>

**What he asked:** The driver’s next-stop card should show the time left and the date.

**In the chat:**

> **Lazin** · 2026-10-30 · #5578: Also show how many hour remaining and date  

**Screenshots he sent:**

<p><img src="img/5578.jpg" width="230" alt="#5578 from Lazin, 2026-10-30"></p>

**Where it stands:** Likely in the 30 Oct batch; not confirmed.

### A22

**“This trip is already finished” on Start (TRP-0092/0093)** — 🟡 Partly / not confirmed  
<sub>Messages: #5490–5522</sub>

**What he asked:** 1.2.4 did not fix it.

**In the chat:**

> **Lazin** · 2026-10-29 · #5491: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-29 · #5492: Operator app  
> **Lazin** · 2026-10-29 · #5493: *(voice note — no translation yet)*  
> **Ilan** · 2026-10-29 · #5494: “😭”  
> **Ilan** · 2026-10-29 · #5495: “Shit noketee”  
> **Lazin** · 2026-10-29 · #5498: “Innathe driver app update il poyath ano”  
> **Lazin** · 2026-10-29 · #5508: “In odoole ini🥲”  
> **Lazin** · 2026-10-29 · #5510: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-29 · #5512: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-29 · #5522: *(voice note — no translation yet)*  

**Screenshots he sent:**

<p><img src="img/5490.jpg" width="230" alt="#5490 from Lazin, 2026-10-29"> <img src="img/5492.jpg" width="230" alt="#5492 from Lazin, 2026-10-29"></p>

**Where it stands:** Probably fixed in 1.2.5; the voice notes are not translated yet.

---

## B. Operator app — trips, Check times, sending to the customer

| # | Request | Status |
|---|---|---|
| [B1](#b1) | Created trips missing from To start / On the road | ✅ Done |
| [B2](#b2) | Trip history in number order | ✅ Done |
| [B3](#b3) | Past trip “Did it happen?” was preselected | ✅ Done |
| [B4](#b4) | Check times: Next should move to the next field on the same screenshot | ✅ Done |
| [B5](#b5) | Check times: the seconds wheel is cut off | 🔴 Open |
| [B6](#b6) | Stops tab: label what happened at each stop | 🟡 Partly / not confirmed |
| [B7](#b7) | Operator can’t see which stops are reached | ✅ Done |
| [B8](#b8) | Send update right after Check times | ✅ Done |
| [B9](#b9) | One Check-timestamp flow for every customer | 🔴 Open |
| [B10](#b10) | Share to WhatsApp sends only the photo | 🔴 Open |
| [B11](#b11) | Check stop times: “Tap to remove” deleted the whole stop | ✅ Done |
| [B12](#b12) | Stops in the wrong order (Load 1, Offload 1, Offload 2, Load 3…) | ✅ Done |
| [B13](#b13) | TRP-0213 and TRP-0182 stuck in Check stop times | 🔴 Open |
| [B14](#b14) | Add stops in between on an existing trip | ✅ Done |
| [B15](#b15) | When does a trip move to “On the road”? | ✅ Done |

### B1

**Created trips missing from To start / On the road** — ✅ Done  
<sub>Messages: #2464–2474</sub>

**What he asked:** Trips finished on the wrong trip; 4–5 duplicates to delete.

**In the chat:**

> **Lazin** · 2026-10-22 · #2465: 🎤 “I created a trip, this one. I have sent the data of the created trip. Below that, it's not showing under 'To Start' now. Similarly, there is nothing in 'On the Road'. One trip is showing in 'Completed' for today's date, but I don't understand which one it is. Could you please check what it is and let me know? The driver is unable to start it.”  
> **Lazin** · 2026-10-22 · #2466: 🎤 “I had only added it yesterday. Around three to four estimates for today. So when it said none was showing, what I did was, I created another four or five estimates similarly today. After creating that, it's still not showing for today. So what did I do, I again created single ones for today. That is also not showing. Then I created single ones once more. Still not showing. I created single ones twice. Then I created in bulk twice. But today's ones are not showing now.”  
> **Ilan** · 2026-10-22 · #2467: “Nokette 5 min”  
> **Ilan** · 2026-10-22 · #2468: “Chaudhary elle”  
> **Lazin** · 2026-10-22 · #2469: 🎤 “Got it, I have received the task, it has arrived. I will OK it from here now.”  
> **Lazin** · 2026-10-22 · #2470: 🎤 “The task assigned to the driver is not showing up in the India section.”  
> **Ilan** · 2026-10-22 · #2471: “Ith old ?”  
> **Lazin** · 2026-10-22 · #2472: 🎤 “If that's the case, I have created about four or five trips. Could you please delete them then?”  
> **Lazin** · 2026-10-22 · #2473: 🎤 “This is new. Just made it now. Did they approve and send what I made?”  
> **Lazin** · 2026-10-22 · #2474: 🎤 “Since it wasn't showing already, about four or five were created in one go. But there was no trouble creating them; they all got created. However, on my end, it's not showing 'On the road' or 'To start'. But he says he got the trip on his end.”  

**Screenshots he sent:**

<p><img src="img/2464.jpg" width="230" alt="#2464 from Lazin, 2026-10-22"></p>

**Where it stands:** PR #304; duplicates can be deleted from the Ledger.

### B2

**Trip history in number order** — ✅ Done  
<sub>Messages: #2475, #2709</sub>

**What he asked:** Created trips listed 36, 37, 38…

**In the chat:**

> **Lazin** · 2026-10-22 · #2475: 🎤 “Also, can you set up something like a history of created trips, showing 1, 2, 3, 4 trips, 56, 57, 58, next, next, like a history view of all created items? Is that currently available? What should I do, put it in feedback, or will you do this?”  
> **Lazin** · 2026-10-22 · #2709: 🎤 “And when it comes, the numbers should come in order, like 36, 37, 38, 39, etc. Right now, it's shuffled, isn't it?”  

**Where it stands:** Trip ledger (#2477, #2708).

### B3

**Past trip “Did it happen?” was preselected** — ✅ Done  
<sub>Messages: #3468–3471</sub>

**What he asked:** “Yes, completed” was preselected and created finished trips by mistake.

**In the chat:**

> **Lazin** · 2026-10-25 · #3468: 🎤 “I had created a monthly trip to do a trial run from Riyadh to Bahrah. Now I created the trip, but I didn't get any notification in the driver app. So when I checked, in the history of the driver app, it is showing as finished, like trip completed. But it is not showing here in the operator app, it's not showing in 'done'. But it is showing in the trip ledger, that the trip was created and completed. Okay. It is not showing in 'done' or 'schedule'. I didn't get any notification in the driver app; it directly went to completed.”  
> **Lazin** · 2026-10-25 · #3470: 🎤 “I think while creating the trip, it asks 'This trip is in the past, did it happen?'. That is already set to 'Yes, completed' by default. So I think it gets set like that when creating the trip, and it might be going into 'completed'. But it is not showing under 'Done' in the dashboard. But when taking the ledger, this trip is shown as completed in it. It's not showing under 'Done' or anything. So I think if it goes through that option/route, it will be like this. I think it is getting updated on the driver's side—under history. But on the operator's side, it's not showing under 'Done'. It is showing under the ledger.”  
> **Lazin** · 2026-10-25 · #3471: 🎤 “So it's enough to just remove that option itself. That option is not needed. It's enough to completely remove that option, otherwise, it will get completely messed up. If the receipt is done in that flow, this thing might not be noticed immediately.”  

**Screenshots he sent:**

<p><img src="img/3469.jpg" width="230" alt="#3469 from Lazin, 2026-10-25"></p>

**Where it stands:** PR #316: a warning, nothing preselected.

### B4

**Check times: Next should move to the next field on the same screenshot** — ✅ Done  
<sub>Messages: #3952–3953</sub>

**In the chat:**

> **Lazin** · 2026-10-26 · #3952: 🎤 “Now, while setting the time in this, say, arrived at Khamis Mushait, set the left time, and also set the arrived time for Najran. Then the arrived for Najran is a bit below, you have to swipe to see it. So, when I hit 'Next' for this time, can't it be made so that it automatically aligns, like the alignment corrects to Najran Arrived?”  
> **Lazin** · 2026-10-26 · #3953: 🎤 “Also, please check the screenshot changing when the time is modified in it. Right now, I might be on the second or third screenshot, looking at the time and editing it. When I edit it like that and hit 'Next', it automatically goes to the fifth or sixth one. But what I need is, when I hit 'Next' on the third one, let it stay on that same screenshot itself. Then we can swipe and take it. Otherwise, it automatically goes to some other screenshot.”  

**Where it stands:** PR #328 / #329.

### B5

**Check times: the seconds wheel is cut off** — 🔴 Open  
<sub>Messages: #6749</sub>

**What he asked:** The seconds wheel slides right and gets cut off.

**In the chat:**

> **Lazin** · 2026-10-31 · #6749: *(video — not readable here)*  

**Where it stands:** Not fixed as far as the chat shows.

### B6

**Stops tab: label what happened at each stop** — 🟡 Partly / not confirmed  
<sub>Messages: #1868</sub>

**What he asked:** The Stops tab read “Khamis, Muhayil, Muhayil, Khamis” with no idea what happened where.

**In the chat:**

> **Lazin** · 2026-10-20 · #1868: 🎤 “And if we do it like this in the current workflow, if we look at the operator's stops, when it says Khamees, Muhayil, Muhayil, Khamees, the operator doesn't clearly understand it, right? Left Khamees, reached Muhayil... that thing, the operator doesn't understand, right?”  

**Where it stands:** Plan 69; not confirmed.

### B7

**Operator can’t see which stops are reached** — ✅ Done  
<sub>Messages: #2284–2285</sub>

**What he asked:** Leg 2 screenshots fell into tomorrow’s trip.

**In the chat:**

> **Lazin** · 2026-10-21 · #2284: 🎤 “If we do it that way, we will get all the data from November onwards like that, right? But the thing is, what's causing an issue in the drivers' current flow is that they send screenshots as they please. I mean, once that screenshot is uploaded, the operator is unable to see it from there. It's not visible on the spot which stop is completed or which stops have been reached. That is the issue.”  
> **Lazin** · 2026-10-21 · #2285: 🎤 “There's a slight confusion. Like, which one is this? And then similarly, once Leg 1 is done, they might be hitting 'Finish Trip'. Then similarly, for Leg 2, what will they do? They will go and upload the screenshot of tomorrow's trip into that. So, that confusion is coming up in this.”  

**Where it stands:** Addressed by A5 / A10.

### B8

**Send update right after Check times** — ✅ Done  
<sub>Messages: #9163–9164, #9167</sub>

**What he asked:** Offer Send update straight after checking times; drop “Customer-app screenshots” from the message.

**In the chat:**

> **Lazin** · 2026-11-11 · #9163: *TRP-0240 · Customer-app screenshots · Stop 1 · الرياض Load 1 · Loading* Customer: JDL Route: الرياض load 1 → Riyadh Truck: DRA-9973 Driver: MUHAMMED RIZWAN MAQSOOD AHMAD Next: Riyadh · due 14:00 Track live: [tracking link removed]  
> **Lazin** · 2026-11-11 · #9164: 🎤 “Now, I've shared the screenshot that the driver sent. According to the current workflow, how it goes now is that first, the timestamp was checked. After checking the timestamp, I went to the notification and sent the photo in the photo send section. That means, going from one section to another section to put this. So, if we can go like 'Send Update' along with editing the timestamp itself, it would be convenient for the operators. Now it's double work. One has to go from here to over there. Similarly, there is no need to show the customer app screenshots in this. Then, yeah, there won't be a need to show that. We can fix that format. First, you get that flow sorted.”  

**Screenshots he sent:**

<p><img src="img/9163.jpg" width="230" alt="#9163 from Lazin, 2026-11-11"> <img src="img/9167.jpg" width="230" alt="#9167 from Lazin, 2026-11-11"></p>

**Where it stands:** Commit f353d90e, live 11 Nov; needs an operator build.

### B9

**One Check-timestamp flow for every customer** — 🔴 Open  
<sub>Messages: #9344</sub>

**What he asked:** Shipp, Horizon and the rest (photos too) should go through the same Check-timestamp screen and be shared to WhatsApp from there, with “Photos to send” as the safety net.

**In the chat:**

> **Lazin** · 2026-11-12 · #9344: 🎤 “Now, regarding how the workflow for JD and IML should go, as we discussed: first, what will the driver do? Once they reach the location, they upload the customer screenshot on their driver app. That will trigger a notification in 'Check Timestamp' on the operator's screen. So, going into 'Check Timestamp', the operator will confirm the time. Then, from there itself, they will click 'Share to WhatsApp'. Meaning, directly go to that 'Check Timestamp' and send the photo there. Now, in case any photos are missed, we can see them in 'Photos to Send'. Okay? That's how it is currently. In this, other companies are not included. So what I'm saying is, let other companies like Shipp, Horizon, and all other companies come under 'Check Timestamp' in the same way. That means, for JD and IML, what the driver uploads is the customer screenshot, okay? We confirm that customer screenshot's timestamp and send it to the customer. For Shipp's, Horizon's, and other companies, what do the drivers send? They send photos of the loaded truck and all. So what do we do? We confirm that time itself and just share it there, okay? Share it to each WhatsApp group. That way, there will be a single workflow for all trips. What is it? The photo uploaded by the driver goes to 'Check Timestamp'. If it's JD or IML, we adjust and correct the time. Now, if it's other companies that don't have a customer app, what do we do? We set an approximate time of their departure and send it to the customer. So nothing gets missed. Currently, what happens is we keep sending for JD and IML, but sometimes Shipp's trips might get missed. So let all trips be unified into this single process. Basically, what should happen? JD, IML, Shipp, and all companies should appear in timestamp, then we edit the time and send it to the customer via WhatsApp. And if we missed sending any of these to the customer, it will show up in 'Photos to Send' anyway, right? So let that be the flow, okay?”  

**Where it stands:** Not started. Third-party updates (F1) already land in this flow.

### B10

**Share to WhatsApp sends only the photo** — 🔴 Open  
<sub>Messages: #9342–9343</sub>

**What he asked:** The text did not go with the photo on Lazin’s phone.

**In the chat:**

> **Lazin** · 2026-11-12 · #9342: *(video — not readable here)*  
> **Lazin** · 2026-11-12 · #9343: 🎤 “When I click 'Share to WhatsApp' for the trip status like this, only the photo is being sent. This is not going, what? The text isn't going, right? What else do I need to do extra?”  

**Where it stands:** Works on Ilan’s phone. Likely WhatsApp dropping text sent with an image on builds without the native share module. Need Lazin’s phone and build.

### B11

**Check stop times: “Tap to remove” deleted the whole stop** — ✅ Done  
<sub>Messages: #9578–9579</sub>

**What he asked:** Removing a wrong screenshot took the Muhayil stop with it; picking Muhayil again then made a 6th stop.

**In the chat:**

> **Ilan** · 2026-11-14 · #9578 (team group): *(video — not readable here)*  
> **Ilan** · 2026-11-14 · #9579 (team group): 🎤 “And likewise, in this trip, two stamps were already saved: one when leaving Khamis and the second when arriving at Najran. Then, for the third screenshot, what's needed now is the screenshot of leaving Muhayil and reaching Qunfudhah. So when something went wrong, what did I do? I hit remove. But when removing, what happens is that the stop itself gets removed from it. So what should I do? Now, if the third screenshot, that is, the third Muhayil offload, is attached, and I tap 'Tap to Remove', that stop called Muhayil itself is getting removed. Okay? Then what can we do? In the fourth option, we can see the photos attached to the fourth one. What did I do then? I edited it and made it the third photo; meaning, I set it as Muhayil 3. But it got saved as the sixth stop at a different Muhayil. So just check that flow.”  

**Where it stands:** PR #368 (merged into dev): Remove keeps the stop; Load at a planned Offload stop now goes right after it. Needs a release + operator build.

### B12

**Stops in the wrong order (Load 1, Offload 1, Offload 2, Load 3…)** — ✅ Done  
<sub>Messages: #9580–9581</sub>

**What he asked:** Duty stop numbers went out of order after re-checks.

**In the chat:**

> **Ilan** · 2026-11-14 · #9580 (team group): *(video — not readable here)*  
> **Ilan** · 2026-11-14 · #9581 (team group): 🎤 “Similarly, without doing this, load one is given on top, then offload one came on top. Load two should come, right? But offload two came. Then load three came. Then offload two comes, so that order is completely wrong, right?”  

**Where it stands:** PR #368: numbers are recounted in stop order after every change, and older trips display right too.

### B13

**TRP-0213 and TRP-0182 stuck in Check stop times** — 🔴 Open  
<sub>Messages: #9582–9583</sub>

**What he asked:** Two trips stayed in “Check stop times” for 2–3 days.

**In the chat:**

> **Ilan** · 2026-11-14 · #9583 (team group): 🎤 “Similarly, please check what the issue with these two trips is. It hasn't been possible to close them for the last two or three days, right? Even if we save that time, it's not closing, nor is it going away from there. It's just standing there like that in the timestamp section. Please check what it is and let me know. Even if we remove it, it just stays there. Please check what the reason is.”  

**Screenshots he sent:**

<p><img src="img/9582.jpg" width="230" alt="#9582 from Ilan, 2026-11-14"></p>

**Where it stands:** Likely screenshots that no send in the trip can reach. Needs the production query to confirm, then a fix + one-off cleanup.

### B14

**Add stops in between on an existing trip** — ✅ Done  
<sub>Messages: TestFlight 15 Oct</sub>

**What he asked:** E.g. Taif, with the extra stop charge optional.

**Where it stands:** Plan 11.

### B15

**When does a trip move to “On the road”?** — ✅ Done  
<sub>Messages: #5611–5622</sub>

**In the chat:**

> **Lazin** · 2026-10-30 · #5611: Oru doubt indeni .. this one is on the road category, so he has not staryed it and its due is 2pm saudi time . So got it nekkumbo aano on road ava or anything else  
> **Ilan** · 2026-10-30 · #5612: “Nono got it nekkumbo onnm sambavikkula”  
> **Lazin** · 2026-10-30 · #5618: “Then start nekit ano on the road ethye”  

**Screenshots he sent:**

<p><img src="img/5611.jpg" width="230" alt="#5611 from Lazin, 2026-10-30"></p>

**Where it stands:** Answered: on Start.

---

## C. Monthly / Extra views, dashboard, reports

| # | Request | Status |
|---|---|---|
| [C1](#c1) | Monthly page with daily sets | 🟡 Partly / not confirmed |
| [C2](#c2) | Same view for Extra trips; Monthly and Extra sections on the dashboard | ✅ Done |
| [C3](#c3) | Monthly expenses in more detail | ❓ Waiting on us |
| [C4](#c4) | Export reports like JD’s daily report | 🔴 Open |
| [C5](#c5) | iMile live-trucks tracking link | 🔴 Open |
| [C6](#c6) | “Change the monthly-extra type” | ❓ Waiting on us |

### C1

**Monthly page with daily sets** — 🟡 Partly / not confirmed  
<sub>Messages: #8902–8910, #8952</sub>

**What he asked:** A day’s ~12 JDL trucks stay one set even if they load after midnight, with a status per slip.

**In the chat:**

> **Lazin** · 2026-11-09 · #8902: 🎤 “These are the details of the monthly vehicles running in JDL. The current workflow is like this: every day, around noon, this detail—they currently have around 12 to 13 vehicles running monthly—the details of all those vehicles are sent like this. After sending it like this, when the drivers send each photo, what they do is, they mention which trip it is, along with the status of that trip—meaning 'vehicle reached', 'vehicle loaded'—and share a screenshot along with it as text; that is the current workflow.”  
> **Lazin** · 2026-11-09 · #8904: 🎤 “So, how we match it is, we provide 10 vehicles monthly to JD. In that, the first trip, out of those 10, the one that starts first is around 11:00 or 11:30 in the morning, okay? So what we do is, we send these details a bit earlier. And after that, what we do is, each driver will give updates. When they post in the group saying it's loaded, what we do is forward it here. So this sent item, haven't I sent it above? The details of each month, as separate texts. Mentioning that, they will upload that photo and say vehicle loaded, vehicle reached, okay?”  
> **Lazin** · 2026-11-09 · #8905: 🎤 “So, looking at the time periods for the 10 of them, there is one at 11:00 AM, then one at 12:00 PM, then at 5:30 in the evening, then 7:30, then 11:30, then 12:30, 2:00... that's how their loading times are spread out. So, what we can do is, when giving these updates, mostly these trips start during the night. By the time we post the updates the next day—like before we send the list of which vehicle is going for each of the 10 trips today—almost the majority of those trips will be completed. Only one or two long trips will remain uncompleted.”  
> **Lazin** · 2026-11-09 · #8906: 🎤 “So basically, what I'm trying to say is, according to the current workflow, details for 10 vehicles are sent first. Then those 10 vehicles run. Then, when that's almost finished, what do they do? They send the next details. Then those 10 vehicles run, and that's how it goes. If there are any long routes among them, there will be an exception. Like, after sending this, they might give yesterday's update for the other one. Okay. So this is how the current workflow is going. So in this, for the customer as well as for us, there isn't much confusion or anything. But when we move to this current software, in this, some trips, like in today's monthly scheduled trips, there will be a difference in date for some. Like, vehicles loading at 2:00 or after 12:00, there might be two or three vehicles. That then goes into tomorrow's category. So that is causing some confusion. So, initially during our trial time, when we ran around four or five vehicles, there wasn't much confusion or anything. But now, I think we have around 10 drivers doing it. So when all these 10 people do it together, I feel like there's a bit of confusion arising. Like, which day's vehicle is this? Now,”  
> **Lazin** · 2026-11-09 · #8907: 🎤 “Basically, what has been told is that when it's around 10 vehicles, it already feels a bit confusing. But the workflow is fine. I mean, the software workflow is fine. Like, it correctly shows 'on the road', it shows which ones are on the road and all. Similarly, if it's delayed, it shows that; if it's delivered, it shows that. But the issue is that the dates keep changing back and forth, right? So, some are shown on that side, some on this... on this date. Is it showing the previous day or the next day? That thing is causing confusion. Okay. So, why I explained it like this is so that you grasp the concept, that's why I explained it so much. It's actually a simple thing, still, that's why I explained it. So, what can we do about this now? Is there any other way to simplify this by avoiding all this confusion and everything?”  
> **Lazin** · 2026-11-09 · #8908: 🎤 “I think, didn't we mention something earlier about monthly vehicles? A page, a separate page. So having such a page would be much more useful than this dashboard. Like, on that page, put around 12 of these as separate slips for today. I mean, their departures might be on different dates, but there will be that set of 12 like this. And then showing the status of each, like that. If you need a clearer idea, I can explain it better if we get on a call or something. So, I hope you roughly got the idea. What I mean is, create a page for the monthly ones and show the status of each day's set. When it's organized in sets, we will also understand that this much is completed from that day's set, and from the next day's set, this much is still pending to be completed—we will get that clarity.”  
> **Lazin** · 2026-11-09 · #8910: 🎤 “Because extra trips are coming only in Jeddah, there are only two or three trips. Even if the date changes like this for that, there's no problem. Even if it shows the actual departed date, it won't be a big issue. But this has those set-by-set items. Only if that set is properly arranged like that will it be clear to us and convenient for the customer to understand. Because in this, out of the 12 vehicles, almost three vehicles depart after 12 o'clock, after 12 midnight. When it's Madinah, it's 1:30, then for Khamis to Muhayil, I think it departs around 12:00 or 12:30. Similarly, there are vehicles departing at such times. So, they get scheduled for the next date. Then, sometimes, the person who does it—the person operating it—might not notice. So, if it comes as a proper schedule for the monthly page, it will be much more convenient for us. Like, for the item scheduled on this date, this set is completed, this has been scheduled, this is currently loading, this is returning from Leg 2 after the second trip—so it can be understood in complete detail.”  
> **Lazin** · 2026-11-09 · #8952: 🎤 “Yes, this is the category I meant. When we have a separate category like this, it is easy for us to track monthly. Otherwise, in that other one, now monthly... to get an exact idea, because the days are shifting here and there, I am not getting much of a clear picture, that's why.”  

**Screenshots he sent:**

<p><img src="img/8903.jpg" width="230" alt="#8903 from Lazin, 2026-11-09"></p>

**Where it stands:** Web: PR #365, live. Operator app version (plan 288) reported not shipped (#8972).

### C2

**Same view for Extra trips; Monthly and Extra sections on the dashboard** — ✅ Done  
<sub>Messages: #8953–8955, #9642–9643</sub>

**What he asked:** Keep the top of the dashboard, then Monthly and Extra sections below.

**In the chat:**

> **Lazin** · 2026-11-09 · #8953: 🎤 “Similarly, if needed, we can provide this item for extra as well, right?”  
> **Lazin** · 2026-11-09 · #8954: 🎤 “Extra is a different category, monthly is a different category.”  
> **Lazin** · 2026-11-09 · #8955: 🎤 “Or else, keep the top part of the current dashboard as is and give this main priority as well. Otherwise, let the current one stay as it is. Then right below it, show monthly and this split separately. If the monthly expenses can be shown split in a bit more detail,”  
> **Lazin** · 2026-11-15 · #9643: 🎤 “And on the dashboard, give more importance to the 'Monthly Extra' category than the first one, and set up a UI for it. Make it main, like at the top. Then above it, notifications should appear like non-started, GPS, photos sent, check stamps, timestamp, etc. Below that, the main UI should appear. The other one, 'Done on the road', isn't necessarily needed at the top again. It's enough to get pretty much this same thing.”  

**Screenshots he sent:**

<p><img src="img/9642.jpg" width="230" alt="#9642 from Lazin, 2026-11-15"></p>

**Where it stands:** Operator app Home redesign, built 15 Nov (not merged yet; needs an operator build): alerts on top, then Monthly | Extra as the main block with customer logos and drivers' photos; the done / on the road / to start ring is gone. Screenshots: `docs/screenshots/2026-11-15-operator-home/`.

### C3

**Monthly expenses in more detail** — ❓ Waiting on us  
<sub>Messages: #8955</sub>

**In the chat:**

> **Lazin** · 2026-11-09 · #8955: 🎤 “Or else, keep the top part of the current dashboard as is and give this main priority as well. Otherwise, let the current one stay as it is. Then right below it, show monthly and this split separately. If the monthly expenses can be shown split in a bit more detail,”  

**Where it stands:** Need to ask what to split them by.

### C4

**Export reports like JD’s daily report** — 🔴 Open  
<sub>Messages: #9514–9520</sub>

**What he asked:** Planned vs actual transit, delay minutes, check-in / check-out, geofence — like the report JD sends.

**In the chat:**

> **Lazin** · 2026-11-13 · #9515: 🎤 “These are all daily reports sent by JD. Like, if we check each system, there is usually accurate, solid data like this. Do we have an option to export it in a similar way?”  

**Screenshots he sent:**

<p><img src="img/9514.jpg" width="230" alt="#9514 from Lazin, 2026-11-13"> <img src="img/9517.jpg" width="230" alt="#9517 from Lazin, 2026-11-13"></p>

**Where it stands:** Not started.

### C5

**iMile live-trucks tracking link** — 🔴 Open  
<sub>Messages: #7959–7966</sub>

**What he asked:** What the iMile link should show and hide.

**In the chat:**

> **Ilan** · 2026-11-05 · #7959: “*Imile Delivery Saudi Logistics · live trucks* All your trucks on the road, live: [tracking link removed]”  
> **Ilan** · 2026-11-05 · #7960: “What about this”  
> **Ilan** · 2026-11-05 · #7961: “What to show , what not to show”  
> **Lazin** · 2026-11-05 · #7962: *(voice note — no translation yet)*  
> **Lazin** · 2026-11-05 · #7964: *(voice note — no translation yet)*  
> **Lazin** · 2026-11-05 · #7965: *(voice note — no translation yet)*  
> **Ilan** · 2026-11-05 · #7966: “Okay onn ideate Aki nokette”  

**Screenshots he sent:**

<p><img src="img/7963.jpg" width="230" alt="#7963 from Lazin, 2026-11-05"></p>

**Where it stands:** His voice notes are not translated yet.

### C6

**“Change the monthly-extra type”** — ❓ Waiting on us  
<sub>Messages: #654</sub>

**In the chat:**

> **Lazin** · 2026-10-17 · #654: “Also change the monthly- extra type”  

**Where it stands:** Never confirmed what was meant.

---

## D. Transit times, quotations, Create trip

| # | Request | Status |
|---|---|---|
| [D1](#d1) | Show the actual transit time | ✅ Done |
| [D2](#d2) | Web Create trip transit wrong (Riyadh–Madina, Buraydah) | ✅ Done |
| [D3](#d3) | On-time counted from the actual loading time | 🔴 Open |
| [D4](#d4) | Transit times per company, every route, by truck size | ✅ Done |
| [D5](#d5) | Repeat yesterday’s trips | ✅ Done |
| [D6](#d6) | Edit an already-set transit time | ✅ Done |
| [D7](#d7) | “Save as default transit time” from Create trip | 🟡 Partly / not confirmed |
| [D8](#d8) | “Only for this trip” route / rate | ✅ Done |
| [D9](#d9) | Transit time is per company | 🟡 Partly / not confirmed |
| [D10](#d10) | No TT set → say “No TT set”, not “Booked” | 🟡 Partly / not confirmed |
| [D11](#d11) | Return TT box ticked by default | 🟡 Partly / not confirmed |
| [D12](#d12) | Left / arrived look on time but says “27 min late” | ✅ Done |
| [D13](#d13) | Recent routes shown in detail like quotations | 🟡 Partly / not confirmed |
| [D14](#d14) | Customer › Quotation has no Add option | ✅ Done |
| [D15](#d15) | Pick Offload or Pick-up when adding a location | ✅ Done |

### D1

**Show the actual transit time** — ✅ Done  
<sub>Messages: #717, #719</sub>

**What he asked:** When it really arrived, like the iMile email.

**In the chat:**

> **Lazin** · 2026-10-18 · #717: 🎤 “Can't we show the transit time just like in that email?”  
> **Lazin** · 2026-10-18 · #719: 🎤 “What I meant was the time taken by them. I mean, not the estimate, but the actual transit time needs to be shown. At what time it reached there.”  

**Where it stands:** PR #293.

### D2

**Web Create trip transit wrong (Riyadh–Madina, Buraydah)** — ✅ Done  
<sub>Messages: history #8</sub>

**In the chat:**

> **Ilan** · 2026-10-14 · #8 (team group): 🎤 “I'm looking at how to create an extra trip from Riyadh to Madina. So I'll go to create on the web. When it asks for 'when', it shows the transit as six hours. The return transit shows 11 hours. So how is that? Or, as I said, you can remove the transit time if you want. And then I think a lot of things are getting mixed up. In this, we are just entering everything, or else, it needs to be fully prepared by checking from the start. There are a lot of differences in the transit.”  

**Where it stands:** PR #265.

### D3

**On-time counted from the actual loading time** — 🔴 Open  
<sub>Messages: history #9</sub>

**In the chat:**

> **Ilan** · 2026-10-14 · #9 (team group): 🎤 “And also, the transit time for the current shipment is 14 hours. For both trips. So, in these 14 hours, for example, a basic time is given as picking up at 8 PM and delivering at 10 AM. So, if we calculate this 14 hours in the app, it shows as on time if it's picked up before 8 AM and delivered before 10 AM. But if they, we gave 8 AM as the pickup time. But suppose they loaded at 7:30 AM. Then it will be calculated as 14 hours from 7:30 AM.”  

**Where it stands:** Never planned.

### D4

**Transit times per company, every route, by truck size** — ✅ Done  
<sub>Messages: history #3916</sub>

**In the chat:**

> **Ilan** · 2026-10-26 · #3916 (team group): 🎤 “To know the transit time of each route. Now, if I select a company in it, then it should show all the transit times of that company, transit time of all routes. Like how much transit time from Riyadh to Riyadh, how much transit time from Riyadh to Jeddah. 5 tons and 10 tons might have different transit times. So, the complete thing about how much transit time is required for each vehicle on each of these.”  

**Where it stands:** PR #327.

### D5

**Repeat yesterday’s trips** — ✅ Done  
<sub>Messages: history #3917</sub>

**What he asked:** Tick, pick a date, create.

**In the chat:**

> **Ilan** · 2026-10-26 · #3917 (team group): 🎤 “Hey, for example, suppose I created about 20 trips today—say, an extra trip or a monthly trip. And tomorrow, if I need to create the same trips again—maybe 15 or 16 out of those 20 trips—with the same driver, same route, and everything identical, is it possible to provide an option for that? Like, by selecting them... for instance, showing the 20 trips created yesterday, with a 'Select' option where I can pick the ones needed and click 'Create for today' or set a time and click 'Create'—can we do that? If so, I mean, we could easily manage it because if the exact same trips ran yesterday, we could just select those same ones. We wouldn't have to create them from scratch, right?”  

**Where it stands:** PR #327.

### D6

**Edit an already-set transit time** — ✅ Done  
<sub>Messages: #3947</sub>

**In the chat:**

> **Lazin** · 2026-10-26 · #3947: 🎤 “Is there something like, to edit the transit time that is already set, it gets edited automatically?”  

**Where it stands:** Transit times › Quotations.

### D7

**“Save as default transit time” from Create trip** — 🟡 Partly / not confirmed  
<sub>Messages: history #5365, history #5375</sub>

**What he asked:** And a transit time set on the Transit times page was not picked up in Create trip.

**In the chat:**

> **Ilan** · 2026-10-29 · #5365 (team group): 🎤 “It's usually when I create a trip that we check and set certain transit times. So, there should be a default option right there. Because otherwise, wouldn't we have to go back to the quotation and enter the transit time again? We are already entering it here anyway. If we set it as default, it will then automatically apply to everything.”  
> **Ilan** · 2026-10-29 · #5375 (team group): “Yeah and even if I set a transit time from transit time page I don’t see that come in when create trip .”  

**Where it stands:** Plan 148; not confirmed.

### D8

**“Only for this trip” route / rate** — ✅ Done  
<sub>Messages: history #5383</sub>

**What he asked:** A custom route / rate without saving a quotation.

**In the chat:**

> **Ilan** · 2026-10-29 · #5383 (team group): 🎤 “Hey, I just sent a feedback. For the location edit, now we are creating a new trip. We are making and creating a particular trip. But we don't want to add it to the quotation. We are creating it just for this trip. So can we do something like 'Only for this trip' to save it in the quotation? Can you set that up now? Because I need to set up such a trip right now. I have a small confusion regarding scheduling it in that one-way thing. So until that gets sorted, could you please just set up this option for now?”  

**Where it stands:** Exists when no quotation covers the route (#6603).

### D9

**Transit time is per company** — 🟡 Partly / not confirmed  
<sub>Messages: #5585</sub>

**What he asked:** iMile’s TT only for iMile.

**In the chat:**

> **Lazin** · 2026-10-30 · #5585: Transit time differs for each company .. tt added for imile should only refelct to them  

**Screenshots he sent:**

<p><img src="img/5585.jpg" width="230" alt="#5585 from Lazin, 2026-10-30"></p>

**Where it stands:** 30 Oct batch; not confirmed.

### D10

**No TT set → say “No TT set”, not “Booked”** — 🟡 Partly / not confirmed  
<sub>Messages: #5586</sub>

**In the chat:**

> **Lazin** · 2026-10-30 · #5586: If no transit time then show no TT set .. dont show as booked , might create confusion  

**Screenshots he sent:**

<p><img src="img/5586.jpg" width="230" alt="#5586 from Lazin, 2026-10-30"></p>

**Where it stands:** 30 Oct batch; not confirmed.

### D11

**Return TT box ticked by default** — 🟡 Partly / not confirmed  
<sub>Messages: #5592</sub>

**What he asked:** Untick to edit; show the TT.

**In the chat:**

> **Lazin** · 2026-10-30 · #5592: Return transit time default i said like this, the box will be always ticked , and when we remove tick we can edit , graphically it will be more convenient . Also when the tick is on it should show transit time  

**Screenshots he sent:**

<p><img src="img/5592.jpg" width="230" alt="#5592 from Lazin, 2026-10-30"></p>

**Where it stands:** 30 Oct batch; not confirmed.

### D12

**Left / arrived look on time but says “27 min late”** — ✅ Done  
<sub>Messages: #5593, #5599</sub>

**In the chat:**

> **Lazin** · 2026-10-30 · #5593: ?? Like left time and arrived time nokambo om time alle ? Then late for 27 mins engne an  
> **Lazin** · 2026-10-30 · #5599: “27 min late how”  

**Screenshots he sent:**

<p><img src="img/5593.jpg" width="230" alt="#5593 from Lazin, 2026-10-30"></p>

**Where it stands:** Explained: counted from the original departure.

### D13

**Recent routes shown in detail like quotations** — 🟡 Partly / not confirmed  
<sub>Messages: #5580</sub>

**What he asked:** Trip charge, billing and TT on each recent route.

**In the chat:**

> **Lazin** · 2026-10-30 · #5580: Recent routes , quotation pole thenne kanikan aan udeshce .. i mean detailed .. quotation pole or section recent routes like now .. and it showing routes similar to quotation, we can see the recent routes with trip charge , billing amount.. also show TT of the particular route if added in both recent and quotation section  

**Screenshots he sent:**

<p><img src="img/5580.jpg" width="230" alt="#5580 from Lazin, 2026-10-30"></p>

**Where it stands:** 30 Oct batch; not confirmed.

### D14

**Customer › Quotation has no Add option** — ✅ Done  
<sub>Messages: #6807–6810</sub>

**What he asked:** Lazin: “Customer > quotation > no add option”. Ilan: Add exists on the Quotations page and bulk delete is set; will add it on the customer too.

**In the chat:**

> **Ilan** · 2026-11-01 · #6807: Add option indu in quotations page . Bulk delete ippo set akam  
> **Lazin** · 2026-11-01 · #6808: “Customer > quotation > no add option”  
> **Ilan** · 2026-11-01 · #6810: “Yes that also will add”  

**Screenshots he sent:**

<p><img src="img/6809.jpg" width="230" alt="#6809 from Lazin, 2026-11-01"></p>

**Where it stands:** Done: operator app Customer › Quotes has “New quotation” and select-to-delete (1–2 Nov, on main); web customer page has “Add quotation”.

### D15

**Pick Offload or Pick-up when adding a location** — ✅ Done  
<sub>Messages: #8124–8135</sub>

**What he asked:** In Create trip, stops added in between (Makkah) showed as just “Stop”.

**In the chat:**

> **Lazin** · 2026-11-05 · #8124: *(video — not readable here)*  
> **Lazin** · 2026-11-05 · #8125: *(voice note — no translation yet)*  
> **Lazin** · 2026-11-05 · #8129: *(voice note — no translation yet)*  
> **Ilan** · 2026-11-05 · #8135: “Feedbacks pole offload , and pick-up selecting for location add aakam”  

**Screenshots he sent:**

<p><img src="img/8127.jpg" width="230" alt="#8127 from Lazin, 2026-11-05"></p>

**Where it stands:** PR #371 (merged into dev 15 Nov): a Load / Offload chip on every added stop (operator app and web), kept on the trip and on quotations. Needs a release + operator build.

---

## E. Getting the apps onto phones

| # | Request | Status |
|---|---|---|
| [E1](#e1) | Installing via Play test links is too hard | 🟡 Partly / not confirmed |
| [E2](#e2) | Add drivers’ Gmail to the tester list | ✅ Done |
| [E3](#e3) | Farman Ali: “App not available” on Play | ❓ Waiting on us |
| [E4](#e4) | Operator app for the Android ops phone | ✅ Done |
| [E5](#e5) | Tutorial videos for drivers | ✅ Done |
| [E6](#e6) | How many testers accepted? | ✅ Done |
| [E7](#e7) | Leave the internal test: everyone, or 10–15 enough? | ❓ Waiting on us |

### E1

**Installing via Play test links is too hard** — 🟡 Partly / not confirmed  
<sub>Messages: #131, #137, #6393–6396, #9297–9299</sub>

**What he asked:** Many drivers cannot get through the test links.

**In the chat:**

> **Lazin** · 2026-10-14 · #131: 🎤 “This is what I said earlier. If we send this link and ask to install, most people, not most, some people won't understand it. But they can drive very well. One person, someone like that is coming. But that's the thing. There's no point in complaining, there will definitely be around three to four, three to five people like this. Anyway, we just need to set it up for them. That's what I said. If we make it as simple as possible without any difficulty for them, they can run it without any confusion.”  
> **Ilan** · 2026-10-14 · #137: 🎤 “Ah, okay okay. That is a big hassle now, having to send that Google Play Store video and then install it. That is indeed a big hassle. If that hassle could be avoided, it would be much easier for them. Let us check. To see if it can be made easier somehow.”  
> **Lazin** · 2026-10-31 · #6393: “Playstore thorann gmail id screenshot aykan parnjatha”  
> **Lazin** · 2026-10-31 · #6395: “Ningl ee playstore scene onnu setaki .. adtha set drivern engilum sugam avete😅”  
> **Lazin** · 2026-10-31 · #6396: “App run cheyne kaalum pani download akipikan an😂”  
> **Lazin** · 2026-11-12 · #9297: 🎤 “Dude, this app isn't working like that for me. It's just downloaded and running. When I press open, it shows me that and the app opens, nothing else.”  
> **Lazin** · 2026-11-12 · #9298: “Nirbendham avum le🥲”  
> **Lazin** · 2026-11-12 · #9299: 🎤 “Wa alaikum assalam. Yes brother. Brother, there is a new link every day. We don't know much about how to download this or what to do. The guy in the room usually does it for us. We are on duty. When he goes back in the evening, he will check. We don't know how to do this or what to do.”  

**Where it stands:** Moving from closed testing to the public Play Store (#9007).

### E2

**Add drivers’ Gmail to the tester list** — ✅ Done  
<sub>Messages: #5, #5468</sub>

**In the chat:**

> **ALAN** · 2026-10-14 · #5: “[email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed] [email removed]”  

**Screenshots he sent:**

<p><img src="img/5468.jpg" width="230" alt="#5468 from Lazin, 2026-10-29"></p>

**Where it stands:** Done by Alan.

### E3

**Farman Ali: “App not available” on Play** — ❓ Waiting on us  
<sub>Messages: #658–680</sub>

**In the chat:**

> **Lazin** · 2026-10-17 · #660: 🎤 “This is the Gmail ID of a driver named Farman Ali. In his Chrome, it shows this same one. Similarly, in the Play Store, it shows this same one. But he is unable to download; the app is not showing. So, will it be something else? Should we check with some other Gmail?”  
> **ALAN** · 2026-10-17 · #671: 🎤 “If that's the case, is this his other Gmail ID? If there's another Gmail ID, put that in. We can set it up on that.”  
> **ALAN** · 2026-10-17 · #672: *(voice note — no translation yet)*  
> **Lazin** · 2026-10-17 · #679: 🎤 “So what can we do? Now it's showing 'App not available'.”  
> **ALAN** · 2026-10-17 · #680: 🎤 “Hey, anyway, I have removed his email and added it again. Also, ask him to generate a new Gmail ID if it's still not resolved after half an hour.”  

**Screenshots he sent:**

<p><img src="img/658.jpg" width="230" alt="#658 from Lazin, 2026-10-17"></p>

**Where it stands:** Re-added; no follow-up.

### E4

**Operator app for the Android ops phone** — ✅ Done  
<sub>Messages: #209–214</sub>

**In the chat:**

> **Lazin** · 2026-10-14 · #210: “[email removed]”  
> **Lazin** · 2026-10-14 · #211: “Operator app”  
> **Lazin** · 2026-10-14 · #212: “@…”  
> **Lazin** · 2026-10-14 · #213: 🎤 “This is our operator's mail ID. What they are using now, what they are using for operations is an Android phone. They have an iOS in hand. They have one, but operations are done on Android. So, how can we send them the app link, Ayya? Could you please check that and let me know?”  
> **ALAN** · 2026-10-14 · #214: 🎤 “Dude, I got a bit busy, that's why I couldn't message. It's the operator app, right? I will set that up by tomorrow night. There was some work on that app, so it got a bit delayed. I will release it and get it set up by tomorrow night. If you need it sooner than on the Play Store, I can share it as an APK, okay?”  

**Screenshots he sent:**

<p><img src="img/209.jpg" width="230" alt="#209 from Lazin, 2026-10-14"></p>

**Where it stands:** Done by Alan.

### E5

**Tutorial videos for drivers** — ✅ Done  
<sub>Messages: #3408, #7704–7706</sub>

**What he asked:** Lazin does the voice-over.

**In the chat:**

> **Lazin** · 2026-10-24 · #3408: “Avark tutorial video indaki ayach kodkan an nk”  
> **Lazin** · 2026-11-04 · #7704: “Screen record cheyth aychero”  
> **Lazin** · 2026-11-04 · #7705: “Steps”  
> **Lazin** · 2026-11-04 · #7706: “Voice over njan kodthola”  

**Where it stands:** Alan sent the videos.

### E6

**How many testers accepted?** — ✅ Done  
<sub>Messages: #8912, #8999</sub>

**In the chat:**

> **Lazin** · 2026-11-09 · #8912: 🎤 “Also, I have shared this tester thing now. So, will it be possible to see from there how many people have accepted to be testers?”  
> **Lazin** · 2026-11-09 · #8999: 🎤 “The driver who was sent to accept the test today said that this is what he saw when he opened the link. So please check what it is and let me know. Also, is it showing how many people have accepted the test?”  

**Where it stands:** Answered: Play does not show it.

### E7

**Leave the internal test: everyone, or 10–15 enough?** — ❓ Waiting on us  
<sub>Messages: #9291</sub>

**In the chat:**

> **Lazin** · 2026-11-12 · #9291: 🎤 “Bro, should we make everyone who took the test apply for leave, or is it enough to make about 10 or 15 people apply for leave? Just check and let me know how it should be, okay? I have forwarded this to everyone now.”  

**Where it stands:** Waiting on our answer.

---

## F. Third-party (3PL) trips

| # | Request | Status |
|---|---|---|
| [F1](#f1) | How should third-party trips work for one trip? | ✅ Done |

### F1

**How should third-party trips work for one trip?** — ✅ Done  
<sub>Messages: #9380–9381, #9504</sub>

**What he asked:** Tracking, a one-trip link, or the operator adding their WhatsApp updates by hand?

**In the chat:**

> **Lazin** · 2026-11-13 · #9380: 🎤 “And suppose we are creating the trip through a third party. If it's our own fleet, how will we get tracking and the driver's status updates in it? When this is done by third parties, how does it work? Will they be given any other special feature? Or will we have to coordinate through WhatsApp as we usually do? How is it? Please check and let me know.”  
> **Lazin** · 2026-11-13 · #9381: 🎤 “Since the current third-party volume is low, instead of giving it to them, they might send it on WhatsApp, right? The third party will send us photo statuses and all here, right? Then what will we have to do with that status? We will have to go into the operator app, add the photo ourselves, and specify that it reached here and reached there. If we haven't planned for that feature yet, just check and let me know.”  
> **Lazin** · 2026-11-13 · #9504: 🎤 “If we send them each link like that, will they be able to create it? How will it work for just one trip?”  

**Where it stands:** Both built (PR #369, merged into dev 14 Nov): a one-trip link for the partner’s driver (English / Urdu / Arabic, Arrived / Left + photo, location while open) and “Add their update” for the office; a “3PL quiet” to-do after 2 h with nothing heard. PR #370 fixed the partner driver’s name / phone missing on the trip page. Needs a release + operator build.

---

## Gaps

- 116 of 232 voice notes have no translation yet, so anything said only in them may be missing. Biggest gaps: the 30 Oct workflow call (#5595–5663), the 1 Nov feedback (#6937–6957), the 4 Nov Play Store notes (#7702–7820), the tracking-link notes (#7927–7965) and the 8 Nov bug videos (#8805–8819).
- 21 videos cannot be read here.
- Statuses of older items come from the chat and the bot’s reports; this week’s items (A14–A19, B8–B13, D14, D15, F1) were checked against the code.
