-- Task deliverables (0018): each task asks for its deliverable; history records hand-ins. Rolled back.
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
  ('00000000-0000-0000-0000-0000000008c1', 'm8@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c5', 'meta8@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c3', 'wa8@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000008c4', 'web8@test.local', 'authenticated', 'authenticated');
insert into staff (user_id, name, role, team) values
  ('00000000-0000-0000-0000-0000000008c1', 'Map', 'deployment', 'mapping'),
  ('00000000-0000-0000-0000-0000000008c5', 'Meta', 'deployment', 'meta'),
  ('00000000-0000-0000-0000-0000000008c3', 'WA', 'deployment', 'whatsapp'),
  ('00000000-0000-0000-0000-0000000008c4', 'Web', 'deployment', 'website');
insert into orders (id, shop, phone, package, step, is_trial) values
  ('88880000-0000-0000-0000-000000000001', 'Swarna Jewellers', '9876508001', 'startup', 'deployment', false);

-- 1. the rules per kind
do $$ begin
  if deliverable_error('link', 'shop.in', '') <> 'Add the full link, starting with https://' then raise exception 'FAIL: link'; end if;
  if deliverable_error('link', 'https://a b', '') is null then raise exception 'FAIL: link with space'; end if;
  if deliverable_error('link', 'https://shop.in/x', '') is not null then raise exception 'FAIL: good link'; end if;
  if deliverable_error('number', '98765 43210', '') <> 'Add the number, digits only' then raise exception 'FAIL: number'; end if;
  if deliverable_error('number', '9876543210', '') is not null then raise exception 'FAIL: good number'; end if;
  if deliverable_error('date', '2026-13-01', '') <> 'Add a date' then raise exception 'FAIL: date'; end if;
  if deliverable_error('date', '2026-12-20', '') is not null then raise exception 'FAIL: good date'; end if;
  if deliverable_error('text', '   ', '') <> 'Fill this in first' then raise exception 'FAIL: blank text'; end if;
  if deliverable_error('choice', 'rejected', ' ') <> 'Add the reason' then raise exception 'FAIL: reject reason'; end if;
  if deliverable_error('choice', 'approved', '') <> 'Add the verified business name' then raise exception 'FAIL: approved name'; end if;
  if deliverable_error('choice', 'maybe', 'x') <> 'Pick approved or rejected' then raise exception 'FAIL: choice value'; end if;
  if deliverable_error('yes', null, '') is not null then raise exception 'FAIL: yes'; end if;
end $$;

-- 2. Mapping: empty link refused, a real link handed in and saved as the store link
select pg_temp.act('00000000-0000-0000-0000-0000000008c1');
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done) values ('88880000-0000-0000-0000-000000000001', 'store_created', true)$q$, 'Add the full link');
insert into deploy_checks (order_id, key, done, value) values ('88880000-0000-0000-0000-000000000001', 'store_created', true, ' https://store.amuwa.in/swarna ');
insert into deploy_checks (order_id, key, done) values ('88880000-0000-0000-0000-000000000001', 'qr_tested', true);
do $$ begin
  if (select count(*) from order_deliverables('88880000-0000-0000-0000-000000000001') where key = 'store_created' and kind = 'link' and value = 'https://store.amuwa.in/swarna') <> 1 then raise exception 'FAIL: deliverables read'; end if;
end $$;
-- taking it back
update deploy_checks set done = false where order_id = '88880000-0000-0000-0000-000000000001' and key = 'qr_tested';
reset role;
do $$ begin
  if (select store_link from orders where id = '88880000-0000-0000-0000-000000000001') <> 'https://store.amuwa.in/swarna' then raise exception 'FAIL: store link'; end if;
  if (select done_by from deploy_checks where order_id = '88880000-0000-0000-0000-000000000001' and key = 'store_created') <> '00000000-0000-0000-0000-0000000008c1' or
     (select done_at from deploy_checks where order_id = '88880000-0000-0000-0000-000000000001' and key = 'store_created') is null then raise exception 'FAIL: who and when'; end if;
  if not exists (select 1 from order_history where order_id = '88880000-0000-0000-0000-000000000001' and note = 'Handed in: Store page created: https://store.amuwa.in/swarna') then raise exception 'FAIL: hand-in history'; end if;
  if not exists (select 1 from order_history where order_id = '88880000-0000-0000-0000-000000000001' and note = 'Taken back: QR test scan done') then raise exception 'FAIL: take-back history'; end if;
