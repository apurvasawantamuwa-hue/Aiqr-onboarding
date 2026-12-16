begin;
set local search_path = aiqr, public, extensions;
create function pg_temp.act(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'prod@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000c1', 'dep@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000d1', 'disp@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000e1', 'onb@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role) values
  ('00000000-0000-0000-0000-0000000000b1', 'Prod', 'production'),
  ('00000000-0000-0000-0000-0000000000c1', 'Dep', 'deployment'),
  ('00000000-0000-0000-0000-0000000000d1', 'Disp', 'dispatch'),
  ('00000000-0000-0000-0000-0000000000e1', 'Onb', 'onboarding');
insert into orders (id, shop, phone, step, package) values
  ('22222222-0000-0000-0000-000000000001', 'Dep Shop', '9876500001', 'deployment', 'basic'),
  ('22222222-0000-0000-0000-000000000002', 'Req Shop', '9876500002', 'requirements', 'startup'),
  ('22222222-0000-0000-0000-000000000003', 'Lead Shop', '9876500003', 'lead', null);

-- anon sees nothing and cannot write
set local role anon;
do $$ begin
  begin
    if (select count(*) from orders) <> 0 then raise exception 'FAIL: anon reads orders'; end if;
  exception when insufficient_privilege then null; end;
  begin insert into orders (shop, phone) values ('Bad', '9876500009'); raise exception 'FAIL: anon inserted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- deployment sees only deployment orders
select pg_temp.act('00000000-0000-0000-0000-0000000000c1');
do $$ begin
  if (select count(*) from orders) <> 1 or (select step from orders limit 1) <> 'deployment' then raise exception 'FAIL: deployment visibility'; end if;
end $$;
reset role;

-- production cannot change steps directly
select pg_temp.act('00000000-0000-0000-0000-0000000000b1');
do $$ declare n int; begin
  begin
    update orders set step = 'live' where id = '22222222-0000-0000-0000-000000000002';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'FAIL: production updated step'; end if;
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- dispatch cannot write requirement items
select pg_temp.act('00000000-0000-0000-0000-0000000000d1');
do $$ begin
  begin insert into requirement_items (order_id, key, status) values ('22222222-0000-0000-0000-000000000002', 'links', 'done');
    raise exception 'FAIL: dispatch wrote requirement';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- onboarding: no phone numbers, but the signups list
select pg_temp.act('00000000-0000-0000-0000-0000000000e1');
do $$ begin
  if (select count(*) from orders) <> 0 then raise exception 'FAIL: onboarding reads orders'; end if;
  if (select count(*) from signups_view) < 3 then raise exception 'FAIL: onboarding signups'; end if;
end $$;
reset role;

select 'security tests passed' as result;
rollback;
