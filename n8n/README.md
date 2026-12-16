# AIQR outbox sender (n8n)

Workflow "AIQR outbox sender" (id QXCvXO63NrjkkHPm) on the Amuwa n8n cloud. Not published.

Every minute it reads up to 20 `pending` rows from `aiqr.outbox`, routes them by kind
(owner WhatsApp for welcome / step_changed / shipped, AI call for new_lead, admin alert for overdue),
then marks each row `sent`, or counts a failed attempt and marks it `failed` after 5.

Before publishing:
1. Connect a Supabase credential with the Customer-Qualification project's service key to the four Supabase HTTP nodes.
2. Replace the REPLACE-WITH-... addresses and the admin number with the providers sir confirms.
3. Turn the matching switches on in Admin → Settings (WhatsApp, AI call).
