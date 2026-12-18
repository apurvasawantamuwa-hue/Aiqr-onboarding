-- Run whole file in one transaction; everything is rolled back.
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
  ('00000000-0000-0000-0000-0000000000c1', 'dep@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d1', 'disp@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-0000000000b1', 'Prod', 'production'),
  ('00000000-0000-0000-0000-0000000000c1', 'Dep', 'deployment'),
  ('00000000-0000-0000-0000-0000000000d1', 'Disp', 'dispatch');
insert into orders (id, shop, phone, plan_choice, roi) values
  ('11111111-0000-0000-0000-000000000001', 'Swarna Jewellers', '9876543210', 'startup', '{"plan":"startup"}'),
  ('11111111-0000-0000-0000-000000000002', 'Trial Shop', '9876543211', 'trial', '{"plan":"basic"}');

do $$ begin
  if route_for('basic') <> array['deployment','print','dispatch','live'] then raise exception 'FAIL: basic route'; end if;
  if route_for('startup') <> array['requirements','deployment','print','dispatch','live'] then raise exception 'FAIL: startup route'; end if;
end $$;

-- deployment cannot confirm; production confirms Startup and Enterprise
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.raises($q$select confirm_order('11111111-0000-0000-0000-000000000001', 10000, 'UPI123', false)$q$, 'not your step');
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  if confirm_order('11111111-0000-0000-0000-000000000001', 10000, 'UPI123', false) <> 'requirements' then raise exception 'FAIL: confirm step'; end if;
end $$;
select pg_temp.raises($q$select confirm_order('11111111-0000-0000-0000-000000000002', 0, '', true)$q$, 'trial production is off');
reset role;
do $$ begin
  if (select char_length(setup_token) from orders where id = '11111111-0000-0000-0000-000000000001') <> 43 then raise exception 'FAIL: token length'; end if;
end $$;

-- dispatch cannot move it; production is told what is missing
select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select pg_temp.raises($q$select advance_order('11111111-0000-0000-0000-000000000001')$q$, 'not your step');
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select pg_temp.raises($q$select advance_order('11111111-0000-0000-0000-000000000001')$q$, 'wa_proof');
reset role;
insert into requirement_items (order_id, key, status)
select '11111111-0000-0000-0000-000000000001', key, 'done' from requirement_defs where package = 'startup' and required;
update order_setup set data = data || '{"location":"x","logo":"x","delivery_address":"x","pincode":"400001","name":"Ravi"}'
where order_id = '11111111-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  if advance_order('11111111-0000-0000-0000-000000000001') <> 'deployment' then raise exception 'FAIL: to deployment'; end if;
end $$;

-- deployment needs the QR file
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.raises($q$select advance_order('11111111-0000-0000-0000-000000000001')$q$, 'qr');
reset role;
insert into deploy_checks (order_id, key, done)
select '11111111-0000-0000-0000-000000000001', k, true from unnest(array['store_created','content_added','rewards_set','requirements_applied','qr_tested',
  'wa_meta_verified','wa_number_live','wa_pack_active','wa_templates']) k;
insert into order_files (order_id, kind, path) values ('11111111-0000-0000-0000-000000000001', 'qr', 'x/qr.png'),
  ('11111111-0000-0000-0000-000000000001', 'stand_photo', 'x/stand.jpg');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin
  if advance_order('11111111-0000-0000-0000-000000000001') <> 'print' then raise exception 'FAIL: to print'; end if;
end $$;

-- dispatch owns print now; production no longer can move it
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select pg_temp.raises($q$select advance_order('11111111-0000-0000-0000-000000000001')$q$, 'not your step');
select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
do $$ begin
  if advance_order('11111111-0000-0000-0000-000000000001') <> 'dispatch' then raise exception 'FAIL: to dispatch'; end if;
end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
select pg_temp.raises($q$select advance_order('11111111-0000-0000-0000-000000000001')$q$, 'not your step');
reset role;

do $$ begin
  if (select count(*) from order_history where order_id = '11111111-0000-0000-0000-000000000001') <> 4 then
    raise exception 'FAIL: history rows %', (select count(*) from order_history where order_id = '11111111-0000-0000-0000-000000000001'); end if;
end $$;

-- admin move needs a note
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.raises($q$select admin_move('11111111-0000-0000-0000-000000000001', 'print', '')$q$, 'a note is required');
reset role;

-- Basic from the website: start_basic (service role only) keeps its details; the Onboarding team confirms it into Deployment
insert into orders (id, shop, phone, plan_choice, roi) values ('11111111-0000-0000-0000-000000000003', 'Basic Shop', '9876543212', 'basic', '{"plan":"basic"}');
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
select pg_temp.raises($q$select start_basic('11111111-0000-0000-0000-000000000003', '{}')$q$, 'permission denied');
reset role;
do $$ begin
  if char_length(start_basic('11111111-0000-0000-0000-000000000003', '{"name":"Ramesh","location":"https://maps.app.goo.gl/x","delivery_address":"12 MG Road","pincode":"411001"}')) <> 43 then raise exception 'FAIL: basic token'; end if;
  if (select step from orders where id = '11111111-0000-0000-0000-000000000003') <> 'lead' then raise exception 'FAIL: basic waits for onboarding'; end if;
  perform pg_temp.act('00000000-0000-0000-0000-0000000000b1');
  if confirm_order('11111111-0000-0000-0000-000000000003', 5000, 'UPI1', false) <> 'deployment' then raise exception 'FAIL: basic step'; end if;
  execute 'reset role';
  if (select package from orders where id = '11111111-0000-0000-0000-000000000003') <> 'basic' then raise exception 'FAIL: basic package'; end if;
  if (select data ->> 'business_name' from order_setup where order_id = '11111111-0000-0000-0000-000000000003') <> 'Basic Shop' then raise exception 'FAIL: basic setup'; end if;
  if (select missing_items('11111111-0000-0000-0000-000000000003')) @> array['location'] then raise exception 'FAIL: location still missing'; end if;
  if not (select missing_items('11111111-0000-0000-0000-000000000003')) @> array['logo'] then raise exception 'FAIL: logo should be missing'; end if;
  if not exists (select 1 from outbox where order_id = '11111111-0000-0000-0000-000000000003' and kind = 'welcome') then raise exception 'FAIL: basic welcome'; end if;
end $$;
select pg_temp.raises($q$select start_basic('11111111-0000-0000-0000-000000000003', '{}')$q$, 'not a lead');

select 'workflow tests passed' as result;
rollback;
