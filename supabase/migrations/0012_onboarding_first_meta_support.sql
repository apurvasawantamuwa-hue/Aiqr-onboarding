-- Sir's flow (18/12/2026): every signup is checked first by the Onboarding team (role 'production');
-- Meta verification and Customer support become teams next to Mapping, WhatsApp and Website.
-- Printing starts only when Mapping, Meta and WhatsApp are done; Live also waits for Website and Customer support.
set search_path = aiqr, public, extensions;

alter table staff drop constraint staff_team_check;
alter table staff add constraint staff_team_check check (team in ('mapping','meta','whatsapp','website','support'));
alter table deploy_defs drop constraint deploy_defs_team_check;
alter table deploy_defs add constraint deploy_defs_team_check check (team in ('mapping','meta','whatsapp','website','support'));

update deploy_defs set team = 'meta' where key = 'wa_meta_verified';
update deploy_defs set label = 'Scratch card offers set (what the owner wants on the card)' where key = 'rewards_set';
-- Customer support does the education: tutorial video first, a call only if the owner asks
insert into deploy_defs (package, team, key, label, trial_only, sort)
select p, 'support', k, l, false, s
from unnest(array['basic','startup','enterprise']) p,
  (values ('cs_tutorial_sent', 'Tutorial video sent to the owner', 31),
          ('cs_owner_ready', 'Owner can use AIQR (call done if they asked for one)', 32)) t(k, l, s);

-- Everyone outside Mapping only ticks their own tasks.
create or replace function is_specialist() returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select coalesce(staff_team() <> 'mapping', false)
$$;

-- Steps where a team may work. Customer support starts once the AIQR is set up.
create function team_works_at(p_team text, p_step text) returns boolean
language sql immutable as $$
  select case p_team
    when 'mapping' then p_step = 'deployment'
    when 'support' then p_step in ('trial','trial_ended','print','dispatch')
    else p_step not in ('lead','live','closed','cancelled') end
$$;

create or replace function can_see_order(p_order uuid) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select exists (select 1 from orders o where o.id = p_order and
    case when staff_role() = 'deployment' and is_specialist()
      then team_works_at(staff_team(), o.step)
           and exists (select 1 from tasks_of(o.id) t where t.team = staff_team() and not t.done)
      else role_owns(staff_role(), o.step) or (staff_role() = 'production' and o.step = 'trial') end)
$$;

create or replace function can_tick(p_order uuid, p_key text) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select staff_role() = 'admin' or (staff_role() = 'deployment' and exists (
    select 1 from orders o
    join deploy_defs d on d.package = o.package and d.key = p_key and (not d.trial_only or o.is_trial)
    where o.id = p_order and d.team = coalesce(staff_team(), 'mapping') and team_works_at(d.team, o.step)))
$$;

-- Deployment -> Print waits for Mapping, Meta and WhatsApp; Dispatch -> Live waits for every task.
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

-- Website signups (Basic or free trial) keep their details but wait as leads for the Onboarding team.
create or replace function start_basic(p_order uuid, p_setup jsonb, p_trial boolean default false) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  select * into o from orders where id = p_order for update;
  if not found or o.step <> 'lead' then raise exception 'not a lead'; end if;
  if p_trial then perform trial_allowed(p_order, o.phone); end if;
  begin
    update orders set trial_used = trial_used or p_trial,
      owner_name = coalesce(nullif(p_setup ->> 'name', ''), owner_name),
      setup_token = coalesce(setup_token, new_setup_token())
    where id = p_order;
  exception when unique_violation then raise exception 'trial already used';
  end;
  insert into order_setup (order_id, data) values (p_order, p_setup || jsonb_build_object('business_name', o.shop))
  on conflict (order_id) do update set data = order_setup.data || excluded.data;
  return (select setup_token from orders where id = p_order);
end $$;

-- Confirming keeps the upload code the website may still be using for the logo.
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
      setup_token = coalesce(setup_token, new_setup_token())
    where id = p_order;
  exception when unique_violation then raise exception 'trial already used';
  end;
  insert into order_setup (order_id, data)
  values (p_order, jsonb_build_object('name', o.owner_name, 'business_name', o.shop))
  on conflict (order_id) do nothing;
  return first_step;
end $$;
