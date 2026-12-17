-- Free trial on Basic features (no stand) and Mapping / WhatsApp / Website teams inside Deployment.
-- Spec: docs/superpowers/specs/2026-12-17-trial-and-deployment-teams-design.md
set search_path = aiqr, public, extensions;

-- ===== Steps, routes, task lists (plan task 2) =====

alter table staff add column team text check (team in ('mapping','whatsapp','website'));
alter table orders
  add column trial_used boolean not null default false,
  add column trial_started_at timestamptz,
  add column trial_ends_at timestamptz;
grant select (trial_used, trial_started_at, trial_ends_at) on orders to authenticated;
-- one free trial per phone, even when two signups race
create unique index orders_one_trial_per_phone on orders (phone) where trial_used;

alter table orders drop constraint orders_step_check;
alter table orders add constraint orders_step_check
  check (step in ('lead','requirements','deployment','trial','trial_ended','print','dispatch','live','closed','cancelled'));

drop function route_for(text);
create function route_for(p_package text, p_trial boolean default false) returns text[]
language sql immutable as $$
  select case
    when p_trial then array['deployment','trial','trial_ended']
    when p_package = 'basic' then array['deployment','print','dispatch','live']
    else array['requirements','deployment','print','dispatch','live'] end
$$;
grant execute on function route_for(text, boolean) to authenticated;

create or replace function role_owns(p_role text, p_step text) returns boolean
language sql immutable as $$
  select case p_role
    when 'admin' then true
    when 'production' then p_step in ('lead','trial_ended','requirements')
    when 'deployment' then p_step in ('deployment','trial')
    when 'dispatch' then p_step in ('print','dispatch')
    else false end
$$;

-- Deployment tasks per package and team (replaces the fixed five-key list).
create table deploy_defs (
  package text not null check (package in ('basic','startup','enterprise')),
  team text not null check (team in ('mapping','whatsapp','website')),
  key text not null,
  label text not null,
  trial_only boolean not null default false,
  sort int not null,
  primary key (package, key)
);
alter table deploy_defs enable row level security;
create policy deploy_defs_read on deploy_defs for select to authenticated using (staff_role() is not null);
grant select on deploy_defs to authenticated;

with mapping(key, label, sort) as (values
  ('store_created', 'Store page created', 1),
  ('content_added', 'Logo, links and catalogue added', 2),
  ('rewards_set', 'Rewards set', 3),
  ('requirements_applied', 'Production requirements applied', 4),
  ('qr_tested', 'QR test scan done', 5)
), whatsapp(key, label, sort) as (values
  ('wa_meta_verified', 'Meta business verification done', 11),
  ('wa_number_live', 'Number connected, display name approved', 12),
  ('wa_pack_active', 'Message pack active', 13),
  ('wa_templates', 'Message templates approved', 14)
), website(key, label, sort) as (values
  ('site_domain', 'Domain connected with hosting', 21),
  ('site_live', 'WebTara website live with industry theme', 22),
  ('site_seo', 'SEO, AEO and GEO set up', 23),
  ('site_agent', '24x7 AI sales agent live', 24),
  ('site_booking', 'Appointment booking live', 25)
)
insert into deploy_defs (package, team, key, label, trial_only, sort)
select p, 'mapping', key, label, false, sort from mapping, unnest(array['basic','startup','enterprise']) p
union all select 'basic', 'mapping', 'qr_sent', 'QR sent to owner on WhatsApp', true, 6
union all select p, 'whatsapp', key, label, false, sort from whatsapp, unnest(array['startup','enterprise']) p
union all select 'enterprise', 'website', key, label, false, sort from website;

alter table deploy_checks drop constraint deploy_checks_key_check;

-- Tasks that apply to an order: its package's defs, plus trial-only ones while on a trial. Internal.
create function tasks_of(p_order uuid) returns table(team text, key text, label text, done boolean)
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select d.team, d.key, d.label, coalesce(c.done, false)
  from orders o
  join deploy_defs d on d.package = o.package and (not d.trial_only or o.is_trial)
  left join deploy_checks c on c.order_id = o.id and c.key = d.key
  where o.id = p_order
  order by d.sort
$$;
revoke execute on function tasks_of(uuid) from public, anon, authenticated;

-- The drawer checklist for staff who can see the order.
create function order_tasks(p_order uuid) returns table(team text, key text, label text, done boolean)
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select * from tasks_of(p_order) where can_see_order(p_order)
$$;
revoke execute on function order_tasks(uuid) from public, anon;
grant execute on function order_tasks(uuid) to authenticated;

