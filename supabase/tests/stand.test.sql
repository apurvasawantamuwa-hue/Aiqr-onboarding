-- Rs 199 trial stand: Onboarding records it, Dispatch prints and ships it during the trial. Run whole file; everything is rolled back.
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
  ('00000000-0000-0000-0000-0000000007b1', 'prod7@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007c1', 'map7@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007d1', 'disp7@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-0000000007b1', 'Prod', 'production', null),
  ('00000000-0000-0000-0000-0000000007c1', 'Map', 'deployment', 'mapping'),
  ('00000000-0000-0000-0000-0000000007d1', 'Disp', 'dispatch', null);
update settings set trial_production = true;
insert into orders (id, shop, phone, plan_choice) values
  ('77777777-0000-0000-0000-000000000001', 'Stand Shop', '9876503001', 'trial'),
  ('77777777-0000-0000-0000-000000000002', 'No Stand Shop', '9876503002', 'trial'),
  ('77777777-0000-0000-0000-000000000003', 'Close Shop', '9876503003', 'trial'),
  ('77777777-0000-0000-0000-000000000004', 'Paid Shop', '9876503004', 'basic');

-- Onboarding records the stand on the lead (before confirming); once only, with a reference
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
select pg_temp.raises($q$select record_trial_stand('77777777-0000-0000-0000-000000000001', 'UPI199')$q$, 'not your step');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000007b1');
select pg_temp.raises($q$select record_trial_stand('77777777-0000-0000-0000-000000000001', ' ')$q$, 'payment reference');
select pg_temp.raises($q$select record_trial_stand('77777777-0000-0000-0000-000000000004', 'UPI199')$q$, 'not a trial');
select record_trial_stand('77777777-0000-0000-0000-000000000001', 'UPI199');
select record_trial_stand('77777777-0000-0000-0000-000000000003', 'UPI198');
select pg_temp.raises($q$select record_trial_stand('77777777-0000-0000-0000-000000000001', 'UPI199')$q$, 'stand already bought');
select confirm_order('77777777-0000-0000-0000-000000000001', 0, '', true);
select confirm_order('77777777-0000-0000-0000-000000000002', 0, '', true);
select confirm_order('77777777-0000-0000-0000-000000000003', 0, '', true);
reset role;
do $$ begin
  if (select stand_ref from orders where id = '77777777-0000-0000-0000-000000000001') <> 'UPI199' then raise exception 'FAIL: stand ref kept'; end if;
end $$;

-- Dispatch does not see it while Mapping is still setting up the AIQR
select pg_temp.act('00000000-0000-0000-0000-0000000007d1');
do $$ begin
  if exists (select 1 from board_cards where id = '77777777-0000-0000-0000-000000000001') then raise exception 'FAIL: dispatch sees stand during deployment'; end if;
end $$;
reset role;

-- On trial: Dispatch sees the stand order (marked stand_due), not the trial without a stand
update orders set step = 'trial', trial_started_at = now(), trial_ends_at = now() + interval '15 days'
where id in ('77777777-0000-0000-0000-000000000001', '77777777-0000-0000-0000-000000000002', '77777777-0000-0000-0000-000000000003');
insert into order_files (order_id, kind, path) values ('77777777-0000-0000-0000-000000000001', 'qr', 'x/qr.png');
select pg_temp.act('00000000-0000-0000-0000-0000000007d1');
do $$ begin
  if not coalesce((select stand_due from board_cards where id = '77777777-0000-0000-0000-000000000001'), false) then raise exception 'FAIL: dispatch sees stand order'; end if;
  if exists (select 1 from board_cards where id = '77777777-0000-0000-0000-000000000002') then raise exception 'FAIL: dispatch sees trial without stand'; end if;
