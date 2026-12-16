-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;
-- AIQR Operations: workflow rules. Orders change step only through these functions.

create or replace function staff_role() returns text
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select role from staff where user_id = auth.uid() and active
$$;

create or replace function role_owns(p_role text, p_step text) returns boolean
language sql immutable as $$
  select case p_role
    when 'admin' then true
    when 'production' then p_step in ('requirements','print')
    when 'deployment' then p_step = 'deployment'
    when 'dispatch' then p_step = 'dispatch'
    else false end
$$;

create or replace function route_for(p_package text) returns text[]
language sql immutable as $$
  select case p_package
    when 'basic' then array['deployment','print','dispatch','live']
    else array['requirements','deployment','print','dispatch','live'] end
$$;

create or replace function missing_items(p_order uuid) returns text[]
language plpgsql stable security definer set search_path = aiqr, public, extensions as $$
declare
  o orders;
  setup jsonb;
  out text[] := '{}';
  k text;
begin
  select * into o from orders where id = p_order;
  if not found then return '{}'; end if;
  select coalesce(data, '{}') into setup from order_setup where order_id = p_order;
  setup := coalesce(setup, '{}');
  if o.step in ('requirements','deployment') then
    if o.step = 'requirements' then
      select coalesce(array_agg(d.key order by d.sort), '{}') into out
      from requirement_defs d
      left join requirement_items i on i.order_id = p_order and i.key = d.key
      where d.package = o.package and d.required and coalesce(i.status, 'pending') = 'pending';
    end if;
    foreach k in array array['name','business_name','location','logo','delivery_address','pincode'] loop
      if coalesce(setup ->> k, '') = '' then out := out || k; end if;
    end loop;
    if o.step = 'deployment' then
      foreach k in array array['store_created','content_added','rewards_set','requirements_applied','qr_tested'] loop
        if not exists (select 1 from deploy_checks c where c.order_id = p_order and c.key = k and c.done) then out := out || k; end if;
      end loop;
      if not exists (select 1 from order_files f where f.order_id = p_order and f.kind = 'qr') then out := out || 'qr'::text; end if;
    end if;
  elsif o.step = 'print' then
    if not exists (select 1 from order_files f where f.order_id = p_order and f.kind = 'stand_photo') then out := out || 'stand_photo'::text; end if;
  elsif o.step = 'dispatch' then
    if coalesce(o.courier, '') = '' or coalesce(o.tracking_no, '') = '' then out := out || 'tracking_no'::text; end if;
  end if;
  return out;
end $$;

-- history and updated_at
create or replace function orders_touch() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
begin
  new.updated_at := now();
  if new.step is distinct from old.step then
    insert into order_history (order_id, from_step, to_step, actor, note)
    values (new.id, old.step, new.step, auth.uid(), coalesce(nullif(current_setting('app.note', true), ''), ''));
  end if;
  return new;
end $$;
create trigger orders_touch before update on orders for each row execute function orders_touch();

create or replace function new_setup_token() returns text
language sql volatile set search_path = aiqr, public, extensions as $$
  select replace(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=', '')
$$;

create or replace function confirm_order(p_order uuid, p_amount int, p_ref text, p_trial boolean) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; pkg text; first_step text;
begin
  if staff_role() is distinct from 'admin' then raise exception 'admins only'; end if;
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

create or replace function claim_order(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare s text;
begin
  select step into s from orders where id = p_order;
  if not found then raise exception 'order not found'; end if;
  if not role_owns(staff_role(), s) then raise exception 'not your step'; end if;
  update orders set claimed_by = auth.uid() where id = p_order;
end $$;

create or replace function advance_order(p_order uuid, p_note text default '') returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; route text[]; idx int; nxt text; miss text[];
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.step in ('lead','closed','cancelled') or not role_owns(staff_role(), o.step) then raise exception 'not your step'; end if;
  miss := missing_items(p_order);
  if coalesce(array_length(miss, 1), 0) > 0 then raise exception 'missing: %', array_to_string(miss, ','); end if;
  if o.step = 'live' then nxt := 'closed';
  else
    route := route_for(o.package);
    idx := array_position(route, o.step);
    nxt := route[idx + 1];
  end if;
  perform set_config('app.note', coalesce(p_note, ''), true);
  update orders set step = nxt, step_entered_at = now(), claimed_by = null,
    live_at = case when nxt = 'live' then now() else live_at end,
    closed_at = case when nxt = 'closed' then now() else closed_at end
  where id = p_order;
  return nxt;
end $$;

create or replace function admin_move(p_order uuid, p_to text, p_note text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
begin
  if staff_role() is distinct from 'admin' then raise exception 'admins only'; end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then raise exception 'a note is required'; end if;
  if p_to not in ('lead','requirements','deployment','print','dispatch','live','closed','cancelled') then raise exception 'unknown step'; end if;
  perform set_config('app.note', p_note, true);
  update orders set step = p_to, step_entered_at = now(), claimed_by = null,
    live_at = case when p_to = 'live' then coalesce(live_at, now()) else live_at end,
    closed_at = case when p_to = 'closed' then now() else closed_at end,
    cancel_reason = case when p_to = 'cancelled' then p_note else cancel_reason end
  where id = p_order;
  if not found then raise exception 'order not found'; end if;
end $$;

-- Board cards: what each role sees. Filtered by role here; the view runs as its owner.
create or replace view board_cards as
select o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
  s.name as claimer_name, o.step_entered_at,
  round(extract(epoch from now() - o.step_entered_at) / 3600.0, 2) as waited_hours,
  (extract(epoch from now() - o.step_entered_at) / 3600.0) > coalesce((st.limits_hours ->> o.step)::numeric, 1e9) as overdue,
  coalesce(array_length(missing_items(o.id), 1), 0) as missing_count
from orders o
left join staff s on s.user_id = o.claimed_by
cross join settings st
where o.step not in ('lead','closed','cancelled') and role_owns(staff_role(), o.step);

create or replace view signups_view as
select o.id, o.order_no, o.shop, o.city, o.plan_choice, o.step, o.source, o.created_at
from orders o
where staff_role() in ('admin','onboarding');

create or replace view insights_signups as
select date_trunc('day', created_at at time zone 'Asia/Kolkata')::date as day,
  count(*) as signups,
  count(*) filter (where plan_choice = 'trial') as trials,
  count(*) filter (where plan_choice = 'basic') as basic,
  count(*) filter (where plan_choice = 'startup') as startup,
  count(*) filter (where plan_choice = 'enterprise') as enterprise
from orders
where staff_role() in ('admin','onboarding') and created_at > now() - interval '90 days'
group by 1;

create or replace view insights_screens as
select screen, count(*) as visitors
from page_events
where staff_role() in ('admin','onboarding') and at > now() - interval '30 days'
group by screen;

alter table orders enable row level security;
create policy orders_admin_read on orders for select to authenticated using (staff_role() = 'admin');

revoke all on board_cards, signups_view, insights_signups, insights_screens from anon;
grant select on board_cards, signups_view, insights_signups, insights_screens to authenticated;
revoke execute on function confirm_order(uuid,int,text,boolean), claim_order(uuid), advance_order(uuid,text), admin_move(uuid,text,text), missing_items(uuid) from anon, public;
grant execute on function confirm_order(uuid,int,text,boolean), claim_order(uuid), advance_order(uuid,text), admin_move(uuid,text,text), missing_items(uuid), staff_role(), route_for(text) to authenticated;
