# App ↔ Dashboard sync status

Living tracker for the two-sided integration. Update this whenever either
side ships something that touches the shared surface (schema, rules,
indexes, collections). Last updated: 2026-08-01 (indexes live, sync verified; NOTE: the app has no repo — see items 8–9).

## Ground rules (agreed direction — confirm with Samson)
1. **`firestore.rules` in this repo is the single source of truth.** Rule
   changes land here and deploy via `npm run rules:deploy`. Console edits
   WILL be overwritten by the next deploy. Samson's 2026-07-27 additions were
   merged in verbatim (commit dc14aa8) — nothing of his was lost.
2. **`src/lib/schema.ts` + `docs/booking-contract-for-app.md`** define shared
   document shapes. Changes go through the repo, both sides pull.
3. **`firestore.indexes.json`** is the canonical index list. Any new
   composite query gets its index added here FIRST.

## Samson's observed work (from live data + his ruleset, not assumptions)
- ✅ Deployed app-side rules (2026-07-27): profiles, favorites, moments,
  friends, notifications, reviews, points_ledger, chat_* + customer
  bookings read/create. He preserved all dashboard rules — good hygiene.
- ✅ App writes CONTRACT-CONFORMANT bookings — verified live: one booking
  (Palmera Run Club) matches v3.3 field-for-field with valid
  provider/company/experience references. The contract-first approach works.
- 🔄 PayDunya integration in progress (test tokens observed). His payment
  writes were being DENIED by rules (no customer-update rule existed) →
  8 orphan `{payment}`-only docs in `bookings`. Rule gap fixed on our side
  (2026-08-01); he should now write `payment` onto the booking doc itself.
- 🔄 He is actively working through the security-review feedback (his words).

