# Backend changes for the free trial and Deployment teams (for the frontend developer)

Migration: `supabase/migrations/0011_trial_and_teams.sql` (schema `aiqr`). Design: `docs/superpowers/specs/2026-12-17-trial-and-deployment-teams-design.md`.

## Staff teams

- `staff.team`: `'mapping'`, `'whatsapp'`, `'website'` or null. Only meaningful for role `deployment`. Admin sets it by updating the `staff` row (same as role and active today).
- A Deployment member with no team behaves as Mapping.
- `staff_team()` returns the signed-in member's team.

## Steps and boards

- New steps: `trial` (On trial) and `trial_ended` (Trial ended).
- Production board: `lead` (New lead), `trial_ended` (Trial ended), `requirements`.
- Deployment board, Mapping or no team: `deployment`, `trial` (On trial).
- WhatsApp and Website members: every order with an open task for their team, at any step (it can already be in Print or Dispatch).
- Dispatch: `print`, `dispatch`. Admin: everything.
- `board_cards` new columns (last): `open_teams text[]` (teams with open tasks, for example `{whatsapp}`) and `trial_ends_at` (show "9 days left" on On trial cards).

## Deployment checklist (order drawer)

- `rpc('order_tasks', { p_order })` returns `{ team, key, label, done }` rows in display order. Group them by team.
- Tick a task: upsert `deploy_checks { order_id, key, done }`. The database allows each member only their own team's tasks (admin all); Mapping tasks only while the order is in Deployment.
- Task lists come from the `deploy_defs` table: Basic = Mapping; Startup = Mapping + WhatsApp; Enterprise = Mapping + WhatsApp + Website. Trials also get Mapping's `qr_sent` ("QR sent to owner on WhatsApp").
- `advance_order` from Deployment needs only Mapping tasks; Dispatch to Live also needs every WhatsApp and Website task. The error text lists missing keys, for example `missing: wa_pack_active`.

## Trial actions (all `rpc`, each returns an error message as text when refused)

| Function | Who | What | Errors |
|---|---|---|---|
| `end_trial(p_order)` | Deployment, admin | "100 customers reached": On trial to Trial ended | `not your step`, `not on trial` |
| `record_trial_payment(p_order, p_package, p_amount, p_ref)` | Production, admin | From On trial or Trial ended. `basic` goes to Print; `startup`/`enterprise` go to Requirements. Returns the new step. | `not your step`, `not a trial`, `unknown package`, `amount is required` |
| `close_trial_unpaid(p_order)` | Production, admin | Closes with the note "Trial ended, not paid" | `not your step`, `not a trial` |
| `confirm_order(p_order, p_amount, p_ref, p_trial)` | Production, admin | Unchanged arguments. `p_trial = true` starts a Basic-features trial in Deployment. | adds `trial production is off`, `trial already used` |
| `admin_move(p_order, p_to, p_note)` | admin | Accepts `trial` and `trial_ended`; use `trial_ended` to bring back a closed unpaid trial | unchanged |

- `advance_order` refuses trial steps with `use the trial actions`.
- Trials move to Trial ended by themselves 15 days after Mapping finishes (the 15-minute job).

## Onboarding website (signup function `aiqr-intake`)

- A trial signup may send the same `setup` object as Basic (name, location, address, pincode, optional instagram, website, whatsapp). Send it: with trials switched on, the order then goes straight to Deployment.
- Replies for `choice: 'trial'`:
  - `200 { ok: true, uploadToken }`: trial started; upload logo and banner with the token exactly as for Basic.
  - `200 { ok: true }`: trials are switched off, or no setup was sent; it waits for Production.
  - `409 { ok: false, error: 'trial_used' }`: this phone number already had a free trial. Offer the packages instead.
  - `400` with the same setup errors as Basic when a sent setup is invalid.
- The trial screens should say the trial is the AIQR with Basic features, and that the stand and package extras come after payment. The wording is for the owner to approve.
- The free-trial switch is `settings.trial_production`, off today. Sir turns it on from Settings.
