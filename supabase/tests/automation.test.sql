begin;
set local search_path = aiqr, public, extensions;
-- since 0010 Dispatch owns print, so Dispatch advances it
insert into auth.users (id, email, aud, role) values ('00000000-0000-0000-0000-0000000000d1', 'disp@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role) values ('00000000-0000-0000-0000-0000000000d1', 'Disp', 'dispatch');

-- with WhatsApp off, a step change still works and its message is skipped
update settings set switches = switches || '{"whatsapp":false}', commission_pct = '{"partner":0,"printshop":0,"sales":10}';
insert into orders (id, shop, phone, step, package, source) values
  ('44444444-0000-0000-0000-000000000001', 'Sales Shop', '9876500011', 'print', 'basic', 'sales:1001'),
  ('44444444-0000-0000-0000-000000000002', 'Own Shop', '9876500012', 'requirements', 'startup', 'amuwa'),
  ('44444444-0000-0000-0000-000000000003', 'Live Shop', '9876500013', 'live', 'basic', 'amuwa');
insert into order_files (order_id, kind, path) values ('44444444-0000-0000-0000-000000000001', 'stand_photo', 'x/s.jpg');
do $$ begin
  if (select status from outbox where order_id = '44444444-0000-0000-0000-000000000001' and kind = 'new_lead') <> 'skipped' then raise exception 'FAIL: AI call not skipped while off'; end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if advance_order('44444444-0000-0000-0000-000000000001') <> 'dispatch' then raise exception 'FAIL: advance with WhatsApp off'; end if;
end $$;
reset role;
do $$ begin
  if (select status from outbox where order_id = '44444444-0000-0000-0000-000000000001' and kind = 'step_changed') <> 'skipped' then raise exception 'FAIL: message not skipped'; end if;
end $$;

-- with WhatsApp on, the row waits for n8n
update settings set switches = switches || '{"whatsapp":true}';
update orders set step = 'dispatch' where id = '44444444-0000-0000-0000-000000000002';
update orders set courier = 'DTDC', tracking_no = 'D123' where id = '44444444-0000-0000-0000-000000000002';
do $$ begin
  if (select status from outbox where order_id = '44444444-0000-0000-0000-000000000002' and kind = 'step_changed') <> 'pending' then raise exception 'FAIL: message not pending'; end if;
  if (select count(*) from outbox where order_id = '44444444-0000-0000-0000-000000000002' and kind = 'shipped' and payload ->> 'tracking_no' = 'D123') <> 1 then raise exception 'FAIL: shipped message'; end if;
end $$;

-- commission: 10% for sales codes, none for Amuwa's own page
update orders set payment_status = 'paid', payment_amount = 10000 where id in ('44444444-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000002');
do $$ begin
  if (select amount from commissions where order_id = '44444444-0000-0000-0000-000000000001') <> 1000 then raise exception 'FAIL: commission amount'; end if;
  if exists (select 1 from commissions where order_id = '44444444-0000-0000-0000-000000000002') then raise exception 'FAIL: commission for amuwa'; end if;
end $$;

-- overdue alert once per step; live orders close after 7 days
update orders set step_entered_at = now() - interval '5 days' where id = '44444444-0000-0000-0000-000000000002';
update orders set live_at = now() - interval '8 days' where id = '44444444-0000-0000-0000-000000000003';
select scan_overdue();
select scan_overdue();
do $$ begin
  if (select count(*) from outbox where order_id = '44444444-0000-0000-0000-000000000002' and kind = 'overdue') <> 1 then raise exception 'FAIL: overdue alerts not exactly one'; end if;
  if (select step from orders where id = '44444444-0000-0000-0000-000000000003') <> 'closed' then raise exception 'FAIL: live order not closed'; end if;
end $$;
select 'automation tests passed' as result;
rollback;
