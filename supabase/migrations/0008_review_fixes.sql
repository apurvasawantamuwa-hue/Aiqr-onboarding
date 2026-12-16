-- Final-review fixes. Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;

-- Phone, setup token and payment are private: teams read every other column; admin reads all through admin_orders,
-- dispatch and admin get the phone through order_phone().
revoke select on orders from authenticated;
grant select (id, order_no, shop, owner_name, city, lang, plan_choice, package, is_trial, step, source, claimed_by,
  step_entered_at, payment_status, confirmed_at, live_at, closed_at, cancel_reason, roi, courier, tracking_no,
  store_link, created_at, updated_at) on orders to authenticated;

create view admin_orders as select o.* from orders o where staff_role() = 'admin';
grant select on admin_orders to authenticated;

create function order_phone(p_order uuid) returns text
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select phone from orders where id = p_order and staff_role() in ('admin','dispatch') and can_see_order(p_order)
$$;
revoke execute on function order_phone(uuid) from public, anon;
grant execute on function order_phone(uuid) to authenticated;

-- Admin move: confirmation is the only way out of lead, nothing moves back to lead, and work steps must be on the package's route.
create or replace function admin_move(p_order uuid, p_to text, p_note text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if staff_role() is distinct from 'admin' then raise exception 'admins only'; end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then raise exception 'a note is required'; end if;
  if p_to not in ('lead','requirements','deployment','print','dispatch','live','closed','cancelled') then raise exception 'unknown step'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if p_to = 'lead' or (o.step = 'lead' and p_to <> 'cancelled') then raise exception 'confirm the order first'; end if;
  if p_to not in ('closed','cancelled') and not (p_to = any(route_for(o.package))) then raise exception 'not on this package''s route'; end if;
  perform set_config('app.note', p_note, true);
  update orders set step = p_to, step_entered_at = now(), claimed_by = null,
    live_at = case when p_to = 'live' then coalesce(live_at, now()) else live_at end,
    closed_at = case when p_to = 'closed' then now() else closed_at end,
    cancel_reason = case when p_to = 'cancelled' then p_note else cancel_reason end
  where id = p_order;
end $$;

-- Intake rate limit by address too (a hash, never the raw IP); screen events carry no phone.
alter table intake_log alter column phone drop not null, add column ip_hash text;
create index intake_log_ip_idx on intake_log (ip_hash, at);
