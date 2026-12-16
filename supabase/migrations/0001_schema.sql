-- AIQR Operations: tables, seed rows. Rules live in 0002, security in 0003.
create schema if not exists aiqr;
-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;

create table staff (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  role text not null check (role in ('production','deployment','dispatch','admin','onboarding')),
  active boolean not null default true
);

create table partners (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('partner','printshop','sales')),
  code text not null unique,
  name text not null default '',
  commission_pct numeric(5,2) not null default 0,
  active boolean not null default true
);

create sequence order_no_seq start 1;

create table orders (
  id uuid primary key default gen_random_uuid(),
  order_no text not null unique default ('AQ-' || lpad(nextval('aiqr.order_no_seq')::text, 6, '0')),
  shop text not null check (char_length(shop) between 2 and 32),
  owner_name text not null default '',
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  city text not null default '',
  lang text not null default 'en' check (lang in ('en','hi')),
  plan_choice text not null default 'trial' check (plan_choice in ('trial','basic','startup','enterprise')),
  package text check (package in ('basic','startup','enterprise')),
  is_trial boolean not null default false,
  step text not null default 'lead' check (step in ('lead','requirements','deployment','print','dispatch','live','closed','cancelled')),
  source text not null default 'amuwa',
  claimed_by uuid references staff(user_id) on delete set null,
  step_entered_at timestamptz not null default now(),
  payment_status text not null default 'none' check (payment_status in ('none','paid')),
  payment_amount int,
  payment_ref text,
  confirmed_at timestamptz,
  setup_token text unique,
  live_at timestamptz,
  closed_at timestamptz,
  cancel_reason text,
  roi jsonb not null default '{}',
  courier text,
  tracking_no text,
  store_link text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_step_idx on orders (step, step_entered_at);
create index orders_phone_idx on orders (phone, created_at desc);

create table order_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders on delete cascade,
  from_step text,
  to_step text,
  actor uuid,
  note text not null default '',
  at timestamptz not null default now()
);
create index order_history_order_idx on order_history (order_id, at);

create table order_setup (
  order_id uuid primary key references orders on delete cascade,
  data jsonb not null default '{}'
);

create table requirement_defs (
  package text not null check (package in ('startup','enterprise')),
  key text not null,
  label text not null,
  required boolean not null,
  sort int not null,
  primary key (package, key)
);

create table requirement_items (
  order_id uuid not null references orders on delete cascade,
  key text not null,
  value text not null default '',
  status text not null default 'pending' check (status in ('pending','done','skipped')),
  note text not null default '',
  primary key (order_id, key)
);

create table deploy_checks (
  order_id uuid not null references orders on delete cascade,
  key text not null check (key in ('store_created','content_added','rewards_set','requirements_applied','qr_tested')),
  done boolean not null default false,
  primary key (order_id, key)
);

create table order_files (
  id bigint generated always as identity primary key,
  order_id uuid not null references orders on delete cascade,
  kind text not null check (kind in ('logo','banner','catalogue','menu','qr','stand_photo','invoice','proof','other')),
  path text not null,
  uploaded_by text not null default '',
  at timestamptz not null default now()
);
create index order_files_order_idx on order_files (order_id, kind);

create table commissions (
  id bigint generated always as identity primary key,
  order_id uuid not null unique references orders on delete cascade,
  source text not null,
  amount int not null default 0,
  status text not null default 'pending' check (status in ('pending','approved','paid')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create table outbox (
  id bigint generated always as identity primary key,
  kind text not null,
  order_id uuid references orders on delete cascade,
  payload jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  attempts int not null default 0,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_pending_idx on outbox (status, created_at);

create table page_events (
  id bigint generated always as identity primary key,
  screen int not null check (screen between 1 and 11),
  source text not null default 'amuwa',
  at timestamptz not null default now()
);

create table intake_log (
  phone text not null,
  at timestamptz not null default now()
);
create index intake_log_idx on intake_log (phone, at);

create table settings (
  id int primary key default 1 check (id = 1),
  trial_production boolean not null default false,
  payment_mode text not null default 'manual' check (payment_mode in ('manual','gateway')),
  company jsonb not null default '{}',
  limits_hours jsonb not null default '{"requirements":48,"deployment":24,"print":24,"dispatch":72,"live":168}',
  switches jsonb not null default '{"ai_call":false,"whatsapp":false,"meta_pixel":false,"red_flags":true,"commission":true}',
  commission_pct jsonb not null default '{"partner":0,"printshop":0,"sales":0}'
);
insert into settings (id) values (1);

-- Production checklist, spec section 8.1. Enterprise repeats the Startup items.
with startup(key, label, required, sort) as (values
  ('wa_display_name', 'WhatsApp business display name', true, 1),
  ('wa_number', 'WhatsApp number to use', true, 2),
  ('wa_proof', 'WhatsApp business proof (GST or registration)', true, 3),
  ('wa_fb_access', 'Facebook Business Manager access given', true, 4),
  ('dash_email', 'Owner login email for the dashboard', true, 5),
  ('dash_staff', 'Staff login emails', false, 6),
  ('links', 'Links for the QR page (up to 15, with labels)', true, 7),
  ('reward_type', 'Reward type (spin, scratch or none)', true, 8),
  ('reward_slabs', 'Discount slabs and coupon terms', false, 9),
  ('training_at', 'Training call date and time', true, 10)
), extra(key, label, required, sort) as (values
  ('domain', 'Domain names (2-3 choices) or existing domain access', true, 11),
  ('site_about', 'About the business', true, 12),
  ('site_services', 'Products or services with prices', true, 13),
  ('site_photos', 'Photos for the website', false, 14),
  ('site_theme', 'Preferred industry theme', false, 15),
  ('agent_faq', 'Common customer questions with answers', true, 16),
  ('agent_prices', 'Price list for the AI agent', false, 17),
  ('agent_timings', 'Shop timings', true, 18),
  ('booking_services', 'Bookable services with duration', true, 19),
  ('booking_hours', 'Working hours for booking', true, 20),
  ('booking_staff', 'Staff names for booking', false, 21),
  ('seo_areas', 'Areas served', true, 22),
  ('seo_keywords', 'Main keywords', false, 23),
  ('seo_competitors', 'Competitors to beat', false, 24)
)
insert into requirement_defs (package, key, label, required, sort)
select 'startup', key, label, required, sort from startup
union all select 'enterprise', key, label, required, sort from startup
union all select 'enterprise', key, label, required, sort from extra;
