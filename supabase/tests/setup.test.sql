begin;
set local search_path = aiqr, public, extensions;
insert into orders (id, shop, phone, step, package, setup_token) values
  ('33333333-0000-0000-0000-000000000001', 'Swarna Jewellers', '9876543210', 'deployment', 'basic', repeat('a', 43)),
  ('33333333-0000-0000-0000-000000000002', 'Other Shop', '9876543211', 'requirements', 'startup', repeat('b', 43));
insert into order_setup (order_id, data) values ('33333333-0000-0000-0000-000000000001', '{"business_name":"Swarna Jewellers"}'),
  ('33333333-0000-0000-0000-000000000002', '{"business_name":"Other Shop","pincode":"411001"}');

set local role anon;
do $$ declare r jsonb; m jsonb; begin
  if get_setup('nope') is not null then raise exception 'FAIL: bad token returned data'; end if;
  r := get_setup(repeat('a', 43));
  if r ->> 'shop' <> 'Swarna Jewellers' then raise exception 'FAIL: wrong order %', r ->> 'shop'; end if;
  if jsonb_array_length(r -> 'missing') <> 5 then raise exception 'FAIL: missing count %', r -> 'missing'; end if;
  m := save_setup(repeat('a', 43), 'location', 'https://maps.app.goo.gl/x');
  if m ? 'location' then raise exception 'FAIL: location still missing'; end if;
  begin perform save_setup(repeat('a', 43), 'phone', 'x'); raise exception 'FAIL: unknown key saved';
  exception when others then if sqlerrm not like '%unknown field%' then raise; end if; end;
  begin perform save_setup(repeat('a', 43), 'logo', 'x'); raise exception 'FAIL: file key saved as text';
  exception when others then if sqlerrm not like '%unknown field%' then raise; end if; end;
  -- token A never shows order B's data
  if (get_setup(repeat('a', 43)) -> 'fields') @> '[{"key":"pincode","value":"411001"}]' then raise exception 'FAIL: data leak'; end if;
  begin perform 1 from orders; exception when insufficient_privilege then null; end;
end $$;
reset role;

update orders set step = 'live' where id = '33333333-0000-0000-0000-000000000001';
set local role anon;
do $$ begin
  if get_setup(repeat('a', 43)) is not null then raise exception 'FAIL: live order still open'; end if;
  begin perform save_setup(repeat('a', 43), 'location', 'y'); raise exception 'FAIL: saved after live';
  exception when others then if sqlerrm not like '%link expired%' then raise; end if; end;
end $$;
reset role;
select 'setup link tests passed' as result;
rollback;
