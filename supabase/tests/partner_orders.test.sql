-- Partner orders seen by the teams: partner name on the board, payment must match the partner's price, honest trial line. Rolled back.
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

insert into partners (id, kind, code, name, account_status, prices, trial_enabled) overriding system value values
  (9101, 'partner', 'sunrise', 'Sunrise Digital', 'active', '{"basic":7000,"startup":14000}', true);
update settings set partner_fixed_price = '{"basic":4000,"startup":8000}', trial_production = true;
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000007b1', 'p7@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000007c1', 'o7@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, partner_id) values
  ('00000000-0000-0000-0000-0000000007b1', 'Ravi', 'partner', 9101),
  ('00000000-0000-0000-0000-0000000007c1', 'Onb', 'production', null);
insert into orders (id, shop, phone, plan_choice, source) values
  ('77770000-0000-0000-0000-000000000001', 'Lakshmi', '9876507001', 'basic', 'partner:sunrise'),
  ('77770000-0000-0000-0000-000000000002', 'Om Gold', '9876507002', 'trial', 'partner:sunrise'),
  ('77770000-0000-0000-0000-000000000003', 'Own Shop', '9876507003', 'basic', 'amuwa');

-- 1. The Onboarding team sees the partner and its price
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
do $$ begin
  if (select partner_name from board_cards where id = '77770000-0000-0000-0000-000000000001') <> 'Sunrise Digital' then raise exception 'FAIL: board partner name'; end if;
  if (select partner_name from board_cards where id = '77770000-0000-0000-0000-000000000003') is not null then raise exception 'FAIL: own order has no partner'; end if;
  if order_partner('77770000-0000-0000-0000-000000000001') <> '{"name": "Sunrise Digital", "prices": {"basic": 7000, "startup": 14000}}'::jsonb then
    raise exception 'FAIL: order_partner %', order_partner('77770000-0000-0000-0000-000000000001'); end if;
  if order_partner('77770000-0000-0000-0000-000000000003') is not null then raise exception 'FAIL: own order partner is null'; end if;
end $$;

-- 2. Confirming a partner order needs the partner's price; own orders unchanged
select pg_temp.raises($q$select confirm_order('77770000-0000-0000-0000-000000000001', 5000, 'x', false)$q$, 'partner price is 7000');
select confirm_order('77770000-0000-0000-0000-000000000001', 7000, 'UPI', false);
select confirm_order('77770000-0000-0000-0000-000000000003', 5000, 'UPI', false);
select confirm_order('77770000-0000-0000-0000-000000000002', 0, '', true);
reset role;
update orders set step = 'trial' where id = '77770000-0000-0000-0000-000000000002';

-- 3. During the trial the partner sees "Free trial" and no cut
select pg_temp.act('00000000-0000-0000-0000-0000000007b1');
do $$ begin
  if (select package from partner_sales() where shop = 'Om Gold') <> 'trial' then raise exception 'FAIL: trial shown as %', (select package from partner_sales() where shop = 'Om Gold'); end if;
  if (select expected_cut from partner_sales() where shop = 'Om Gold') is not null then raise exception 'FAIL: no cut during trial'; end if;
  if order_partner('77770000-0000-0000-0000-000000000001') is not null then raise exception 'FAIL: partner login cannot use order_partner'; end if;
end $$;
reset role;

-- 4. Trial payment: only packages the partner sells, at the partner's price
select pg_temp.act('00000000-0000-0000-0000-0000000007c1');
select pg_temp.raises($q$select record_trial_payment('77770000-0000-0000-0000-000000000002', 'basic', 5000, 'x')$q$, 'partner price is 7000');
select pg_temp.raises($q$select record_trial_payment('77770000-0000-0000-0000-000000000002', 'enterprise', 30000, 'x')$q$, 'partner does not sell this package');
select record_trial_payment('77770000-0000-0000-0000-000000000002', 'basic', 7000, 'UPI');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000007b1');
do $$ begin
  if (select package || ' ' || expected_cut from partner_sales() where shop = 'Om Gold') <> 'basic 3000' then raise exception 'FAIL: cut after payment'; end if;
end $$;
reset role;

do $$ begin raise exception 'ALL PASSED (rolled back)'; end $$;
