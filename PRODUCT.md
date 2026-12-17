# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Production team** (laptop at a desk): confirm Startup (₹10,000) and Enterprise (₹25,000) leads once payment or the trial is agreed, take their requirements, then send them to Deployment. Basic (₹5,000) skips Production: the website collects its details and it goes straight to Deployment.
- **Deployment team** (laptop): "map" each AIQR: create the store page, add logo/links/catalogue, set rewards, make and test the QR.
- **Dispatch team** (laptop): print the QR and make the stand, ship it, save courier and tracking, mark delivered.
- **Admin (the founder, "sir")**: sees everything, can step in on any order (move or cancel), but no longer confirms leads. First thing each morning: the pipeline and what is stuck (overdue steps, who holds them, new leads to confirm).
- **Onboarding team**: read-only insights (signups, trial requests, where visitors drop off on the onboarding page). They do not call or close.
- **Shop owner**: gives only basic details on the onboarding page. Production collects the rest (location, logo, address, pincode, links) on a call and enters it in the order drawer.

Staff mostly work on laptops/desktops; phones must still work.

## Product Purpose

Run every AIQR order from paid lead to live stand without spreadsheets or WhatsApp chasing. Each team sees only its own queue, knows what to do next, and cannot move an order until its step is truly done. Success: no order sits unnoticed; sir can see the whole pipeline at a glance.

## Operating Context

Routes: Basic = Deployment → Print → Dispatch → Live. Startup/Enterprise = Requirements → Deployment → Print → Dispatch → Live. Orders are claimed, worked in a side drawer, and advanced; the server blocks a move and lists what is missing. Overdue limits per step are set by admin. WhatsApp/AI-call automation runs from an outbox when switched on.

## Capabilities and Constraints

- Static HTML/CSS/vanilla JS ES modules in `ops/`, served by GitHub Pages; Supabase (schema `aiqr`) for auth, data, storage, realtime. No build step, no framework.
- Phone, setup token and payment are private to dispatch/admin (phone) and admin (all).
- Indian context: ₹, Indian number format, dd/mm dates, Hinglish-speaking owners (owner setup page in English).
- Undecided: payment method, GST, AI-call and WhatsApp providers, commission %.

## Brand Commitments

Amuwa Corporation; product name AIQR. The public onboarding page uses a dark warm-brown and gold look; staff tools need not copy it.

## Evidence on Hand

No real orders yet (test data deleted). Never fabricate customers, revenue or counts in the UI.

## Product Principles

1. The next action is always obvious: what is waiting, for whom, and what blocks it.
2. Stuck work is loud; everything else is calm.
3. Each team sees only its own work; admin sees all.
4. The server is the truth: the UI explains blocks, it never fakes progress.

## Accessibility & Inclusion

WCAG AA contrast, full keyboard use for boards, rows and drawers, visible focus.