## Our side — shipped 2026-08-01 (commit 678d0dc)
- `firestore.indexes.json` + deploy script (creation blocked on IAM; console
  links pending Arjun's click).
- Money-layer readers now log query failures loudly.
- Customer-update rule on own bookings (anchors + money frozen) — unblocks
  his payment writes. `Booking.payment` map added to schema + contract.
- Contract doc: reservation-mode spec (no payment step, "Confirm",
  paymentStatus 'unpaid', no 1/1-collected for solo), index requirements.

## Open items by owner
| # | Item | Owner | Status |
|---|---|---|---|
| 1 | Create 5 composite indexes (console links) | **Arjun** | ✅ done 2026-08-01 — all 5 Enabled |
| 2 | Verify dashboard query returns Jordan's booking post-index | us | ✅ verified — 7 reservations return (provider + company-scoped), customer my-bookings works |
| 3 | Point payment writes at the booking's own doc id | **Samson** | 🔴 ESCALATED 2026-08-04: still writing to self-generated `bk-XXXXXXXX` ids that match NO real booking — the paid flow creates a payment-only doc and NEVER creates the booking itself. This is why Jordan's paid reservations don't appear on the partner dashboard. Correct flow per contract: create the booking doc first (all v3.3 fields), then update THAT doc's `payment` map. **✅ FIXED & VERIFIED 2026-08-13: paid bookings are full docs with the payment map on the same doc (stripe pending/completed observed); all 4 spot-checked paid bookings appear in the partner dashboard query; orphan count frozen at 25 (latest 2026-08-10 — none since the fix). Freeze lifted.** |
| 4 | Confirm the orphan payment docs are abandoned → we wipe | **Samson** confirm, us delete | orphans FROZEN at 25 since the fix (latest 2026-08-10) — now confirmed legacy; ready to wipe on Samson's nod (refund the completed $0.89 Stripe session first — Jordan decides) |
| 4b | Payment provider: RESOLVED — dual rails are by design (Arjun 2026-08-04): PayDunya (mobile money, XOF) + Stripe (cards). Contract + schema now document both shapes. Booking money fields stay XOF regardless of charge currency. Item 3 (booking doc never created on the paid path) is unchanged and still the blocker. | — | ✅ documented |
| 5 | Free-reservation flow (no payment, "Confirm", points) | **Samson** | spec now in contract doc |
| 6 | App-side rules hardening (points self-grant, open chat, favorites delete, notification spam) | **Samson** specs the change → we land it in repo + deploy | pending — flagged ⚠ inline in firestore.rules |
| 7 | Server-side validation of client-authored booking money fields | joint (needs Cloud Function or trusted server) | pre-launch requirement, not blocking testing |
| 8 | Agree rules-through-repo workflow explicitly | **Arjun ↔ Samson** | UPDATED: Samson has NO repo (Xcode → TestFlight directly). Therefore ALL rules changes flow through THIS repo — he requests, we land + deploy. He must not console-edit. |
| 10 | Company logo mislink (Jordan, feedback 15): logos ARE set on `companies/{id}.logo` (verified live — Palmera Services, Dikoum Tower, Love_auto221 all set) but the app doesn't display them. App should read `companies/{companyId}.logo` (and `heroPhoto`). | **Samson** | flagged 2026-08-12 |
| 11 | Nothing ever marks bookings `completed` — 0 of 70+ bookings platform-wide. Breaks: app profile "Completed" counts (Jordan, feedback 15), dashboard completion-rate/revenue/payout-readiness (all keyed on completed). Need a completion mechanism: auto-complete N hours after `scheduledFor` (server), partner action, or app action. | **joint — decide design** | flagged 2026-08-12 |
| 12 | External share links point at `palmera.app/e/{id}` + `palmera.app/invite` (feedback 15 sharing scenarios). Those URLs need real landing pages (experience preview → App Store / deep link). Decide domain (palmera.app vs palmeraexp.com); dashboard repo can host the landing routes. | **Arjun + Samson** | flagged 2026-08-12 |
| 13 | Abandoned checkouts on INSTANT listings sit at `status: 'pending'` forever (payment map stuck `stripe/pending`). Verified 2026-08-13: 6 such bookings — 3 were manually declined by the partner, 3 manually confirmed hours/days later, even though the listings are instant-confirm. Dashboard side now treats these as "awaiting payment" (not partner action, no email). App side: consider expiring an unpaid checkout after N minutes, or a distinct status, so they don't linger. | **Samson** | flagged 2026-08-13 |
| 14 | **Guest names for a party (the ask).** Dashboard now shows partners a guest panel (spend/visits with them) + group payment progress from `payersCount`/`paidCount` — all zero-impact. What we CAN'T show is WHO else is in the party: that lives in `invites`, whose read rule is participant-only (a partner is neither). Preferred fix: denormalize onto the booking the app already writes — `guests: [{ uid, name, paid }]` (or populate the existing `copayUids` consistently plus names). Alternative: add an isAdmin/partner read clause to `invites`, but rules can't join cheaply. | **Samson** | asked 2026-08-16 |
| 15 | **Undocumented booking fields, now read by the dashboard.** The app writes `checkout{payers,uid,customerPhone,customerEmail,nights,selections}`, `payersCount`, `paidCount`, `copayUids`, `nights`, `pointsAwarded` — none were in the v3.3 contract. Additive so nothing broke; typed as optional in schema.ts and used for guest/payment display. Please keep `payersCount`/`paidCount` accurate — the partner UI shows "N of M paid" from them. `copayUids` is currently empty on most docs. | **Samson** FYI | documented 2026-08-16 |
| 16 | **Money collected on a declined booking.** bk-09CDD842 is `declined` with `paidCount: 1, payersCount: 2` — a guest paid a share and the partner then declined. Nothing on either side surfaces or refunds it. Need a rule: declining/cancelling a partially-paid booking must trigger a refund path. | **joint** | flagged 2026-08-16 |
| 17 | 🔴 **Every checkout attempt creates a NEW booking + a NEW live Stripe session.** Confirmed 2026-08-16 — not split-pay (all duplicate sets have ONE distinct customerId). Evidence: Sunday Brunch ×3 in 34s, sessions cs_live_a1KwyFlmCW / a1Ix6KR49M / a10XDt6HcT; Palmera Paddle ×2 in 30s (first abandoned `paid:0`, retry `paid:2` — BOTH ended up `confirmed`, so the partner holds a phantom booking); Palmera Hotel ×2 at 00:30, **both with `paidCount: 1` and separate live sessions → the same stay was charged twice**, and both were then declined (see item 16). Fix: idempotency on the create path — reuse the existing pending booking + its Stripe session for the same (uid, experienceId, scheduledFor) instead of creating another. Dashboard mitigations shipped: one email per party, "Doublon possible" chip on later copies. | **Samson** | 🔴 URGENT — real double charges |
| 9 | ⚠⚠ App source exists ONLY on Samson's laptop — no version control | **Samson** | URGENT: create private palmera-app repo from Xcode (Source Control → New Git Repository → push). TestFlight stores builds, not source; a dead laptop = lost app. |

## Notification emails (ours)
Resend, from `reservations@palmeraexp.com`; templates in
`src/lib/email-templates.ts`, every send/skip/failure in `email_log`
(`/admin/emails`). Primary path since 2026-10-25: the app's
`onBookingWritten` posts `{ bookingId, event }` to `POST /api/notify/event`
(`docs/app-notify-event-contract.md`, shared `NOTIFY_SECRET`). The GitHub
poll (`.github/workflows/notify-bookings.yml`, throttled to a few runs a
day) is the backstop keyed on missing `notified.*` stamps, and sends the
time-based mails (12h partner reminder, member day-before reminder).

## Rules sync log
- 2027-01-01 ✅ **App server d33 to d37 are live (Samson): tickets, codes, bottle upgrades, split add-on orders. No rules or index change. Live `functions/index.js` is on GitHub (`samsonjiya002/palmera-expo`, branch `feat/dec17`).**
  - **Tickets (100, 102)**: `bookings.ticketHolders[]` `{ ticketId, seat, optionId, optionName, uid, name, phone, paidByUid, paidByName, qrVersion, scannedAt, assignedAt, status }`, plus `ticketHolderUids` and `ticketPhoneHashes` (ours, for lookups). The QR carries `ticket` and `v`; `checkInBooking` refuses an older version. A ticket given to a phone number joins the account that signs up with it. Declined tickets go back to the buyer.
  - **Codes (69)**: every checkout takes `discountCode`. Same sum as `src/lib/discount-shape.ts`. One document per use at `discount_codes/{companyId}__{CODE}/uses/{bookingId}` (**the id is the booking id, not a payment id**) with `status: 'held' | 'used' | 'released'`; a hold lasts 30 minutes and only `used` is a real use. `bookings.discount { code, amountXof }`. `bookingTotal`, commission and payout are after the discount. **`admin_settings/discounts.live` is still off on purpose**: turn it on once iOS 2.02 and Android 3.37 are in the stores, because older apps have no Code field.
  - **Bottle upgrades**: `options.bottleUpgrades` is now priced on the server, so the dashboard can add the input. The booking line carries `upgradeOf` (the table option id) and `upgradeName`.
  - **Split "Add to my booking" (62)**: `event_orders.payers[] { uid, name, amount, status: 'paid' | 'unpaid', paidAt }`, `payerUids`, `paymentStatus: 'part_paid'` and `status: 'waiting'` until every share is in, then `paid` / `paid`. One reminder after 3 hours; after 48 hours `splitNeedsReview: true` and an admin alert. Nothing is refunded by itself.
  - **Deleted reviews (99)**: your two notes said different things (delete the photos / keep the file). We do both: the file is deleted only when no other review, listing, option, business or moment uses it.
  - **Website bookings (110)**: now also matched by email, for new accounts and for members who already have the app. Only an email that Google or Apple has checked counts; an unchecked email never claims a ticket.
  - **Money fixes**: an add-on order of several units used to record a total of 0; a first payment on a seasonal stay was charged at the base price. Both fixed for new orders. Old orders were not changed.
- 2027-01-01 ✅ **App server d31 + d32 are live (Samson, answering Arjun's Dec 31 list). No rules or index change. The live `functions/index.js` is on GitHub again: `samsonjiya002/palmera-expo`, branch `feat/dec17`, `functions/index.js`.**
  - **Refund retries**: no limit on pawaPay refund ids any more (`pawapay_refund_seq/{depositId}.next` remembers where to start). The wallet is read first; a low wallet uses no attempt. Other failures are retried for 48 hours (`refundRetrySince`). `bk-C09E3FB7` is parked on `PAWAPAY_WALLET_OUT_OF_FUNDS` and goes out at the first 30 minute run after the top-up.
  - **`admin_settings/refunds`**: the server writes `retryLive: true`, `wallets [{ currency, balance, provider }]` and `walletAt` every 30 minutes and after each pawaPay refund settles.
  - **`refund_retries/{bookingId}__{payer}` (113)**: on create with `status: 'queued'` we set `sending` in a transaction, reset `refundRetries` to 0, run the ledger refund with our own refund id and write it back as `refundId`. `done` / `failed` only when the provider confirms; a timeout stays `sending`. `payer` is `host` or a uid.
  - **Refunds sent by hand**: card payments carrying `payment.refundManual` or `copayRefundManual.{uid}` are marked refunded in the ledger and skipped. The mark is ignored for pawaPay.
  - **Website guest refunds**: a booking with `source: 'web'` and no `customerId` is refunded from `payment`, checked against `web_payments/{webPaymentId}` (Stripe: metadata `kind: 'web_pay'` + `paymentId`; pawaPay: `pawapay_payments` with `role: 'web'` + `webPaymentId`). Its ledger key is `web`. A paid booking declined or cancelled with no payer found gets `refundNeedsReview: true` and `refundNoPayer: true`.
  - **Pushes**: a dashboard push about a listing now carries `exp_id`, `exp_stable_id` and `target: 'experience'`; one about a business carries `target: 'company'` + `company_id`. Each phone gets a push once, even with two accounts on it. `shownOn: 'website'` listings and listings published again (`takenDownAt`, `takedownSkippedAt`, or our new `experiences.newListingPushAt`) send no "new listing" push.
  - **`push_targeted` (107)**: read on create and every 5 minutes (`queued`, or `scheduled` with `sendAt` passed). Claimed in a transaction (`sending`), sent only to `recipientUids`, skipping members who turned news off, then `sent` / `failed`, `sentAt`, `sentCount`. `cancelled` is never sent. The server sets **`admin_settings/push.interestsLive: true`** at its first run.
  - **Second ticket**: `event_orders` (and their `items[]`) carry **`isTicket: true`** when the option's group has `kind: 'tickets'`. `guestCount` is not raised. The apps show it as "Ticket 2 of 2" with its own QR.
  - **`bookings.source: 'app'`** is set by the server on app bookings. **`bookings.coveredByNames`** = `{ uid: { name, payerName, payerUid } }`.
  - **Paid `event_orders`** get `commissionRate`, `commissionAmount`, `payoutAmount`, `commissionSet`.
  - **`payment.cardMoneyAt: 'bank'`** is written when the Stripe payout holding that charge has landed (checked every 6 hours). `'wallet'` is for whoever does the top-up; we do not write it.
  - **NEW endpoints for the dashboard (POST, `Authorization: Bearer NOTIFY_SECRET`, same base URL as the other functions):**
    - `recordPayout` `{ companyId, bookingIds[], orderIds[], reference, method, paidAt, note, requestId, by }` → writes `payouts/{id}` `{ companyId, status: 'paid', paidAt, netAmount, grossAmount, commissionTotal, reference, method, bookingIds, orderIds }`, one `ledger` row per booking or order (`type: 'payout'`, negative amount, `bookingId` / `orderId`, `payoutId`), and `payoutId` + `paidOutAt` on each booking and order. The sum paid is the sum of `payoutAmount`, so commission is never taken twice.
    - `requestPayout` `{ companyId, bookingIds[], orderIds[], by, note }` → writes `payout_requests/{id}` `{ companyId, providerId, status: 'requested' | 'paid' | 'rejected', bookingIds, orderIds, grossAmount, commissionTotal, netAmount, currency, by, note, requestedAt, payoutId, paidAt }`.
  - **Apps (iOS 2.01, Android 3.36)**: noon takedown rule with `takedownSkippedAt`; "This event has ended" with no Book button; `shownOn: 'website'` hidden everywhere; `config/newOnPalmera.picks` row before Handpicked; reviews button beside Follow (stars worked out from the reviews, `hiddenPhotos` skipped); the Message button reads `whatsapp` first; push taps open the listing or the business; interests editable in Settings (still `profiles.activity_prefs`).
  - **The "next round" items are done**: see the entry above.
- 2026-12-31 ⚠ **Guest photos, French texts, codes, table blocks, deleting a partner (Arjun, Jordan's 54, 69, 70, 72, 73, 74, 83).** One rules line (deploy after pulling `main`): a review's author cannot clear `hiddenPhotos`, same as `hidden`.
  - **Reviews**: always write `exp_doc_id`. `photos` and `video_url` as Palmera Storage links, video files ending in .mp4, .mov, .m4v or .webm. Keep the file when a review is deleted: a listing may use the same link. The website now shows a business's reviews.
  - **French texts**: the dashboard now also writes `titleFr`, `includesFr`, `highlightsFr`, option `nameFr` / `descriptionFr`, `optionGroups[].nameFr` / `nameFrSrc`, `i18nAuto.fields`, `groupsFrAuto`. Please never overwrite a text a person typed. **PROPOSED for listings written in French**: `titleEn`, `includesEn`, `highlightsEn`, option `nameEn` / `descriptionEn`, `optionGroups[].nameEn`.
  - **`discount_codes/{companyId}__{CODE}/uses/{paymentId}`**: one document per use. `expiresAt` is the first moment the code no longer works.
  - **`table_holds` blocked by hand**: never reset `at` on a document with `blocked: true`. Bottles count as chosen when the booking has the `vip-bottles` lines named "Bottle N: ...".
  - **NEW, ours only, no client access**: `client_lists`, `client_invites`, `deleted_partners`. When a partner is deleted, kept bookings read "Former partner" / "Former listing".
- 2026-12-31 ⚠ **What the dashboard needs from the apps and the server, all in one place (Samson, evening).** The full list with the reasons is in the document Arjun sent on Dec 31; this is the contract. No rules or index change.
  - **Pushes that open a listing (97, 112), server only**: `onPushRequestCreated` and `sendScheduledPushes` should also pass `expId: d.experienceId` and `expStableId: p3StableIds(d.experienceId).ios` to `createNotification`. Both apps route on `exp_id` / `exp_stable_id`.
  - **Pushes that arrive twice (98)**: send once per phone token, not once per account. The dashboard now asks before it sends the same message, or the same listing within 30 minutes, to people who already got it (`src/lib/push-repeat.ts`).
  - **A ticket bought with Add to my booking**: please write **NEW `event_orders.items[].isTicket: true`** when the option's group has `kind: 'tickets'`, and show it with the tickets, with its own QR code. Do not raise `guestCount`: the dashboard already counts it as a person.
  - **Website bookings (`source: 'web'`) in every refund path**: `customerId` is null and `webPaymentId` points to `web_payments/{id}`. The payment to refund is `payment` on the booking. Stripe metadata: `{ kind: 'web_pay', paymentId }`. `pawapay_payments`: `role: 'web'`, `webPaymentId`. When no payer can be found for a paid booking, set `refundNeedsReview: true`.
  - **Automatic refund retry**: keep trying for 48 hours, and do not use up an attempt while the payout wallet is too low.
  - **`refund_retries` (113), simpler than below**: when `queued`, set `sending` in a transaction and run your existing ledger refund with your own refund ID; write it back as `refundId`. `done` / `failed` only when the provider confirms. Then set `admin_settings/refunds.retryLive`.
  - **Refunds closed by hand**: the automatic retry should skip card payments that carry `payment.refundManual` or `copayRefundManual.{uid}`. pawaPay refunds are closed only by pawaPay.
  - **Money owed to partners (110)**: write `commissionRate`, `commissionAmount`, `payoutAmount` on paid `event_orders`, as on a booking; `payouts` and `ledger` when a partner is paid; `payout_requests` for Cash out.
  - **`table_holds` blocked by hand (83)**: the dashboard may write `{ expId, optionId, night, number, bookingId: 'manual', uid: '', blocked: true, note, by, at }` with your id formula and `at` = the day after that night. `p29HoldLive` already reads it as taken. Please keep that rule, and do not delete these.
  - **PROPOSED `event_orders.payers[]` (62)**: `{ uid, name, amount, status: 'paid' | 'unpaid', paidAt }`, to split an Add to my booking order.
  - **NEW `discount_codes/{companyId}__{CODE}` (69)**: `companyId, code, kind ('percent' | 'amount'), value, experienceIds|null, optionIds|null, maxUses|null, uses, expiresAt|null, memberUids|null, active`. Priced and counted by the server only; `discount { code, amountXof }` on the booking. Hidden from businesses until **`admin_settings/discounts.live`** is true.
  - **NEW `reviews.hiddenPhotos[]` (54)**: photo addresses Palmera has hidden. Please do not show them.
  - **`shownOn: 'website'`** must also be skipped by `onListingPublishedFollowers`.
- 2026-12-31 ⚠ **Reservations, numbers, refunds, money and pushes (Arjun, Jordan's 90, 93, 99, 105, 106, 107, 110, 113).** No rules or index change.
  - **PROPOSED `bookings.ticketHolders[]`**, written by the app's server, read by the dashboard already: `{ ticketId, seat, optionId, optionName, uid|null, name|null, phone|null, paidByUid, paidByName, qrVersion, scannedAt|null, assignedAt }`. `seat` is the id its QR carries today.
  - **`bookings.source`**: `'web'` on website bookings; missing means the app. The WhatsApp alert and the dashboard now say which.
  - **`companies/{id}/private/staff_contacts.list[]`**: `role: 'all'` rows may carry `label` and `alerts { bookings, cancellations, payouts }`. Server only. `companies.whatsapp` (copied to each listing) stays the one Message button number.
  - **NEW `refund_retries/{bookingId}__{payer}`**: `bookingId, payer, provider, reference, amountXof, refundId, attempt, status (queued | sending | done | failed), failureCode, notSentByHand, by, at`. Nothing is written until **`admin_settings/refunds.retryLive`** is true. The same document should carry `wallets [{ currency, balance, provider? }]` and `walletAt`.
  - **NEW, optional `bookings.payment.cardMoneyAt`**: `'bank' | 'wallet'`, where a card booking's money is.
  - **NEW `push_targeted/{id}`**: `audience: 'interest', interest { categories, sources, city }, recipientUids[], audienceSize`, the usual texts, `experienceId, sendAt, status, sentAt, sentCount`. Nothing is written until **`admin_settings/push.interestsLive`** is true.
  - `reviews/{id}` can be deleted by our server (Palmera only); the text is kept in `admin_actions`.
- 2026-12-31 ⚠ **Listings: where they show, past events, New on Palmera (Arjun, Jordan's 88, 103, 109, 111).** No rules or index change.
  - **NEW `experiences.shownOn`**: `'app' | 'website' | 'both'` or missing (= as today), saved together with `webCheckout`. **The apps must hide `'website'`** from home, search, map, category lists, the business page and every automatic push.
  - **Past one-time events come off by themselves**: at 12:00 noon Dakar on the day they end, or at their end if that is later. We set `status: 'unpublished'`, `active: false` and **NEW `experiences.takenDownAt`**. **NEW `experiences.takedownSkippedAt`** = the takedown time a person overrode by publishing again. Please hide on the phone by the same rule, unless `takedownSkippedAt` equals that time. Tickets, QR codes, Calendar and booking details must open without the listing. Please send no "new listing" push when one is published again.
  - **NEW `config/newOnPalmera.picks`**: `[{ companyId, from, until, since }]`, array order = the order to show. `from` and `until` are `YYYY-MM-DD` or null, Dakar time, both days included. Skip businesses with nothing live; hide the row when empty. `since` is for "joined X days ago".
  - **NEW `config/featured.picks[<area>]`**: `[{ experienceId, from, until }]`. `config/featured.byCity` still holds the one showing now, so the apps change nothing.
- 2026-12-31 **Agreements and website emails (Arjun, Jordan's 108, 112, 114).** Nothing for the apps. No rules change; new server-only collections `standard_agreement`, `agreement_amendments`, `app_invites`, `app_invite_stops`. `signoff.agreementVersion` can now be `v2.2-2026-12` or start with `std-`. Emails to website guests are off until an admin turns them on, and stop once `customerId` is set on the booking.
- 2026-12-29 **New subcollection `companies/{companyId}/activity` (Arjun, Jordan's Dec 24 to 28 list: 91).** The team activity log. Written and read only by the dashboard's server; no client access, no rules change. The apps have nothing to do.
- 2026-12-29 ⚠ **Website photo, website-only switch, commission at cash-out (Arjun, Jordan's Dec 24 to 28 list: 95, 101, 102).** No rules change. The apps have nothing to do for the first two.
  - **NEW `experiences.webPhoto`, `experiences.webPhotoPhone`** (URL or null): photos for palmeraexp.com only. **Please never show them in the apps**; the apps keep `img`.
  - **NEW `options.soldOnWebsite`** (bool, missing = true): `false` means sold in the app only. The apps ignore it and keep selling the option as today.
  - **NEW `companies/{id}/private/admin.commissionAtCashout`** (bool). Yes to your cash-out proposal, with one change: the switch lives here, not on `companies/{id}`, because a business can edit its own company document and must not be able to flip this. The owner and a team Admin can read it; only Palmera writes it.
  - What it changes today: only what the partner dashboard SHOWS (full amount on each booking, commission once on the total). `commissionRate`, `commissionAmount` and `payoutAmount` on bookings do not change. **So a cash-out must pay the sum of `payoutAmount`, or the sum of `bookingTotal` minus commission, never `payoutAmount` minus commission again.** `payout_requests`: yes, please propose its fields.
- 2026-12-28 **Claude connector: the rest of the admin (Arjun, for Jordan).** No rules change, no new fields. Palmera's own connection can now set `experiences.webCheckout`, `companies/{id}/private/admin` (`commissionRate`, `experienceRates`), `companies/{id}/private/payout`, the contact person and login, and delete a business that has nothing live, booked or billed.
- 2026-12-26 **Web Wave and Orange Money: no paying twice (Arjun).** No rules change.
  - While a Wave or Orange Money page may still take money (17 minutes from the start), the same bill link or event cart cannot open another payment. The same guest gets their existing page back (`web_payments.payUrl`). So please write `mobileMoney.status: "failed"` **as soon as** the guest cancels, it fails or it expires: that is what lets them pay another way at once.
  - `config/features.webMobileMoney` now has a switch in Admin > Bills. Off stops new payments; ones already open still book.
  - **Please confirm:** (1) the web checkout expires after 15 minutes; (2) you call `/api/pay/mobile-money` again when it answers 5xx; (3) refunds work on these bookings while `customerId` is null.
- 2026-12-26 ⚠ **Wave and Orange Money on the web, and notifications in both languages (Arjun, answering Samson 12-26).** No rules change.
  - **`POST /api/pay/mobile-money`** exists (same bearer, `{ paymentId, status }`). We settle from `web_payments/{id}.mobileMoney`, not from the body. Answers 200 when settled, 404 unknown payment, **503 when told `paid` before `mobileMoney.status` is `paid`: please write the record first, and retry on any 5xx**. Safe to repeat. A scheduled job also picks up any paid one we missed.
  - `web_payments.method` = `card | wave | orange`. The booking's `payment` = `{ provider: "pawapay", method, checkoutId, depositId, mmProvider, payerPhone, amountXof, currency: "XOF", status: "completed" }`.
  - `web_payments.status` can go from `expired` or `failed` to `paid` when mobile money arrives late, or to `review` when the places are gone or the bill was already paid.
  - Off switch: `config/features.webMobileMoney: false` (absent = on).
  - **Please confirm:** `refundBooking` works on these bookings when `customerId` is null.
  - **Push form:** English and French boxes; we write `titleEn`, `titleFr`, `bodyEn`, `bodyFr` when both are filled. With one language only, we write plain `title`/`body` for everyone.
- 2026-12-26 ⚠ **Samson, for Arjun: web bills in the app (94), Wave and Orange Money on the web (65/87), notifications in the member's language.** Server deployed (17 functions). No rules change.
  - **Linking web bookings and bills to an account:** runs when a member saves their phone (sign up or later), and also the moment a web booking is created if its phone already belongs to exactly one member. The apps do not check phones by code, so a phone only links when exactly one account holds it; an email only links when Google or Apple verified it. The booking gets `customerId`, `userId`, `webClaimedAt` (your `newsOk` is kept). If it has `billId`, the bill gets `payerUidList += uid` and `webUids.{uid} = { payerId, bookingIds, receipts }` (server only). The member then sees it in **My bills** (iOS 2.00 / Android 3.35) as Paid with the receipt.
  - **`draft` bills are never collected in the app.** A member linked by a web payment can see a draft bill (others still paying by link) but the app shows "Pay by link"; `billAction` claim and `payBill` refuse it.
  - **Wave and Orange Money on the web:** yes to your shape. `POST https://us-central1-palmera-platform.cloudfunctions.net/webMobileMoney` with `Authorization: Bearer <NOTIFY_SECRET>`, body `{ paymentId, channel: "wave"|"orange", phone }`. We read `web_payments/{paymentId}.totalXof` (and `lang`), start the checkout returning to `https://www.palmeraexp.com/pay/done/<paymentId>`, and answer `{ ok, payUrl, checkoutId, amountXof }`. We write `web_payments/{paymentId}.mobileMoney = { status: "waiting"|"paid"|"failed", channel, checkoutId, amountXof, depositId, mmProvider, payerPhone, paidAt, failureCode }`. On paid or failed we also `POST https://www.palmeraexp.com/api/pay/mobile-money` with the same bearer and `{ paymentId, status, ... }`: **please add that route** and create the booking there (`payment.provider: "pawapay"`, `method: "wave"|"orange"`). Until it exists, read `mobileMoney.status` on /pay/done. Answers 401 without the bearer (checked).
  - **French notifications for English members:** dashboard pushes (`push_requests`, `push_scheduled`) now take optional **`titleEn`, `titleFr`, `bodyEn`, `bodyFr`**; each member gets their app language. Plain `title`/`body` still work (sent as written to everyone). A push with no body on a listing uses the listing's title in that language. Please add the two language boxes to the push form. New listing and digest pushes now use `titleFr` for French members and `title` for the rest.
  - **Commission:** the 9 remaining bookings at a fixed 10% are corrected to their rate (`commissionSet.corrected: true`, old values in `commissionCorrectedFrom`). With your 2 that is all 11; a re-check finds none left.
- 2026-12-25 ⚠ **Bills: one pay link per person (Arjun, 87).** No rules change, nothing breaks in the apps.
  - One payer: `bills.webLink { token, paymentId, paidAt, guest }` as before. Several: `bills.webLink.people[payerId]` with the same fields, plus `bills.webTokens` (array). Links no longer expire (`expiresAt` absent or null).
  - Each person's payment is **its own booking** (`billId`, `guestCount: 1`, their share as `bookingTotal`), so each can be refunded alone. `bills.bookingIds` lists them all; `bookingId` is the latest.
  - ⚠ While only some have paid, `status` stays **`draft`** with `paidTotal` above 0, then becomes `paid`. Please never collect a `draft` bill in the app.
  - Sending a bill in the app now closes its links (`webLink.cancelledAt`).
- 2026-12-23: **Two older bookings corrected to 5% (Arjun): `bk-2C0B26C6` and `bk-540A2886`**, with `commissionSet` so the rate stays. Please do not correct them again.
- 2026-12-23 ⚠ **Paying on the web without an account: bills and events, by card (Arjun 65 and 87, Samson 71 and 94).** Built on the dashboard's own Stripe webhook. OFF until `config/features.webPay` is `true`. No rules change.
  - **Bookings created by us:** written once, already paid: `source: "web"`, `customerId: null`, `customerPhone` (with +), `customerEmail`, `customerName`, `lang`, `newsOk` (agreed to email offers; keep it when you link the account), `status: "confirmed"`, `paidCount: 1`, `payment { provider: "stripe", method: "card", sessionId, paymentIntentId, status: "completed", amountMinor, currency: "usd" }`, `commissionSet`, `webPaymentId`, and `billId` for a bill. A bill for a free amount has **`experienceId: null`**: please make sure nothing assumes it. We send the guest's receipt ourselves; your "created" event alerts the business as usual.
  - **Linking to an account:** as you described on Dec 22 (no `customerId`, matching phone or email). Please confirm it runs for a phone that signs up later, and only once that phone is verified.
  - **Bills:** `bills.webLink { token, expiresAt, paymentId, paidAt, guest }` and `bills.guests`. A bill paid by its link goes from `draft` to **`paid`** with `paidTotal` and `bookingId`, without passing by `sent`. A bill with a link cannot be sent in the app, and a sent bill cannot get a link, so it is never paid twice. Please show such bills in "My bills" once the phone matches.
  - **Your Stripe webhook also receives these sessions** (`metadata.kind: "web_pay"`, no `bookingId`): please keep ignoring them.
  - **Refunds:** `payment.sessionId` is a normal Checkout session on the same Stripe account, so `refundBooking` should work for the business or an admin. Please confirm it does not need a `customerId`.
  - **Wave and Orange Money on the web need you:** proposed `POST /webMobileMoney { paymentId, channel, phone }` with the `NOTIFY_SECRET` bearer, called by our server. Read `web_payments/{paymentId}` for `totalXof`, start the checkout with return address `https://www.palmeraexp.com/pay/done/<paymentId>`, answer `{ payUrl }`, and when it is paid call us back at a route we will add. Say yes or change the shape.
  - Options with `tableNumbers`, `addOnOnly`, `requiresTable`, `withPayingAdult` or `guestsMustBeMembers` stay app only.
- 2026-12-23: **Production storage rules deployed from main (ruleset d8e1d2c4…).** Adds the `reviews/` block: review photos and short videos can upload now.
- 2026-12-23 **Dashboard, answers to your Dec 21 and Dec 22 notes (Arjun 64, 67, 69, 79, 80, 82 to 85).** No rules change. All in the shapes you proposed:
  - Now in the listing editor: **`options.color`**, **`options.tableNumbers`**, **`options.tableSpots`** (`x`, `y` from 0 to 1), **`options.soldOutAt`** (Timestamp), **`options.withPayingAdult`**, **`experiences.tablePlanUrl`**, and **`experiences.visibleTo`** (admin; `null` = everyone, and an empty choice is saved as `null`).
  - **`companies.linkedCompanyIds`** is set from the admin business page, on both businesses.
  - The confirmation email shows "Goes well with" from `bookings.goesWellWith.name`.
  - `bookings.coveredBy` is counted on the reservation. To show names we need them on the booking: please add `coveredByNames { coveredUid: { name, payerName } }`.
  - The AI connector no longer recreates options when it edits a listing: an option with the same name keeps its document id (checkout links, QR codes) and its settings.
  - Partner Home and Earnings show what is held, what is due and by when, from your `payoutTimeline`. The 1st and 16th are gone. The standard agreement is now `v2.1-2026-12` (section 6 and new section 12A).
  - **`options.bottleUpgrades`: not in the editor yet, on purpose.** Guests would see the extra but not be charged. Tell us when the server prices it and we add the input the same day.
  - Blocking a table by hand and a night view need a way to write and read `table_holds` from here: please add an admin and owner call. (Solved Dec 31: see `table_holds` at the top of this log.)
  - The new logo files are in `public/images/brand/`.
- 2026-12-23 ⚠ **Apps and server, Jordan's Dec 22 list (89 to 93, Samson's side).** No rules change.
  - **Commission (89):** checked live. New bookings get the saved rate (Yuma Dec 22: 11.8%, source business). A zero rate (Palmera Nights) is accepted, not replaced by 12%. The five older paid bookings still carry 10% (La Base #17, The Bashment, two Palmera Nights, Yuma 105 000); Samson decides on correcting them.
  - **Sister business (90):** the apps put the same owner's other business first in "Goes well with" (same `providerId`, so Le Club and Fruitstore already pair). For links made in the admin (Arjun 79), please store **`companies.linkedCompanyIds: [companyId]`** (or on `companies/{id}/private/admin`); the new public function `sisterCompanies` reads both. On confirmation the server writes **`bookings.goesWellWith { companyId, name }`** and adds "Goes well with: Fruitstore" to the confirmed push. Please add that line to the confirmation email you send.
  - **I'll cover them (91):** the host's checkout sends `coveredBy { coveredUid: payerUid }`; the server prices each share from it (Jordan's example gives 20 000 / 10 000 / 10 000 / 0) and stores it on `bookings.coveredBy`, the checkout intent and each invite's roster. The covered friend stays on the booking with their own ticket. `payersCount` still counts only the people who pay.
  - **Table numbers (92):** NEW optional **`options.tableNumbers: ["41","43","52"]`** and **`options.tableSpots: [{ number, x, y }]`** (x and y from 0 to 1 across the table plan image, or 0 to 100 in percent). Please add both to the table option editor (Arjun 83). The guest picks a number, the server holds it in `table_holds` (server only) so two groups can't take the same table the same night, and the line becomes "VIP · table 52" on the booking, ticket, Calendar and your booking alert. Public read of taken numbers: function `tableAvailability`.
  - **Payout text (93):** partner earnings now say 1 to 7 business days after free cancellation (EN and FR), and each booking shows Held until, then Payout due by (free cancellation end + 7 business days), then Paid (`src/lib/money.ts payoutTimeline`). The signed partner agreement still says biweekly; that legal text is left for you and Samson.
- 2026-12-22 ⚠⚠ **Apps and server, Jordan's Dec 21 lists (Samson's side).** Please read before the next dashboard change.
  - **Commission (89):** both apps no longer write `commissionRate`, `commissionAmount` or `payoutAmount`. The server sets them (new trigger `onBookingCommission` and in `createBooking`) with your exact rule: `experienceRates[experienceId]`, else `commissionRate`, else 12% with `commissionSet.source = "default"`. It writes `commissionSet { rate, source, at }` and never changes a rate once `commissionSet` exists; a changed total is recomputed at the locked rate. Only bookings created after 2026-12-22 03:00 GMT. **Your to-do 1 (fixing La Base #17 and The Bashment to 5%) stays with you**; we did not touch existing bookings.
  - **Free tickets (72):** "1 free RSVP per person" now applies only when the option or listing has `guestsMustBeMembers: true` (no default ON). Other free tickets follow `maxQuantityPerBooking`. NEW optional **`options.withPayingAdult`** (bool): that free ticket can go up to 2 per paying ticket, within its max.
  - **Sold out (81):** NEW optional **`options.soldOutAt`** (timestamp or ISO string): sold out from then on, greyed and tagged in the apps, refused by the server (with `soldOut: true` too).
  - **Add-on only (65):** the apps show `addOnOnly` options in "Add to booking" only, and the server now refuses them at normal checkout. The date range is read on the client as `from`/`to`; the server check is the booking link.
  - **Tables (78):** NEW optional **`options.color`** ("#2D6BFF", tables only: Salon 4 blue, Salon 6 orange, Salon 8 purple) and **`experiences.tablePlanUrl`** (image URL). The apps show the cube after the option name and the plan under "Choices & extras" plus a "View Layout" button at Step 2, both hidden when not set. Please add the two inputs.
  - **Bottles (79):** picking bottles is optional in both apps now. Proposed **`options.bottleUpgrades`** `[{ name, extra }]` (e.g. Don Julio +30000) is read by the apps but NOT priced yet: tell us when the dashboard writes it and we add it to the server price.
  - **Reviews (70, 83):** reviews may now carry `photos` (up to 6 URLs), `video_url`, `media_consent: true`, `exp_doc_id`, `exp_title`. Files go to Storage `reviews/<uid>-*` (images, or video under 60 MB). **`storage.rules` in this repo has the new `reviews/` block: please deploy storage rules.** Until then photos fall back to `moments/` and videos are skipped.
  - **Demo (76):** `experiences.demo` listings are hidden from every list in both apps, open only by direct link, and the ticket shows DEMO. The server sends no notification about a demo listing.
  - **Web tickets (71):** when a member first saves their phone, the server gives them every booking with `source: "web"`, no `customerId`, and a matching `customerPhone` or `customerEmail` (sets `customerId`, `userId`, `webClaimedAt`). Please store those two fields on web bookings. The ticket email can link `https://www.palmeraexp.com/b/<bookingId>`, which opens it in the app.
  - **Deferred links (84):** `/l/<id>` now posts the listing to the new public function `deferredLink`; the app's first launch asks it once and opens that listing. Collection `deferred_links` is server only (no client rule needed; it stays denied).
  - **Private offers (85), done in both apps:** `experiences.visibleTo` (array of member uids). Such a listing shows only to those members, with a gold "For you" tag; nobody else sees it. Please add the picker on the listing (admin only).
  - **Still needs you before we can build it:** promo codes (85: proposed `promo_codes/{code} { percentOff | amountOff, experienceIds, from, to, maxUses, uses }`), split add-ons (77), and cash-out (88: proposed `companies.commissionAtCashout` bool and a `payout_requests` collection). Say yes or change the shape and we wire the apps and server.
- 2026-12-22 ⚠⚠ **Commission rates (Arjun 75 and 78, Samson 89). MOST URGENT, changes money fields on `bookings`.**
  - The rate of a booking: `companies/{companyId}/private/admin.experienceRates[experienceId]` (NEW, map of listing id → decimal), else `companies/{companyId}/private/admin.commissionRate`. If neither is set, do not assume a number: tell us. **Please use this wherever a booking's `commissionRate`, `commissionAmount` and `payoutAmount` are first written**, in the server and in both apps.
  - Meanwhile our server does it: on every `/api/notify/event` for a booking created after 2026-12-22 03:00 GMT, it sets `commissionRate`, `commissionAmount`, `payoutAmount` and **NEW `commissionSet` `{ rate, source, at }`**. Once `commissionSet` exists that rate is final for the booking: please never write another rate over it, and use it when a total changes. Bookings whose payout is being settled by hand are not touched.
  - Older bookings are not changed by this code.
  - The admin default for a new business is now 12%.
- 2026-12-22 ⚠ **Dashboard, Jordan's Dec 21 list, second part (Arjun).** No rules change. What the apps and server need to read or write:
  - **`options.addOnOnly`** `{ listingIds, from, to }` or `null` (Arjun 58; dates `YYYY-MM-DD`, inclusive): sold ONLY inside "Add to booking", to a guest holding a booking on one of `listingIds` whose date falls in the range. These options are always stored **`active: false`**, so today's apps and server keep refusing them. To support it: show and accept an inactive option when `addOnOnly` is set and the guest's booking qualifies, checked on the server.
  - **`push_daily/{YYYY-MM-DD}`** `{ date, experienceIds }` (Arjun 51; at most 2, never the same listing within 7 days; Admin SDK only): Palmera's picks for the day. Please have `interestDigest` send these first, each to members it suits, and fall back to its own choice when the day has none.
  - **`push_log/{id}`** (Arjun 61; written by the SERVER, Admin SDK only): one document per automatic push: `{ reason, audience, title, body, experienceId, sentCount, openedCount, sentAt }`. The admin Push page lists it as soon as documents exist.
  - **`experiences.demo`**: the dashboard now also leaves demo bookings out of revenue and earnings, and the daily job unpublishes a demo listing 24 to 48 hours after it goes live (`demoLiveSince` is that job's own stamp).
  - **`experiences.webCheckout`** (boolean, admin only, one-time events; Arjun 55): shows the event on palmeraexp.com under Events and at `/events/<listing id or business name>`. Each option opens `https://palmera.web.app/e/<id>?o=<option>&q=1` for now. **To take payment on the page** we need one public endpoint, proposed: `POST /webCheckout { experienceId, items: [{ optionId, quantity }], firstName, lastName, email, phone, method: "wave"|"orange"|"card", lang }` → `{ bookingId, payUrl }`, creating the same booking and stub as the app with `source: "web"`, plus `GET /webTicket?bookingId&token` for the confirmation page. The server prices it; the page never sends an amount. Tell us if you prefer another shape before we build the form.
  - **`companies.managerPages`** (string array of dashboard paths; Arjun 59): the tabs a Manager sees on the dashboard. Nothing for the apps. Managers can now invite Manager, Door, Bartender and Waiter, through our server.
  - Arjun 56: a business connects its own Claude at Partner > AI access. Keys live in `ai_keys` with `companyId`. Nothing for the apps.
- 2026-12-22 ⚠ **Dashboard, Jordan's Dec 21 list (Arjun 49 to 61), first part.** Two new fields the apps and server need to read:
  - **`experiences.demo`** (boolean, admin only, Arjun 61 / Samson 76): a demo listing. The apps must never show it (search, Featured, Hand-picked, map) or push about it; it stays bookable and scannable from its direct link. The dashboard only writes the field so far: demo bookings are not yet kept out of earnings and stats, and it does not unpublish itself.
  - **`config/features.billsBankTransfer`** (boolean, absent = false, Arjun 57): whether a payer may choose bank transfer on a bill. **Please hide the Bank transfer option on bills unless it is `true`.** It is off now. `config/bankDetails` has never been filled, which may be why the option did not work.
  - Arjun 49: the dashboard now treats a booking as upcoming until its event ends plus one hour (one-time event: `eventEnd`; otherwise start + 6 h), on Reservations and on /door, past midnight. The dashboard scanner never refused a ticket by time.
  - Arjun 50: /door has a search by name, phone or booking code; a row opens the same check-in card as a scan (picks and wristband).
  - Arjun 53: staff contacts have a fourth role, `all` ("Toutes les réservations"): request, confirmed and cancelled, the same booking news the business's own contact gets. Private doc, nothing for the apps.
  - Arjun 52: a team invite email to someone new carries a one-time "create your password" link (the account is created at invite time). Existing accounts just sign in.
  - Arjun 60: "Women only" for a whole business is also in the partner's Settings > Business, and `womenOnly` is in the connector's create and update listing. Same fields as before (`companies.womenOnly`, `experiences.womenOnly`).
  - Arjun 61: admins open a business's door view at `/door?company=<companyId>`.
- 2026-12-20: **Production rules deployed from main (ruleset b10d1613…).** Adds the `bartender` and `waiter` team roles from 7ff491c. Nothing else changed.
- 2026-12-20 **Admin > Listings > App settings (Arjun).** Two docs admins now write: `config/weatherRules` `{ sunny, rainy, evening }` (lower-case words or subcategory ids, the shape the apps already read) and **new** `config/app.newDays` (number of days a listing shows "New", `null` = the app's own default). **Samson:** the apps need to read `config/app.newDays`; tell us what starts the count (published date?) so the label says it.
- 2026-12-20 **Dashboard follow-up to Samson's Dec 19 answers (Arjun).** No new shared field.
  - Team screens (partner and admin) now offer `bartender` and `waiter`; both land on palmeraexp.com/door like `door`. They only save once the rules from 7ff491c are deployed.
  - Admin Bills tab: "Transfer received" calls `confirmBankTransfer` with the admin's ID token and the transfer's `payId`.
  - Reservations show `bookings.lang` and how each booking was paid (Wave, Orange Money, card). Orders card shows served / sold per drink from `event_orders`.
  - Each live listing has Copy link and QR code for `https://www.palmeraexp.com/l/<id>`; the /l/ page shows the women only and age labels and now reads the main photo from `img`.
- 2026-12-19 ⚠ **Dashboard, Jordan's URGENT and Dec 19 lists (Arjun): fields now written, and two things the server should call.** No rule or index change.
  - **`options.wristband`** (string or null): `"white"`, `"blue"`, `"gold"`, or a colour the business typed. Item 48 / Samson 63: return it on every ticket scan and show the block. The dashboard's own scanner (palmeraexp.com/door) shows it already.
  - **`options.guestsMustBeMembers`** and **`experiences.guestsMustBeMembers`** (boolean, item 38 / Samson 49): "Every guest must be on Palmera". When true on the listing or on the option, quantity must never exceed the member plus the friends added, in checkout and in Add to my booking. **The server must refuse it**; the dashboard only stores the switch. `options.maxQuantityPerBooking` and `experiences.maxGuests` must be enforced by the server too (3 Free RSVPs were booked with max 1).
  - Now editable in the listing editor, names as you gave them on Dec 17 and 18: `options.entryIncluded`, `options.requiresTable` (extra guests sets only), `options.releaseBatch`, `options.salesPaused`, `options.bottleMode` / `bottles` / `bottlesIncluded` (tables only), `experiences.requireTicketWhenNoFree` (one-time events; written `true`/`false`, `null` elsewhere), `experiences.palmeraCurated` (admins only). Every option save writes all of them (false / null when unset).
  - **Staff contacts:** `companies/{id}/private/staff_contacts = { list: [{ name, role: "bouncer"|"bartender"|"waiter", phone }] }`, Admin SDK only. The dashboard sends bartenders and waiters a WhatsApp on every `created` event whose booking holds a table, bottles or paid drinks.
  - **Samson, please call:** `POST https://www.palmeraexp.com/api/notify/order` with the same `Authorization: Bearer <NOTIFY_SECRET>` as `/api/notify/event`, body `{ bookingId, orderId, items: [{ name, quantity }] }`, whenever an Add to my booking order is paid (`event_orders`). That is the only way staff hear about drinks bought during the party. One message per person per `orderId`; `?dry=1` sends nothing.
  - **Correction, same day:** `options.entryIncluded`, `options.requiresTable` and `experiences.palmeraCurated` are written as `null` until someone sets them, so the apps' defaults keep working. `true` / `false` only when chosen in the editor.
  - **`companies.womenOnly`** (boolean, item 44): set from the admin business page; it also writes `experiences.womenOnly: true` on every listing of the business, and on each later save. The apps can keep reading the listing field only.
  - **Bills:** `bills.instalments = [{ percent, dueDate }]` is now set in the bill form (2 to 4 rows, 100% in all; `null` = pay in full). `config/bankDetails` has a form on the admin Bills tab. `bills.transfers` is shown on the bill. Needed from Samson: how the admin page should call `confirmBankTransfer`, for a "Transfer received" button.
  - Checkout links and QR codes in the editor use your format: `https://palmera.web.app/e/<listingId>?o=<optionId>&q=1`.
- 2026-12-10 **WhatsApp booking alerts to partners (Arjun).** Dashboard-side only; switched on by four `TWILIO_*` settings in Vercel, dormant until then.
  - Same triggers as the partner booking emails: the app's `created` and `cancelled` events to `/api/notify/event`, plus the scheduled check for one reminder after 12 hours (never between 22:00 and 07:00 Dakar time). Refund notices stay email only.
  - Goes to the business's operations-contact WhatsApp (`companies.operations.opsContactWhatsapp`), else `companies.whatsapp`, else the account holder's `providers.whatsapp`. No number, no message.
  - New optional field: `providers/{uid}.notificationPrefs.whatsapp` (boolean, absent = on). The partner's switch is in Settings › Notifications; an admin can set it from the business page. Language follows `notificationPrefs.lang`, as the emails do.
  - Logged in `email_log` beside the emails, marked `channel: 'whatsapp'` (slot ids end in `_wa`; `walock_…` rows are short-lived duplicate guards). Delivery reports arrive at `POST /api/whatsapp/status`.
  - `/api/notify/event` now also returns a `whatsapp` array next to `results`. Additive; callers can ignore it.
  - A partner who replies to an alert gets one automatic answer a day pointing to the reservations screen (`POST /api/whatsapp/inbound`, Twilio-signed, needs `TWILIO_AUTH_TOKEN`). The reply is kept in `email_log` as `kind: 'wa_reply'`.
  - **Samson:** nothing to change. One thing to know: a duplicate booking for the same guest, listing and time within ten minutes is announced once.
- 2026-12-09 **Menus from the admin and the AI connector (Arjun, Eric Dec 9 item 2).** No new field and no rule change: the same `menuUrl` + `menuType` (`'pdf' | 'image'`) on `experiences/{id}`, files under `partners/{uid}/experience_<id>_menu/`.
  - The connector has a new tool, `set_listing_menu`: a menu from a link (PDF, JPEG, PNG or WebP, 10 MB), on one listing or on up to 20 at once, or removing it. A live listing needs the publish permission and `confirmLive`.
  - The dashboard and the connector now offer the menu exactly where the iPhone app shows its Menu button (1.82, `ExperienceView`: stored `category` of `dining`, `lifestyle` or `nightlife`). Before, the editor offered it on every Entertainment listing (festivals, concerts, shows), where the app never shows it. The list lives in `MENU_CATEGORIES` in `src/lib/categories.ts`.
  - **Samson:** nothing to change. If the app ever shows the Menu button on more categories (beach day passes, hotels with a restaurant, yachts), tell us the ids and we widen `MENU_CATEGORIES` to match. A listing holds one menu; a venue with separate food and drinks menus needs one file, unless the app wants a list.
- 2026-12-09: **Eric Dec 9 + refunds (Samson).** No `music` main category: `dj_parties` ("Parties"), `live_music`, `concerts` are Entertainment subs; `studio_rental` dropped; apps read a stored main `music` as Entertainment. Age limit: badge on the main photo, under the title and on feed cards; the booking confirm step is gone (bookings still get `ageConfirmed`). Server: every refund-capable function now has both payment keys (onBookingWritten had none, so partner-decline refunds failed); new `retryStuckRefunds` (every 30 min) retries `refundNeedsReview` bookings and alerts admins; a FAILED pawaPay refund is retried with a new refund id and re-flags the booking.
- 2026-12-09 **Admins are told when a refund has not reached the guest (Arjun).** No rule, index or booking-field change; the dashboard only reads bookings here and writes `email_log/{bookingId}_refund_alert_admin`.
- 2026-12-11 (round 2): **Samson's Dec 4 to Dec 11 checklist, apps and server (iOS 1.84, Android 3.21, functions deployed Dec 11 evening, 92 functions).**
  - **New fields the dashboard now writes (this repo, e79be9f and after):** `experiences.womenOnly` (badge plus a filter in the apps), `experiences.totalSpots` (spots per date; the apps show "N spots left", live) and `experiences.spotsAlertEvery` (default 20). Main category `business` with subs `seminars`, `meeting_rooms`, `corporate_events` (legacy `category` written as `activities`).
  - **Option rate card is live:** the apps and `validatedOptions` now price an option from its `occupancyPrices` for the party size (exactly, else next larger, else largest; 0 allowed). Until today every party paid `price`.
  - **Follow:** `POST followCompany {companyId, on}` writes `companies/{id}/followers/{uid}`, `profiles.followingCompanies` and `companies.followersCount`. Push requests with audience `followers` reach them.
  - **Spots left:** public `GET spotsLeft?expId&date`; `onBookingSpots` pushes people who saved the listing (`favorites.experienceId`, now written by the apps) and followers each time spots left crosses a multiple of `spotsAlertEvery`, and at 10.
  - **Repeating bookings:** a free reservation with `recurrence: {days: [1-7 ISO], weeks}` on a listing with `allowRecurring` becomes real child bookings `<id>-s<n>` (max 26) with `seriesId`, `seriesIndex`, `seriesCount`; they follow the parent's confirm or decline. Skipping a date = cancelling that session. Paid series are not offered yet.
  - **Private events:** `onPrivateEventInvites` pushes newly invited numbers once the event is published; for an invitee the event is their Featured listing.
  - **Friends:** `onFriendAccepted` makes both edges accepted and tells the requester.
  - **Apps:** listing page without the distance / Directions row (the map has it), one map pin per place with its name, map buttons stacked, "Where to use rewards" map filter, all of Senegal is the default city.
  - **Still open, needs the Dec 7 doc or Arjun:** VIP pay at the venue, children priced by age, buffer time, shared availability, outside bookings blocking times, corporate accounts, VIP competitors hidden on the map, team roles.
- 2026-12-11: **Jordan Dec 10 (Parts 2, 3) and Dec 11 in the apps and the payment server (Samson).** iOS 1.83, Android 3.20, functions deployed Dec 11.
  - **Bills:** the apps read `bills` only through the server (`billAction` list/get/claim/unclaim, `payBill`, `confirmBillPayment`); no client rule needed. The server owns `alloc` (who took how many units of each line, and paid units), `payments`, `paidTotal`, `status` (`part_paid`, `paid`), `payerHashes`, `payerUids`, `payerUidList`. On `sent` it links payers by phone and pushes "<business> sent your group a bill". A line with `payerId` is that person's; an open line can be split by quantity; a price-0 line shows "Included". Reminders 3 days, 1 day and the day of `dueDate`. **Flip `config/features.billsLive` to true once iOS 1.83 and Android 3.20 are live** (Samson's call).
  - **Options:** the server refuses `soldOut`, hidden (`active:false`), stock past `stockPerNight - soldOutside - booked that night`, and a party outside `peopleMin`..`peopleMax`. New public `optionAvailability?expId&date` returns what is left per option. Night = Dakar date, before 6:00 counts as the night before.
  - **Listing order (Dec 11 #1), contract for the admin:** `config/listingOrder.byCity[<market id | "all">][<main category id>] = [experienceId, ...]`. Ranked listings show first in that order (the city's list, then "all"), everything else after in today's order. Needs an admin panel like Handpicked.
  - **Handpicked:** the apps read `config/handpicked` as written by curation.ts (dates respected, city then "all", fallback to the app's pick).
  - **Phone invites:** `invitePhone` stores `phone_invites` (hash only); `onPrivateContactWritten` turns them into real `invites` when that number signs up, and links waiting bills.
  - **Push requests:** `onPushRequestCreated` sends `push_requests` (all, city:<id>, guests, followers) and writes `status`, `sentCount`, `sentAt`. Members can switch kinds off: `profiles.notifPrefs.{bookings,invites,payments,friends,messages,news}`.
  - **Privacy note for Arjun:** `experiences.invitedPhones` is on a publicly readable doc, so the raw numbers can be read by anyone. Consider storing hashes (the apps compare the last 9 digits) or moving the list server side.
  - What counts: `payment.refundState == 'manual_review'`, `copayRefunds[uid] == 'manual_review'`, or a refund left at `'processing'` for more than 6 hours. Guests are promised their refund within 48 hours of the cancellation or decline, and everything counts down to that: admins get one mail listing every open case when a case is new, again with 24 and 12 hours left, and every day once it is overdue, plus a banner on every admin page, until it is marked refunded on Admin → Money. Extra recipients: `REFUND_ALERT_EMAILS` (comma-separated) in the dashboard's environment.
  - The dashboard now reads `payment.refundState` BEFORE `payment.status`: a receipt with `status: 'refunded'` and `refundState: 'manual_review'` (refund accepted, then failed) used to show as "Refunded". It now shows as needing Palmera.
  - ⚠ Optional for the app, and the fastest path: post **`refund_failed`** to `/api/notify/event` (same body and secret as the other events) whenever a refund ends in `manual_review`, for the host or a co-payer. The dashboard then mails the admins at once. Without it the dashboard still finds the case by itself: about 25 seconds after a `declined` or `cancelled` event, and on its scheduled poll. See `docs/app-notify-event-contract.md`.
- 2026-12-06 **Option prices by number of guests, and per-partner contracts (Arjun; Eric's Dec 6 message).** No rule or index change. What changes in shared data:
  - **NEW, needs the apps and the payment server:** `experiences/{id}/options/{optionId}.occupancyPrices` = `[{ guests, price }]` or `null`. The option's price by party size, like a hotel rate card (Yuma Lodge Saly, per night: half board +10,000 for 1 guest and +20,000 for 2; full board +20,000 and +30,000). Same shape, same name and same pick rule as the listing's `occupancyPrices`: the row for exactly that party, else the next larger, else the largest. Whole XOF, `guests` 1 to 50, one row per party size, stored smallest party first; a price of 0 is allowed. It honours the option's `perNight`. It is never written on options of a `tickets`, `tables` or `extra_guests` set. When it is set, the option's `price` is written as the smallest party's price, so the cheapest-first order and any build that reads only `price` keep working. **Until the apps and the payment server read this field, every party is charged `price` (the first row).** The dashboard editor and the AI connector both say so where the table is entered. Room total for a party = listing price for that party (`occupancyPrices` on the listing) + the chosen option's price for that party.
  - `providers.signoff.agreementVersion` can now be `custom-<16 hex>` instead of the standard version: the partner signed a contract edited for them. `countersignatures.agreementVersion` copies the same value. The app reads neither.
  - New Admin-SDK-only collection `partner_contracts/{providerUid}` with a `versions` subcollection (a partner's own copy of the agreement, in English and French, and every saved text). No client rule; the app does not need it.
  - Listing editor: the minimum age (`minAge`, unchanged) moved from the pricing step to the "How many people?" step.
- 2026-12-04 **Dashboard side of Eric's Dec 4 list (Arjun).** Checked against iOS 1.81 (`release/ios`) and Android 3.18 (`p5/release`). No rule or index change. What changes in shared data:
  - `experiences.whatsapp` ("+221…", digits with country code): the company's booking WhatsApp, copied onto each of its listings on every save and whenever the company's number changes. Both apps read the contact from the LISTING (`phone`, then `whatsapp`) and never from the company, so this is what makes the Message button work. Backfilled on 2026-12-04 onto every listing whose company has a number (98 listings, 54 live; `updatedAt` was not touched).
  - `experiences.lat` / `lng`: now also set from the editor's new map pin picker, from a `maps.app.goo.gl` short link (resolved server side), and from the AI connector's `pin`. Both apps place a listing on the map from these two numbers only; `mapsLink` is not read by either app. A pin placed by hand writes `mapsLink` as `https://www.google.com/maps/search/?api=1&query=<lat>,<lng>`.
  - Options: `sortOrder` is rewritten cheapest first inside each set on every dashboard and connector save (the apps already sort by price; ties use `sortOrder`).
  - A `comingSoon` listing can now be published with only a main photo, so a published doc may have no `mapsLink`, no cancellation tier, and `price: null` with `mode: 'paid'`.
  - `cancellationPolicy.customNotes` can now also be set through the AI connector.
  - Gallery videos: the dashboard now accepts MP4 and MOV only (WebM was removed from the picker).
  - New Admin-SDK-only collection `partner_intake` (the partner intake form) and Storage folder `partners/{uid}/intake/`. The app does not need either.
  - Open points for the apps, none blocking: (1) there is no per-tier stock field for tickets or tables anywhere, so the dashboard has no "quantity available" control yet; a field and its server check need to be agreed first. (2) `customNotes` is displayed on Android but not on iOS. (3) a video cover is read from `media[].poster` on iOS only; the dashboard does not write `media`. (4) the friends-on-the-map switch is stored on the device only, so the dashboard has nothing to show or control. (5) a price request has no field for the partner's quoted price. (6) the `bottles` set type has no effect in either app.
- 2026-12-04: **Eric's "Palmera App Updates for Samson" (Dec 4; Samson).** All fields optional and additive; apps iOS 1.81 / Android 3.18 read them, older builds ignore them.
  - `experiences.comingSoon` (bool): listed with a "Coming soon" label in the New badge spot; booking off.
  - `experiences.minAge` (int, e.g. 18): "18+" badge and a confirm step at booking; the booking gets `ageConfirmed: 18`.
  - `experiences.priceOnRequest` (bool, mode `reservation`): "Request a price"; the booking is `pending` with `priceRequest: true` and the partner sees a "Price request" chip.
  - `experiences.occupancyPrices = [{ guests, price }]` (stays): nightly price by party size; a season adds its difference from `price`. Payment server uses the same rule.
  - Paid listing priced only by options: `mode: 'paid'`, `price: 0`, options carry the prices (editor checkbox "The price comes only from the options"). Apps show the option price without "+".
  - Cancellation tier `non_refundable` with `cancelDeadlineHours: 876000`, so every build and the payment server refuse a refund.
  - `optionGroups[].kind`: `tickets` | `tables` | `bottles` | `extra_guests` | null. Options gain `perNight` (× nights, priced by the server), `availableUntil` (Timestamp; hidden in the apps after it, refused by the server for new checkouts), `peopleIncluded` (tables). Apps sort every option list cheapest first.
  - Gallery videos: `gallery` may hold MP4/MOV/WebM links (Storage `partners/{uid}/gallery/`, 100 MB, video/*). Apps play them muted, tap for sound; `img` stays a photo. Optional `media: [{type, url, poster}]` is also read.
  - Events: an `eventEnd` at or before `eventDate` is the next day (the editor now writes it that way); apps show "11 pm to 5 am (next day)".
  - Category `music` with subs `dj_parties`, `live_music`, `concerts` (moved from entertainment), `studio_rental`; legacy `category` stays entertainment/nightlife so older builds still show them.
  - Rules: new `live_locations/{uid}` (Friends on the map, opt in): owner writes/deletes, readers must be in `viewers`. Storage: gallery videos.
- 2026-12-03: **Seasonal prices, longer cancellation windows, listings in French (Jordan; Samson).** `experiences.seasonalPrices = [{ name, start "MM-DD", end "MM-DD", price }]` (yearly, inclusive, may wrap the new year; first match wins). The payment server (`computeAmount`, `promoteBookingIfPaid`) and both apps (iOS 1.80, Android 3.17) price each night at its season; editor section under the price. New cancellation tiers `week` 168h, `two_weeks` 336h, `month` 720h (`DEFAULT_TIER_HOURS` in schema.ts when config/policies has no entry). Cloud Function `onExperienceTranslate` writes titleFr/descriptionFr/includesFr/highlightsFr/tagFr/durationFr with Claude, never over French a person wrote (`i18nAuto` tracks what it wrote), and does not touch `updatedAt`. No rule changes.
- 2026-12-01: **Suggest another time (Jordan; Samson).** A partner can offer a new slot on their own PENDING, non-instant request from the reservation drawer: `bookings/{id}.proposedTime = { at, note (≤300), status: 'open', proposedBy, proposedAt }`, only `proposedTime`/`updatedAt` change. The member answers in the app (iOS 1.79, Android 3.16): accept = `status 'confirmed'`, `scheduledFor = proposedTime.at` exactly, `proposedTime.status 'accepted'`, `confirmedAt`; decline = `proposedTime.status 'declined'`, booking stays pending (partner can suggest again or decline). Money/anchors frozen in all three rules; 18 emulator tests pass (including existing cancel/confirm). `onBookingWritten` notifies the member of a new suggestion and the partner of the answer; the 12h pending reminder skips bookings with an open suggestion.
- 2026-11-24: **`app_events` rule added (Part 5, Note 4; Samson).** Create only, own uid, fixed type list, `at == request.time`, platform ios/android, fixed key list, `app_open` id `open_<uid>_<yyyy-MM-dd>`; admin read; no update/delete. Written by iOS 1.78 and Android 3.15. Profiles also gain `signup_source` / `signup_inviter_uid` (owner-writable today, no rule change). Group photos now upload to Storage `chat/<uid>-group-<ms>.jpg` and photo messages to `chat/<uid>-<ms>.jpg` with `image_url`/`image_w`/`image_h` on chat_messages (existing rules already allow both).
- 2026-10-25: **Production rules deployed from main (ruleset a5d8c669…)** — supply_orders client writes removed (server-side marketplace), explicit deny-all on pawapay_payments / pawapay_refunds / concierge_usage. No change to anything the app reads or writes. Samson: pull main before your next deploy.
- 2026-08-21: **Samson's 2026-08-12 Storage ruleset adopted verbatim** into
  `storage.rules` + partner block appended (see changelog). Storage rules
  are repo-managed from now on — `npm run storage:deploy`.
- 2026-08-13: **Samson's 2026-08-12 ruleset adopted into the repo verbatim**
  (his console deploy of 23:47 UTC — group-chat membership gating via
  chat_threads.memberIds, new invites/legal/support_messages/moment_likes/
  moment_comments rules, notifications+favorites+points hardening, invite
  spam-guard requiring a friend edge). All dashboard sections verified
  intact (bookings/ledger/payouts/countersignatures/keep()/no_show).
  NOTE: `invites` read is participant-only — the admin group-booking
  funnel (item in hub Phase 4) still needs an isAdmin read clause when
  we build it (⚠ coordinate).

## App-impact changelog (⚠ = Samson should read before next build)
Every dashboard change that touches documents/rules/indexes the app consumes
gets a line here, newest first. Pure-UI dashboard changes are never listed.

- 2026-12-19 ⚠ **Server d23/d24 live (answers to Arjun's Dec 19 asks) + one RULES change to deploy.**
  - **RULES (please deploy, `npm run rules:deploy`)**: two new team roles,
    `bartender` and `waiter`, added next to admin/manager/door in `staff` create/update,
    `staff_access` create/update and the company `get`. They need nothing else:
    `isDoorStaff` already lets any team member read and serve `event_orders`.
    The apps (iOS 1.94, Android 3.32) offer them in Invite to the team; the
    dashboard team page can add them too. Bartender scans drinks only, door scans
    entry only ("Wrong scanner" otherwise); owner, admin and manager scan both.
  - **(a) wristband**: `checkInBooking` now returns `wristbands: [{colour, label,
    count, options}]` and `wristband` (the colour when there is one). Option
    `wristband` wins; a table with no colour set is `gold`. The Launch Party
    options now carry white (Free RSVP, Entry), blue (Unlimited), gold (VIP table,
    extra guest).
  - **(b) limits**: `options.maxQuantityPerBooking` is enforced at checkout and on
    Add to my booking (409 with the message). Free RSVPs: new trigger
    `onBookingFreeGuard` trims a booking to 1 + the Palmera friends invited on it
    (25 s after create, invites read from `invites`), whenever the option is free
    and `guestsMustBeMembers` (option, else listing) is not `false`. Default is ON
    for a free option in a `tickets` group. `experiences.maxGuests` is enforced in
    the apps (server check comes next).
  - **(c) notify/order**: called on every paid event order (one call per order,
    `items` as bought), and staff get an app push ("New drinks: 2 Vodka Red Bull" /
    "New table: VIP Table for 8, Aminata, 8 people") for every paid booking with a
    table or drinks and every paid order. Push goes to `bartender`/`waiter` staff,
    and to `door`/`manager` staff when the business has no bar team yet.
  - **One QR per drink**: a paid order of 2 Vodka Red Bull now writes two
    `event_orders` docs (`<payId>` and `<payId>-2`, each `items:[{name, quantity:1}]`,
    plus `payId`, `unit`, `units`). Drinks bought at checkout get docs too
    (`bk-<bookingId>-<n>`, `fromBooking: true`) once the booking is paid. Your
    /door scanner sees them like any order. Served = `status:'served'`, `servedAt`.
  - **(d) confirmBankTransfer**: `POST https://us-central1-palmera-platform.cloudfunctions.net/confirmBankTransfer`
    with `Authorization: Bearer <Firebase ID token of a Palmera admin>` and JSON
    `{ "payId": "<the transfer's payId from bills/{id}.transfers>" }`. 200 `{ok:true}`
    settles it like a card payment (instalments included); 401/403 if not admin,
    404 unknown payId, 409 already settled or cancelled.
  - **#55 listing links (site code, small)**: new page `src/app/l/[id]/page.tsx`
    (palmeraexp.com/l/<experience id>: tries the app, else the store) and
    `public/.well-known/apple-app-site-association` (paths `/l/*` only) with a JSON
    content type in `vercel.json`. iOS 1.94 lists `applinks:palmeraexp.com` and
    `www.palmeraexp.com`, so those links open the listing in the app. The apps now
    share listings as `https://www.palmeraexp.com/l/<id>`.
  - Launch Party option names, descriptions and group names now have French
    (`nameFr`, `descriptionFr`, `optionGroups[].nameFr`), filled by the server on
    every save. Leave `nameFr` empty to let the server fill it; anything you write
    there is kept.

- 2026-12-18 ⚠ **Apps and server, Jordan's Dec 17 Night list (#30 to #48): fields the
  dashboard should write.** Everything is optional; with nothing set the apps
  fall back as written below. Server d21.
  - **`options.entryIncluded`** (boolean). Shows "Entry included" at checkout
    (#30). Unset: a table, or a name with "+ entry" / "entrée incluse", counts.
  - **`options.requiresTable`** (boolean). "Extra guest at VIP table": only shown
    once a table is picked, 4 per table, in checkout and Add to my booking; the
    server refuses it without a table (#31). Unset: the name decides.
  - **`experiences.requireTicketWhenNoFree`** (boolean, #32). When no free
    ticket is left (sold out, paused or past `availableUntil`), a checkout must
    hold a ticket, a table or an option with entry. Unset = on for listings
    with a tickets set; `false` switches it off.
  - **`options.bottleMode`** `"guest_picks"` | `"set"`, **`options.bottles`**
    (string[]), **`options.bottlesIncluded`** (number, default 3) on a VIP table
    (#48). `set` = fixed bottles shown on the option, ticket and booking (lines
    "Bottles: Absolut, Jack Daniel's, Moët", `groupId: "vip-bottles"`).
    `guest_picks` = the guest picks each bottle from `bottles` (else Tequila,
    Whiskey, Vodka, Champagne).
  - **`experiences.palmeraCurated`** (boolean, #40). Palm logo top left on the
    card and photo, and the "Palmera curated" filter. Unset: listings by
    Palmera Nights count.
  - **`config/weatherRules`** = `{ sunny: [], rainy: [], evening: [] }` words or
    subcategory ids (#43, your item 31). Unset: the apps' own lists. Weather
    from Open-Meteo by the member's city or position, every 30 minutes.
  - **`bookings.lang`** `"en"` | `"fr"` on every booking (#44), written by the
    app and filled by the server (`onBookingLang`) from the profile.
  - **Bills (#46).** `bills.instalments` = `[{ percent, dueDate }]`, 2 to 4 rows
    adding up to 100, set by the business (absent = pay in full). The server
    charges the next instalment and keeps `bills.instProgress[uid] = { base,
    paid: [amounts] }`; the lines are marked paid with the last one; a payer
    who started can no longer change lines. Bank transfer: `payBill` with
    `channel: "bank"` holds the share 14 days and writes `bills.transfers[payId]
    = { uid, amountXof, reference, status: "awaiting_transfer" }` plus
    `bill_payments/{payId}` (`provider: "bank"`); admins get an alert. When the
    money arrives a Palmera admin calls **POST `/confirmBankTransfer { payId }`**
    (needs a button in the admin bills page). Bank details shown to the payer:
    **`config/bankDetails`** = `{ accountName, bankName, iban, rib, swift, note }`
    (please fill; nothing is shown until it exists).

- 2026-12-17 ⚠ **Jordan's Dec 16 dashboard list: new fields the apps do
  not read yet.** All additive and optional; no rules change; nothing
  existing changed shape. Until the apps read them, nothing changes for guests.
  - **`experiences.dayUse`** (NEW, stays) = `{ from: "09:00", until: "18:00",
    prices: [{ guests, price }] }` or null. The room for the day, no night.
    Same pick rule as `occupancyPrices`. Needs a day booking in the app and
    a price on the server.
  - **`options.pricesByPlan`** (NEW, only in an `extra_guests` set) =
    `[{ optionId, plan, price }]` or null. What that extra guest (a child)
    costs when the booking holds that meal-plan option. Match on `optionId`,
    else on the option's name (`plan`). No row = the option's `price`.
    Honours `perNight`.
  - **`experiences.invitedUids`** (NEW) = app user uids invited to a private
    event, picked from the business's past guests. Same meaning as
    `invitedPhones`; a member is invited if in either.
  - **`companies/{id}/private/vips`** (NEW) = `{ uids: string[] }`. The
    business's VIP guests. Server-read only (Admin SDK). First on a waiting
    list and for early access; with none, the order is yours (points, tier).
  - **`push_requests.byAdmin` / `push_scheduled.byAdmin`** (NEW, boolean) =
    Palmera wrote it for the business. Not counted in the business's 2 a
    week on our side. A cap of one Palmera push per member per day would
    have to be yours: the dashboard does not know who receives what.
  - **Hours:** the editor now asks before saving a listing that opens at
    00:00. Several windows a day (lunch and dinner) are NOT built: it
    changes `schedule.hours` and `availability`, to agree first.
  - **Bills:** `config/features.billsLive` now has a switch in admin. Still
    off; waiting for your word that 1.88 / 3.26 show and collect a bill.

- 2026-12-13 ⚠ **Handpicked in our order, several per category; the order
  of every list (Jordan, Dec 13 items 3 to 5).** No rules change; both docs
  are public read like the rest of `config`.
  - **`config/handpicked.picks[<market id> | 'all']`** (NEW) =
    `[{ experienceId, category, from, until }, …]`. The array order is the
    order to show; several entries may share a category. Show exactly
    these, nothing auto-filled; skip an entry outside `from` / `until`
    ("YYYY-MM-DD" or null, Dakar time) or whose listing is no longer
    published. `config/handpicked.byCity[<area>][<category>]` is still
    written (the first pick of each category) for builds that read the old
    shape; new builds should read `picks`.
  - **`config/ordering.lists[<key>]`** (NEW doc) = `[experienceId, …]`, a
    pinned order. Keys: `trending:<area>` (Trending in Senegal; area =
    market id or `all`), `category:<area>:<main category id>`,
    `company:<companyId>` (a business's page). Rule for any list: the pinned
    ids first, in that order (skip ids that are not live or not in the
    list); then every other listing in the default order. A list with no
    key uses the default order only.
  - **Default order** (also search, the map list and "Date (soonest)"):
    dated events first, soonest at the top, then everyday listings. A dated
    event is `scheduleType == 'one_time'` with `eventDate`; it is over, and
    drops off, after `eventEnd`, or 12 h after `eventDate` when there is no
    `eventEnd`. Everything else is an everyday listing. The next date of a
    listing is therefore `eventDate`; there is no separate `nextDate` field
    (it would go stale). Reference: `src/lib/listing-order.ts`.
  - Featured stays one listing per area (`config/featured`), so it has no
    order. Options and extras keep the order they have in the listing
    (`optionGroups` array, options by `sortOrder`).

- 2026-12-16 **Dashboard: Jordan's Dec 15 Part 2 (Claude for Arjun).** No rules or index change.
  - **Logos, confirmed:** one field, `companies/<companyId>.logo` (a public
    https link, or null). The dashboard's Logo button, the admin Logo tile
    and the connector's `set_company_media` all write it through the same
    function. There is no `logoUrl`, and no copy on listings or bookings
    (checked in production 2026-12-16: 19 of 22 businesses have a logo, the
    3 without are inactive drafts). `providers.logo` is the owner's own
    mark: never the business avatar.
  - **Scan result:** the dashboard scanner now shows ticket type, add-ons,
    paid state and "checked in n/N" from the booking itself: `selections[]`
    joined to the listing's `optionGroups[].kind` (`tables` = table,
    `tickets` = ticket type, anything else = add-on; no pick on an event =
    "Entry only"), `payment.status`, `paidCount`/`payersCount`,
    `checkedInGuests` / `checkedInCount` vs `guestCount`, plus paid
    `event_orders` of that booking. A per-guest code is refused once
    `guestCount` people are in. For the guest's ticket to match, read the
    same fields.
  - **Language:** the site opens in the device's language (English for
    `en*`, French otherwise) until the person switches by hand. A partner's
    emails and WhatsApp use `providers.notificationPrefs.lang` when set,
    else NEW `providers.deviceLang` ('fr' | 'en', the language their
    dashboard last opened in), else French. Member mail still follows the
    profile language the app writes (`notificationLang`, else `lang`).
  - **Recurring:** `experiences.allowRecurring` can no longer be on for a
    `one_time` listing (editor, admin switch, connector). The dashboard
    tags bookings that carry `seriesId` as "Recurring" (with `seriesCount`).
    Series stay as agreed above: one booking per date, the dates follow the
    first booking's confirm or decline. Pausing a series, declining a single
    date of a confirmed series, and paid series need the server: not built.
  - **Pushes:** connector tools `list_pushes`, `send_push`, `cancel_push`.
    `admin_settings/push.scheduledLive` is still off; Arjun switches it on,
    then `push_scheduled` documents start to arrive.
- 2026-12-17 (d) **Server d20 + apps iOS 1.92 / Android 3.30 (Claude).**
  - New-listing pushes now also reach members who favourited a listing of that company,
    respect `users.notifFreq.news` (instant|daily|weekly|never, `POST /notifSettings`) and
    are timed by kind of place (`notif_queue`, `notifQueueRun` every 15 min).
    `interestDigest` (10:00 Dakar) sends one new listing matching `activity_prefs`.
  - `POST /chatPlan` → `chat_plans/{threadId}`: propose, vote, close, "I'm in", book.
  - `POST /guestInvite` → `booking_guest_requests/{bookingId_friendUid}` + a notification to the host.

- 2026-12-17 (c) **Server d19 + apps iOS 1.91 / Android 3.29 (Claude).**
  - `POST /adminBusinesses` → every company (id, name, logo) for `users.role == "admin"`;
    the app's My Business shows them so an admin opens any business's New customers.
  - `POST /smartSuggestions` → friends sharing `users.activity_prefs` or places booked in
    common, plus the member's usual weekday and hour. The app shows "Go with a friend" on
    Discover with Start a conversation.
  - Friends' plans are pins on the map (from `/friendsPlans`).

- 2026-12-17 (b) **Server d18 + apps iOS 1.90 / Android 3.28 (Claude).** New, all live on the server:
  - `POST /newCustomers { companyId, days?, email?: "me"|"business" }`: first-time bookers
    (name, phone, email, date, what they booked); `email` queues a CSV in `mail`. Allowed for
    the owner, team admins and managers, and `users.role == "admin"` for any business.
  - `POST /groupLink { action: create|get|join|leave|close }` → `group_links/{id}`
    (hostUid, expId, title, when, coming[{uid,name}], status). Link: `/e/<listingId>?g=<id>`.
  - `POST /waitlist { action: join|leave|status, expId }` → `waitlist/{expId_uid}`. Order:
    `experiences.vipUids` (business VIP list, new optional field), then tier, points, join
    time. A cancelled booking offers the spot for 30 minutes (`waitlistExpiry` every 5 min).
  - `POST /friendsPlans { setSharing?: ghost|selected|all, uids? }` → `users.planSharing`
    (default ghost) and friends' upcoming bookings.
  - VIP table: guests 9 to 12 pay their own 10,000 through Add to my booking (`event_orders`).

- 2026-12-17 **Apps (iOS 1.89 / App Store 1.0.19, Android 3.27) and server d17 (Claude).**
  - **Bills: yes, the apps show and pay group bills** (since iOS 1.0.14 / Android 3.2x):
    every line, claims, multi-line pick and one payment with Wave, Orange Money or
    card. Arjun can turn sending on.
  - **Option drip release (Dec 17 #24), new optional fields on `experiences/{id}/options/{opt}`:**
    `releaseBatch` (number on sale at a time, e.g. 1 for one VIP table at a time; 0 or
    absent shows all) and `salesPaused` (true = shows sold out). Both enforced by
    `optionAvailability` and at checkout. Dashboard needs the two controls.
  - **Sale alerts:** `onBookingSaleAlert` notifies the listing owner (providerId) and
    every `users.role == "admin"` when a counted option (`stockPerNight`) sells:
    "VIP Table for 8 sold. 3 left."
  - **Host cancel:** `onBookingCancelledForAll` closes every invite (`status: cancelled`,
    `cancelledReason: host_cancelled`), removes the `grp_<bookingId>` chat members and
    notifies each guest "[Host] cancelled the booking for [event]".
  - **Add to my booking:** `payEventOrder` no longer needs `orderAtEvent`; any confirmed
    booking can add paid options until 3 h after the event ends (written to
    `event_orders`, same contract).
  - **Checkout QR links:** `https://palmera.web.app/e/<listingDocId>?o=<optionDocId>&q=1`
    opens checkout with the option picked (or Add to my booking when already booked).
    Launch Party Unlimited drinks: `https://palmera.web.app/e/jyAcloxEWK9aX7Qv0G1h?o=hfTKHcOLBph1bLcjLwdO&q=1`.
  - **VIP table bottles:** picked in the app, saved as selection lines
    `groupId: "vip-bottles"`, name "Bottle 1: Tequila" (price 0) on the booking.

- 2026-12-15 (b) **Apps (iOS 1.88, Android 3.26) and server d15: Jordan's Dec 14 and Dec 15 lists, Arjun's 0A to 0E (Claude).**
  - **Server d15 is LIVE.** New functions: `payEventOrder`, `confirmEventOrder`,
    `onListingTimeChanged`, `sendScheduledPushes`.
  - **0E push_scheduled: the server now reads it.** `sendScheduledPushes`
    runs every 5 minutes: `status: 'scheduled'` and `sendAt` due (or null)
    → `sending` → `sent` (with `sentAt`, `sentCount`) or `failed`. Audience
    `event` + `experienceId` = everyone with a pending, confirmed or
    completed booking on that listing, co-payers and accepted invitees
    included. Arjun can now set `admin_settings/push.scheduledLive = true`.
  - **0C event_orders:** written exactly per the contract above by the
    server once paid, plus `code` (last 4 characters of the id, capitals).
    The order id is the payment id. Window: 6 h before `eventDate` until
    3 h after `eventEnd` (or 12 h after the start with no end). Only the
    booking owner, a co-payer or an accepted invitee of a confirmed or
    completed booking can order. The apps' door scanner reads
    `palmera://order?id=` and sets `status: 'served'`, `servedAt`, `servedBy`.
  - **0D payerPhone:** written on `payment.payerPhone` /
    `copayPayments[uid].payerPhone` (E.164) for Wave and Orange Money.
  - **Logos:** the apps and `publicCompanies` read `companies.logo` only
    (never the owner photo or the cover). Businesses with `active: false`
    (Palmera Nights, Seven Seven, Revive Pilates) were returned as null,
    which is why they showed a letter; fixed. Logos refresh every 60 s.
  - **Booking time follows the listing:** `onListingTimeChanged` moves
    pending and confirmed bookings on the old start to the new `eventDate`,
    sets `timeChangedAt`, and notifies the guests. So the Launch Party can
    go back to 8 PM.
  - **0B rewards partners:** the apps read `config/rewards_partners` in
    order; while it is empty, no partner shows on Rewards.
  - **0A hideGoingCount:** honoured; only "N friends going" shows.

- 2026-12-15 ⚠ **Jordan's Dec 14 list: people going, order at the event,
  Palmera's WhatsApp copy.** Two new optional listing fields, one new
  collection with its rules block (additive: nothing the apps do today
  changes).
  - **`experiences.hideGoingCount`** (boolean, absent / false = as today).
    When true the apps hide the total number of people going and show only
    the member's own friends who are going. Set by Palmera only: Admin >
    business > Experiences, or connector `set_listing_switches`.
  - **`experiences.orderAtEvent`** (boolean). When true, a guest with a
    confirmed booking on this listing gets an Order button on the booking
    while the event is on: the listing's options and extras, same checkout,
    split payment as usual.
  - **NEW collection `event_orders/{id}`**, written by the payment server
    once the order is PAID (no client creates one):
    `{ bookingId, experienceId, companyId, providerId, customerId,
    customerName, title, items: [{ optionId, name, quantity, unitPrice }],
    total, currency: 'XOF', paymentStatus: 'paid', status: 'paid',
    createdAt, servedAt: null, servedBy: null }`.
    Rules: the guest reads their own; the business (owner, or anyone on its
    team) reads its orders and may set `status: 'served'`, `servedAt`,
    `servedBy` (their own uid) on a paid one, nothing else. The dashboard
    shows them live on Reservations and on the Door screen, oldest unserved
    first, with a Mark served button.
  - **Order code** the guest shows: a QR of `palmera://order?id=<order id>`;
    the dashboard scanner reads it, shows guest, items and paid or not, and
    marks it served. Also show the last 4 characters of the order id in
    capitals: the dashboard lists that code beside each order.
  - Commission, ledger and payout for an order are the server's, as for a
    booking's extras. The dashboard does not yet add orders to a booking's
    totals.
  - **Wave / Orange Money number (Jordan, Dec 15), payment server:** when a
    payment is started with a number the guest typed, write it on the
    receipt as `payment.payerPhone` (and `copayPayments[uid].payerPhone`),
    E.164. Optional; the admin Money list shows method and number per
    booking when present. Saved numbers per member, the return link and the
    status callback are the app's and the payment server's.
  - **NEW doc `config/rewards_partners`** (public read like the rest of
    `config`): `partners = [{ companyId, name, from, until, rewards:
    [{ title, rewardId, limitPerMember }] }, …]`. The array order is the
    order to show. A partner is live between `from` and `until` (Dakar days,
    "YYYY-MM-DD" or null = no limit); skip the others. On the redeem screen
    show only these businesses, each with its logo (`publicCompanies`),
    name, area and `rewards[].title`; `rewardId` is the app's own reward id
    when set, `limitPerMember` null = no limit. An empty or missing list =
    no partner to show.
  - **Scheduled and per-event pushes (Jordan, Dec 15), proposed: NEW
    collection `push_scheduled/{id}`**, Admin SDK only, kept apart from
    `push_requests` so today's sender never meets a document it does not
    know. Same fields as a push request, plus: `audience` may be `event`
    with `experienceId` (members with a pending, confirmed or completed
    booking on that listing, co-payers included); `sendAt` (timestamp, or
    null = as soon as possible); `status: 'scheduled'` → `sent` / `failed`
    / `cancelled` with `sentAt`, `sentCount`. A scheduled job (every 5
    minutes) sends the due ones; one whose status is no longer `scheduled`
    is skipped. The dashboard accepts these only when
    `admin_settings/push.scheduledLive == true`: tell Arjun when the
    server reads the collection and he switches it on. Until then, a
    business's `guests` audience is the way to reach one event's guests.
  - WhatsApp: numbers kept server-side (Admin > Notifications) get the
    partner's `request` / `confirmed` template for every new reservation.
    No change for the apps: it rides the existing `created` notify event.

- 2026-12-13 **Apps (iOS 1.87, Android 3.25) and server d13 for Jordan's Dec 13 list (Claude).**
  - **Team:** Profile ▸ Your businesses (shown to owners, team members and
    anyone with an invite). Invites by phone (E.164) or username, exactly as
    the contract above; the app also writes `companyName` on the invite so
    the invitee sees the business before accepting. Accept / decline / role
    change / remove / leave follow the contract. Door scan: camera QR of the
    member ticket (`palmera://checkin?booking=…&guest=…`), today's list from
    the `companyId` query (owners add `providerId`), check-in writes the
    same fields as `checkInBookingGuest` in one `:commit` (arrayUnion +
    increment). A list tap without a ticket records guest `door-<n>`.
  - **Server d13:** `onStaffInvite` (staff create): a phone invite with no
    `inviteUid` gets the uid of the member whose saved phone matches
    (`phone_hashes`), so app users signed in by email/Apple/Google can accept;
    the invitee gets a notification (`target_type: team_invite`).
    `onListingPublishedFollowers`: when a listing with a `companyId` goes
    `published`, the business's followers get a notification (`newlisting:<id>`).
    `findCompanyDoc` prefers the name match when one owner has several
    businesses (logo of Seven vs Le Jardin).
  - **Ordering:** apps read `config/ordering.lists` and
    `config/handpicked.picks` as specified; Handpicked shows only Palmera's
    picks and hides when there are none; Trending keeps its click ranking
    with the `trending:<area>` pins first; See all, search, business pages
    and the map follow the order; new Sort "Date (soonest)".

- 2026-12-13 ⚠ **Team roles: Owner, Admin, Manager, Door (Jordan, urgent
  for the Dec 19 launch party).** The `staff` and `staff_access` collections
  are now SHARED with the app (they were dashboard-only). Rules: in
  `firestore.rules` here; they go live with the next `npm run rules:deploy`.
  - **Owner** is not a staff doc: it is `companies/{id}.providerId`.
  - **`staff/{autoId}`** = one invite / membership: `companyId`, `providerId`
    (the owner, copied from the company), `role` `'admin' | 'manager' |
    'door'`, `status` `'active' | 'revoked' | 'declined'`, `name`, `uid`
    (null until accepted), `invitedBy` (uid), and WHO it is for, one of:
    `email` (lowercase; dashboard account), `phone` (E.164, must equal the
    phone number on the invited person's sign-in token) or `inviteUid` (the
    uid a username resolves to in `usernames`; keep the handle in
    `username` for display). Send `email: ''` when inviting by phone or
    username. Created with `uid: null`, `status: 'active'`.
  - **Who may invite, change a role or remove:** the owner and team Admins
    (and Palmera admin). A role change must update `staff.role` and, when
    `uid` is set, `staff_access/{companyId}_{uid}.role` too (only `role` and
    `updatedAt` may change there). Remove = delete that `staff_access` doc
    and set `staff.status: 'revoked'`.
  - **Accept (the invited person, in the app):** find invites with
    `where('phone','==', myPhone)` or `where('inviteUid','==', myUid)`
    (status `active`, `uid == null`); then write
    `staff_access/{companyId}_{myUid}` = `{ companyId, uid: myUid, role:
    <the invite's role>, staffDocId, createdAt }` and update the invite with
    only `uid: myUid` (+ `updatedAt`). **Decline:** update the invite with
    only `status: 'declined'` (+ `updatedAt`).
  - **What a role unlocks (enforced by rules through `staff_access`):** any
    member reads the business (`companies/{id}`, single get) and its
    bookings (query must carry `where('companyId','==', id)`) and records
    check-ins (confirmed → completed inside the 12 h window, and the
    arrival fields `checkedInGuests` / `checkedInAt` / `checkedInUids` /
    `checkedIn` / `checkedInCount`). Admin and Manager also confirm,
    decline, suggest a time, mark no-show, and create and edit listings and
    options (`providerId` stays the owner's). Admin also edits the business
    profile, deletes listings, reads `ledger` and manages the team. Nobody
    but the owner reads `payouts` or `companies/{id}/private/payout`.
  - **Door scan screen in the app:** a Door member lists today's bookings
    with the `companyId` query above; name = `customerName`, party =
    `guestCount`, paid = `paymentStatus`, arrivals = `checkedInGuests`.
    Still open from 2026-09-27: `checkInBooking` authorizes providerId or
    admin only, so a scan by a team member through that function is
    refused; it needs to accept a `staff_access` doc. Until then the app
    can write the check-in fields directly, as the dashboard scanner does.
  - **Dashboard side:** new Team tab (`/partner/team`), Admins and Managers
    sign in at `/dashboard` and get the tabs their role allows, Door stays
    at `/door` and now shows today's guest list. Dashboard invites are by
    email only for now.
  - **Not covered yet:** Market orders, bills, guest pushes and the
    agreement stay owner-only. A Manager can still read the amounts stored
    on a booking document itself (`bookingTotal`, `payoutAmount`); the
    dashboard hides commission and earnings from them, the rules cannot
    hide single fields.

- 2026-12-12 **Partners can confirm or decline from the WhatsApp alert (Arjun).**
  Dashboard-side only; dormant until the `…_reply` templates (request and
  reminder, with Confirm / Decline buttons) are approved at WhatsApp. A tap
  asks "are you sure?"; a typed OUI / YES within 15 minutes then makes the
  same write as the dashboard buttons: `bookings.status` `pending` →
  `confirmed` (+ `confirmedAt`) or `declined`, `updatedAt`. Two additive
  fields say how it was answered: `bookings.respondedVia = 'whatsapp'` and
  `bookings.respondedAt`. Nothing for the apps to change: `onBookingWritten`
  sees the same transition as today (guest notification, refund on decline).

- 2026-12-10 **`experiences.descriptionI18n = { en?, fr? }`** (optional): the
  description in the other language. Show `descriptionI18n[<app language>]`
  when it is there, else `description` as today.

- 2026-12-10 ⚠ **NEW collection `push_requests/{id}` (proposed).** The
  dashboard cannot send a push, so it writes a request and the app's server
  sends it. Dashboard writes: `scope` ("admin" | "company"), `companyId` (or
  null), `companyName`, `audience`, `title` (50 max), `body` (150 max),
  `experienceId` (or null: where a tap lands), `status: "queued"`,
  `createdBy`, `createdAt`. Audiences: `all`, `city:<market id>` (admin);
  `guests` (members with a booking at that business), `followers` (members
  following it, once follows exist). The sender sets `status` to `sent` or
  `failed`, `sentAt`, `sentCount`. The dashboard may set `cancelled` while
  still `queued`. A business is limited to 2 requests in any 7 days.
  **Nothing goes out until the app's server reads this collection.**

- 2026-12-10 ⚠ **Handpicked, all of Senegal, locations, private events,
  recurring** (all optional and additive; the apps show nothing new until
  they read them).
  - NEW doc `config/handpicked`: `byCity[<market id> | 'all'][<main category
    id>] = { experienceId, from, until }` (`from` / `until` are "YYYY-MM-DD"
    or null = no limit; show the slot only between them, Dakar time). Same
    idea as `config/featured`; fall back to the app's own pick when a slot is
    empty, out of dates, or its listing is no longer published.
  - `config/featured.byCity` and `config/handpicked.byCity` may now carry the
    key **`all`** = all of Senegal: what a member sees with no city chosen.
    A build that only looks up its own city ignores it.
  - `companies.locations = [{ id, name, address, mapsLink, lat, lng }]` (a
    business with several places). `experiences.locationId` points at one
    and `experiences.locationName` carries its name; the listing's own
    `location`, `mapsLink`, `lat`, `lng` are filled from it, so pins keep
    working. To pin one marker per place, group listings by `locationId`.
  - `experiences.private` (boolean) with `invitedPhones` (array of
    +country numbers): show the listing only to a signed-in member whose
    phone is in the list, and to anyone opening its direct link. **Until the
    apps filter on it, a private listing that is published is visible to
    everyone**, so keep such listings unpublished for now.
  - `experiences.allowRecurring` (boolean): the guest may book it as a
    repeating booking. Series, charging and capacity are the app's and the
    server's.

- 2026-12-10 ⚠ **Stock, several menus, others joining** (all optional and
  additive; nothing changes for a build that ignores them).
  - `experiences/{id}/options/{optionId}.stockPerNight` (whole number or
    null = no limit), on options of a `tickets` or `tables` set only: how
    many can be sold for one date. `soldOutside` (whole number or null), on
    dated events only: of that stock, how many the venue sold elsewhere.
    Left for a date = `stockPerNight − soldOutside − quantity already booked
    for that date` (bookings not cancelled or declined). **The dashboard only
    stores the numbers: the count and the refusal at 0 are the app's and the
    server's.** At 0 left the option reads as sold out for that date.
  - `experiences.menus = [{ label, url, type: 'pdf' | 'image' }]`, up to 4.
    `menuUrl` / `menuType` are still written and always equal the first
    entry, so a build that reads one menu shows the first. `label` may be
    empty when there is only one.
  - `experiences.allowOthersJoining` (boolean; absent = true). `false` =
    hide the "others joining" counter at checkout for this listing.

- 2026-12-10 ⚠ **NEW collection `bills/{id}` (proposed, to agree before the
  app builds on it).** A business bills a group; the group pays it between
  them in the app. The dashboard and the AI connector write the bill; the
  app's server writes everything about money on it.
  - Dashboard writes: `companyId`, `providerId`, `companyName`, `number`
    ("PB-2612-A1B2C3"), `title`, `startDate` / `endDate` / `dueDate`
    ("YYYY-MM-DD" or null), `experienceId` (or null), `note`, `pdfUrl` (the facture as a PDF, or null), `currency`
    ("XOF"), `payers[{ id, name, phone }]` (phone in +country form),
    `lines[{ id, description, unitPrice, qty, payerId | null }]` (whole XOF;
    `payerId` set = that person owes the line, null = anyone on the bill can
    take it), `total` (sum of unitPrice × qty), `status`, `revisionOf` (null),
    `createdBy`, `createdAt`, `updatedAt`, `sentAt`, `cancelledAt`.
  - `status`: `draft` → `sent` (dashboard) → `part_paid` → `paid` (server),
    or `cancelled` (dashboard, only while nothing is paid).
  - Server only, never written by the dashboard: `paidTotal` (XOF), and the
    claims and payments (shape to agree). The dashboard locks a bill for
    editing as soon as `paidTotal > 0` or status is `part_paid` / `paid`.
  - The dashboard refuses to set `sent` until `config/features.billsLive` is
    `true`. Nobody sets that flag before the app can show and collect a bill.
  - No Firestore rule yet (the dashboard uses the Admin SDK). The read rule
    for payers is the app's call.

- 2026-12-10 ⚠ **Options: sold out, hidden, table range, minimum spend**
  (all optional and additive on `experiences/{id}/options/{optionId}`).
  - `soldOut: true` is always written together with `active: false`. Builds
    that skip `active == false` options (today's behaviour) hide a sold-out
    option, so it can no longer be bought. **To show it greyed and not
    bookable instead, read `soldOut` before the `active` check.**
    `active: false` without `soldOut` means hidden: do not show it.
    The partner switches each option between On sale / Sold out / Hidden.
  - Tables sets only: `peopleMin` and `peopleMax` (whole numbers, min below
    max) for "9 to 12 people". `peopleIncluded` is still written and now
    holds the maximum, so a build reading one number keeps working.
  - Tables sets only: `minimumSpend: true` means the option's `price` is a
    minimum spend, paid in full up front and credited at the venue. A label
    for the listing and checkout; the amount charged does not change.

- 2026-12-02 **No app change needed** — the listing editor now saves a
  listing and its `experiences/{id}/options` in one write batch (it used to
  delete every option and re-create them one by one, so an interrupted save
  lost add-ons). Same document shapes. Two things the app may notice: an
  option's document id now STAYS THE SAME across dashboard saves (before,
  every save gave every option a new id), and the dashboard refuses to save
  an editor copy that is older than the stored listing (`updatedAt` changed
  since it was opened), so a save can no longer undo what the AI connector or
  an admin wrote in the meantime. Also UI only: Decline and Suggest another
  time are now on the pending reservation card, not only in its drawer.
- 2026-12-01 **No app change needed** — admins can set a partner up on their
  behalf (Partners → Add partner, and `create_company` in the AI connector).
  No rule, index or collection change; writes go through the Admin SDK
  (`/api/admin/partners`, `src/lib/admin-partners.ts`). What is new in shared
  data:
  - `providers/{uid}` and `companies/{id}` docs created by an admin have the
    SAME shape as ones a partner creates, plus one additive field
    `createdVia: 'admin' | 'ai_connector'` (providers also get
    `createdByEmail`). The app can ignore both.
  - Such a provider may have `email: ''` until an admin adds a login email,
    and its Firebase Auth user has no password (and possibly no email) until
    the partner sets one. There is no `profiles` doc for it. If the email
    already belonged to an app member, that member's existing Auth uid is
    reused, exactly as when a member signs up as a partner themselves.
  - Renaming a business from the admin page now also updates
    `experiences.provider` on its listings (the partner's own Settings page
    already did this).
  - Admin writes are logged in the dashboard-owned `admin_actions` collection
    (`partner_created`, `company_created`, `company_duplicated`,
    `partner_updated`, `company_updated`).
- 2026-11-23 **No app change needed** — AI connector for the team
  (`/api/mcp`, docs/ai-connector.md). A teammate's Claude or ChatGPT can read
  the catalogue and draft listings through the Admin SDK, with a personal
  access key an admin issues at /admin/ai. What it can write to shared data:
  - `experiences` + `experiences/{id}/options`: the SAME document shape the
    dashboard editor writes (it reuses the editor's classifier, availability
    and cancellation-tier derivations). New listings are always
    `status: 'draft'`, `active: false`, no photos, so the app never sees them
    until a person publishes. One additive field: `createdVia:
    'ai_connector'` (the app can ignore it).
  - Publishing/unpublishing and `config/featured` only with a key that has
    the `publish` permission; `config/featured.{city}.updatedByEmail` then
    reads `ai-connector:<key name>` instead of an email.
  - Two new Admin-SDK-only collections, `ai_keys` (SHA-256 of each key, never
    the key) and `ai_audit` (one row per change). No client rule on either,
    so they are closed to the app and the browser. No rules or index deploy.

- 2026-11-05 **No app impact** — `providers/{uid}.tourCompletedAt` (Timestamp,
  dashboard-written when a partner finishes or skips the portal's guided
  tour). `providers` is dashboard-owned; the app never reads the field.

- 2026-11-03 ⚠ **Attendee ticket email — `attendee_joined` event; PR
  samsonjiya002/palmera-expo#36 (base p5/backend) for Samson.** When an
  invitation the host sent is accepted, or the host accepts a join request,
  `onInviteUpdated` calls `notifyDashboard(bookingId, 'attendee_joined',
  userLang(guest), { uid })`. The dashboard re-checks `invites` (needs a
  read; the collection has no client rule but the Admin SDK reads it) and
  the host booking's payment before mailing the guest. New additive
  dashboard-written fields: `email_log/{bookingId}_attendee_joined_attendee_{uid}`
  rows and `bookings.notified.attendee_joined_attendee_{uid}` stamps.
  Contract doc updated. Nothing sends until #36 is merged and deployed.
- 2026-11-03 **Booking emails in the recipient's language** (Jordan's ask):
  members get the `lang` the app already posts with each event
  (`profiles.notificationLang` would override it if the app ever adds a
  separate choice; else the profile's app-language fields; else French).
  Partners choose under Settings → Notifications → Email language →
  `providers.notificationPrefs.lang` ('fr'|'en', dashboard-written; absent
  = French). The small English line at the bottom of every French mail is
  gone. No rule or index change.

- 2026-11-03 ⚠ **Split-payment flags now handled on the dashboard; four
  dashboard-written fields on `bookings`** (Samson's ask, group chat
  2026-11-03 05:09Z). Money › "Split payments" reads the Part 5 flags
  `payoutAdjustmentNeeded` / `payoutAdjustment` (held vs bill after a
  co-payer was refunded or dropped) and `refundNeedsReview` /
  `copayRefunds[uid] == 'manual_review'`. When an admin deals with one by
  hand the dashboard writes, additively:
  - **Settle payout** → `payoutAdjustmentNeeded: false`,
    `payoutAdjustment.settled {by, note, at, payoutXof}`, and re-bases
    **`payoutAmount` + `commissionAmount`** on the money actually held
    (payout = held − commission at the booking's rate; the admin can
    override the amount). `bookingTotal` and `status` are never touched.
    Your Audit B1 re-check (`!cur.payoutAdjustmentNeeded` in
    applyCopayShare) will re-flag if the split shrinks again — intended.
  - **Guest-share refund sent by hand** → `copayRefunds[uid] = 'refunded'`,
    `copayRefundManual[uid] {by, note, at}`, `refundNeedsReview` = whether
    any other share is still `manual_review`. The split is NOT rolled back
    by the dashboard (`copayPayments[uid]`, `paidCount`, `payersCount`,
    ledger untouched) — if the app should treat a hand-refunded co-payer as
    out of the split, that stays server-side.
  Partners see a "Not fully covered · X XOF" chip and a drawer row on the
  reservation; nothing app-facing changes.
- 2026-11-03 **Dashboard "Messages" tab consumes the support inbox
  endpoints** (`functions/SUPPORT_INBOX_CONTRACT.md`, p5/backend):
  `supportInbox` (polled every 30 s while the tab is open; every 60 s for the
  nav badge), `supportThread`, `supportReply`, `supportStatus`, with the
  admin's ID token. The dashboard never reads `support_messages` /
  `support_threads` directly, so no rules or indexes change. Base URL is
  `NEXT_PUBLIC_FUNCTIONS_BASE`, else `us-central1-<project>`.

- 2026-10-25 ⚠ **Category backfill ready — NOT yet run on production
  (phase 2 of `docs/app-parity-plan-2026-10.md`).** Heads-up for the app
  side before it runs:
  - `npm run backfill:categories -- --dry` (staging:
    `FIREBASE_PROJECT=palmera-staging FIREBASE_ACCESS_TOKEN=$(gcloud auth
    print-access-token)`; production: `GOOGLE_APPLICATION_CREDENTIALS`).
    For every `experiences` doc without a valid `mainCategory` it writes
    `mainCategory` + `subcategory` = exactly what the app's classifier
    already derives for that doc (`src/lib/categories.ts` is a verbatim
    port; `scripts/check-categories.ts` guards it). `category` and every
    other field untouched. Also writes `companies.nameLower`. Idempotent.
    Members see no change; the pair simply becomes explicit and editable.
  - Staging dry run 2026-10-25: 36 listings would be filed, 4 companies
    would get `nameLower`, 0 conflicts.
  - **Production written 2026-10-25**: 38 listings filed, 4 companies got
    `nameLower`, 0 conflicts; Samson warned in the group beforehand. Values
    identical to what the app derived, so nothing moved for members.
  - `/admin/categories` lets an admin move a listing to another main/sub;
    moving the MAIN also rewrites legacy `category` via the sub→legacy map
    (Android 3.3 still places by it). Sub-only moves leave `category`.
  - `companies.categories?: MainCategoryId[]` (new, additive, dashboard-only):
    the business's app mains, from the partner profile. The app does not
    read it — it derives business chips from listings; ignore it.
- 2026-10-31 **Three new subcategory ids: `yoga`, `pilates`, `spa`** (Samson's
  ask 2026-10-28, Feedback Part 4). Added to `src/lib/categories.ts` under
  `sports_wellness` in the app's order, with the keyword rules copied from
  iOS 1.60 `Palmera/Models.swift` (yoga/pilates before the fitness rule,
  spa + hammam before massages/beauty); legacy id `wellness`. Editor, admin
  Catalogue and the backfill all accept them now. ⚠ **Samson: the server
  classifier in `functions/index.js` (`CC_RULES`) still has the old rules —
  "yoga"/"pilates" → fitness_classes, "spa" → beauty — so anything the
  functions file by keyword disagrees with iOS and the dashboard until it is
  updated.** Re-tag to do on `/admin/catalogue`: Palmera Spa (beauty → spa),
  Palmera Pilates and Pilates Reformer (fitness_classes → pilates).
- 2026-10-31 **Cancellation & refund views (dashboard reads; one additive
  admin write).** Partner reservations and the admin Money page now derive
  what happened to the money on a cancelled/declined booking from the
  receipt the app's `refundBooking` writes (`payment.status`,
  `payment.refundState`, `refundedAt`, `refundSettledAt`, `copayPayments`).
  New admin action "Refunded by hand" for `refundState: 'manual_review'`
  (the pawaPay/PayDunya refunds the processor could not do): sets
  `payment.status` + `payment.refundState` to `refunded`, `refundedAt`,
  `refundSettledAt`, and an additive `payment.refundManual { by, note, at }`
  the app never reads. No rules change (admin already writes bookings).
- 2026-10-25 ⚠ **Marketplace dépôt-vente v4 — rules change, dashboard-only
  collections, zero app impact but it IS a rules deploy.** `supply_orders`
  client writes removed (buyer create / supplier update / buyer cancel):
  every transition now goes through `/api/marketplace/orders` with the
  Admin SDK; reads unchanged; admin keeps create/update/delete for manual
  fixes. No change to any collection the app reads. New server-written doc
  `companies/{id}/private/billing` (Stripe customer + card label) under the
  existing `private/{doc}` rule (owner read, admin write). Plan v4 in
  `docs/marketplace-plan.md`, API in `docs/marketplace-api.md`. Deploy with
  `npm run rules:deploy` after Samson is told to pull main before his next
  deploy (his repo cannot deploy rules, but the habit stands).
- 2026-10-25 ⚠ **Email notifications, phases 3–4 of
  `docs/app-parity-plan-2026-10.md` §D — needs one app-side change.**
  - **New `POST /api/notify/event`** (`Authorization: Bearer NOTIFY_SECRET`,
    body `{ bookingId, event }`, events `created | confirmed | declined |
    cancelled | refunded | payment_received`). Samson's `onBookingWritten`
    should call it on real transitions — contract, when-to-fire table and a
    paste-ready functions snippet in **`docs/app-notify-event-contract.md`**.
    Idempotent per (booking, event, recipient); a failed send is a 200 with
    the failure listed, never a 500.
  - **Booking docs gain `notified.{event}_{recipient}` timestamps**
    (dashboard-written via Admin SDK, additive; the app may ignore them).
    Rules unchanged — `notified` sits outside the frozen money/anchor fields.
  - Member mails (confirmed, declined, cancelled + refund line, day-before
    reminder, payment received) are sent only when `payment.status ===
    'completed'` or `mode === 'reservation'` — the address is
    client-writable. **Once `confirmed` flows through the route, retire the
    Trigger Email extension's member confirmation** or members get two.
  - Partner set: new pending / new confirmed (unchanged wording), 12h
    reminder, cancelled by member, refund issued. Recipient
    `providers.email` → fallback `companies.email`; `notificationPrefs`
    honoured. Dashboard-originated: staff invite, agreement countersigned,
    payout sent (`POST /api/notify/dashboard`, caller's ID token).
  - **Stub rule aligned with the functions' `isUnpaidCheckoutStub`**
    (`bookingTotal > 0 && paidCount == 0 && payment.status != 'completed'`,
    any `confirmationType`) — abandoned checkouts on provider-confirmed
    listings no longer trigger "action required".
  - `/api/notify/bookings` is now the **backstop**: whole 7-day lookback
    keyed on missing stamps/logs (an outage never drops a booking), plus the
    member 24h reminder (second single-field query on `scheduledFor`, no
    composite index). Guest pass removed.
  - `/admin/emails` over `email_log` (sent / skipped: reason / failed:
    reason), read through `GET /api/admin/emails` — no rules change.
  - Env (`.env.example`): `RESEND_API_KEY`, `CRON_SECRET`, **`NOTIFY_SECRET`
    (new, set in Vercel + as a functions secret; staging gets its own)**,
    `FIREBASE_SERVICE_ACCOUNT_B64`.
- 2026-10-25 **Dashboard aligned with app release 1.55 / 3.3 (phase 1 of
  `docs/app-parity-plan-2026-10.md`).** Additive only; nothing the app
  reads changes meaning.
  - `experiences`: the dashboard now writes `mainCategory` + `subcategory`
    (the app's six-main / 37-sub taxonomy) alongside the legacy `category`,
    which is derived from the pair so Android 3.3 (places by `category`
    alone) and the app's fallback agree. Existing listings are untouched
    until the phase-2 backfill, which writes exactly what the app's
    classifier already computes (port in `src/lib/categories.ts`).
  - `companies.nameLower` written on every create/update (the app's
    `publicCompanies` and its own queries match on it).
  - `schema.ts`: `Booking.payment` is now the `PaymentReceipt` union (Stripe
    Checkout, Stripe PaymentIntent for Apple/Google Pay, pawaPay, PayDunya)
    with refund fields and `refundState`; `copayPayments` typed. Partner
    reservation detail derives the label from the receipt (`paymentStatus`
    is never written). Contract doc §"Payment state" rewritten.
  - `firestore.rules`: explicit deny-all for `pawapay_payments`,
    `pawapay_refunds`, `concierge_usage` (server-only; were already
    unmatched). No permission widened.
  - Verified before this change: production and staging Firestore/Storage
    rules are byte-identical to this repo; production indexes unchanged
    since August; the app repo cannot deploy rules (no `firestore` block in
    its `firebase.json`).
- 2026-10-16 ⚠ **Three composite indexes added for the Android app**
  (`firestore.indexes.json`): `chat_messages(thread_id ↑, created_at ↓)`,
  `notifications(user_id ↑, created_at ↓)`, `points_ledger(user_id ↑,
  created_at ↓)`. Found during QA of Palmera STG build 32: the Android app
  orders these three queries server-side (`fetchChatMessages`,
  `fetchNotifications`, `fetchPoints` in `net/Firebase.kt`), which needs a
  composite index; iOS filters then sorts client-side and needs none. No
  such index existed on staging OR production, so on Android every chat
  thread, the notification bell and the points history have always loaded
  empty (the errors are swallowed) — root cause of WhatBytes UAT bugs 6 and
  7. Deployed to palmera-staging 2026-10-16 (chat and notifications verified
  on device). **Deployed to production 2026-10-25** (`npm run indexes:deploy`,
  together with `bookings(providerId, companyId, scheduledFor)` which was in
  the file but missing in prod) — additive, no rules change, no data
  change. Longer-term either keep the indexes or align Android with the iOS
  query shape; both are fine, do not do neither.
- 2026-09-27 ⚠ **RULES DRIFT FOUND AND RECONCILED.** Production had been
  running Samson's 2026-09-08 ruleset deployed from `palmera-expo`, not this
  repo's. Effects until the merged file below is deployed: every dashboard
  feature added since Aug 25 was permission-denied in prod (staff invites +
  `staff_access`, the `/door` scanner clauses, marketplace `suppliers` /
  `products` / `supply_orders` / `supplier_ledger`), the Aug-30 member
  booking-update lock was reverted (members could again write any status or
  a fake `payment` map), the Sep-3 admin reads on favorites/chat_messages
  were missing, and `options` were world-readable again. This repo's
  `firestore.rules` now carries BOTH sides: all of ours + his nine new
  collections (`blocks`, `content_reports`, `referrals`, `checkout_intents`,
  `contact_hashes`, `contact_join_notified`, `mail`, `reward_vouchers`,
  `usernames`) and his in-block changes (moments/reviews `hidden` is
  server-owned, one review per booking at `rv_<bookingId>_<uid>`,
  chat_threads update whitelist, chat_messages reactions-only update).
  **Samson: please stop deploying `firestore.rules` from `palmera-expo`** —
  ground rule #1 still stands; send rule changes here and we deploy.
- 2026-09-27 ⚠ **Check-in field contract.** The app + `checkInBooking`
  function read `checkedInUids` (array of QR keys), `checkedIn.<key>` (ISO
  time) and `checkedInCount`; the dashboard scanner wrote only
  `checkedInGuests`/`checkedInAt`. The scanner now writes BOTH shapes and the
  rules admit them. Open: a door-staff scan does not award reservation
  points the way `checkInBooking` does — decide whether the dashboard should
  call that function (it currently authorizes providerId/admin only) or the
  function should accept `staff_access`.
- 2026-09-27 **Guest confirmation email — ours retired.** Samson's
  `onBookingWritten` emails the guest instantly on confirmation via the
  Trigger Email extension (`mail`). The dashboard's daily-cron guest pass sent
  a second, French one (Jordan got both). Partner notifications + pending
  reminders stay on our side; guest confirmations are the app's.
- 2026-09-27 ⚠ **Hours contract.** The app reads listing hours from
  `availability` (or `hours`/`schedule`) as a `{ mon..sun: { open, close } |
  { closed: true } }` map and `closedDays: [..]`. The dashboard writes
  `schedule.hours.{same,byDay}` + `schedule.days`, which his decoder does not
  understand, so app-side hours were blank for dashboard-made listings. The
  editor now ALSO writes `availability` + `closedDays` in his shape on save
  (schedule stays the dashboard's source); existing listings backfilled via
  `npm run backfill:availability`. FR fields he added (`titleFr`, `tagFr`,
  `locationFr`, `cancelNotesFr`, option `nameFr`) are optional — not written
  by the dashboard yet.
- 2026-09-27 **Hosting / deep links (item 12):** Samson's `firebase.json`
  now serves `/e/**`, `/b/**`, `/invite/**`, `/u/**` … from Hosting site
  `palmera` (palmera.web.app) with an AASA. The custom domain `palmera.app`
  shows `DOMAIN_VERIFICATION_LOST` and does not resolve to Firebase — links
  minted as palmera.app/… are dead until DNS is fixed or the app mints
  palmera.web.app links.
- 2026-09-27 **Staging environment `palmera-staging` is live (WhatBytes' Android
  work).** Separate Firebase project, outside the org, same billing account,
  Firestore `europe-west1` + Storage `us-east1` to match production. Rules,
  indexes and Storage rules are deployed to it FROM THIS REPO (single source
  of truth unchanged): `npm run staging:deploy-rules` (uses the operator's
  gcloud login, no service-account key). Public catalogue copied once via
  `npm run catalogue:copy:staging`: 36 published experiences + 54 options, the
  4 companies that own them with phone/whatsapp/email blanked, and
  config/{categories,markets,policies,featured}. Nothing private crossed
  (no providers, bookings, profiles, chats, payouts, email_log,
  countersignatory). Listing images still point at the PRODUCTION bucket
  (public-read paths) — fine for staging, but a staging upload flow writes
  to the staging bucket. App impact: none in production; staging is where
  WhatBytes test before anything reaches `palmera-platform`.
- 2026-09-03 **Additive: `isAdmin()` read on /favorites and /chat_messages.**
  Our earlier privacy tightening (owner-only favorites, thread-member chats)
  had cut off the admin Growth analytics that count them. App behavior
  unchanged — member-facing rules are exactly as before.
- 2026-09-03 ⚠ **NEW `config/featured` — admin-curated "Featured tonight" hero
  (needs a small app change to take effect).** *2026-10-28: still unread by
  iOS 1.55 / Android 3.3 (Jordan's picks saved and ignored); readers opened as
  samsonjiya002/palmera-expo#28 and samsonjiya002/palmera-android#26.* Jordan wants to control the
  Discover hero per city; today the app shows `filtered.first`. The dashboard
  now writes:
  ```
  config/featured  { byCity: { <marketId>: { experienceId } }, updatedAt, updatedByEmail }
  ```
  Keys are `config/markets` city ids (lowercase — `dakar`, `saly`, …).
  **App change requested (Samson):** when picking the Discover hero, first
  look up `config/featured.byCity[currentCity]` (match your city to the
  market id case-insensitively) and use that experience if it exists and is
  published; otherwise keep the current `filtered.first` fallback exactly as
  is. No rules/index changes needed — `config/*` is already world-readable
  and admin-writable. An absent doc, absent city key, or stale experienceId
  must all fall through to today's behavior.
- 2026-08-30 ⚠ **Member booking updates locked to the cancel patch.** The
  customer-update clause on `/bookings` previously froze anchors + money but
  left `status` and `payment` writable — a member could flip their own booking
  to `completed` with a fabricated `payment.status: "completed"`, minting
  points and fake delivered revenue. Verified against the app source: the only
  client-side booking update is `AppState.cancelBooking` (REST patch of
  `status`/`cancelledAt`/`updatedAt`), and `payment` is written solely by the
  Cloud Functions via the Admin SDK (rules-exempt). The clause now allows only
  `pending|confirmed → cancelled` touching exactly those three fields.
  **App impact: none** — cancel keeps working, functions keep working. If a
  future app feature needs members to patch anything else on a booking, the
  clause must be widened first.
- 2026-08-26 ⚠ **Legacy `partners/{uid}` collection FROZEN (writes denied).**
  The v1 onboarding pages that wrote to it are deleted; the collection
  stays readable by its owner + admin as the migration archive. The app
  never touched it (verified against the Swift source). Deploys with the
  next `npm run rules:deploy`. The top-level `/listings` public-read
  fallback the iOS catalog loader probes is UNTOUCHED.

- 2026-08-25 ⚠ **Staff roles: partners invite door staff (scanner-only).**
  New dashboard-owned collections `staff` (invites: companyId, providerId,
  email, name, role 'door', status) and `staff_access/{companyId}_{uid}`
  (the O(1) membership doc booking rules key on — created at claim,
  deleted on revoke). Bookings gain two clauses: active door staff of a
  company may READ its bookings and record CHECK-INS (same
  confirmed→completed transition + arrivals-only follow-ups, same money
  freeze, same 12h window as partners). New surface `/door`: staff sign in
  with the invited email (verified), land straight in the ticket scanner.
  App impact: none — the app never reads these collections; the bookings
  clauses are additive read/transition grants for dashboard accounts.
  Deploys with the next `npm run rules:deploy`.

- 2026-08-25 ⚠ **Ticket QR scanner + check-in = the completion mechanism.**
  The dashboard now scans the app's per-guest ticket QR
  (`palmera://checkin?booking=…&exp=…&guest=…` — read from
  BookingDetailsView.swift in the shared repo) from Reservations →
  "Scanner un billet". First valid scan of a CONFIRMED booking sets
  `status: 'completed'` + `checkedInAt`; every scan appends the guest id to
  `checkedInGuests: string[]` (NEW, additive) so the rest of a party's
  tickets stay valid ("2/4"). Rules: partners may set confirmed→completed
  from 12h before `scheduledFor` (never earlier — no pulling payouts
  forward), and may append ONLY the arrival fields afterwards. This starts
  resolving SYNC item 11: scanned bookings complete for real; date-passed
  auto-completion remains the fallback for unscanned ones. App side:
  nothing required; nice-to-have = show "checked in" state on the guest's
  ticket from `checkedInGuests`.

- 2026-08-23 ⚠ **Listing time model: NO DURATION. Bookable hours / check-in–out / event window instead.** (Jordan's call.)

  **Why.** A listing-level "duration" contradicted opening hours and
  check-in/out, and it was redundant: how long a guest gets (2 h vs 4 h on a
  yacht, 60 vs 90 min at a spa, standard vs suite) is already a **required
  choice** (`optionGroups` with `required: true`) on the listing. So the
  listing now only says WHEN it's bookable.

  **What the dashboard writes now (all additive; see `src/lib/schema.ts`):**
  | Shape | Categories | Fields |
  |---|---|---|
  | Regular (default) | everything except hotels/villas, when `scheduleType: 'ongoing'` | `schedule.days: ['Mon'…]` (empty = every day) · `schedule.hours: { same: { open: 'HH:MM', close: 'HH:MM' }, byDay?: { Mon: {open,close} | null … } }` — `byDay[d] === null` means closed that day; a missing key means "same" applies |
  | Stay | hotels, villas (`scheduleType: 'ongoing'`) | `schedule.days` · `checkInTime: 'HH:MM'` · `checkOutTime: 'HH:MM'` · `minNights: number` · `schedule.hours: null` |
  | Event | any category, `scheduleType: 'one_time'` | `eventDate` (START, as before) · **`eventEnd`** (NEW, Timestamp) · `schedule: null` |

  **What the dashboard no longer writes:** `duration` (now `''`),
  `durationValue`, `durationUnit`, `schedule.timeSlots` (the free-text
  "9h, 14h" list). `scheduleType: 'scheduled'` is no longer produced —
  legacy docs with it should be read as `'ongoing'` + `schedule.days`.
  Older docs keep whatever they had; nothing was bulk-rewritten.

  **What the app should do:**
  1. Booking picker for regular listings: offer START times inside
     `schedule.hours` for the chosen day (`byDay[day] ?? same`; `null` =
     closed; day not in `schedule.days` = closed). No end time is chosen by
     the guest — the selected required option defines what they get.
  2. Stays: date range picker; nights ≥ `minNights`; show check-in/out times.
  3. Events: show `eventDate` → `eventEnd`.
  4. Stop rendering `duration` on cards/details — it will be empty on every
     listing saved from now on. If a card needs a "length" label, take it
     from the required choice's option names.
  This is the precise shape for the "availability" item already on your
  list; enforcing it at checkout is the app's half.

- 2026-08-23 ⚠ **Experiences: `duration` is no longer collected.** Jordan:
  a start time + a duration contradicts operating hours / check-in–out.
  The editor field is gone; new listings write `duration: ''` and never
  write `durationValue`/`durationUnit`. Older listings keep their strings.
  If the app renders "2 hours" on a card, expect it empty on new listings
  — timing will come from the schedule model (start times / opening hours
  / check-in–out) once the availability design lands (joint).

- 2026-08-23 ⚠ **Cancellation & refund policy — DECIDED (Jordan).** Four
  free-cancellation windows: **24 h / 48 h / 3 days / 5 days**. Outside the
  window → full refund. Inside → no refund (business paid in full,
  commission applies). No-show → no refund. Business cancels/declines a
  PAID booking → full refund, no commission.
  Data: `config/policies` rewritten (version 2026-08-23) — tiers
  `flexible: 24h, moderate: 48h (was 72), strict: 72h (was 168), firm: 120h
  (NEW)`, `partialRefundPct: 0` everywhere, plus an explicit `refundRules`
  map. `cancelDeadlineHours` BACKFILLED on all 35 experiences from the new
  windows — read that field; it's authoritative. Existing bookings keep the
  tier they were created with; the window for refund decisions is the
  listing's `cancelDeadlineHours` at cancel time.
  **App work (Samson):** execute the refund in Stripe/PayDunya per these
  rules on guest cancel; refund in full on partner decline of a paid
  booking (closes items 16/17's money leg).

- 2026-08-22 ⚠ FYI **Companies gain optional `email`, `instagram`, `tiktok`,
  `description`** (Jordan/ChatGPT #28 — fuller public profile). Additive,
  null/absent on existing docs. If the app renders a company card, it can
  show `description` (≤400 chars) and link the socials; `email` is the
  business contact, not the login.

- 2026-08-22 ⚠ **Rules hardening (security audit):** (1) `isAdmin()` now also
  requires `email_verified == true` — Firestore AND Storage; (2) supplier
  claim/lookup requires a verified email; (3) experience CREATE by a
  partner must carry `rating: 0` / `reviews: 0` (the client always did);
  (4) `experiences/{id}/options` are readable only when the parent is
  published/active, or by owner/admin — the app only reads options of
  published listings, so no behaviour change, but NOTE the rule now does a
  `get()` on the parent per options read. No other rule changed.

- 2026-08-22 ⚠ **Experiences gain `cancelDeadlineHours: number|null`** — the
  resolved free-cancellation window (hours before `scheduledFor`) for the
  listing's policy tier, denormalized from `config/policies` at every save.
  This is the "cancel within 24h / 48h" field from the Aug 19 call: the
  app should read it to decide refund eligibility instead of joining
  config. Additive; null on listings not re-saved yet (fall back to the
  tier lookup until then).

- 2026-08-21 ⚠ **Experiences gain optional `durationValue` (number) +
  `durationUnit` ('minutes'|'hours'|'days'|'nights')** — structured duration
  from the editor. Purely additive: the legacy `duration` string is STILL
  written (synthesized, e.g. "2 heures"), so nothing the app renders
  changes. Null on older listings until edited.

- 2026-08-21 ⚠ FYI **Partners can now write to `support_messages`** ("Get help
  with this booking" in the reservation drawer). Docs use the app's
  snake_case convention under the existing create rule (`user_id` = caller)
  and carry `source: 'partner_dashboard'` plus a `booking{}` context map —
  filter on `source` if the app's support inbox should only show member
  messages. No rule change.

- 2026-08-21 🔴 **Storage rules: partner uploads were DENIED since 2026-08-12.**
  Samson's Storage ruleset (console deploy, Aug 12 23:47 UTC) scoped the
  bucket to avatars/moments/chat with a catch-all deny — the dashboard
  uploads to `partners/{uid}/…`, so every listing photo, gallery, logo,
  menu and product photo upload failed silently for nine days (existing
  tokenized URLs kept working, masking it). Fixed by adopting his rules
  VERBATIM into `storage.rules` (now repo-managed, `npm run storage:deploy`)
  plus a `partners/{uid}/**` block: public read, owner write, images or PDF
  up to 20 MB. His three app folders are untouched. Same rule as Firestore
  from here on: Storage rules live in this repo; console edits get
  overwritten. Dashboard side also now SHOWS upload failures instead of
  swallowing them.

- 2026-08-19 ⚠ **Rules: marketplace block amended** — supply_orders gains a
  buyer-cancel clause (a partner may flip their OWN awaiting_payment order
  to cancelled, money fields frozen). Still additive, app untouched.
- 2026-08-19 ⚠ **Rules: marketplace block added (suppliers / products /
  supply_orders / supplier_ledger)** — phase 1 of the supply marketplace
  (docs/marketplace-plan.md). ALL new collections, dashboard-owned; the app
  reads/writes NONE of them, and no existing rule was touched. Additive
  only. NOTE for Samson: `products` is a new top-level collection name —
  if the app ever adds a collection, avoid that name. Deploys with the
  next `npm run rules:deploy`; pull main before any rules deploy.

- 2026-08-18 ⚠ **Rules: admins may CREATE experiences on a partner's behalf**
  — the experiences create rule gains an `|| isAdmin()` branch (Jordan needs
  to author listings for businesses from /admin this week). The partner path
  is byte-for-byte unchanged: providerId must equal auth.uid, ownsCompany,
  tag null. Admin-created docs still carry the PARTNER's providerId and the
  same active↔status consistency check. App impact: none — the app never
  creates experiences. Deployed from repo (`npm run rules:deploy`); pull
  main before your next rules deploy.

- 2026-08-04 ⚠ **Experiences gain optional `menuUrl` + `menuType`** —
  restaurant-style listings (dining/nightlife categories) can now attach a
  menu from the dashboard editor: `menuUrl: string|null` (Firebase Storage
  download URL under partners/{uid}/experience_*_menu/), `menuType:
  'pdf'|'image'|null`. Purely additive — absent/null on every existing doc;
  app can ignore until it renders a "View menu" affordance (PDF opens in a
  viewer/browser, image renders inline).
- 2026-08-02 ⚠ **All 13 categories enabled in `config/categories`** (Jordan's
  partner-pipeline list): activities, lifestyle, villas, islands, yachts,
  entertainment, sports flipped on (hotels, dining, wellness, rentals,
  nightlife, safari already were). No ids or names changed. If the app
  renders category pickers/filters from this doc, it now shows 13 instead
  of 6.
- 2026-08-01 ⚠ **8 new Senegal cities enabled in `config/markets`** (from
  Jordan): sine-saloum, lampoul, saint-louis, lac-rose, pointe-sarene, goree,
  ngor, ngaparou (names: Sine Saloum, Lampoul, Saint-Louis, Lac Rose, Pointe
  Sarène, Gorée, Ngor, Ngaparou). Additive only — no existing ids or names
  changed. If the app renders city pickers/filters from this doc, they now
  show 10 enabled cities instead of 2.
- 2026-08-01 ⚠ **optionGroups: extras sets now write `maxSelect: 99`** (was 1).
  Same shape; semantic: guests may select multiple different extras in one
  group. If the app enforces maxSelect at checkout, multi-select now applies.
- 2026-08-01 ⚠ **Partners can self-unpublish** (`status: 'unpublished'`).
  Status existed in the schema; app read rules already hide it — but listings
  can now vanish from the app by partner action.
- 2026-08-01 Booking optional fields (`customerPhone/Email`, `specialRequests`,
  `paymentStatus`, `payment` map), customer-update rule, composite indexes —
  all in booking-contract-for-app.md.

## Standing risk to watch
Both sides can deploy the whole ruleset; whoever deploys last wins. Until
item 8 is agreed, ANY rules change should be announced in the group chat
before deploying, and the deployer must pull `main` first.
