-- Owner details and due dates (0020): GST kept apart, working days, late flag. Rolled back.
begin;
set local search_path = aiqr, public, extensions;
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
  ('00000000-0000-0000-0000-00000000a0b1', 'prod20@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000a0c5', 'meta20@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000a0c1', 'map20@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-00000000a0c3', 'wa20@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-00000000a0b1', 'Prod', 'production', null),
  ('00000000-0000-0000-0000-00000000a0c5', 'Meta', 'deployment', 'meta'),
  ('00000000-0000-0000-0000-00000000a0c1', 'Map', 'deployment', 'mapping'),
  ('00000000-0000-0000-0000-00000000a0c3', 'WA', 'deployment', 'whatsapp');
insert into orders (id, shop, phone, package, step, is_trial, roi) values
  ('a0a00000-0000-0000-0000-000000000001', 'Swarna Jewellers', '9876520001', 'startup', 'requirements', false, '{}'),
  ('a0a00000-0000-0000-0000-000000000002', 'Basic Lead', '9876520002', null, 'lead', false, '{}'),
  ('a0a00000-0000-0000-0000-000000000003', 'Startup Lead', '9876520003', null, 'lead', false, '{}');

-- 1. working days, Indian time, Sundays skipped
do $$ begin
  -- Fri 18 Dec 2026, Sat 19, Sun 20, Mon 21
  if add_working_days('2026-12-18 10:00+05:30', 1) <> '2026-12-19 10:00+05:30' then raise exception 'FAIL: fri+1'; end if;
  if add_working_days('2026-12-19 18:00+05:30', 1) <> '2026-12-21 18:00+05:30' then raise exception 'FAIL: sat+1'; end if;
  if add_working_days('2026-12-20 12:00+05:30', 1) <> '2026-12-22 00:00+05:30' then raise exception 'FAIL: sun+1'; end if;
  if add_working_days('2026-12-18 10:00+05:30', 4) <> '2026-12-23 10:00+05:30' then raise exception 'FAIL: fri+4'; end if;
end $$;

-- 2. GST: Onboarding writes, cleaned up; a wrong number refused
select pg_temp.act('00000000-0000-0000-0000-00000000a0b1');
insert into order_private (order_id, gstin, gst_name) values ('a0a00000-0000-0000-0000-000000000001', ' 27abcde1234f1z5 ', 'Swarna Jewellers');
select pg_temp.raises($q$update order_private set gstin = '27ABC' where order_id = 'a0a00000-0000-0000-0000-000000000001'$q$, 'Check the GST number');
insert into order_files (order_id, kind, path) values ('a0a00000-0000-0000-0000-000000000001', 'document', 'a0a00000-0000-0000-0000-000000000001/document-1.pdf');
reset role;
update orders set step = 'deployment' where id = 'a0a00000-0000-0000-0000-000000000001'; -- Onboarding fills it at Requirements; the teams read it at Deployment
do $$ begin
  if (select gstin from order_private where order_id = 'a0a00000-0000-0000-0000-000000000001') <> '27ABCDE1234F1Z5' then raise exception 'FAIL: gstin cleaned'; end if;
end $$;

-- 3. Meta reads it; Mapping and WhatsApp do not, and cannot write it
select pg_temp.act('00000000-0000-0000-0000-00000000a0c5');
do $$ begin
  if (select count(*) from order_private) <> 1 then raise exception 'FAIL: meta reads gst'; end if;
  if not can_see_path('a0a00000-0000-0000-0000-000000000001/document-1.pdf') then raise exception 'FAIL: meta reads document'; end if;
  if (select count(*) from order_files where kind = 'document') <> 1 then raise exception 'FAIL: meta sees document row'; end if;
end $$;
reset role;
select pg_temp.act('00000000-0000-0000-0000-00000000a0c1');
do $$ begin
  if not can_see_order('a0a00000-0000-0000-0000-000000000001') then raise exception 'FAIL: setup, mapping should see the order'; end if;
  if (select count(*) from order_private) <> 0 then raise exception 'FAIL: mapping reads gst'; end if;
  if can_see_path('a0a00000-0000-0000-0000-000000000001/document-1.pdf') then raise exception 'FAIL: mapping reads document'; end if;
  if not can_see_path('a0a00000-0000-0000-0000-000000000001/logo-1.png') then raise exception 'FAIL: mapping reads logo'; end if;
  if (select count(*) from order_files where kind = 'document') <> 0 then raise exception 'FAIL: mapping sees document row'; end if;
end $$;
select pg_temp.raises($q$insert into order_private (order_id, gstin) values ('a0a00000-0000-0000-0000-000000000001', null) on conflict (order_id) do update set gstin = null$q$, 'row-level security');
reset role;
select pg_temp.act('00000000-0000-0000-0000-00000000a0c3');
do $$ begin
  if (select count(*) from order_private) <> 0 then raise exception 'FAIL: whatsapp reads gst'; end if;
end $$;
reset role;

-- 4. due dates set at confirmation
select pg_temp.act('00000000-0000-0000-0000-00000000a0b1');
select confirm_order('a0a00000-0000-0000-0000-000000000002', 5000, 'r1', false, 'basic', null);
select confirm_order('a0a00000-0000-0000-0000-000000000003', 10000, 'r2', false, 'startup', null);
reset role;
do $$ declare b orders; s orders; begin
  select * into b from orders where id = 'a0a00000-0000-0000-0000-000000000002';
  select * into s from orders where id = 'a0a00000-0000-0000-0000-000000000003';
  if b.due_at <> add_working_days(b.confirmed_at, 1) or b.late_at <> b.due_at then raise exception 'FAIL: basic due'; end if;
  if s.due_at <> add_working_days(s.confirmed_at, 3) or s.late_at <> add_working_days(s.confirmed_at, 4) then raise exception 'FAIL: startup due'; end if;
end $$;

-- 5. late only while not ready and not cancelled
update orders set late_at = now() - interval '1 hour', due_at = now() - interval '2 hours' where id = 'a0a00000-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-00000000a0c1');
do $$ begin
  if not (select late from board_cards where id = 'a0a00000-0000-0000-0000-000000000001') then raise exception 'FAIL: late at deployment'; end if;
end $$;
reset role;
update orders set step = 'print' where id = 'a0a00000-0000-0000-0000-000000000001';
do $$ begin
  if exists (select 1 from orders o where o.id = 'a0a00000-0000-0000-0000-000000000001' and o.late_at < now()
             and o.step <> all (array['trial','trial_ended','print','dispatch','live','closed','cancelled'])) then raise exception 'FAIL: print not late'; end if;
end $$;
select pg_temp.act('00000000-0000-0000-0000-00000000a0b1');
do $$ begin
  if coalesce((select late from board_cards where id = 'a0a00000-0000-0000-0000-000000000001'), false) then raise exception 'FAIL: late after print'; end if;
end $$;
reset role;

do $$ begin raise exception 'OWNER DETAILS PASSED (rolled back)'; end $$;
