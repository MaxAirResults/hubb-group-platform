# GHL pipelines and tags: what is there today, and the proposed clean-up

Pulled live from the Property Care sub-account on 29 Dec 2026. Nothing has been changed.

## 1. What GHL holds right now

| Pipeline | Cards | What it is really used for |
|---|---|---|
| HUBB INBOUND SURVEY | 205 | Paid survey enquiries from Google calls and the landing page form. 84 sit in New Lead (68 of them older than 3 weeks), 53 in "Job Lost" but still marked open. No owner on 198 of 205 cards. |
| Free Survey | 69 | David's Meta leads. The healthiest pipeline: cards move, David owns the booked ones, nothing is stale past Survey Booked. |
| Remedial Works | 32 | Quote follow-up after any survey. 22 sit in Quote Sent. Only 16 have an owner (David). Values are all £0, so the board cannot tell you what is at stake. |
| General Enquiries | 0 | Unused. |

Stage lists today:

- **HUBB INBOUND SURVEY**: New Lead, Follow Up 1, Follow Up 2, Follow Up 3, Survey Booked, Survey Complete, Quote/Report Sent, Job Won, Job Lost
- **Free Survey**: New Lead, No Answer 1, No Answer 2, No Answer 3, Survey Booked, No Show, Survey Done, Sold, Not Sold
- **Remedial Works**: Quote Sent, Follow Up 1, Follow Up 2, Follow Up 3, Job Won, Scheduled, In Progress, Complete - Invoice Balance, Paid, Job Lost

Tags in use (13): `free-survey`, `meta`, `paid`, `request-survey-payment`, `property care`, `leak detection`, `drainage`, `follow-up`, `warm lead`, `high priority`, `form`, `essential guide`, `water2`.
Only four are applied consistently: `free-survey` + `meta` (54 Meta contacts), `paid` (23 paid survey contacts), `request-survey-payment` (set by the app to fire the payment WhatsApp).

318 contacts in total.

## 2. What the app already does with GHL

| App event | GHL effect today |
|---|---|
| Paid survey booked on a GHL calendar | Reconciler creates the job in the app (hourly). The card on INBOUND SURVEY is **not** moved by the app: only 1 of 67 jobs has a stored opportunity id. |
| Fee requested | Adds tag `request-survey-payment`, which fires the "Survey Payment Request" workflow. |
| Free survey quote sent / accepted / declined | Moves the Free Survey card to Survey Done / Sold / Not Sold. |
| Stage changed in the office | `set-stage` tries to mirror to INBOUND SURVEY, but without a stored opportunity id it creates nothing. |

So the app knows the truth for 67 paid jobs, but GHL still shows most of them in New Lead or Survey Booked. That is why the INBOUND SURVEY board looks dead.

## 3. The problems, in order of cost

1. **INBOUND SURVEY is stale.** 205 cards, 68 untouched New Leads, 53 "lost" still open. Nobody can read it.
2. **Three different stage vocabularies** for the same journey (Follow Up 1/2/3 vs No Answer 1/2/3; Survey Complete vs Survey Done; Job Won vs Sold). Reporting needs a translation table.
3. **Remedial Works duplicates the app.** Scheduled / In Progress / Complete / Paid are the app's works stages. Two places to update, so one is always wrong (every card is £0, 2 in Scheduled vs 6 on site in the app).
4. **No owner on most cards**, so GHL cannot show "my leads" to David, Terry or the office.
5. **Tags are ad hoc.** Nothing says "this person became a customer" or "this person had works done", which is what smart lists for re-marketing need.

## 4. Proposed shape

**Two pipelines, same five stages, nothing after Won.**

| Stage | Free Survey | Paid Survey | Who moves it |
|---|---|---|---|
| 1. New lead | Meta form / call | Google call / landing form | GHL (automatic on creation) |
| 2. Chasing | no answer attempts | follow-up attempts | GHL workflow, or office |
| 3. Booked | survey booked | survey booked and fee link sent | **App** (on booking) |
| 4. Surveyed | David has been | Terry/Graham has been, report pending or sent | **App** (sheet or survey completed) |
| 5. Quoted | quote sent on site or after | report + quote sent | **App** (on send) |
| Won / Lost | accepted / declined | accepted / declined | **App** (order form or decline) |

Everything after Won (scheduling, on site, invoiced, paid) lives in the app's Remedial works section only. The Remedial Works pipeline in GHL goes.

Keep "No show" as a flag on the Free pipeline because it drives a real re-booking workflow. On Paid it is rare; treat it as Chasing.

**Tags the app writes, so no one has to remember:**

