-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;
-- AIQR Operations: row-level security, storage, small RPCs used by the boards.

create or replace function can_see_order(p_order uuid) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select exists (select 1 from orders o where o.id = p_order and role_owns(staff_role(), o.step))
$$;

create or replace function can_see_path(p_name text) returns boolean
language plpgsql stable security definer set search_path = aiqr, public, extensions as $$
declare folder text := split_part(p_name, '/', 1);
begin
  -- other buckets' paths never reach a uuid cast
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return can_see_order(folder::uuid);
end $$;

alter table staff enable row level security;
alter table partners enable row level security;
alter table order_history enable row level security;
alter table order_setup enable row level security;
alter table requirement_defs enable row level security;
alter table requirement_items enable row level security;
alter table deploy_checks enable row level security;
alter table order_files enable row level security;
alter table commissions enable row level security;
alter table outbox enable row level security;
alter table page_events enable row level security;
alter table intake_log enable row level security;
alter table settings enable row level security;

-- orders: read by the team that owns the step (admin policy is in 0002). No direct writes.
create policy orders_team_read on orders for select to authenticated
  using (staff_role() <> 'admin' and role_owns(staff_role(), step));

create policy staff_self_read on staff for select to authenticated using (user_id = auth.uid() or staff_role() = 'admin');
create policy staff_admin_write on staff for all to authenticated using (staff_role() = 'admin') with check (staff_role() = 'admin');
create policy partners_admin on partners for all to authenticated using (staff_role() = 'admin') with check (staff_role() = 'admin');
create policy commissions_admin on commissions for all to authenticated using (staff_role() = 'admin') with check (staff_role() = 'admin');
create policy settings_read on settings for select to authenticated using (staff_role() is not null);
create policy settings_admin_write on settings for update to authenticated using (staff_role() = 'admin') with check (staff_role() = 'admin');

create policy history_read on order_history for select to authenticated using (can_see_order(order_id));
create policy setup_read on order_setup for select to authenticated using (can_see_order(order_id));
create policy setup_write on order_setup for update to authenticated using (can_see_order(order_id)) with check (can_see_order(order_id));
create policy defs_read on requirement_defs for select to authenticated using (staff_role() is not null);

create policy req_read on requirement_items for select to authenticated using (can_see_order(order_id));
create policy req_write on requirement_items for all to authenticated
  using (staff_role() in ('production','admin') and exists (select 1 from orders o where o.id = order_id and o.step = 'requirements'))
  with check (staff_role() in ('production','admin') and exists (select 1 from orders o where o.id = order_id and o.step = 'requirements'));

create policy checks_read on deploy_checks for select to authenticated using (can_see_order(order_id));
create policy checks_write on deploy_checks for all to authenticated
  using (staff_role() in ('deployment','admin') and exists (select 1 from orders o where o.id = order_id and o.step = 'deployment'))
  with check (staff_role() in ('deployment','admin') and exists (select 1 from orders o where o.id = order_id and o.step = 'deployment'));

create policy files_read on order_files for select to authenticated using (can_see_order(order_id));
create policy files_insert on order_files for insert to authenticated with check (can_see_order(order_id));

-- outbox, page_events, intake_log: service role only; admin can read the outbox
create policy outbox_admin_read on outbox for select to authenticated using (staff_role() = 'admin');

create or replace function set_dispatch(p_order uuid, p_courier text, p_tracking text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
begin
  if staff_role() not in ('dispatch','admin') then raise exception 'not your step'; end if;
  update orders set courier = nullif(trim(p_courier), ''), tracking_no = nullif(trim(p_tracking), '')
  where id = p_order and step = 'dispatch';
  if not found then raise exception 'not your step'; end if;
end $$;

create or replace function set_store_link(p_order uuid, p_link text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
begin
  if staff_role() not in ('deployment','admin') then raise exception 'not your step'; end if;
  update orders set store_link = nullif(trim(p_link), '') where id = p_order and step = 'deployment';
  if not found then raise exception 'not your step'; end if;
end $$;

revoke execute on function set_dispatch(uuid,text,text), set_store_link(uuid,text), can_see_order(uuid), can_see_path(text) from anon, public;
grant execute on function set_dispatch(uuid,text,text), set_store_link(uuid,text), can_see_order(uuid), can_see_path(text) to authenticated;

-- storage: private bucket, object path "<order_id>/<kind>-<time>.<ext>"
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aiqr-order-files', 'aiqr-order-files', false, 10485760, array['image/png','image/jpeg','image/webp','application/pdf'])
on conflict (id) do nothing;

create policy aiqr_order_files_read on storage.objects for select to authenticated
  using (bucket_id = 'aiqr-order-files' and aiqr.can_see_path(name));
create policy aiqr_order_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'aiqr-order-files' and aiqr.can_see_path(name));

-- live board updates (Realtime respects the policies above)
alter publication supabase_realtime add table orders;
