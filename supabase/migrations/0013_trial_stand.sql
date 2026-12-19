-- Optional Rs 199 stand for free-trial owners: the Onboarding team records the payment,
-- Dispatch prints and ships the stand (with the AIQR print) while the order stays On trial.
set search_path = aiqr, public, extensions;

alter table orders add column stand_ref text, add column stand_paid_at timestamptz, add column stand_shipped_at timestamptz;
-- teams see whether the stand is bought and shipped; the payment reference stays admin-only like payment_ref
grant select (stand_paid_at, stand_shipped_at) on orders to authenticated;

-- Onboarding: the owner paid Rs 199 for the stand, on the lead or during the trial.
create function record_trial_stand(p_order uuid, p_ref text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if coalesce(staff_role(), '') not in ('production','admin') then raise exception 'not your step'; end if;
  if coalesce(trim(p_ref), '') = '' then raise exception 'payment reference is required'; end if;
  select * into o from orders where id = p_order for update;
  if not found or not ((o.step = 'lead' and o.plan_choice = 'trial') or (o.is_trial and o.step in ('trial','trial_ended'))) then
    raise exception 'not a trial'; end if;
  if o.stand_paid_at is not null then raise exception 'stand already bought'; end if;
  update orders set stand_paid_at = now(), stand_ref = trim(p_ref) where id = p_order;
end $$;
revoke execute on function record_trial_stand(uuid, text) from public, anon;
grant execute on function record_trial_stand(uuid, text) to authenticated;

-- Dispatch also sees a trial order whose paid stand has not shipped yet.
create or replace function can_see_order(p_order uuid) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select exists (select 1 from orders o where o.id = p_order and
    case when staff_role() = 'deployment' and is_specialist()
      then team_works_at(staff_team(), o.step)
           and exists (select 1 from tasks_of(o.id) t where t.team = staff_team() and not t.done)
      else role_owns(staff_role(), o.step) or (staff_role() = 'production' and o.step = 'trial')
        or (staff_role() = 'dispatch' and o.is_trial and o.step in ('trial','trial_ended')
            and o.stand_paid_at is not null and o.stand_shipped_at is null) end)
$$;

-- Courier and tracking: at the Dispatch step as before, or for a trial stand (photo and tracking required, then it counts as shipped).
create or replace function set_dispatch(p_order uuid, p_courier text, p_tracking text) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if coalesce(staff_role(), '') not in ('dispatch','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if found and o.step = 'dispatch' then
    update orders set courier = nullif(trim(p_courier), ''), tracking_no = nullif(trim(p_tracking), '') where id = p_order;
  elsif found and o.is_trial and o.step in ('trial','trial_ended') and o.stand_paid_at is not null and o.stand_shipped_at is null then
    if not exists (select 1 from order_files f where f.order_id = p_order and f.kind = 'stand_photo') then raise exception 'missing: stand_photo'; end if;
    if coalesce(trim(p_courier), '') = '' or coalesce(trim(p_tracking), '') = '' then raise exception 'missing: tracking_no'; end if;
    update orders set courier = trim(p_courier), tracking_no = trim(p_tracking), stand_shipped_at = now() where id = p_order;
  else
    raise exception 'not your step';
  end if;
end $$;

-- A paid stand must ship before the trial can be closed unpaid (the owner keeps the stand).
create or replace function close_trial_unpaid(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step not in ('trial','trial_ended') then raise exception 'not a trial'; end if;
  if o.stand_paid_at is not null and o.stand_shipped_at is null then raise exception 'ship the stand first'; end if;
  perform set_config('app.note', 'Trial ended, not paid', true);
  update orders set step = 'closed', step_entered_at = now(), closed_at = now(), claimed_by = null where id = p_order;
end $$;

create or replace view board_cards as
select o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
  s.name as claimer_name, o.step_entered_at,
  round(extract(epoch from now() - o.step_entered_at) / 3600.0, 2) as waited_hours,
  (extract(epoch from now() - o.step_entered_at) / 3600.0) > coalesce((st.limits_hours ->> o.step)::numeric, 1e9) as overdue,
  coalesce(array_length(missing_items(o.id), 1), 0) as missing_count,
  o.plan_choice,
  coalesce((select array_agg(distinct t.team) from order_tasks(o.id) t where not t.done), '{}') as open_teams,
  o.trial_ends_at,
  (o.is_trial and o.stand_paid_at is not null and o.stand_shipped_at is null) as stand_due
from orders o
left join staff s on s.user_id = o.claimed_by
cross join settings st
where o.step not in ('closed','cancelled') and can_see_order(o.id);
