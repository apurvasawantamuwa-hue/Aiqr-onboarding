-- Partner phase 1: records, fixed prices, partner login, public info, signup check. Run whole file; everything is rolled back.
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

insert into partners (id, kind, code, name) overriding system value values
  (9001, 'partner', 'sanjana', 'Sanjana'), (9002, 'partner', 'other', 'Other');
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000008a1', 'admin8@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008b1', 'partnera@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c1', 'prod8@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, partner_id) values
  ('00000000-0000-0000-0000-0000000008a1', 'Admin', 'admin', null),
  ('00000000-0000-0000-0000-0000000008b1', 'Partner A', 'partner', 9001),
  ('00000000-0000-0000-0000-0000000008c1', 'Prod', 'production', null);
update settings set partner_fixed_price = '{"basic":3000,"startup":6000}';

-- 1. A partner saves its own settings; a price equal to the fixed price is allowed
select pg_temp.act('00000000-0000-0000-0000-0000000008b1');
select save_partner_settings(9001, 'Sanjana QR', '{"basic":3000,"startup":9000}', true, '9001/logo-1.png');
select save_partner_settings(9001, 'Sanjana QR', '{"basic":3000,"startup":9000}', true); -- no logo keeps the saved one
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{"basic":2999}', true)$q$, 'price below fixed price: basic');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{"enterprise":30000}', true)$q$, 'no fixed price yet: enterprise');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{"gold":1}', true)$q$, 'unknown package: gold');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{"basic":"lots"}', true)$q$, 'price must be a whole number: basic');
select pg_temp.raises($q$select save_partner_settings(9002, 'x', '{}', true)$q$, 'not your partner');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{"basic":99999999999}', true)$q$, 'price too high: basic');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{}', true, '9002/logo.png')$q$, 'bad logo path');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{}', true, '9001/../x.png')$q$, 'bad logo path');
do $$ begin
  if (select count(*) from partners) <> 1 or (select id from partners) <> 9001 then raise exception 'FAIL: partner sees only its own row'; end if;
  if (select count(*) from settings) <> 0 then raise exception 'FAIL: partner must not read settings'; end if;
  if partner_fixed_prices() <> '{"basic":3000,"startup":6000}'::jsonb then raise exception 'FAIL: partner_fixed_prices'; end if;
  if my_partner_id() <> 9001 then raise exception 'FAIL: my_partner_id'; end if;
end $$;
reset role;
do $$ begin
  if (select brand_name from partners where id = 9001) <> 'Sanjana QR' or not (select trial_enabled from partners where id = 9001)
     or (select prices from partners where id = 9001) <> '{"basic":3000,"startup":9000}'::jsonb then raise exception 'FAIL: settings saved'; end if;
  if (select logo_path from partners where id = 9001) <> '9001/logo-1.png' then raise exception 'FAIL: logo kept'; end if;
end $$;

-- 2. Other staff cannot save partner settings; admin can save any partner
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select pg_temp.raises($q$select save_partner_settings(9001, 'x', '{}', true)$q$, 'not your partner');
do $$ begin
  if my_partner_id() is not null then raise exception 'FAIL: production has no partner'; end if;
  if (select count(*) from settings) <> 1 then raise exception 'FAIL: other staff still read settings'; end if;
end $$;
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000008a1');
select save_partner_settings(9002, 'Other Brand', '{"startup":6000}', false);
reset role;

-- 3. Role and partner link stay consistent
select pg_temp.raises($q$update staff set partner_id = null where user_id = '00000000-0000-0000-0000-0000000008b1'$q$, 'staff_partner_link');
select pg_temp.raises($q$update staff set role = 'production' where user_id = '00000000-0000-0000-0000-0000000008b1'$q$, 'staff_partner_link');
select pg_temp.raises($q$update staff set partner_id = 9001 where user_id = '00000000-0000-0000-0000-0000000008c1'$q$, 'staff_partner_link');

-- 4. A paid partner order adds no % commission row (the split replaces it)
insert into orders (id, shop, phone, plan_choice, source) values
  ('88888888-0000-0000-0000-000000000001', 'Partner Shop', '9876508001', 'basic', 'partner:sanjana');
update orders set payment_status = 'paid', payment_amount = 3000 where id = '88888888-0000-0000-0000-000000000001';
do $$ begin
  if exists (select 1 from commissions where order_id = '88888888-0000-0000-0000-000000000001') then raise exception 'FAIL: partner order got a commission'; end if;
end $$;

-- 5. Public partner info: not live until the bank account is active; only sellable packages are listed
insert into orders (id, shop, phone, plan_choice, source) values
  ('88888888-0000-0000-0000-000000000002', 'Other Shop', '9876508002', 'startup', 'partner:other'),
  ('88888888-0000-0000-0000-000000000003', 'Own Shop', '9876508003', 'startup', 'amuwa'),
  ('88888888-0000-0000-0000-000000000004', 'Startup Shop', '9876508004', 'startup', 'partner:sanjana');
