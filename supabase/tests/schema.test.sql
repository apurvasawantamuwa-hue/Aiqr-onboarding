begin;
set local search_path = aiqr, public, extensions;
do $$
declare v text;
begin
  begin
    insert into orders (shop, phone) values ('Test Shop', '5876543210');
    raise exception 'FAIL: phone 5876543210 was accepted';
  exception when check_violation then null;
  end;
  insert into orders (shop, phone) values ('Test Shop', '9876543210') returning order_no into v;
  if v !~ '^AQ-[0-9]{6}$' then raise exception 'FAIL: order_no %', v; end if;
  if (select count(*) from requirement_defs where package = 'startup') <> 10 then raise exception 'FAIL: startup defs'; end if;
  if (select count(*) from requirement_defs where package = 'enterprise') <> 24 then raise exception 'FAIL: enterprise defs'; end if;
  if (select count(*) from requirement_defs where package = 'enterprise' and required) <> 16 then raise exception 'FAIL: enterprise required'; end if;
  if (select count(*) from settings) <> 1 then raise exception 'FAIL: settings row'; end if;
end $$;
select 'schema tests passed' as result;
rollback;
