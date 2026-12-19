-- Run on the live database after migration 0021 (or pasted after it): rolls everything back.
begin;
set search_path = aiqr, public, extensions;
create function pg_temp.act(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.raises(sql text, expect text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then
    if position(expect in sqlerrm) = 0 then raise exception 'FAIL: % raised "%" not "%"', sql, sqlerrm, expect; end if;
    return;
  end;
  raise exception 'FAIL: % did not raise "%"', sql, expect;
end $$;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-00000000a1b1', 'prod21@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000a1c4', 'web21@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000a1c1', 'wa21@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000a1a0', 'adm21@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-00000000a1b1', 'Prod', 'production', null),
  ('00000000-0000-0000-0000-00000000a1c4', 'Web', 'deployment', 'website'),
  ('00000000-0000-0000-0000-00000000a1c1', 'WA', 'deployment', 'whatsapp'),
  ('00000000-0000-0000-0000-00000000a1a0', 'Adm', 'admin', null);
insert into orders (id, shop, phone, package, step, is_trial, roi, addons) values
  ('a1a00000-0000-0000-0000-000000000001', 'Ent Lead', '9876521001', null, 'lead', false, '{}', '{}'),
  ('a1a00000-0000-0000-0000-000000000002', 'Basic Web Lead', '9876521002', null, 'lead', false, '{}', '{}'),
  ('a1a00000-0000-0000-0000-000000000003', 'Basic Lead', '9876521003', null, 'lead', false, '{}', '{}'),
  ('a1a00000-0000-0000-0000-000000000004', 'Trial Shop', '9876521004', 'basic', 'trial', true, '{}', '{webtara}'); -- trials are off live, so it starts as a running trial
select pg_temp.act('00000000-0000-0000-0000-00000000a1b1');
select confirm_order('a1a00000-0000-0000-0000-000000000001', 25000, 'r1', false, 'enterprise', null);
select confirm_order('a1a00000-0000-0000-0000-000000000002', 15000, 'r2', false, 'basic', '{webtara}');
select confirm_order('a1a00000-0000-0000-0000-000000000003', 5000, 'r3', false, 'basic', null);
reset role;
do $$ begin
  if (select webtara_status from orders where id = 'a1a00000-0000-0000-0000-000000000001') is distinct from 'waiting_form' then raise exception 'FAIL: enterprise status'; end if;
  if (select webtara_status from orders where id = 'a1a00000-0000-0000-0000-000000000002') is distinct from 'waiting_form' then raise exception 'FAIL: add-on status'; end if;
  if (select webtara_status from orders where id = 'a1a00000-0000-0000-0000-000000000003') is not null then raise exception 'FAIL: basic has no WebTara'; end if;
  if (select webtara_status from orders where id = 'a1a00000-0000-0000-0000-000000000004') is not null then raise exception 'FAIL: trial has no WebTara'; end if;
end $$;
select pg_temp.act('00000000-0000-0000-0000-00000000a1b1');
select record_trial_payment('a1a00000-0000-0000-0000-000000000004', 'startup', 10000, 'r4', '{webtara}');
reset role;
do $$ begin
  if (select webtara_status from orders where id = 'a1a00000-0000-0000-0000-000000000004') is distinct from 'waiting_form' then raise exception 'FAIL: paid trial status'; end if;
end $$;
-- Onboarding at Requirements: hand over, start building once
select pg_temp.act('00000000-0000-0000-0000-00000000a1b1');
select webtara_handover('a1a00000-0000-0000-0000-000000000001');
select pg_temp.raises($q$select webtara_update('a1a00000-0000-0000-0000-000000000001', 'building')$q$, 'not your step');
select webtara_start('a1a00000-0000-0000-0000-000000000001');
select pg_temp.raises($q$select webtara_start('a1a00000-0000-0000-0000-000000000001')$q$, 'Building has already started');
reset role;
select pg_temp.act('00000000-0000-0000-0000-00000000a1a0'); -- a plain Basic order skips Requirements, so only admin sees it now
select pg_temp.raises($q$select webtara_handover('a1a00000-0000-0000-0000-000000000003')$q$, 'This order has no WebTara');
reset role;
do $$ declare p jsonb; begin
  select payload into p from outbox where order_id = 'a1a00000-0000-0000-0000-000000000001' and kind = 'webtara_handover';
  if p ->> 'client_id' <> (select order_no from orders where id = 'a1a00000-0000-0000-0000-000000000001') or p ->> 'business_name' <> 'Ent Lead' then raise exception 'FAIL: handover payload %', p; end if;
  if (select count(*) from outbox where order_id = 'a1a00000-0000-0000-0000-000000000001' and kind = 'webtara_start') <> 1 then raise exception 'FAIL: start queued once'; end if;
  if (select webtara_status from orders where id = 'a1a00000-0000-0000-0000-000000000001') <> 'ready_to_build' then raise exception 'FAIL: ready to build'; end if;
end $$;
-- Website team at Deployment
update orders set step = 'deployment' where id = 'a1a00000-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-00000000a1c4');
do $$ begin
  if not can_see_order('a1a00000-0000-0000-0000-000000000001') then raise exception 'FAIL: setup, website should see the order'; end if;
end $$;
select webtara_update('a1a00000-0000-0000-0000-000000000001', 'building');
select pg_temp.raises($q$select webtara_update('a1a00000-0000-0000-0000-000000000001', null, 'shop.in')$q$, 'Add the full link');
select webtara_update('a1a00000-0000-0000-0000-000000000001', null, 'https://preview.webtara.in/x');
select pg_temp.raises($q$select webtara_update('a1a00000-0000-0000-0000-000000000001', 'with_crm')$q$, 'Unknown WebTara status');
select pg_temp.raises($q$select webtara_start('a1a00000-0000-0000-0000-000000000001')$q$, 'not your step');
insert into order_files (order_id, kind, path) values ('a1a00000-0000-0000-0000-000000000001', 'brochure', 'a1a00000-0000-0000-0000-000000000001/brochure-1.pdf');
select pg_temp.raises($q$insert into order_files (order_id, kind, path) values ('a1a00000-0000-0000-0000-000000000001', 'qr', 'a1a00000-0000-0000-0000-000000000001/qr-1.png')$q$, 'row-level security');
do $$ begin
  if (select webtara_status from board_cards where id = 'a1a00000-0000-0000-0000-000000000001') <> 'building' then raise exception 'FAIL: board status'; end if;
end $$;
reset role;
do $$ begin
  if (select webtara_preview from orders where id = 'a1a00000-0000-0000-0000-000000000001') <> 'https://preview.webtara.in/x' then raise exception 'FAIL: preview saved'; end if;
  if not exists (select 1 from order_history where order_id = 'a1a00000-0000-0000-0000-000000000001' and note = 'WebTara: Building') then raise exception 'FAIL: history line'; end if;
end $$;
-- Another specialist team (WhatsApp) cannot touch WebTara or upload a brochure
select pg_temp.act('00000000-0000-0000-0000-00000000a1c1');
select pg_temp.raises($q$select webtara_update('a1a00000-0000-0000-0000-000000000001', 'live')$q$, 'not your step');
select pg_temp.raises($q$insert into order_files (order_id, kind, path) values ('a1a00000-0000-0000-0000-000000000001', 'brochure', 'a1a00000-0000-0000-0000-000000000001/brochure-2.pdf')$q$, 'row-level security');
reset role;
do $$ begin raise exception 'WEBTARA PASSED (rolled back)'; end $$;
