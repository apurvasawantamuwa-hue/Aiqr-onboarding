-- Add-ons (WebTara, Appointo, CrocoDial) and a free trial on every package (a trial runs as Basic). Rolled back.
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

update settings set trial_production = true, partner_fixed_price = '{"basic":4000,"startup":8000}';
insert into partners (id, kind, code, name, account_status, prices, trial_enabled) overriding system value values
  (9201, 'partner', 'addp', 'Add Partner', 'active', '{"basic":7000}', true);
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000006c1', 'o6@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000006d1', 'w6@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-0000000006c1', 'Onb', 'production', null),
  ('00000000-0000-0000-0000-0000000006d1', 'Web', 'deployment', 'website');
insert into orders (id, shop, phone, plan_choice, source, addons, roi) values
  ('66660000-0000-0000-0000-000000000001', 'Basic Plus', '9876506001', 'basic', 'amuwa', '{webtara,crocodial}', '{}'),
  ('66660000-0000-0000-0000-000000000002', 'Ent Shop', '9876506002', 'enterprise', 'amuwa', '{webtara}', '{}'),
  ('66660000-0000-0000-0000-000000000003', 'Startup Trial', '9876506003', 'trial', 'amuwa', '{appointo}', '{"plan":"startup"}'),
  ('66660000-0000-0000-0000-000000000004', 'Picked', '9876506004', 'basic', 'amuwa', '{}', '{}'),
  ('66660000-0000-0000-0000-000000000005', 'Partner Add', '9876506005', 'basic', 'partner:addp', '{appointo}', '{}'),
  ('66660000-0000-0000-0000-000000000006', 'Partner Trial', '9876506006', 'trial', 'partner:addp', '{}', '{"plan":"startup"}');

-- 1. Routes: add-ons need the requirements step; every trial runs as Basic
do $$ begin
  if route_for('basic', false, '{webtara}') <> array['requirements','deployment','print','dispatch','live'] then raise exception 'FAIL: basic + add-on route'; end if;
  if route_for('basic', false) <> array['deployment','print','dispatch','live'] then raise exception 'FAIL: basic route'; end if;
  if route_for('basic', true) <> array['deployment','trial','trial_ended'] then raise exception 'FAIL: basic trial route'; end if;
  if route_for('startup', true, '{webtara}') <> array['deployment','trial','trial_ended'] then raise exception 'FAIL: any trial is Basic'; end if;
end $$;
select pg_temp.raises($q$update orders set addons = '{gold}' where id = '66660000-0000-0000-0000-000000000004'$q$, 'orders_addons_check');

-- 2. Basic + WebTara + CrocoDial: requirements, website tasks, dialer tasks
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
do $$ begin
  if confirm_order('66660000-0000-0000-0000-000000000001', 18000, 'UPI', false) <> 'requirements' then raise exception 'FAIL: add-ons start at requirements'; end if;
  if not ('site_about' = any(missing_items('66660000-0000-0000-0000-000000000001'))) or not ('dialer_number' = any(missing_items('66660000-0000-0000-0000-000000000001')))
    then raise exception 'FAIL: add-on requirements %', missing_items('66660000-0000-0000-0000-000000000001'); end if;
  if not exists (select 1 from order_tasks('66660000-0000-0000-0000-000000000001') where team = 'website' and key = 'site_live')
    or not exists (select 1 from order_tasks('66660000-0000-0000-0000-000000000001') where team = 'mapping' and key = 'crocodial_setup')
    then raise exception 'FAIL: add-on tasks'; end if;
end $$;
select pg_temp.raises($q$select confirm_order('66660000-0000-0000-0000-000000000002', 35000, 'x', false)$q$, 'webtara is included in enterprise');

-- 3. A Startup trial with Appointo runs as Basic with no add-on tasks; the team can pick the package when confirming
do $$ begin
  if confirm_order('66660000-0000-0000-0000-000000000003', 0, '', true) <> 'deployment' then raise exception 'FAIL: trial starts at deployment'; end if;
  if (select package from orders where id = '66660000-0000-0000-0000-000000000003') <> 'basic' then raise exception 'FAIL: trial runs as basic'; end if;
  if exists (select 1 from order_tasks('66660000-0000-0000-0000-000000000003') where key like 'appointo%') then raise exception 'FAIL: no add-on tasks during trial'; end if;
  perform confirm_order('66660000-0000-0000-0000-000000000004', 10000, 'x', false, 'startup');
  if (select package from orders where id = '66660000-0000-0000-0000-000000000004') <> 'startup' then raise exception 'FAIL: picked package'; end if;
end $$;
reset role;
update orders set step = 'trial' where id = '66660000-0000-0000-0000-000000000003';
select pg_temp.act('00000000-0000-0000-0000-0000000006c1');
do $$ begin
  if record_trial_payment('66660000-0000-0000-0000-000000000003', 'basic', 15000, 'UPI') <> 'requirements' then raise exception 'FAIL: paid add-on collects details first'; end if;
  if not exists (select 1 from order_tasks('66660000-0000-0000-0000-000000000003') where key = 'appointo_setup') then raise exception 'FAIL: add-on tasks after payment'; end if;
end $$;

-- 4. Partner links sell packages only, and only packages the partner sells
select pg_temp.raises($q$select confirm_order('66660000-0000-0000-0000-000000000005', 7000, 'x', false)$q$, 'partner links sell packages only');
select pg_temp.raises($q$select confirm_order('66660000-0000-0000-0000-000000000006', 0, '', true)$q$, 'partner does not sell this package');
reset role;

-- 5. The website team sees the Basic order because of WebTara
select pg_temp.act('00000000-0000-0000-0000-0000000006d1');
do $$ begin
  if not exists (select 1 from board_cards where id = '66660000-0000-0000-0000-000000000001') then raise exception 'FAIL: website team sees WebTara order'; end if;
  if (select addons from board_cards where id = '66660000-0000-0000-0000-000000000001') <> '{crocodial,webtara}' then raise exception 'FAIL: board shows add-ons'; end if;
end $$;
reset role;

do $$ begin raise exception 'ALL PASSED (rolled back)'; end $$;