end $$;

-- 3. Meta: rejected keeps the order waiting, approved finishes, rejected again reopens
select pg_temp.act('00000000-0000-0000-0000-0000000008c5');
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done, value) values ('88880000-0000-0000-0000-000000000001', 'wa_meta_verified', true, 'rejected')$q$, 'Add the reason');
insert into deploy_checks (order_id, key, done, value, note) values ('88880000-0000-0000-0000-000000000001', 'wa_meta_verified', true, 'rejected', 'GST name mismatch');
do $$ begin
  if (select done from deploy_checks where order_id = '88880000-0000-0000-0000-000000000001' and key = 'wa_meta_verified') then raise exception 'FAIL: rejected is not done'; end if;
  if not ('wa_meta_verified' = any(missing_items('88880000-0000-0000-0000-000000000001'))) then raise exception 'FAIL: order waits for Meta'; end if;
end $$;
update deploy_checks set value = 'approved', note = 'Swarna Jewellers', done = true where order_id = '88880000-0000-0000-0000-000000000001' and key = 'wa_meta_verified';
do $$ begin
  if not (select done from deploy_checks where order_id = '88880000-0000-0000-0000-000000000001' and key = 'wa_meta_verified') then raise exception 'FAIL: approved is done'; end if;
end $$;
update deploy_checks set value = 'rejected', note = 'Meta withdrew it' where order_id = '88880000-0000-0000-0000-000000000001' and key = 'wa_meta_verified';
do $$ begin
  if (select done from deploy_checks where order_id = '88880000-0000-0000-0000-000000000001' and key = 'wa_meta_verified') then raise exception 'FAIL: rejected again reopens'; end if;
end $$;
reset role;
do $$ begin
  if not exists (select 1 from order_history where order_id = '88880000-0000-0000-0000-000000000001' and note = 'Meta rejected: GST name mismatch') then raise exception 'FAIL: rejection history'; end if;
end $$;

-- 4. WhatsApp: a number with spaces refused; an owner insert with no value still works
select pg_temp.act('00000000-0000-0000-0000-0000000008c3');
select pg_temp.raises($q$insert into deploy_checks (order_id, key, done, value) values ('88880000-0000-0000-0000-000000000001', 'wa_number_live', true, '98765 08001')$q$, 'digits only');
reset role;
insert into deploy_checks (order_id, key, done) values ('88880000-0000-0000-0000-000000000001', 'wa_pack_active', true);

-- 4b. the page saves with insert-or-update: one history line per hand-in
select pg_temp.act('00000000-0000-0000-0000-0000000008c5');
insert into deploy_checks (order_id, key, done, value, note) values ('88880000-0000-0000-0000-000000000001', 'wa_meta_verified', true, 'rejected', 'Name on PAN differs')
  on conflict (order_id, key) do update set done = excluded.done, value = excluded.value, note = excluded.note;
reset role;
do $$ begin
  if (select count(*) from order_history where order_id = '88880000-0000-0000-0000-000000000001' and note = 'Meta rejected: Name on PAN differs') <> 1 then raise exception 'FAIL: upsert history once'; end if;
end $$;

-- 5. a team that cannot see the order reads no deliverables
select pg_temp.act('00000000-0000-0000-0000-0000000008c4');
do $$ begin
  if exists (select 1 from order_deliverables('88880000-0000-0000-0000-000000000001')) then raise exception 'FAIL: website sees startup deliverables'; end if;
end $$;
reset role;

do $$ begin raise exception 'ALL PASSED (rolled back)'; end $$;
