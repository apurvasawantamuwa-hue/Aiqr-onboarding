# AIQR Onboarding: handover

Last updated 19 Dec 2026. Read this first in a new chat or when someone else picks up the work. It covers the whole project: what it is, where everything lives, what is done, what is waiting, and the rules.

## 1. What this project is

AIQR is an AI QR counter standee for shops, sold by Amuwa. This repo holds two things:

1. **The owner onboarding page** (`index.html`, `app.js`, `logic.js`, `styles.css`): a mobile story page that explains AIQR to a shop owner and takes the signup.
2. **The staff dashboards and back end** (`ops/` and `supabase/`): every signup becomes an order that moves through teams until the stand is live at the shop.

Another developer owns the frontend (`app.js`, `ops/*`). Back-end changes and small, clearly flagged edits to `ops/` were made from here; tell that developer about every `ops/` edit.

## 2. Where everything lives

| What | Where |
|---|---|
| GitHub repo | `apurvasawantamuwa-hue/Aiqr-onboarding`, branch `main` |
| Live dashboards | https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/ops/ (served from the `gh-pages` branch) |
| Database | Supabase project `ygbtqguullzkilwrnyod`, schema `aiqr` (another app uses `public` in the same project: never touch it) |
| Migrations | `supabase/migrations/0001` to `0019` (all applied) |
| Database tests | `supabase/tests/*.test.sql` (run on the live database inside a transaction that is always rolled back) |
| Edge functions | `supabase/functions/aiqr-intake` (signups, deployed with verify_jwt off), `aiqr-admin-users`, `aiqr-setup-upload` |
| Page tests | `ops/lib.test.mjs` (`node --test` in `ops/`), `logic.test.js`, `supabase/functions/aiqr-intake/validate.test.mjs` |
| Notes for the website developer | `docs/ops-backend-trial-and-teams.md`, `docs/ops-backend-partners.md` |
| Designs and build plans | `docs/superpowers/specs/` and `docs/superpowers/plans/`: **local only, git-ignored on purpose** (they hold internal and legal details). Copy them by hand if you move machines. |
| Older top-level designs | `AIQR-operations-backend-design.md`, `AIQR-operations-backend-plan.md`, `AIQR-jewellery-onboarding-*.md`, `PRODUCT.md` |
| n8n | `n8n/` folder |

**How a change goes live**
- Database: apply the migration file in Supabase (only after the owner says yes), then run its test.
- Pages: `git push origin main main:gh-pages`. GitHub Pages caches for about 10 minutes; check the live file with curl until it shows the change.
- Signup function: deploy `aiqr-intake` with verify_jwt off.

## 3. How the system works (short)

- **Packages:** Basic ₹5,000, Startup ₹10,000, Enterprise ₹25,000 (prices in `ops/lib.js` `PRICE`).
- **Add-ons**, any package, renewed yearly: WebTara ₹10,000 (part of Enterprise already), Appointo ₹10,000, CrocoDial ₹3,000 setup. Partners sell packages only.
- **Free trial** on every package: 15 days, always runs as Basic AIQR. The chosen package and add-ons start after payment. Optional ₹199 trial stand (stand plus AIQR print; the stand is only a holder, the print is a separate item).
- **Steps:** lead, requirements, deployment, trial, trial_ended, print, dispatch, live, closed, cancelled.
  - Trial: deployment, trial, trial_ended.
  - Basic with no add-ons: deployment, print, dispatch, live.
  - Everything else: requirements, deployment, print, dispatch, live.
- **Roles:** production (shown as "Onboarding team"), deployment (teams: mapping, meta, whatsapp, website, support), dispatch, onboarding (insights), admin, partner.
- **Partners:** white-label links; the customer pays Amuwa; the partner's share is credited to their balance.
- **Security:** row-level security everywhere; staff writes go through security-definer functions.

## 4. Done

Everything up to commit `79c12ff` is applied, deployed and live:
- Orders, steps, boards, order screen, admin (Today, Orders, Settings, Users, Partners), insights.
- Trial and deployment teams, Onboarding-first flow, Meta and Customer support teams.
- ₹199 trial stand and its conversion.
- Partner records, partner logins and the partner page (phase 1); partner orders shown to the Onboarding team with price checks.
- Add-ons (WebTara, Appointo, CrocoDial) and the free trial on every package (migration 0017, aiqr-intake v6).

**This session (19 Dec 2026):**
- Wrote and got approval for the **team deliverables design** (each team hands in its work, not just a tick) and the phase 1 build plan.
- **Built phase 1, task deliverables** (applied and live on 19 Dec 2026):
  - `supabase/migrations/0018_task_deliverables.sql`: each task has a type (link, number, text, date, approved/rejected, plain "Mark done"); a signed-in hand-in that is empty or wrong is refused with a plain sentence; who handed in what and when is kept, with a line in the order history; Meta gets two tasks ("Sent to Meta" date and "Verified" approved/rejected); rejected with a reason keeps the order at Deployment; the store page link task saves the store link; ticks already on live orders stay done.
  - `supabase/tests/deliverables.test.sql` (new) and `teams.test.sql` (updated): both **passed** on the live database, rolled back.
  - `ops/detail.js`: each task is a small form with "Hand in" / "Mark done", done tasks show what was handed in with "Take back"; the separate store link box is gone. `ops/lib.js` gains `deliveredText`. Page tests 11/11 pass.
  - `docs/ops-backend-trial-and-teams.md`: new "Task deliverables" section.