-- ===== Team visibility, ticking, Deployment and Live gates (plan task 3) =====

create function staff_team() returns text
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select team from staff where user_id = auth.uid() and active
$$;
revoke execute on function staff_team() from public, anon;
grant execute on function staff_team() to authenticated;

-- WhatsApp and Website members see orders with open work for their team, at any step;
-- everyone else sees the steps their role owns. Untagged Deployment members act as Mapping.
create or replace function can_see_order(p_order uuid) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select exists (select 1 from orders o where o.id = p_order and
    case when staff_role() = 'deployment' and staff_team() in ('whatsapp','website')
      then o.step not in ('lead','closed','cancelled')
           and exists (select 1 from tasks_of(o.id) t where t.team = staff_team() and not t.done)
      else role_owns(staff_role(), o.step) or (staff_role() = 'production' and o.step = 'trial') end)
$$;

drop policy orders_team_read on orders;
create policy orders_team_read on orders for select to authenticated
  using (staff_role() <> 'admin' and can_see_order(id));

-- Who may tick a task: admin always; Deployment members only their own team's tasks.
-- Mapping ticks while the order is in Deployment; WhatsApp and Website keep working after it moves on.
create function can_tick(p_order uuid, p_key text) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select staff_role() = 'admin' or (staff_role() = 'deployment' and exists (
    select 1 from orders o
    join deploy_defs d on d.package = o.package and d.key = p_key and (not d.trial_only or o.is_trial)
    where o.id = p_order and d.team = coalesce(staff_team(), 'mapping')
      and case when d.team = 'mapping' then o.step = 'deployment' else o.step not in ('lead','closed','cancelled') end))
$$;
revoke execute on function can_tick(uuid, text) from public, anon;
grant execute on function can_tick(uuid, text) to authenticated;

drop policy checks_write on deploy_checks;
create policy checks_insert on deploy_checks for insert to authenticated
  with check (can_tick(order_id, key));
create policy checks_update on deploy_checks for update to authenticated
  using (can_tick(order_id, key) and can_see_order(order_id)) with check (can_tick(order_id, key));
create policy checks_delete on deploy_checks for delete to authenticated
  using (can_tick(order_id, key) and can_see_order(order_id));

-- 6. WhatsApp and Website members only tick their tasks: no owner details, files or step moves.
create function is_specialist() returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select coalesce(staff_team() in ('whatsapp','website'), false)
$$;
revoke execute on function is_specialist() from public, anon;
grant execute on function is_specialist() to authenticated;
drop policy setup_write on order_setup;
create policy setup_write on order_setup for update to authenticated
  using (can_see_order(order_id) and not is_specialist()) with check (can_see_order(order_id) and not is_specialist());
drop policy files_insert on order_files;
create policy files_insert on order_files for insert to authenticated with check (can_see_order(order_id) and not is_specialist());

