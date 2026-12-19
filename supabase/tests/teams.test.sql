-- Deployment teams: task lists per package, who sees and ticks what. Run whole file; everything is rolled back.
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
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'admin');
insert into orders (id, shop, phone, package, step, is_trial) values
  ('55555555-0000-0000-0000-000000000001', 'Startup Shop', '9876501001', 'startup', 'deployment', false),
  ('55555555-0000-0000-0000-000000000002', 'Basic Shop', '9876501002', 'basic', 'deployment', false),
  ('55555555-0000-0000-0000-000000000003', 'Ent Shop', '9876501003', 'enterprise', 'deployment', false),
  ('55555555-0000-0000-0000-000000000004', 'Trial Shop', '9876501004', 'basic', 'deployment', true);

-- routes and step owners
do $$ begin
  if route_for('basic', true) <> array['deployment','trial','trial_ended'] then raise exception 'FAIL: trial route'; end if;
  if route_for('startup') <> array['requirements','deployment','print','dispatch','live'] then raise exception 'FAIL: startup route'; end if;
  if route_for('basic') <> array['deployment','print','dispatch','live'] then raise exception 'FAIL: basic route'; end if;
  if not role_owns('production','trial_ended') or not role_owns('deployment','trial') then raise exception 'FAIL: trial owners'; end if;
  if role_owns('production','print') then raise exception 'FAIL: production owns print'; end if;
end $$;

-- task lists per package
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  if (select count(*) from order_tasks('55555555-0000-0000-0000-000000000001') where team = 'mapping') <> 5
    or (select count(*) from order_tasks('55555555-0000-0000-0000-000000000001') where team = 'whatsapp') <> 3
    or (select count(*) from order_tasks('55555555-0000-0000-0000-000000000001') where team = 'meta') <> 2
    or (select count(*) from order_tasks('55555555-0000-0000-0000-000000000001') where team = 'support') <> 2
    or (select count(*) from order_tasks('55555555-0000-0000-0000-000000000001') where team = 'website') <> 0 then raise exception 'FAIL: startup tasks'; end if;
  if (select count(*) from order_tasks('55555555-0000-0000-0000-000000000003')) <> 17
    or (select count(*) from order_tasks('55555555-0000-0000-0000-000000000003') where team = 'website') <> 5 then raise exception 'FAIL: enterprise tasks'; end if;
  if (select count(*) from order_tasks('55555555-0000-0000-0000-000000000004')) <> 8
    or not exists (select 1 from order_tasks('55555555-0000-0000-0000-000000000004') where key = 'qr_sent') then raise exception 'FAIL: trial tasks'; end if;
  if (select count(*) from order_tasks('55555555-0000-0000-0000-000000000002')) <> 7 then raise exception 'FAIL: basic tasks'; end if;
end $$;
reset role;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000c1', 'map@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c2', 'dep@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c3', 'wa@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c4', 'web@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c5', 'meta@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c6', 'cs@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d1', 'disp@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-0000000000c1', 'Map', 'deployment', 'mapping'),
  ('00000000-0000-0000-0000-0000000000c2', 'Dep', 'deployment', null),
  ('00000000-0000-0000-0000-0000000000c3', 'WA', 'deployment', 'whatsapp'),
  ('00000000-0000-0000-0000-0000000000c4', 'Web', 'deployment', 'website'),
  ('00000000-0000-0000-0000-0000000000c5', 'Meta', 'deployment', 'meta'),
  ('00000000-0000-0000-0000-0000000000c6', 'CS', 'deployment', 'support'),
  ('00000000-0000-0000-0000-0000000000d1', 'Disp', 'dispatch', null);

-- WhatsApp sees the Startup order (open WhatsApp work), not the Basic one; ticks only WhatsApp tasks
select pg_temp.act('00000000-0000-0000-0000-0000000000c3');
do $$ begin
  if not exists (select 1 from board_cards where id = '55555555-0000-0000-0000-000000000001') then raise exception 'FAIL: whatsapp sees startup'; end if;
  if exists (select 1 from board_cards where id = '55555555-0000-0000-0000-000000000002') then raise exception 'FAIL: whatsapp sees basic'; end if;
end $$;
insert into deploy_checks (order_id, key, done, value) values ('55555555-0000-0000-0000-000000000001', 'wa_number_live', true, '9876501001');
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done) values ('55555555-0000-0000-0000-000000000001', 'store_created', true)$q$, 'row-level security');
-- Meta verification is its own team now
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done) values ('55555555-0000-0000-0000-000000000001', 'wa_meta_verified', true)$q$, 'row-level security');
-- a specialist only ticks: no step moves, no files
select pg_temp.raises($q$select advance_order('55555555-0000-0000-0000-000000000001')$q$, 'not your step');
select pg_temp.raises($q$insert into order_files (order_id, kind, path) values ('55555555-0000-0000-0000-000000000001', 'stand_photo', 'x/s.jpg')$q$, 'row-level security');
reset role;

