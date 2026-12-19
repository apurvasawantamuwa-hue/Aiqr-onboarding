# Ops back end: steps, teams, free trial and Rs 199 stand (for the frontend developer)

Schema `aiqr`. Migrations: `0011_trial_and_teams.sql`, `0012_onboarding_first_meta_support.sql`, `0013_trial_stand.sql`, `0014_trial_stand_conversion.sql` (all live), `0017_addons_and_trials.sql` (add-ons; not applied yet). Last updated 19 Dec 2026.

## What changed since 17 Dec

1. **Every signup waits for the Onboarding team first.** Basic and free-trial signups from the website no longer go straight to Deployment; they stay at `lead` until the Onboarding team confirms them. On screens, call the `production` role "Onboarding team" (the `onboarding` role is the Insights-only login).
2. **Two new teams:** Meta verification (`meta`) and Customer support (`support`). Print now also waits for Meta and WhatsApp.
3. **Optional Rs 199 stand for trial owners**, shipped with the AIQR print stuck on it. If that owner later pays for Basic, the order skips Print.

## Add-ons and a trial on every package (0017)

- **Add-ons:** WebTara (Rs 10,000), Appointo (Rs 10,000) and CrocoDial (Rs 3,000 setup), sold with any package and renewed yearly with it. WebTara is part of Enterprise, so it is never added to Enterprise. Orders carry `addons text[]` (also on `board_cards`).
- An add-on brings its own Requirements items and team tasks: WebTara for the Website team, Appointo and CrocoDial for Mapping. Basic with any add-on goes through Requirements.
- **Trial on any package:** the owner can pick the trial on Basic, Startup or Enterprise (send the package as `plan`). The trial is always the AIQR with Basic features for 15 days; the chosen package and add-ons start only after payment.
- Partner links sell packages only, never add-ons.

## Staff teams

- `staff.team`: `'mapping'`, `'meta'`, `'whatsapp'`, `'website'`, `'support'` or null. Only meaningful for role `deployment`. Admin sets it by updating the `staff` row.
- A Deployment member with no team behaves as Mapping. `staff_team()` returns the signed-in member's team.

## Steps and boards

- Steps: `lead`, `requirements`, `deployment`, `trial`, `trial_ended`, `print`, `dispatch`, `live`, `closed`, `cancelled`.
- Onboarding team (`production`): `lead`, `requirements`, `trial` (to record payment), `trial_ended`.
- Mapping (or no team): `deployment`, `trial`.
- Meta, WhatsApp and Website: every order with an open task for their team, from `requirements` to `dispatch`.
- Customer support: orders with an open support task at `trial`, `trial_ended`, `print` or `dispatch`; never while still in Deployment.
- Dispatch: `print`, `dispatch`, plus `trial` and `trial_ended` orders whose Rs 199 stand is bought and not yet shipped.
- Admin: everything. When admin views the board as Dispatch, hide trial cards unless `stand_due` (the database does this for real Dispatch users).
- `board_cards` columns added at the end: `open_teams text[]`, `trial_ends_at`, `stand_due boolean` (show a "Trial stand to ship" tag).

## Team checklists (order drawer)

- `rpc('order_tasks', { p_order })` returns `{ team, key, label, done }` rows in display order. Group them by team.
- Tick a task: upsert `deploy_checks { order_id, key, done }`. The database allows each member only their own team's tasks (admin all), and only at the steps their team works (Mapping only in Deployment).
- Task lists (`deploy_defs`): Basic = Mapping + Customer support; Startup = Mapping + Meta + WhatsApp + Customer support; Enterprise adds Website. Trials get the Basic lists plus Mapping's `qr_sent` ("QR sent to owner on WhatsApp").
- Meta has one task, `wa_meta_verified`. Customer support has `cs_tutorial_sent` ("Tutorial video sent to the owner") and `cs_owner_ready` ("Owner can use AIQR (call done if they asked for one)"). Mapping's `rewards_set` now reads "Scratch card offers set (what the owner wants on the card)".
- `advance_order` gates (the error lists the missing keys, for example `missing: wa_meta_verified`):
  - Deployment to Print: all Mapping, Meta and WhatsApp tasks.
  - Dispatch to Live: every other open task (Website, Customer support).