create or replace function claim_order(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare s text;
begin
  select step into s from orders where id = p_order;
  if not found then raise exception 'order not found'; end if;
  if not role_owns(staff_role(), s) or is_specialist() then raise exception 'not your step'; end if;
  update orders set claimed_by = auth.uid() where id = p_order;
end $$;

-- Deployment waits for Mapping tasks only; Dispatch -> Live waits for WhatsApp and Website tasks too.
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
      out := out || coalesce((select array_agg(t.key) from tasks_of(p_order) t where t.team = 'mapping' and not t.done), '{}');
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

-- Boards: what each person may see, plus which teams still have work and when a trial ends.
create or replace view board_cards as
select o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
  s.name as claimer_name, o.step_entered_at,
  round(extract(epoch from now() - o.step_entered_at) / 3600.0, 2) as waited_hours,
  (extract(epoch from now() - o.step_entered_at) / 3600.0) > coalesce((st.limits_hours ->> o.step)::numeric, 1e9) as overdue,
  coalesce(array_length(missing_items(o.id), 1), 0) as missing_count,
  o.plan_choice,
  coalesce((select array_agg(distinct t.team) from order_tasks(o.id) t where not t.done), '{}') as open_teams,
  o.trial_ends_at
from orders o
left join staff s on s.user_id = o.claimed_by
cross join settings st
where o.step not in ('closed','cancelled') and can_see_order(o.id);

-- ===== Trial lifecycle (plan task 4) =====

-- Internal: a trial needs the switch on and a phone number that never had one.
create function trial_allowed(p_order uuid, p_phone text) returns void
language plpgsql stable security definer set search_path = aiqr, public, extensions as $$
begin
  if not (select trial_production from settings where id = 1) then raise exception 'trial production is off'; end if;
  if exists (select 1 from orders where phone = p_phone and trial_used and id <> p_order) then raise exception 'trial already used'; end if;
end $$;
revoke execute on function trial_allowed(uuid, text) from public, anon, authenticated;

-- Basic or free trial from the website: service role only (the intake function).
drop function start_basic(uuid, jsonb);
create function start_basic(p_order uuid, p_setup jsonb, p_trial boolean default false) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; first_step text := (route_for('basic', p_trial))[1];
begin
  select * into o from orders where id = p_order for update;
  if not found or o.step <> 'lead' then raise exception 'not a lead'; end if;
  if p_trial then perform trial_allowed(p_order, o.phone); end if;
  perform set_config('app.note', case when p_trial then 'Free trial from the website: details complete'
                                      else 'Basic from the website: details complete' end, true);
  begin
    update orders set package = 'basic', is_trial = p_trial, trial_used = trial_used or p_trial,
      owner_name = coalesce(nullif(p_setup ->> 'name', ''), owner_name),
      step = first_step, step_entered_at = now(), confirmed_at = now(), setup_token = new_setup_token()
    where id = p_order;
  exception when unique_violation then raise exception 'trial already used';
  end;
  insert into order_setup (order_id, data) values (p_order, p_setup || jsonb_build_object('business_name', o.shop))
  on conflict (order_id) do update set data = order_setup.data || excluded.data;
  return (select setup_token from orders where id = p_order);
end $$;
revoke execute on function start_basic(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function start_basic(uuid, jsonb, boolean) to service_role;

-- Production confirms a lead: paid as its package, or as a Basic-features trial.
create or replace function confirm_order(p_order uuid, p_amount int, p_ref text, p_trial boolean) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; pkg text; first_step text;
begin
  if staff_role() is null or staff_role() not in ('admin','production') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'order not found'; end if;
  if o.step <> 'lead' then raise exception 'order is already confirmed'; end if;
  if p_trial then perform trial_allowed(p_order, o.phone); end if;
  pkg := case when p_trial then 'basic'
              when o.plan_choice in ('basic','startup','enterprise') then o.plan_choice
              else coalesce(nullif(o.roi ->> 'plan', ''), 'basic') end;
  if pkg not in ('basic','startup','enterprise') then pkg := 'basic'; end if;
  first_step := (route_for(pkg, p_trial))[1];
  perform set_config('app.note', case when p_trial then 'confirmed as trial' else 'confirmed, paid ' || coalesce(p_amount, 0) end, true);
  begin
    update orders set
      package = pkg, is_trial = p_trial, trial_used = trial_used or p_trial,
      step = first_step, step_entered_at = now(), confirmed_at = now(),
      payment_status = case when coalesce(p_amount, 0) > 0 then 'paid' else 'none' end,
      payment_amount = nullif(p_amount, 0), payment_ref = nullif(p_ref, ''),
      setup_token = new_setup_token()
    where id = p_order;
  exception when unique_violation then raise exception 'trial already used';
  end;
  insert into order_setup (order_id, data)
  values (p_order, jsonb_build_object('name', o.owner_name, 'business_name', o.shop))
  on conflict (order_id) do nothing;
  return first_step;
end $$;

-- Moving into On trial starts the 15 days; trial steps move only through the trial actions.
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
    route := route_for(o.package, o.is_trial);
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

-- Deployment: AIQR reached 100 customers, so the trial ends early.
create function end_trial(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if staff_role() is null or staff_role() not in ('deployment','admin') or is_specialist() then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step <> 'trial' then raise exception 'not on trial'; end if;
  perform set_config('app.note', '100 customers reached', true);
  update orders set step = 'trial_ended', step_entered_at = now(), claimed_by = null where id = p_order;
end $$;

-- Production: the trial owner paid. Basic goes to print (the stand comes with Basic);
-- Startup and Enterprise go to requirements, and Mapping re-applies them.
create function record_trial_payment(p_order uuid, p_package text, p_amount int, p_ref text) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; nxt text;
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step not in ('trial','trial_ended') then raise exception 'not a trial'; end if;
  if p_package is null or p_package not in ('basic','startup','enterprise') then raise exception 'unknown package'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'amount is required'; end if;
  nxt := case when p_package = 'basic' then 'print' else 'requirements' end;
  perform set_config('app.note', 'trial converted, paid ' || p_amount, true);
  update orders set package = p_package, is_trial = false, step = nxt, step_entered_at = now(), claimed_by = null,
    payment_status = 'paid', payment_amount = p_amount, payment_ref = nullif(p_ref, '')
  where id = p_order;
  if p_package <> 'basic' then
    delete from deploy_checks where order_id = p_order and key = 'requirements_applied';
  end if;
  return nxt;
end $$;

-- Production: the trial owner did not pay. AIQR has already switched itself off.
create function close_trial_unpaid(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step not in ('trial','trial_ended') then raise exception 'not a trial'; end if;
  perform set_config('app.note', 'Trial ended, not paid', true);
  update orders set step = 'closed', step_entered_at = now(), closed_at = now(), claimed_by = null where id = p_order;
end $$;

revoke execute on function end_trial(uuid), record_trial_payment(uuid, text, int, text), close_trial_unpaid(uuid) from public, anon;
grant execute on function end_trial(uuid), record_trial_payment(uuid, text, int, text), close_trial_unpaid(uuid) to authenticated;

-- Admin moves know the trial steps, so a closed unpaid trial can come back to Trial ended.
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
  if p_to not in ('closed','cancelled') and not (p_to = any(route_for(o.package, o.is_trial))) then raise exception 'not on this package''s route'; end if;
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

-- Every 15 minutes: overdue alerts, trials past 15 days move to Trial ended, live orders close after 7 days.
create or replace function scan_overdue() returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare st settings;
begin
  select * into st from settings where id = 1;
  if switch_on('red_flags') then
    insert into outbox (kind, order_id, payload, status)
    select 'overdue', o.id, jsonb_build_object('order_no', o.order_no, 'shop', o.shop, 'step', o.step,
             'hours', round(extract(epoch from now() - o.step_entered_at) / 3600.0)), 'pending'
    from orders o
    where o.step in ('requirements','deployment','trial_ended','print','dispatch')
      and extract(epoch from now() - o.step_entered_at) / 3600.0 > coalesce((st.limits_hours ->> o.step)::numeric, 1e9)
      and not exists (select 1 from outbox x where x.order_id = o.id and x.kind = 'overdue' and x.payload ->> 'step' = o.step and x.created_at >= o.step_entered_at);
  end if;
  perform set_config('app.note', 'trial over: 15 days', true);
  update orders set step = 'trial_ended', step_entered_at = now(), claimed_by = null
  where step = 'trial' and trial_ends_at < now();
  perform set_config('app.note', 'auto-closed 7 days after live', true);
  update orders set step = 'closed', closed_at = now()
  where step = 'live' and coalesce(live_at, step_entered_at) < now() - interval '7 days';
end $$;
revoke execute on function scan_overdue() from public, anon, authenticated;

-- Trial ended turns overdue after 48 hours, like the other columns.
alter table settings alter column limits_hours set default '{"requirements":48,"deployment":24,"trial_ended":48,"print":24,"dispatch":72,"live":168}';
update settings set limits_hours = limits_hours || '{"trial_ended":48}' where not limits_hours ? 'trial_ended';

-- 2. Trial moves are internal: no WhatsApp to the owner. A trial ending raises a 'trial_ended' alert instead
-- (an n8n route for it is still to be added; until then it is kept in the outbox for the admin view).
create or replace function orders_step_events() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare wa text := case when switch_on('whatsapp') then 'pending' else 'skipped' end;
begin
  if new.step is distinct from old.step then
    if old.step = 'lead' and new.step not in ('closed','cancelled') then
      insert into outbox (kind, order_id, payload, status)
      values ('welcome', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang), wa);
    end if;
    if new.step = 'trial_ended' then
      insert into outbox (kind, order_id, payload, status)
      values ('trial_ended', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop,
              'reason', nullif(current_setting('app.note', true), '')), case when switch_on('red_flags') then 'pending' else 'skipped' end);
    elsif not (new.step = 'trial' or (old.step in ('trial','trial_ended') and new.step = 'closed')) then
      insert into outbox (kind, order_id, payload, status)
      values ('step_changed', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang,
              'from_step', old.step, 'to_step', new.step, 'courier', new.courier, 'tracking_no', new.tracking_no), wa);
    end if;
  elsif new.tracking_no is distinct from old.tracking_no and coalesce(new.tracking_no, '') <> '' then
    -- dispatch entered the tracking number: the owner gets it before delivery
    insert into outbox (kind, order_id, payload, status)
    values ('shipped', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang,
            'courier', new.courier, 'tracking_no', new.tracking_no), wa);
  end if;
  return new;
end $$;
