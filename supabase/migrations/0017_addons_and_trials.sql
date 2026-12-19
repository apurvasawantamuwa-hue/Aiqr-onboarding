-- Add-ons (WebTara, Appointo, CrocoDial) on any package, and a free trial on every package.
-- A trial is always AIQR with Basic features; the chosen package and add-ons start after payment.
-- An add-on brings its own requirements and team tasks; WebTara is included in Enterprise. Partner links sell packages only.
set search_path = aiqr, public, extensions;

alter table orders add column addons text[] not null default '{}'
  constraint orders_addons_check check (addons <@ array['webtara','appointo','crocodial']);
grant select (addons) on orders to authenticated;

-- requirement_defs and deploy_defs: "package" now names a package or an add-on
alter table requirement_defs drop constraint requirement_defs_package_check;
alter table requirement_defs add constraint requirement_defs_package_check check (package in ('startup','enterprise','webtara','appointo','crocodial'));
alter table deploy_defs drop constraint deploy_defs_package_check;
alter table deploy_defs add constraint deploy_defs_package_check check (package in ('basic','startup','enterprise','webtara','appointo','crocodial'));

insert into requirement_defs (package, key, label, required, sort)
select 'webtara', key, label, required, sort from requirement_defs where package = 'enterprise'
  and key in ('site_about','site_services','site_photos','site_theme','agent_faq','agent_prices','agent_timings','seo_areas','seo_keywords','seo_competitors')
union all
select 'appointo', key, label, required, sort from requirement_defs where package = 'enterprise' and key in ('booking_services','booking_hours','booking_staff')
union all
select 'crocodial', 'dialer_number', 'Business number for the CrocoDial dialer', true, 100;

insert into deploy_defs (package, team, key, label, trial_only, sort) values
  ('webtara', 'website', 'site_live', 'WebTara website live with the business details', false, 101),
  ('webtara', 'website', 'site_agent', '24x7 AI sales agent live', false, 102),
  ('webtara', 'website', 'site_seo', 'SEO, AEO and GEO set up', false, 103),
  ('webtara', 'website', 'site_gmb', 'Listed on Google and Google Business Profile', false, 104),
  ('appointo', 'mapping', 'appointo_setup', 'Appointo appointments live (online and in-store)', false, 111),
  ('appointo', 'mapping', 'appointo_calls', 'Incoming call enquiries tracked in Appointo', false, 112),
  ('appointo', 'mapping', 'appointo_schedule', 'Automatic appointment schedules switched on', false, 113),
  ('crocodial', 'mapping', 'crocodial_setup', 'CrocoDial dialer set up on the business number', false, 121),
  ('crocodial', 'mapping', 'crocodial_test', 'Test call tracked in CrocoDial', false, 122);

-- Route: a trial is always Basic; otherwise requirements whenever the package or an add-on needs details.
drop function route_for(text, boolean);
create function route_for(p_package text, p_trial boolean default false, p_addons text[] default '{}') returns text[]
language sql immutable set search_path = aiqr, public, extensions as $$
  select case
    when p_trial then array['deployment','trial','trial_ended']
    when p_package = 'basic' and coalesce(cardinality(p_addons), 0) = 0 then array['deployment','print','dispatch','live']
    else array['requirements','deployment','print','dispatch','live'] end
$$;
grant execute on function route_for(text, boolean, text[]) to authenticated;

create or replace function tasks_of(p_order uuid) returns table(team text, key text, label text, done boolean)
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select d.team, d.key, d.label, coalesce(c.done, false)
  from orders o
  join deploy_defs d on (d.package = o.package or (d.package = any(o.addons) and not o.is_trial)) and (not d.trial_only or o.is_trial)
  left join deploy_checks c on c.order_id = o.id and c.key = d.key
  where o.id = p_order
  order by d.sort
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
      select coalesce(array_agg(x.key order by x.sort), '{}') into out from (
        select distinct on (d.key) d.key, d.sort
        from requirement_defs d
        left join requirement_items i on i.order_id = p_order and i.key = d.key
        where (d.package = o.package or d.package = any(o.addons)) and d.required and coalesce(i.status, 'pending') = 'pending'
        order by d.key, d.sort) x;
    end if;
    foreach k in array array['name','business_name','location','logo','delivery_address','pincode'] loop
      if coalesce(setup ->> k, '') = '' then out := out || k; end if;
    end loop;
    if o.step = 'deployment' then
      out := out || coalesce((select array_agg(t.key) from tasks_of(p_order) t
                              where t.team in ('mapping','meta','whatsapp') and not t.done), '{}');
      if not exists (select 1 from order_files f where f.order_id = p_order and f.kind = 'qr') then out := out || 'qr'::text; end if;
    end if;
  elsif o.step = 'print' then
    if not exists (select 1 from order_files f where f.order_id = p_order and f.kind = 'stand_photo') then out := out || 'stand_photo'::text; end if;
  elsif o.step = 'dispatch' then
    if coalesce(o.courier, '') = '' or coalesce(o.tracking_no, '') = '' then out := out || 'tracking_no'::text; end if;
    out := out || coalesce((select array_agg(t.key) from tasks_of(p_order) t where t.team <> 'mapping' and not t.done), '{}');
  end if;
  return out;