set local role anon;
do $$ begin
  if public_partner('sanjana') <> '{"live": false}'::jsonb then raise exception 'FAIL: pending partner is not live'; end if;
end $$;
reset role;
update partners set account_status = 'active' where id = 9001;
set local role anon;
do $$ declare j jsonb := public_partner('sanjana'); begin
  if j ->> 'brand_name' <> 'Sanjana QR' or j -> 'prices' <> '{"basic":3000,"startup":9000}'::jsonb or not (j ->> 'trial')::boolean
     or not (j ->> 'live')::boolean then raise exception 'FAIL: live partner info %', j; end if;
  if (public_partner('Sanjana') ->> 'live')::boolean is not true then raise exception 'FAIL: code is case-insensitive'; end if;
  if public_partner('../x') <> '{"live": false}'::jsonb or public_partner('') <> '{"live": false}'::jsonb
     or public_partner(null) <> '{"live": false}'::jsonb or public_partner('nobody') <> '{"live": false}'::jsonb then raise exception 'FAIL: junk codes'; end if;
end $$;
select pg_temp.raises($q$select count(*) from partners$q$, 'permission denied');
select pg_temp.raises($q$select partner_live(9001)$q$, 'permission denied');
reset role;

-- 6. Sir removes a fixed price: that package drops off; none left means not live
update settings set partner_fixed_price = '{"basic":3000}';
do $$ begin if public_partner('sanjana') -> 'prices' <> '{"basic":3000}'::jsonb then raise exception 'FAIL: startup dropped'; end if; end $$;
update settings set partner_fixed_price = '{"basic":"abc","startup":6000}';
do $$ begin if public_partner('sanjana') -> 'prices' <> '{"startup":9000}'::jsonb then raise exception 'FAIL: non-numeric fixed price is ignored'; end if; end $$;
update settings set partner_fixed_price = '{}';
do $$ begin if public_partner('sanjana') <> '{"live": false}'::jsonb then raise exception 'FAIL: nothing sellable is not live'; end if; end $$;
update settings set partner_fixed_price = '{"basic":3000,"startup":6000}';

-- 7. Partner sales: own orders only, no phones; still visible after admin switches the partner off
update partners set active = false where id = 9001;
do $$ begin if public_partner('sanjana') <> '{"live": false}'::jsonb then raise exception 'FAIL: inactive partner is not live'; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000008b1');
do $$ begin
  if (select count(*) from partner_sales()) <> 2 then raise exception 'FAIL: partner sees its 2 orders, got %', (select count(*) from partner_sales()); end if;
  if (select expected_cut from partner_sales() where shop = 'Startup Shop') <> 3000 then raise exception 'FAIL: expected cut'; end if;
  if not (select paid from partner_sales() where shop = 'Partner Shop') then raise exception 'FAIL: paid flag'; end if;
  if (select count(*) from orders) + (select count(*) from board_cards) + (select count(*) from signups_view) + (select count(*) from admin_orders) <> 0
    then raise exception 'FAIL: partner must not see order tables'; end if;
  if order_phone('88888888-0000-0000-0000-000000000001') is not null then raise exception 'FAIL: partner sees a phone'; end if;
end $$;
-- 8. Logo upload only under its own folder
insert into storage.objects (bucket_id, name) values ('aiqr-partner-logos', '9001/logo.png');
select pg_temp.raises($q$insert into storage.objects (bucket_id, name) values ('aiqr-partner-logos', '9002/logo.png')$q$, 'row-level security');
select pg_temp.raises($q$insert into storage.objects (bucket_id, name) values ('aiqr-order-files', '9001/logo.png')$q$, 'row-level security');
reset role;
update partners set active = true where id = 9001;

-- 9. Signup check (called by the intake function with the service role)
update partners set trial_enabled = false where id = 9001;
do $$ begin
  if partner_signup_check('amuwa', 'trial') is not null then raise exception 'FAIL: own signups always allowed'; end if;
  if partner_signup_check('partner:sanjana', 'basic') is not null then raise exception 'FAIL: live partner basic allowed'; end if;
  if partner_signup_check('partner:sanjana', 'trial') <> 'trial_off' then raise exception 'FAIL: trial_off'; end if;
  if partner_signup_check('partner:sanjana', 'enterprise') <> 'package_not_sold' then raise exception 'FAIL: package_not_sold'; end if;
  if partner_signup_check('partner:nobody', 'basic') <> 'partner_not_live' then raise exception 'FAIL: unknown partner'; end if;
  if partner_signup_check('partner:other', 'startup') <> 'partner_not_live' then raise exception 'FAIL: pending partner'; end if;
end $$;
update partners set trial_enabled = true where id = 9001;
do $$ begin if partner_signup_check('partner:sanjana', 'trial') is not null then raise exception 'FAIL: trial on'; end if; end $$;
select pg_temp.act('00000000-0000-0000-0000-0000000008b1');
select pg_temp.raises($q$select partner_signup_check('partner:sanjana', 'basic')$q$, 'permission denied');
reset role;

do $$ begin raise exception 'ALL PASSED (rolled back)'; end $$;
