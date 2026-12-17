-- Final-review fixes: private order columns and admin move rules. Everything is rolled back.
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
insert into orders (id, shop, phone, plan_choice, package, step, setup_token) values
  ('22222222-0000-0000-0000-000000000001', 'Basic Shop', '9876543220', 'basic', 'basic', 'deployment', 'tok-basic'),
  ('22222222-0000-0000-0000-000000000002', 'Lead Shop', '9876543221', 'startup', null, 'lead', null);

-- deployment sees its order and the phone (it calls the owner), but not the setup token or payment
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin
  if (select shop from orders where id = '22222222-0000-0000-0000-000000000001') <> 'Basic Shop' then raise exception 'FAIL: deployment shop'; end if;
  if order_phone('22222222-0000-0000-0000-000000000001') <> '9876543220' then raise exception 'FAIL: deployment phone'; end if;
  if order_phone('22222222-0000-0000-0000-000000000002') is not null then raise exception 'FAIL: deployment got a lead phone'; end if;
  if exists (select 1 from admin_orders) then raise exception 'FAIL: deployment sees admin_orders'; end if;
end $$;
select pg_temp.raises($q$select phone from orders$q$, 'permission denied');
select pg_temp.raises($q$select setup_token from orders$q$, 'permission denied');
select pg_temp.raises($q$select payment_ref from orders$q$, 'permission denied');
reset role;

-- production sees the lead on its board and gets the phone to call; not the Basic order in deployment
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ begin
  if not exists (select 1 from board_cards where id = '22222222-0000-0000-0000-000000000002') then raise exception 'FAIL: production lead card'; end if;
  if exists (select 1 from board_cards where id = '22222222-0000-0000-0000-000000000001') then raise exception 'FAIL: production sees deployment'; end if;
  if order_phone('22222222-0000-0000-0000-000000000002') <> '9876543221' then raise exception 'FAIL: production phone'; end if;
end $$;
reset role;

-- admin reads everything through admin_orders and order_phone
select pg_temp.act('00000000-0000-0000-0000-0000000000a1');
do $$ begin
  if (select setup_token from admin_orders where id = '22222222-0000-0000-0000-000000000001') <> 'tok-basic' then raise exception 'FAIL: admin token'; end if;
  if order_phone('22222222-0000-0000-0000-000000000001') <> '9876543220' then raise exception 'FAIL: admin phone'; end if;
end $$;

-- admin move: no skipping confirmation, no steps off the package route, no going back to lead
select pg_temp.raises($q$select admin_move('22222222-0000-0000-0000-000000000002', 'deployment', 'skip it')$q$, 'confirm the order first');
select pg_temp.raises($q$select admin_move('22222222-0000-0000-0000-000000000001', 'requirements', 'wrong step')$q$, 'not on this package''s route');
select pg_temp.raises($q$select admin_move('22222222-0000-0000-0000-000000000001', 'lead', 'back to lead')$q$, 'confirm the order first');
select admin_move('22222222-0000-0000-0000-000000000002', 'cancelled', 'owner said no');
select admin_move('22222222-0000-0000-0000-000000000001', 'dispatch', 'printed outside');
reset role;
do $$ begin
  if (select step from orders where id = '22222222-0000-0000-0000-000000000002') <> 'cancelled' then raise exception 'FAIL: cancel'; end if;
  if (select step from orders where id = '22222222-0000-0000-0000-000000000001') <> 'dispatch' then raise exception 'FAIL: basic move'; end if;
end $$;

-- dispatch gets the phone; shipping needs it
select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
do $$ begin
  if order_phone('22222222-0000-0000-0000-000000000001') <> '9876543220' then raise exception 'FAIL: dispatch phone'; end if;
end $$;
reset role;

-- intake rate log takes an address hash with no phone (screen events)
insert into intake_log (ip_hash) values ('abc');

select 'review tests passed' as result;
rollback;
