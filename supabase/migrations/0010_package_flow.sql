-- New flow (17/12/2026): Basic arrives from the website complete and goes straight to Deployment;
-- Production confirms Startup and Enterprise leads; Dispatch owns print, stand and courier.
set search_path = aiqr, public, extensions;

create or replace function role_owns(p_role text, p_step text) returns boolean
language sql immutable as $$
  select case p_role
    when 'admin' then true
    when 'production' then p_step in ('lead','requirements')
    when 'deployment' then p_step = 'deployment'
    when 'dispatch' then p_step in ('print','dispatch')
    else false end
$$;

-- production (and admin) confirm payment or the free trial
create or replace function confirm_order(p_order uuid, p_amount int, p_ref text, p_trial boolean) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; pkg text; first_step text;
begin
  if staff_role() is null or staff_role() not in ('admin','production') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.step <> 'lead' then raise exception 'order is already confirmed'; end if;
  if p_trial and not (select trial_production from settings where id = 1) then raise exception 'trial production is off'; end if;
  pkg := case when o.plan_choice in ('basic','startup','enterprise') and not p_trial then o.plan_choice
              else coalesce(nullif(o.roi ->> 'plan', ''), 'basic') end;
  if pkg not in ('basic','startup','enterprise') then pkg := 'basic'; end if;
  first_step := (route_for(pkg))[1];
  perform set_config('app.note', case when p_trial then 'confirmed as trial' else 'confirmed, paid ' || coalesce(p_amount, 0) end, true);
  update orders set
    package = pkg, is_trial = p_trial, step = first_step, step_entered_at = now(), confirmed_at = now(),
    payment_status = case when coalesce(p_amount, 0) > 0 then 'paid' else 'none' end,
    payment_amount = nullif(p_amount, 0), payment_ref = nullif(p_ref, ''),
    setup_token = new_setup_token()
  where id = p_order;
  insert into order_setup (order_id, data)
  values (p_order, jsonb_build_object('name', o.owner_name, 'business_name', o.shop))
  on conflict (order_id) do nothing;
  return first_step;
end $$;

-- leads now show on Production's board
create or replace view board_cards as
select o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
  s.name as claimer_name, o.step_entered_at,
  round(extract(epoch from now() - o.step_entered_at) / 3600.0, 2) as waited_hours,
  (extract(epoch from now() - o.step_entered_at) / 3600.0) > coalesce((st.limits_hours ->> o.step)::numeric, 1e9) as overdue,
  coalesce(array_length(missing_items(o.id), 1), 0) as missing_count,
  o.plan_choice -- new columns go last in a replaced view
from orders o
left join staff s on s.user_id = o.claimed_by
cross join settings st
where o.step not in ('closed','cancelled') and role_owns(staff_role(), o.step);

-- production and deployment collect details on a call, so they need the phone too
create or replace function order_phone(p_order uuid) returns text
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select phone from orders where id = p_order and staff_role() in ('admin','production','deployment','dispatch') and can_see_order(p_order)
$$;

-- Basic from the website: service role only (the intake function). Promotes a lead straight to the first Basic step.
create or replace function start_basic(p_order uuid, p_setup jsonb) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; first_step text := (route_for('basic'))[1];
begin
  select * into o from orders where id = p_order for update;
  if not found or o.step <> 'lead' then raise exception 'not a lead'; end if;
  perform set_config('app.note', 'Basic from the website: details complete', true);
  update orders set package = 'basic', is_trial = false, owner_name = coalesce(nullif(p_setup ->> 'name', ''), owner_name),
    step = first_step, step_entered_at = now(), confirmed_at = now(), setup_token = new_setup_token()
  where id = p_order;
  insert into order_setup (order_id, data) values (p_order, p_setup || jsonb_build_object('business_name', o.shop))
  on conflict (order_id) do update set data = order_setup.data || excluded.data;
  return (select setup_token from orders where id = p_order);
end $$;
revoke execute on function start_basic(uuid, jsonb) from public, anon, authenticated;
grant execute on function start_basic(uuid, jsonb) to service_role; -- the intake function calls it
