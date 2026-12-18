-- Free trial: start, 15 days, early end, paid or not paid, one per phone. Run whole file; everything is rolled back.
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
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000b1', 'prod@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'map@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'admin', null),
  ('00000000-0000-0000-0000-0000000000b1', 'Prod', 'production', null),
  ('00000000-0000-0000-0000-0000000000c1', 'Map', 'deployment', 'mapping');
update settings set trial_production = true;
insert into orders (id, shop, phone, plan_choice, roi) values
  ('66666666-0000-0000-0000-000000000001', 'Trial Shop', '9876502001', 'trial', '{"plan":"startup"}'),
  ('66666666-0000-0000-0000-000000000002', 'Again Shop', '9876502001', 'trial', '{"plan":"basic"}'),
  ('66666666-0000-0000-0000-000000000003', 'Off Shop', '9876502003', 'trial', '{"plan":"basic"}'),
  ('66666666-0000-0000-0000-000000000004', 'Lead Shop', '9876502004', 'trial', '{"plan":"basic"}');

-- the website asks for a trial: details kept, phone reserved, it waits as a lead for the Onboarding team
do $$ declare tok text; begin
  tok := start_basic('66666666-0000-0000-0000-000000000001',
       '{"name":"Ravi","location":"https://maps.app.goo.gl/x","delivery_address":"12 MG Road","pincode":"411001"}', true);
  if char_length(tok) <> 43 then raise exception 'FAIL: trial token'; end if;
  if (select is_trial || ':' || trial_used || ':' || step from orders where id = '66666666-0000-0000-0000-000000000001')
     <> 'false:true:lead' then raise exception 'FAIL: trial waits as lead'; end if;
  perform pg_temp.act('00000000-0000-0000-0000-0000000000b1');
  if confirm_order('66666666-0000-0000-0000-000000000001', 0, '', true) <> 'deployment' then raise exception 'FAIL: onboarding confirms trial'; end if;
  execute 'reset role';
  if (select package || ':' || is_trial || ':' || step from orders where id = '66666666-0000-0000-0000-000000000001')
     <> 'basic:true:deployment' then raise exception 'FAIL: trial start state'; end if;
  -- confirming keeps the website's upload code
  if (select setup_token from orders where id = '66666666-0000-0000-0000-000000000001') <> tok then raise exception 'FAIL: upload code changed'; end if;
end $$;
select pg_temp.raises($q$select start_basic('66666666-0000-0000-0000-000000000002', '{}', true)$q$, 'trial already used');
-- even a racing write cannot give one phone two trials
select pg_temp.raises($q$insert into orders (shop, phone, trial_used) values ('Dup Shop', '9876502001', true)$q$, 'orders_one_trial_per_phone');

-- switch off: no trial from the website, and Production cannot confirm one
update settings set trial_production = false;
select pg_temp.raises($q$select start_basic('66666666-0000-0000-0000-000000000003', '{}', true)$q$, 'trial production is off');
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select pg_temp.raises($q$select confirm_order('66666666-0000-0000-0000-000000000004', 0, '', true)$q$, 'trial production is off');
reset role;
update settings set trial_production = true;

-- Mapping done: On trial for 15 days; the normal advance cannot move it on
update order_setup set data = data || '{"logo":"x"}' where order_id = '66666666-0000-0000-0000-000000000001';
insert into deploy_checks (order_id, key, done)
select '66666666-0000-0000-0000-000000000001', k, true
from unnest(array['store_created','content_added','rewards_set','requirements_applied','qr_tested','qr_sent']) k;
insert into order_files (order_id, kind, path) values ('66666666-0000-0000-0000-000000000001', 'qr', 'x/qr.png');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin
  if advance_order('66666666-0000-0000-0000-000000000001') <> 'trial' then raise exception 'FAIL: to trial'; end if;
  if (select trial_ends_at - trial_started_at from orders where id = '66666666-0000-0000-0000-000000000001') <> interval '15 days' then raise exception 'FAIL: 15 days'; end if;
end $$;
select pg_temp.raises($q$select advance_order('66666666-0000-0000-0000-000000000001')$q$, 'use the trial actions');
reset role;

-- 100 customers: only Deployment ends it early, once
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select pg_temp.raises($q$select end_trial('66666666-0000-0000-0000-000000000001')$q$, 'not your step');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select end_trial('66666666-0000-0000-0000-000000000001');
select pg_temp.raises($q$select end_trial('66666666-0000-0000-0000-000000000001')$q$, 'not on trial');
reset role;
do $$ begin
  if (select step from orders where id = '66666666-0000-0000-0000-000000000001') <> 'trial_ended' then raise exception 'FAIL: ended early'; end if;