end $$;
-- shipping needs the stand photo, then courier and tracking
-- teams read whether the stand is bought; the Rs 199 reference stays admin-only
select stand_paid_at from orders where id = '77777777-0000-0000-0000-000000000001';
select pg_temp.raises($q$select stand_ref from orders$q$, 'permission denied');
select pg_temp.raises($q$select set_dispatch('77777777-0000-0000-0000-000000000001', 'DTDC', 'D123')$q$, 'stand_photo');
insert into order_files (order_id, kind, path) values ('77777777-0000-0000-0000-000000000001', 'stand_photo', '77777777-0000-0000-0000-000000000001/stand.jpg');
select pg_temp.raises($q$select set_dispatch('77777777-0000-0000-0000-000000000001', 'DTDC', '')$q$, 'tracking_no');
select pg_temp.raises($q$select set_dispatch('77777777-0000-0000-0000-000000000002', 'DTDC', 'D124')$q$, 'not your step');
select set_dispatch('77777777-0000-0000-0000-000000000001', 'DTDC', 'D123');
-- shipped: off the Dispatch board, still On trial, owner gets the tracking number
do $$ begin
  if exists (select 1 from board_cards where id = '77777777-0000-0000-0000-000000000001') then raise exception 'FAIL: shipped stand still on dispatch board'; end if;
end $$;
reset role;
do $$ begin
  if (select step || ':' || (stand_shipped_at is not null) from orders where id = '77777777-0000-0000-0000-000000000001') <> 'trial:true' then raise exception 'FAIL: shipped state'; end if;
  if not exists (select 1 from outbox where order_id = '77777777-0000-0000-0000-000000000001' and kind = 'shipped' and payload ->> 'tracking_no' = 'D123') then raise exception 'FAIL: shipped message'; end if;
end $$;

-- a paid stand that has not shipped cannot be closed away unpaid
select pg_temp.act('00000000-0000-0000-0000-0000000007b1');
select pg_temp.raises($q$select close_trial_unpaid('77777777-0000-0000-0000-000000000003')$q$, 'ship the stand first');
select close_trial_unpaid('77777777-0000-0000-0000-000000000002');
reset role;

-- the owner pays for Basic: the stand already went with the AIQR print, so Print is skipped (Dispatch still waits for Customer support);
-- a stand that was bought but not shipped yet goes through Print as usual
select pg_temp.act('00000000-0000-0000-0000-0000000007b1');
do $$ begin
  if record_trial_payment('77777777-0000-0000-0000-000000000001', 'basic', 5000, 'UPI5') <> 'dispatch' then raise exception 'FAIL: shipped stand skips print'; end if;
  if record_trial_payment('77777777-0000-0000-0000-000000000003', 'basic', 5000, 'UPI6') <> 'print' then raise exception 'FAIL: unshipped stand goes to print'; end if;
end $$;
reset role;
do $$ begin
  if (select tracking_no from orders where id = '77777777-0000-0000-0000-000000000001') <> 'D123' then raise exception 'FAIL: tracking kept'; end if;
  if not ('cs_tutorial_sent' = any (missing_items('77777777-0000-0000-0000-000000000001'))) then raise exception 'FAIL: dispatch waits for support'; end if;
end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000007d1');
select pg_temp.raises($q$select advance_order('77777777-0000-0000-0000-000000000001')$q$, 'cs_tutorial_sent');
reset role;
insert into deploy_checks (order_id, key, done) select '77777777-0000-0000-0000-000000000001', k, true from unnest(array['cs_tutorial_sent','cs_owner_ready']) k;
select pg_temp.act('00000000-0000-0000-0000-0000000007d1');
do $$ begin
  if advance_order('77777777-0000-0000-0000-000000000001') <> 'live' then raise exception 'FAIL: converted stand order goes live'; end if;
end $$;
reset role;

-- the normal Dispatch step still saves courier and tracking as before
update orders set package = 'basic', step = 'dispatch' where id = '77777777-0000-0000-0000-000000000004';
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
select pg_temp.raises($q$select set_dispatch('77777777-0000-0000-0000-000000000004', 'DTDC', 'T9')$q$, 'not your step');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000007d1');
select set_dispatch('77777777-0000-0000-0000-000000000004', 'DTDC', 'T9');
reset role;
do $$ begin
  if (select tracking_no from orders where id = '77777777-0000-0000-0000-000000000004') <> 'T9' then raise exception 'FAIL: normal dispatch tracking'; end if;
end $$;

select 'stand tests passed' as result;
rollback;