- **Live check on a demo order (signed in as admin):** wrong number, empty date and empty Meta reason were refused with their sentences; a good number, take-back and Meta rejected worked. Two bugs found and fixed: task rows were squeezed by the old checkbox style (now their own `.task` style in `ops/ops.css`), and a hand-in on an existing task wrote its history line twice (migration `0019_deliverable_history_once.sql`). The demo order Patil Opticals was put back; its test history lines remain.

- **Built phase 2, owner details and due dates** (applied and live on 19 Dec 2026):
  - `supabase/migrations/0020_owner_details_and_due_dates.sql`: GST number, name on GST and a document file kept in `order_private`, readable only by the Onboarding team, Meta and admin (document files hidden the same way); `due_at` and `late_at` on every order (Basic and trials 1 working day; Startup and Enterprise due after 3, late after 4; Monday to Saturday, Indian time); `board_cards.due_at` and `late`.
  - `supabase/tests/owner_details.test.sql`: passed on the live database, rolled back.
  - `ops/detail.js`: new owner fields (email, WhatsApp, Instagram, Facebook, other links) and a "GST and documents" section. `ops/board.js` and `ops/lib.js`: "Due 22 Dec" and a red "Late" tag on cards; the Overdue filter also shows late orders. Page tests 13/13.

- **Built phase 3, WebTara on the order** (applied and live on 19 Dec 2026):
  - `supabase/migrations/0021_webtara_on_the_order.sql`: WebTara status (Waiting for form to Live), preview and owner panel links, brochure PDF, "Send to WebTara" and "Start building", both queued in `outbox` for WebTara (nothing is sent yet).
  - `supabase/tests/webtara.test.sql`: passed on the live database, rolled back. It found and fixed one bug: staff with no team slipped past the Website-only check.
  - `ops/detail.js`: "WebTara website" section; `ops/board.js`: "WebTara: Building" tag; `ops/lib.js`: status labels. Page tests 14/14.

## 5. Decisions the owner made (do not ask again)

- No company CRM. Amuwa makes its own invoices and sends them on WhatsApp.
- Invoices: GST-inclusive prices (₹5,000 = ₹4,237.29 + ₹762.71 GST); CGST 9% + SGST 9% inside Maharashtra, IGST 18% outside, from the owner's address; partner orders show the partner's name. Seller details are in the git-ignored design doc. The template and the number series will be sent later.
- The WebTara form is pre-filled from the AIQR order. The system sends WhatsApp messages. Owner panels stay separate.
- GST and documents are visible to the Onboarding team, Meta and admin only.
- Meta rejected: the order waits at Deployment while Meta resubmits.
- Time limits: Basic ready in 1 working day (AIQR live and QR sent on WhatsApp; delivery not counted). Startup and Enterprise 3 to 4 working days. Working days are Monday to Saturday.
- Refunds only when the problem is on Amuwa's side; the partner's share is then taken back (rare).
- Partners decide whether they offer a free trial. Amuwa's fixed partner price is decided later.

## 6. Open items and blockers (updated 19 Dec 2026, end of day)

Phases 1, 2 and 3 of the team deliverables design are built, applied (migrations `0018` to `0021`) and live. Still open:

**Waiting on someone else**
- **WebTara hand-over:** WebTara's intake address, and who sends the queued `webtara_handover` / `webtara_start` messages in `aiqr.outbox`. Until then nothing reaches WebTara.
- **Phase 4, invoices:** waiting on the invoice template, the number series, and the accountant's answer on partner names and "Amuwa Infotech" vs "Amuwa Corporation". Decided already: GST-inclusive, partner name shown, we send it ourselves on WhatsApp.
- **Task time limits** per step: sir to confirm once operations are known.
- **Branding** of the dashboards: sir.
- **Razorpay keys** and **partner payout** rules: sir or the owner (keys go into Supabase secrets, typed by the owner).

**Not built yet**
- WhatsApp sender: messages only queue in `outbox` for now (a WhatsApp webhook is expected).
- Razorpay online payments and partner payouts.
- Version strings on the `ops/` scripts, so staff stop getting old pages for up to 10 minutes after each push.

**Checks not done**
- Signed-in checks with Meta, Website, Mapping and WhatsApp team logins (only admin was checked).
- On a test order: a real GST number, a document upload, a brochure upload, and the "Send to WebTara" / "Start building" buttons (covered by database tests only).
- Older suites not re-run on the latest version: the Rs 199 stand suite and the workflow suite. Final whole-change review of phases 1 to 3.
- The order panel is a little wider than a narrow window (a sideways scrollbar showed); not checked whether that is new.