end $$;

-- 15 days pass: the job moves it once, with one alert, however often it runs
insert into orders (id, shop, phone, package, is_trial, trial_used, step, trial_ends_at, step_entered_at) values
  ('66666666-0000-0000-0000-000000000005', 'Old Trial', '9876502005', 'basic', true, true, 'trial', now() - interval '1 minute', now() - interval '15 days'),
  ('66666666-0000-0000-0000-000000000006', 'Up Trial', '9876502006', 'basic', true, true, 'trial', now() + interval '3 days', now() - interval '12 days'),
  ('66666666-0000-0000-0000-000000000007', 'Gone Trial', '9876502007', 'basic', true, true, 'trial_ended', now() - interval '3 days', now() - interval '3 days');
insert into deploy_checks (order_id, key, done) values ('66666666-0000-0000-0000-000000000006', 'requirements_applied', true);
select scan_overdue();
select scan_overdue();
do $$ begin
  if (select step from orders where id = '66666666-0000-0000-0000-000000000005') <> 'trial_ended' then raise exception 'FAIL: expiry'; end if;
  if (select count(*) from outbox where order_id = '66666666-0000-0000-0000-000000000005' and kind = 'trial_ended') <> 1 then raise exception 'FAIL: one trial_ended alert'; end if;
  if exists (select 1 from outbox where order_id = '66666666-0000-0000-0000-000000000005' and kind = 'step_changed') then raise exception 'FAIL: owner told about trial end'; end if;
  if (select count(*) from outbox where order_id = '66666666-0000-0000-0000-000000000007' and kind = 'overdue') <> 1 then raise exception 'FAIL: trial_ended overdue'; end if;
  if (select step from orders where id = '66666666-0000-0000-0000-000000000006') <> 'trial' then raise exception 'FAIL: early expiry'; end if;
end $$;

-- Production sees On trial orders, to take payment early
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  if not exists (select 1 from board_cards where id = '66666666-0000-0000-0000-000000000006') then raise exception 'FAIL: production sees on trial'; end if;
end $$;
reset role;

-- paid: Basic gets the stand (print); Startup goes to requirements with requirements reopened for Mapping
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  if record_trial_payment('66666666-0000-0000-0000-000000000001', 'basic', 5000, 'UPI1') <> 'print' then raise exception 'FAIL: basic to print'; end if;
  if record_trial_payment('66666666-0000-0000-0000-000000000006', 'startup', 10000, 'UPI2') <> 'requirements' then raise exception 'FAIL: startup to requirements'; end if;
end $$;
select pg_temp.raises($q$select record_trial_payment('66666666-0000-0000-0000-000000000006', 'startup', 10000, 'UPI2')$q$, 'not a trial');
select pg_temp.raises($q$select record_trial_payment('66666666-0000-0000-0000-000000000007', 'basic', 0, '')$q$, 'amount is required');
reset role;
do $$ begin
  if (select package || ':' || is_trial from orders where id = '66666666-0000-0000-0000-000000000006') <> 'startup:false' then raise exception 'FAIL: converted state'; end if;
  if exists (select 1 from deploy_checks where order_id = '66666666-0000-0000-0000-000000000006' and key = 'requirements_applied') then raise exception 'FAIL: requirements not reopened'; end if;
end $$;

-- not paid: closed; admin can bring it back to Trial ended, but not to print
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select close_trial_unpaid('66666666-0000-0000-0000-000000000007');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.raises($q$select admin_move('66666666-0000-0000-0000-000000000007', 'print', 'x y z')$q$, 'not on this package''s route');
select admin_move('66666666-0000-0000-0000-000000000007', 'trial_ended', 'owner paid later');
reset role;
do $$ begin
  if (select step from orders where id = '66666666-0000-0000-0000-000000000007') <> 'trial_ended' then raise exception 'FAIL: reopen'; end if;
  if exists (select 1 from outbox where order_id = '66666666-0000-0000-0000-000000000007' and kind = 'step_changed' and payload ->> 'to_step' = 'closed') then raise exception 'FAIL: owner told about unpaid close'; end if;
end $$;
-- an admin move back into On trial gets a fresh end date, so the job does not bounce it straight out
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select admin_move('66666666-0000-0000-0000-000000000007', 'trial', 'resume trial');
reset role;
do $$ begin
  if (select trial_ends_at from orders where id = '66666666-0000-0000-0000-000000000007') <= now() then raise exception 'FAIL: admin move end date'; end if;
end $$;

select 'trial tests passed' as result;
rollback;