## Order and trial actions (all `rpc`; when refused, the error message is plain text)

| Function | Who | What | Errors |
|---|---|---|---|
| `confirm_order(p_order, p_amount, p_ref, p_trial, p_package, p_addons)` | Onboarding, admin | Confirms every lead, including website Basic and trial signups. `p_package` and `p_addons` are optional (default: what the owner chose). `p_trial = true` starts a Basic-features trial in Deployment; the add-ons wait for payment. Keeps the website's upload code. Returns the new step. | `not your step`, `order is already confirmed`, `trial production is off`, `trial already used`, `webtara is included in enterprise`, `partner links sell packages only` |
| `record_trial_stand(p_order, p_ref)` | Onboarding, admin | The owner paid Rs 199 for the stand. Works on a lead that chose the trial, or at `trial` / `trial_ended`. | `not your step`, `payment reference is required`, `not a trial`, `stand already bought` |
| `set_dispatch(p_order, p_courier, p_tracking)` | Dispatch, admin | At `dispatch`: saves courier and tracking as before. For a trial stand: needs a `stand_photo` file plus courier and tracking, then marks the stand shipped; the order stays On trial and the owner gets the tracking message. | `not your step`, `missing: stand_photo`, `missing: tracking_no` |
| `end_trial(p_order)` | Deployment (Mapping), admin | "100 customers reached": On trial to Trial ended | `not your step`, `not on trial` |
| `record_trial_payment(p_order, p_package, p_amount, p_ref, p_addons)` | Onboarding, admin | From On trial or Trial ended. `p_addons` is optional (default: the add-ons chosen at signup). `basic` with no add-ons goes to Print, or straight to Dispatch if the Rs 199 stand already shipped (Dispatch still waits for Customer support). `startup`/`enterprise` or any add-on go to Requirements. Returns the new step. | `not your step`, `not a trial`, `unknown package`, `amount is required` |
| `close_trial_unpaid(p_order)` | Onboarding, admin | Closes with the note "Trial ended, not paid" | `not your step`, `not a trial`, `ship the stand first` |
| `admin_move(p_order, p_to, p_note)` | admin | Accepts `trial` and `trial_ended`; use `trial_ended` to bring back a closed unpaid trial | unchanged |

- `advance_order` refuses trial steps with `use the trial actions`.
- Trials move to Trial ended by themselves 15 days after Mapping finishes (the 15-minute job).
- Rs 199 stand fields on `orders`: teams can read `stand_paid_at` and `stand_shipped_at`. `stand_ref` is admin-only, like `payment_ref`.
- The Rs 199 is extra: it is not taken off the Rs 5,000 Basic price.

## Onboarding website (signup function `aiqr-intake`)

- Any signup may send `addons: ['webtara','appointo','crocodial']` (any of them). Unknown names are dropped, and WebTara is dropped for Enterprise.
- Basic and trial signups send the same `setup` object (name, location, address, pincode, optional instagram, website, whatsapp). The order is saved as a lead for the Onboarding team to check; it no longer goes straight to Deployment.
- Replies for `choice: 'basic'` or `'trial'`:
  - `200 { ok: true, uploadToken }`: saved, waiting for the Onboarding team. Upload logo and banner with the token; the token keeps working after the order is confirmed.
  - `200 { ok: true }`: trial chosen while trials are switched off, or no setup sent; it waits for the Onboarding team.
  - `409 { ok: false, error: 'trial_used' }`: this phone number already had a free trial. Offer the packages instead.
  - `400` with the setup errors when a sent setup is invalid.
- Trial screens: the trial is the AIQR with Basic features for 15 days or 100 customers. The owner can buy the stand for Rs 199 (it comes with the AIQR print on it); the stand and package extras otherwise come after payment. Wording is for the owner to approve.
- The free-trial switch is `settings.trial_production`, off today. Sir turns it on from Settings.