**UI polish (planned with the owner on 19 Dec, not built)**

The owner wants a very easy, attractive UI; small details matter. Build all of these in one go, check on the live site at laptop and phone width, and push only on the owner's yes. Show a mock-up of the new sign-in page first so the owner picks the look. These touch the other developer's files (`ops/ops.css`, `ops/detail.js`, sign-in page): tell them.

Order screen:
1. File pickers (Logo, Catalogue, Menu card, Banner, GST document, Brochure): replace the grey "Choose file / No file chosen" with one styled "Upload file" button; show the file name and an "Uploaded" tick after, and "Open current" when a file exists.
2. Stop repeating "(optional)" on every label; mark only required fields with a small "Required" tag.
3. Slimmer, tighter boxes; short fields (Pincode, WhatsApp, Email) side by side on a laptop.
4. Split the long owner details list into headed groups: Contact, Online links, Files, Delivery.
5. Dropdowns get a down arrow and the same size as text boxes.
6. Buttons show "Saving…" and are disabled while saving (no double clicks); even spacing for button rows.
7. A small "Saved" tick beside a box when it saves on leaving it, not only the toast.
8. Remove the sideways scrollbar on the order panel; long links wrap or shorten.

Sign-in page:
9. Split screen: brand panel left, sign-in box right, both visible without scrolling on a laptop; on a phone a slim brand strip with the form right under it.
10. Smaller, cleaner logo; no big white tile on the purple.
11. The step pills (Requirements to Live) look clickable but do nothing: show them as a quiet flow line.
12. Softer brand panel: lighter background with one accent colour, smaller heading, one short line.
13. Sign-in box: clear Email and Password boxes, show/hide password, one full-width "Sign in" button with "Signing in…", errors shown under the form.

More screenshots from the owner (board, admin, partner page) may be added to this list.

**Rollout and staying on time (design approved 19 Dec, not built)**

Design: `docs/superpowers/specs/2026-12-19-rollout-and-on-time-design.md` (local only). Owner's decisions: Onboarding team goes first; other teams check their boards once or twice a day; warnings on each person's board plus a daily at-risk list for the owner (WhatsApp reminders later); people claim orders themselves and the owner gets a load view; training is a 15-minute call per team plus a help panel in the system; built in two packs.
- Pack A (before Onboarding starts): the 13 UI fixes above, "Due today" and "Late" clocks with due-first sorting and counts, a "Recently handed on" list for Onboarding, a help panel per team, day-one checks (logins tried, demo orders removed on the owner's yes, script version strings).
- Pack B (first week or two): at-risk list on the admin Today screen, load view with moving an order to another person, step time limits once sir confirms them.
- Next: write the Pack A build plan, then build, check and push on the owner's yes.

**Housekeeping**
- Tell the frontend developer about the edits to `ops/detail.js`, `ops/board.js`, `ops/lib.js` and `ops/ops.css` (phases 1 to 3).
- 13 "(Demo)" orders with phones 9000000000 to 9000000012, plus test history lines on Patil Opticals, are still in the live database. Remove when the owner says: `delete from aiqr.orders where phone like '90000000%';`
- Rule: when pages need a new database change, apply the migration first, then push to `gh-pages`.

## 7. Next steps, in order

1. Ask WebTara for its intake address; then build the small sender that delivers the queued WebTara messages.
2. When the invoice template, number series and accountant's answers arrive: write the phase 4 plan from `docs/superpowers/specs/2026-12-19-team-deliverables-design.md` (section 7A), build, test, apply and push.
3. Write the Pack A build plan (rollout design), then build it; it includes the UI polish list above (mock-up of the sign-in page first), team-login checks, re-run the older suites, add version strings to the `ops/` scripts, and tell the frontend developer.

## 8. Rules and warnings

- Commit, push, apply a migration or deploy a function only on the owner's explicit yes, each time.
- Never put the Supabase service role key, passwords, tokens or Razorpay keys in the repo or in chat. Only the URL and the anon key go in `ops/config.js`. Secrets go into Supabase secrets, entered by the owner.
- Never enter or show passwords; signing in is for the owner or sir.
- Do not touch the `public` schema or other Supabase projects. Do not flip `settings.trial_production` or the WhatsApp switch without a yes.
- Ask before creating sample data in Supabase, and delete it afterwards.
- Keep `docs/superpowers/`, `.claude/` and `.superpowers/` git-ignored. The GST certificate details stay out of the repo.
- Keep email addresses private. Do not write to the Daily Reports sheet unless asked.

## 9. Tips

- Start a new chat per task and paste or point to this file.
- Send several changes in one message.
- Database tests: paste the migration and a test file into one transaction that ends with `raise exception '... PASSED (rolled back)'`; that error means success and nothing is saved.