end $$;

create or replace function advance_order(p_order uuid, p_note text default '') returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; route text[]; idx int; nxt text; miss text[];
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.step in ('lead','closed','cancelled') or not role_owns(staff_role(), o.step) or is_specialist() then raise exception 'not your step'; end if;
  if o.step in ('trial','trial_ended') then raise exception 'use the trial actions'; end if;
  miss := missing_items(p_order);
  if coalesce(array_length(miss, 1), 0) > 0 then raise exception 'missing: %', array_to_string(miss, ','); end if;
  if o.step = 'live' then nxt := 'closed';
  else
    route := route_for(o.package, o.is_trial, o.addons);
    idx := array_position(route, o.step);
    nxt := route[idx + 1];
  end if;
  perform set_config('app.note', coalesce(p_note, ''), true);
  update orders set step = nxt, step_entered_at = now(), claimed_by = null,
    live_at = case when nxt = 'live' then now() else live_at end,
    closed_at = case when nxt = 'closed' then now() else closed_at end,
    trial_started_at = case when nxt = 'trial' then now() else trial_started_at end,
    trial_ends_at = case when nxt = 'trial' then now() + interval '15 days' else trial_ends_at end
  where id = p_order;
  return nxt;
end $$;

create or replace function admin_move(p_order uuid, p_to text, p_note text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if staff_role() is distinct from 'admin' then raise exception 'admins only'; end if;
  if char_length(coalesce(trim(p_note), '')) < 3 then raise exception 'a note is required'; end if;
  if p_to not in ('lead','requirements','deployment','trial','trial_ended','print','dispatch','live','closed','cancelled') then raise exception 'unknown step'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if p_to = 'lead' or (o.step = 'lead' and p_to <> 'cancelled') then raise exception 'confirm the order first'; end if;
  if p_to not in ('closed','cancelled') and not (p_to = any(route_for(o.package, o.is_trial, o.addons))) then raise exception 'not on this package''s route'; end if;
  perform set_config('app.note', p_note, true);
  update orders set step = p_to, step_entered_at = now(), claimed_by = null,
    live_at = case when p_to = 'live' then coalesce(live_at, now()) else live_at end,
    closed_at = case when p_to = 'closed' then now() else closed_at end,
    cancel_reason = case when p_to = 'cancelled' then p_note else cancel_reason end,
    trial_started_at = case when p_to = 'trial' then coalesce(trial_started_at, now()) else trial_started_at end,
    trial_ends_at = case when p_to = 'trial' and (trial_ends_at is null or trial_ends_at <= now())
                         then now() + interval '15 days' else trial_ends_at end
  where id = p_order;
end $$;

-- Confirm: the team may pick the package and add-ons on the call. A trial runs as Basic; the chosen add-ons wait for payment.
drop function confirm_order(uuid, int, text, boolean);
create function confirm_order(p_order uuid, p_amount int, p_ref text, p_trial boolean, p_package text default null, p_addons text[] default null) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; want text; pkg text; adds text[]; first_step text; price int;
begin
  if staff_role() is null or staff_role() not in ('admin','production') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.step <> 'lead' then raise exception 'order is already confirmed'; end if;
  if p_trial then perform trial_allowed(p_order, o.phone); end if;
  want := coalesce(p_package, case when o.plan_choice in ('basic','startup','enterprise') then o.plan_choice
                                   else coalesce(nullif(o.roi ->> 'plan', ''), 'basic') end);
  if want not in ('basic','startup','enterprise') then want := 'basic'; end if;
  pkg := case when p_trial then 'basic' else want end;
  adds := array(select distinct a from unnest(coalesce(p_addons, o.addons)) a order by a);
  if want = 'enterprise' and 'webtara' = any(adds) then raise exception 'webtara is included in enterprise'; end if;
  if o.source like 'partner:%' then
    if cardinality(adds) > 0 then raise exception 'partner links sell packages only'; end if;
    price := partner_price_for(o.source, want);
    if price is null then raise exception 'partner does not sell this package'; end if;
    if not p_trial and coalesce(p_amount, 0) <> price then raise exception 'partner price is %', price; end if;
  end if;
  first_step := (route_for(pkg, p_trial, adds))[1];
  perform set_config('app.note', case when p_trial then 'confirmed as trial' else 'confirmed, paid ' || coalesce(p_amount, 0) end, true);
  begin
    update orders set
      package = pkg, addons = adds, is_trial = p_trial, trial_used = trial_used or p_trial,
      step = first_step, step_entered_at = now(), confirmed_at = now(),
      payment_status = case when coalesce(p_amount, 0) > 0 then 'paid' else 'none' end,
      payment_amount = nullif(p_amount, 0), payment_ref = nullif(p_ref, ''),
      setup_token = coalesce(setup_token, new_setup_token())
    where id = p_order;
  exception when unique_violation then raise exception 'trial already used';
  end;
  insert into order_setup (order_id, data)
  values (p_order, jsonb_build_object('name', o.owner_name, 'business_name', o.shop))
  on conflict (order_id) do nothing;
  return first_step;
end $$;
revoke execute on function confirm_order(uuid, int, text, boolean, text, text[]) from public, anon;
grant execute on function confirm_order(uuid, int, text, boolean, text, text[]) to authenticated;

-- Trial payment: Basic with no add-ons goes to print; a bigger package or any add-on first collects its details.
drop function record_trial_payment(uuid, text, int, text);
create function record_trial_payment(p_order uuid, p_package text, p_amount int, p_ref text, p_addons text[] default null) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; nxt text; price int; adds text[];
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step not in ('trial','trial_ended') then raise exception 'not a trial'; end if;
  if p_package is null or p_package not in ('basic','startup','enterprise') then raise exception 'unknown package'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'amount is required'; end if;
  adds := array(select distinct a from unnest(coalesce(p_addons, o.addons)) a where not (p_package = 'enterprise' and a = 'webtara') order by a);
  if o.source like 'partner:%' then
    if cardinality(adds) > 0 then raise exception 'partner links sell packages only'; end if;
    price := partner_price_for(o.source, p_package);
    if price is null then raise exception 'partner does not sell this package'; end if;
    if p_amount <> price then raise exception 'partner price is %', price; end if;
  end if;
  nxt := case when p_package <> 'basic' or cardinality(adds) > 0 then 'requirements'
              when o.stand_shipped_at is not null then 'dispatch'
              else 'print' end;
  perform set_config('app.note', 'trial converted, paid ' || p_amount
    || case when nxt = 'dispatch' then ' (stand with AIQR already shipped)' else '' end, true);
  update orders set package = p_package, is_trial = false, step = nxt, step_entered_at = now(), claimed_by = null,
    payment_status = 'paid', payment_amount = p_amount, payment_ref = nullif(p_ref, ''),
    addons = adds
  where id = p_order;
  if nxt = 'requirements' then
    delete from deploy_checks where order_id = p_order and key = 'requirements_applied';
  end if;
  return nxt;
end $$;
revoke execute on function record_trial_payment(uuid, text, int, text, text[]) from public, anon;
grant execute on function record_trial_payment(uuid, text, int, text, text[]) to authenticated;

create or replace view board_cards as
select o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
  s.name as claimer_name, o.step_entered_at,
  round(extract(epoch from now() - o.step_entered_at) / 3600.0, 2) as waited_hours,
  (extract(epoch from now() - o.step_entered_at) / 3600.0) > coalesce((st.limits_hours ->> o.step)::numeric, 1e9) as overdue,
  coalesce(array_length(missing_items(o.id), 1), 0) as missing_count,
  o.plan_choice,
  coalesce((select array_agg(distinct t.team) from order_tasks(o.id) t where not t.done), '{}') as open_teams,
  o.trial_ends_at,
  (o.is_trial and o.stand_paid_at is not null and o.stand_shipped_at is null) as stand_due,
  (select p.name from partners p where p.kind = 'partner' and 'partner:' || p.code = o.source) as partner_name,
  o.addons
from orders o
left join staff s on s.user_id = o.claimed_by
cross join settings st
where o.step not in ('closed','cancelled') and can_see_order(o.id);