-- Website sees only Enterprise work
select pg_temp.act('00000000-0000-0000-0000-0000000000c4');
do $$ begin
  if exists (select 1 from board_cards where id in ('55555555-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000002')) then raise exception 'FAIL: website sees startup or basic'; end if;
  if not exists (select 1 from board_cards where id = '55555555-0000-0000-0000-000000000003') then raise exception 'FAIL: website sees enterprise'; end if;
end $$;
reset role;

-- a Deployment member with no team keeps today's view and can tick Mapping tasks
select pg_temp.act('00000000-0000-0000-0000-0000000000c2');
do $$ begin
  if (select count(*) from board_cards where id in ('55555555-0000-0000-0000-000000000001', '55555555-0000-0000-0000-000000000002')) <> 2 then raise exception 'FAIL: untagged view'; end if;
end $$;
insert into deploy_checks (order_id, key, done, value) values ('55555555-0000-0000-0000-000000000001', 'store_created', true, 'https://store.amuwa.in/startup');
reset role;

-- printing waits for Mapping, Meta and WhatsApp
insert into deploy_checks (order_id, key, done)
select '55555555-0000-0000-0000-000000000001', k, true from unnest(array['content_added','rewards_set','requirements_applied','qr_tested']) k; -- owner insert: not checked
insert into order_setup (order_id, data) values ('55555555-0000-0000-0000-000000000001',
  '{"name":"Ravi","business_name":"Startup Shop","location":"x","logo":"x","delivery_address":"x","pincode":"400001"}')
  on conflict (order_id) do update set data = excluded.data;
insert into order_files (order_id, kind, path) values ('55555555-0000-0000-0000-000000000001', 'qr', 'x/qr.png');
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.raises($q$select advance_order('55555555-0000-0000-0000-000000000001')$q$, 'wa_meta_verified');
reset role;
-- Meta sees the order, ticks only its own task
select pg_temp.act('00000000-0000-0000-0000-0000000000c5');
do $$ begin
  if not exists (select 1 from board_cards where id = '55555555-0000-0000-0000-000000000001') then raise exception 'FAIL: meta sees startup'; end if;
  if exists (select 1 from board_cards where id = '55555555-0000-0000-0000-000000000002') then raise exception 'FAIL: meta sees basic'; end if;
end $$;
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done) values ('55555555-0000-0000-0000-000000000001', 'wa_templates', true)$q$, 'row-level security');
insert into deploy_checks (order_id, key, done, value) values ('55555555-0000-0000-0000-000000000001', 'wa_meta_submitted', true, '2026-12-20');
insert into deploy_checks (order_id, key, done, value, note) values ('55555555-0000-0000-0000-000000000001', 'wa_meta_verified', true, 'approved', 'Startup Shop');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
select pg_temp.raises($q$select advance_order('55555555-0000-0000-0000-000000000001')$q$, 'wa_pack_active');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000c3');
insert into deploy_checks (order_id, key, done, value) values ('55555555-0000-0000-0000-000000000001', 'wa_pack_active', true, '2027-12-20'), ('55555555-0000-0000-0000-000000000001', 'wa_templates', true, null);
reset role;
-- Customer support does not see it while it is still in Deployment
select pg_temp.act('00000000-0000-0000-0000-0000000000c6');
do $$ begin
  if exists (select 1 from board_cards where id = '55555555-0000-0000-0000-000000000001') then raise exception 'FAIL: support sees deployment'; end if;
end $$;
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done) values ('55555555-0000-0000-0000-000000000001', 'cs_tutorial_sent', true)$q$, 'row-level security');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin
  if advance_order('55555555-0000-0000-0000-000000000001') <> 'print' then raise exception 'FAIL: all deployment teams done should print'; end if;
end $$;
reset role;

-- Live waits for Customer support, who see the order once it is out of Deployment
update orders set step = 'dispatch', courier = 'DTDC', tracking_no = 'T1' where id = '55555555-0000-0000-0000-000000000001';
select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
select pg_temp.raises($q$select advance_order('55555555-0000-0000-0000-000000000001')$q$, 'cs_tutorial_sent');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000c6');
do $$ begin
  if (select open_teams from board_cards where id = '55555555-0000-0000-0000-000000000001') is distinct from array['support'] then raise exception 'FAIL: support open work'; end if;
end $$;
insert into deploy_checks (order_id, key, done, value) values ('55555555-0000-0000-0000-000000000001', 'cs_tutorial_sent', true, '2026-12-21'), ('55555555-0000-0000-0000-000000000001', 'cs_owner_ready', true, 'Owner trained on a call');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
do $$ begin
  if advance_order('55555555-0000-0000-0000-000000000001') <> 'live' then raise exception 'FAIL: live after all tasks done'; end if;
end $$;
reset role;

-- once WhatsApp work is done and the order is live, the WhatsApp member cannot untick it
select pg_temp.act('00000000-0000-0000-0000-0000000000c3');
delete from deploy_checks where order_id = '55555555-0000-0000-0000-000000000001';
reset role;
do $$ begin
  if (select count(*) from deploy_checks where order_id = '55555555-0000-0000-0000-000000000001' and key like 'wa_%') <> 5 then raise exception 'FAIL: whatsapp unticked after done'; end if;
end $$;

select 'teams tests passed' as result;
rollback;
