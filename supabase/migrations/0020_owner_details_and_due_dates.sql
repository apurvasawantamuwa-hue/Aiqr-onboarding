-- Phase 2: GST and documents kept apart (Onboarding, Meta and admin only), and a due date on every order.
set search_path = aiqr, public, extensions;

-- Working days are Monday to Saturday, Indian time; a start on a Sunday counts from Monday 00:00.
create function add_working_days(p_from timestamptz, p_days int) returns timestamptz
language plpgsql immutable set search_path = aiqr, public, extensions as $$
declare t timestamp := p_from at time zone 'Asia/Kolkata'; n int := 0;
begin
  if extract(isodow from t) = 7 then t := date_trunc('day', t) + interval '1 day'; end if;
  while n < p_days loop
    t := t + interval '1 day';
    if extract(isodow from t) <> 7 then n := n + 1; end if;
  end loop;
  return t at time zone 'Asia/Kolkata';
end $$;

-- GST and documents
create function can_see_private(p_order uuid) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select can_see_order(p_order) and (coalesce(staff_role() in ('production','admin'), false) or coalesce(staff_team() = 'meta', false))
$$;

create table order_private (
  order_id uuid primary key references orders on delete cascade,
  gstin text,
  gst_name text,
  document text,
  updated_at timestamptz not null default now()
);
alter table order_private enable row level security;
create policy private_read on order_private for select using (can_see_private(order_id));
create policy private_insert on order_private for insert with check (can_see_order(order_id) and staff_role() in ('production','admin'));
create policy private_update on order_private for update using (can_see_order(order_id) and staff_role() in ('production','admin'))
  with check (can_see_order(order_id) and staff_role() in ('production','admin'));
grant select, insert, update on order_private to authenticated;

create function clean_private() returns trigger language plpgsql set search_path = aiqr, public, extensions as $$
begin
  new.gstin := nullif(upper(regexp_replace(coalesce(new.gstin, ''), '\s', '', 'g')), '');
  if new.gstin is not null and new.gstin !~ '^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$' then raise exception 'Check the GST number (15 characters)'; end if;
  new.gst_name := nullif(trim(coalesce(new.gst_name, '')), '');
  new.updated_at := now();
  return new;
end $$;
create trigger order_private_clean before insert or update on order_private for each row execute function clean_private();

-- document files: hidden from teams that cannot see private details
alter table order_files drop constraint order_files_kind_check;
alter table order_files add constraint order_files_kind_check
  check (kind in ('logo','banner','catalogue','menu','qr','stand_photo','invoice','proof','other','document'));
drop policy files_read on order_files;
create policy files_read on order_files for select using (can_see_order(order_id) and (kind <> 'document' or can_see_private(order_id)));

create or replace function can_see_path(p_name text) returns boolean
language plpgsql stable security definer set search_path = aiqr, public, extensions as $$
declare folder text := split_part(p_name, '/', 1);
begin
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  if split_part(p_name, '/', 2) like 'document-%' then return can_see_private(folder::uuid); end if;
  return can_see_order(folder::uuid);
end $$;

-- due dates: Basic and trials 1 working day; Startup and Enterprise due after 3, late after 4
alter table orders add column due_at timestamptz;
alter table orders add column late_at timestamptz;

create function set_due() returns trigger language plpgsql set search_path = aiqr, public, extensions as $$
declare start timestamptz;
begin
  if new.confirmed_at is not null and new.confirmed_at is distinct from old.confirmed_at then start := new.confirmed_at;
  elsif old.is_trial and not new.is_trial then start := now(); -- a trial that converts starts a new clock at the payment
  else return new; end if;
  if new.is_trial or new.package = 'basic' then
    new.due_at := add_working_days(start, 1); new.late_at := new.due_at;
  else
    new.due_at := add_working_days(start, 3); new.late_at := add_working_days(start, 4);
  end if;
  return new;
end $$;
create trigger orders_set_due before update on orders for each row execute function set_due();

update orders set
  due_at = add_working_days(confirmed_at, case when is_trial or package = 'basic' then 1 else 3 end),
  late_at = add_working_days(confirmed_at, case when is_trial or package = 'basic' then 1 else 4 end)
where confirmed_at is not null and step not in ('trial','trial_ended','print','dispatch','live','closed','cancelled');

create or replace view board_cards as
 SELECT o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
    s.name AS claimer_name, o.step_entered_at,
    round(EXTRACT(epoch FROM now() - o.step_entered_at) / 3600.0, 2) AS waited_hours,
    (EXTRACT(epoch FROM now() - o.step_entered_at) / 3600.0) > COALESCE((st.limits_hours ->> o.step)::numeric, '1000000000'::numeric) AS overdue,
    COALESCE(array_length(aiqr.missing_items(o.id), 1), 0) AS missing_count,
    o.plan_choice,
    COALESCE(( SELECT array_agg(DISTINCT t.team) FROM aiqr.order_tasks(o.id) t(team, key, label, done) WHERE NOT t.done), '{}'::text[]) AS open_teams,
    o.trial_ends_at,
    o.is_trial AND o.stand_paid_at IS NOT NULL AND o.stand_shipped_at IS NULL AS stand_due,
    ( SELECT p.name FROM aiqr.partners p WHERE p.kind = 'partner'::text AND ('partner:'::text || p.code) = o.source) AS partner_name,
    o.addons,
    o.due_at,
    o.late_at IS NOT NULL AND now() > o.late_at AND o.step <> ALL (ARRAY['trial','trial_ended','print','dispatch','live','closed','cancelled']) AS late
   FROM aiqr.orders o
     LEFT JOIN aiqr.staff s ON s.user_id = o.claimed_by
     CROSS JOIN aiqr.settings st
  WHERE (o.step <> ALL (ARRAY['closed'::text, 'cancelled'::text])) AND aiqr.can_see_order(o.id);