| Tag | When | Smart list it gives you |
|---|---|---|
| `free-survey` / `paid-survey` | on card creation (already partly there) | by funnel |
| `source:meta` / `source:google` / `source:form` / `source:referral` | on creation | by channel, for ad spend |
| `surveyed` | survey completed | people we have met, never quoted |
| `quoted` | quote sent | open quotes to chase |
| `customer` | order form / accepted | past customers |
| `works-complete` | works signed off | review requests, guarantee reminders |
| `lost` | declined or dead | win-back list in 6 months |
| `landlord` / `homeowner` / `tenant` | from the survey sheet's customer type | message tone and offers |
| `request-survey-payment` | keep as is | fires the payment WhatsApp |

Tags are additive. A contact can be `paid-survey` + `source:google` + `customer` + `landlord`. Smart lists then do all the filtering without any pipeline gymnastics.

## 5. Changes this means in GHL (not done yet)

1. **Rename stages** on Free Survey and INBOUND SURVEY to the shared five (rename, not delete, so cards and workflow triggers survive). INBOUND SURVEY becomes "Paid Survey".
2. **Archive Remedial Works and General Enquiries** after moving the 22 open Quote Sent cards onto their survey pipeline at Quoted. The app already holds all 32 as jobs.
3. **Mark the 53 "Job Lost" cards as lost** and park the 68 stale New Leads as lost with tag `lost`, so the board shows live work only. They are not deleted, they stay searchable.
4. **Retire dead workflows**: "Quote Follow Up Work Flow" and "Remove From Follow Up Workflow" point at deleted stages (0 runs in 60 days). "Free Survey - Survey Done to Quote Sent" goes with the Remedial Works pipeline. The 11 drafts stay drafts.
5. **Create the tags** above (GHL creates them on first use, so this is really the app doing it).

## 6. Changes in the app

1. Store the GHL opportunity id on every survey job (the reconciler can find it by contact) so the card moves with the job. This is the single fix that makes the Paid board readable.
2. One mirror function: job stage → pipeline stage + tags, called from booking, survey completion, send, accept, decline. Most of these hooks already exist and just need to write to the right pipeline.
3. Owner: free cards to David, paid cards to the surveyor assigned in the app, chased cards to the office user.
4. Monetary value on the card = quote total, so the GHL board shows what is at stake.

## 7. Order of work

1. App stores opportunity ids and starts tagging (no visible change in GHL yet, zero risk).
2. Rename the stages in GHL (10 minutes in the UI, by Max or me with Chrome).
3. Switch the mirror to the renamed stages. Check both boards for a week.
4. Move the 22 Remedial Works cards, mark the dead ones lost, archive the two pipelines and the dead workflows.

Scale note: this gives one vocabulary for Property Care. When Leak Detection gets the same treatment it uses the same five stages and the same tags with `source:` and `leak-detection`, so group reporting is one query.

## 8. Done on 29 Dec 2026

- Checked every published workflow in GHL by hand. None of them sends a customer message on a pipeline stage change. Messages go out only on appointment booking (Free and paid £399 confirmations), on the `request-survey-payment` tag (fee WhatsApp), and to the team on new Meta leads. So moving cards is silent.
- Set to Draft, then deleted: Remedial Works Automation, Free Survey - Survey Done to Quote Sent (both created duplicate cards), Quote Follow Up Work Flow and Remove From Follow Up Workflow (triggers pointed at deleted stages).
- Renamed stages. Ids unchanged, so nothing in the app or in workflow triggers broke. HUBB INBOUND SURVEY is now **Paid Survey**: New lead, Chasing 1-3, Booked, Surveyed, Quoted, Won, Lost. **Free Survey**: New lead, Chasing 1-3, Booked, No show, Surveyed, **Quoted (new)**, Won, Lost.
- App: one mirror (`api/_pc/lib/ghlMirror.js`) moves the card, sets owner, value and tags on every stage change, and the hourly reconciler re-checks jobs touched in the last two hours. A card GHL already has at Won or Lost is never pulled back by the app; it is reported instead.
- Backfill: 61 of 67 app jobs updated in GHL (45 stage moves, 39 owners set, 34 values, tags on all 61). 6 conflicts left for the office: GHL says Won but the app says quote sent for James Rood, Ben Keeble, Ian Carpenter, Clare Thomas, Danni Marcello; GHL says Lost for Joshua Bond.
- 16 Remedial Works cards with no app job (paper quotes) got a Quoted card on Free or Paid Survey and the `quoted` tag, so nothing was lost when Remedial Works went.
- 53 Paid Survey cards sitting open in Lost closed as lost. 69 New leads older than three weeks with no booking parked as Lost with the `lost` tag (win-back list). One Free Survey Lost card closed.
- Deleted pipelines: Remedial Works, General Enquiries.