## Task deliverables (migration 0018, not applied yet)

Each team task now asks for what was handed in. `deploy_defs.kind` is one of `link`, `number`, `text`, `date`, `choice`, `yes` (just "Mark done"); `deploy_defs.hint` is the placeholder text.

- Read: `rpc('order_deliverables', { p_order })` returns `key, kind, hint, value, note, done_at` per task of the order (empty when the user cannot see the order).
- Write: same as before, `deploy_checks` upsert with `{ order_id, key, done, value, note }`.
- A signed-in hand-in that is empty or wrong is refused with one plain sentence: "Add the full link, starting with https://", "Add the number, digits only", "Add a date", "Fill this in first", "Pick approved or rejected", "Add the reason", "Add the verified business name".
- Meta verification is two tasks: `wa_meta_submitted` (date) and `wa_meta_verified` (choice). `rejected` with a reason saves as not done, so the order waits at Deployment; `approved` needs the verified business name.
- Handing in `store_created` saves the link as the order's store link.
- Every hand-in, rejection and take-back is written to `order_history` with who did it.

## Owner details, GST and due dates (migration 0020)

- **More owner details** in `order_setup.data` (all optional): `email`, `whatsapp`, `instagram`, `facebook`, `other_links`. `google_reviews` is now labelled "Google Business Profile or review link". The six required keys are unchanged.
- **GST and documents** live in `order_private (order_id, gstin, gst_name, document, updated_at)`. Read: Onboarding team (`production`), admin, and the Meta team. Write: Onboarding team and admin. The GST number is cleaned (spaces removed, upper case); a wrong one is refused with "Check the GST number (15 characters)".
- **Document files**: `order_files.kind = 'document'`, stored as `<order id>/document-<time>.<ext>`. Other teams cannot list them or open the file.
- **Due dates**: `orders.due_at` and `orders.late_at`, set when the order is confirmed (and again when a trial is paid for). Basic and trials: 1 working day. Startup and Enterprise: due after 3 working days, late after 4. Working days are Monday to Saturday, Indian time.
- **Boards**: `board_cards.due_at` and `board_cards.late` (true while the order is past `late_at` and has not left Deployment; never for cancelled orders).

## WebTara on the order (migration 0021)

- **Who has WebTara:** a paid order with the `webtara` add-on, or any paid Enterprise order. Trials never (they run as Basic); a trial that is paid for with WebTara gets it then.
- **Columns:** `orders.webtara_status` (null = no WebTara), `webtara_preview`, `webtara_panel`. Statuses in order: `waiting_form`, `form_received`, `photos_received`, `ready_to_build`, `building`, `preview_ready`, `live`. Set to `waiting_form` automatically when the order is confirmed or the trial is paid for. Also on `board_cards.webtara_status`.
- **Functions (signed-in staff only):**
  - `webtara_handover(p_order)`: Onboarding team, Website team, admin. Queues `outbox` kind `webtara_handover` with `client_id` (order number), `business_name`, `owner_name`, `phone`, `email`, `whatsapp`, `category`, `address`, `location`, `language`, `source`, `package`, `addons`, read from the order and owner details at the time of the press.
  - `webtara_update(p_order, p_status, p_preview, p_panel)`: Website team and admin. Only the arguments given change; links must start with https://.
  - `webtara_start(p_order)`: Onboarding team and admin, only before building starts ("Building has already started" after). Sets `ready_to_build` and queues `outbox` kind `webtara_start` with `client_id`. It never starts a build.
  - Each writes a line to the order history. Every call also needs the caller to see the order (`can_see_order`).
- **Brochure:** `order_files.kind = 'brochure'`; the Website team may upload it (other specialist teams still upload nothing).
- **Not done:** nothing sends the queued `webtara_*` messages yet. WebTara's intake address and the sender are still open.
- The live website link is still the Website team's `site_live` task hand-in; the order screen shows it in the WebTara section.
