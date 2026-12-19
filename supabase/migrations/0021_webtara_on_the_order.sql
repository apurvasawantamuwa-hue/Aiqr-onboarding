-- Phase 3: WebTara on the order. AIQR hands the customer to WebTara and shows progress; it never builds.
-- Messages for WebTara wait in outbox (kind webtara_handover / webtara_start) until a sender is set up.
set search_path = aiqr, public, extensions;

alter table orders add column webtara_status text check (webtara_status in
  ('waiting_form','form_received','photos_received','ready_to_build','building','preview_ready','live'));
alter table orders add column webtara_preview text;
alter table orders add column webtara_panel text;
grant select (webtara_status, webtara_preview, webtara_panel) on orders to authenticated;

-- A paid order with the WebTara add-on, or any paid Enterprise order. A trial runs as Basic: no WebTara.
create function has_webtara(o orders) returns boolean language sql immutable as $$
  select not o.is_trial and ('webtara' = any(coalesce(o.addons, '{}')) or o.package = 'enterprise')
$$;

create function set_webtara() returns trigger language plpgsql set search_path = aiqr, public, extensions as $$
begin
  if new.webtara_status is null and has_webtara(new)
     and ((new.confirmed_at is not null and new.confirmed_at is distinct from old.confirmed_at) or (old.is_trial and not new.is_trial)) then
    new.webtara_status := 'waiting_form';
  end if;
  return new;
end $$;
create trigger orders_webtara before update on orders for each row execute function set_webtara();

update orders o set webtara_status = 'waiting_form'
where o.confirmed_at is not null and o.step not in ('closed','cancelled') and has_webtara(o);

create function webtara_label(p text) returns text language sql immutable as $$
  select case p when 'waiting_form' then 'Waiting for form' when 'form_received' then 'Form received'
    when 'photos_received' then 'Photos received' when 'ready_to_build' then 'Ready to build'
    when 'building' then 'Building' when 'preview_ready' then 'Preview ready' when 'live' then 'Live' end
$$;

-- Shared checks: the caller may see the order and the order has WebTara.
create function webtara_order(p_order uuid) returns orders
language plpgsql stable security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if not can_see_order(p_order) then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order;
  if o.webtara_status is null then raise exception 'This order has no WebTara'; end if;
  return o;
end $$;

create function webtara_handover(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; s jsonb;
begin
  if not coalesce(staff_role() in ('production','admin') or staff_team() = 'website', false) then raise exception 'not your step'; end if;
  o := webtara_order(p_order);
  select coalesce(data, '{}') into s from order_setup where order_id = p_order;
  s := coalesce(s, '{}');
  insert into outbox (kind, order_id, payload) values ('webtara_handover', p_order, jsonb_build_object(
    'client_id', o.order_no, 'business_name', coalesce(nullif(s ->> 'business_name', ''), o.shop),
    'owner_name', coalesce(nullif(s ->> 'name', ''), o.owner_name), 'phone', o.phone,
    'email', s ->> 'email', 'whatsapp', s ->> 'whatsapp', 'category', o.roi ->> 'category',
    'address', s ->> 'delivery_address', 'location', s ->> 'location', 'language', o.lang,
    'source', o.source, 'package', o.package, 'addons', to_jsonb(o.addons)));
  insert into order_history (order_id, from_step, to_step, actor, note) values (p_order, o.step, o.step, auth.uid(), 'Sent to WebTara');
end $$;

create function webtara_update(p_order uuid, p_status text default null, p_preview text default null, p_panel text default null) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; err text;
begin
  if not coalesce(staff_role() = 'admin' or staff_team() = 'website', false) then raise exception 'not your step'; end if; -- no team gives null: coalesce or it slips through
  o := webtara_order(p_order);
  if p_status is not null and webtara_label(p_status) is null then raise exception 'Unknown WebTara status'; end if;
  if p_preview is not null then err := deliverable_error('link', p_preview, null); if err is not null then raise exception '%', err; end if; end if;
  if p_panel is not null then err := deliverable_error('link', p_panel, null); if err is not null then raise exception '%', err; end if; end if;
  update orders set webtara_status = coalesce(p_status, webtara_status), webtara_preview = coalesce(trim(p_preview), webtara_preview),
    webtara_panel = coalesce(trim(p_panel), webtara_panel) where id = p_order;
  insert into order_history (order_id, from_step, to_step, actor, note)
  select p_order, o.step, o.step, auth.uid(), n from unnest(array[
    case when p_status is not null and p_status <> o.webtara_status then 'WebTara: ' || webtara_label(p_status) end,
    case when p_preview is not null then 'WebTara preview link added' end,
    case when p_panel is not null then 'WebTara owner panel link added' end]) n where n is not null;
end $$;

create function webtara_start(p_order uuid) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders;
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  o := webtara_order(p_order);
  if o.webtara_status not in ('waiting_form','form_received','photos_received') then raise exception 'Building has already started'; end if;
  update orders set webtara_status = 'ready_to_build' where id = p_order;
  insert into outbox (kind, order_id, payload) values ('webtara_start', p_order, jsonb_build_object('client_id', o.order_no));
  insert into order_history (order_id, from_step, to_step, actor, note) values (p_order, o.step, o.step, auth.uid(), 'Start building sent to WebTara');
end $$;

revoke execute on function webtara_order(uuid), webtara_handover(uuid), webtara_update(uuid, text, text, text), webtara_start(uuid) from public, anon;
grant execute on function webtara_handover(uuid), webtara_update(uuid, text, text, text), webtara_start(uuid) to authenticated;

-- Brochure PDFs: the Website team may upload them (other specialists still upload nothing).
alter table order_files drop constraint order_files_kind_check;
alter table order_files add constraint order_files_kind_check
  check (kind in ('logo','banner','catalogue','menu','qr','stand_photo','invoice','proof','other','document','brochure'));
drop policy files_insert on order_files;
create policy files_insert on order_files for insert with check (can_see_order(order_id)
  and (not is_specialist() or (kind = 'brochure' and staff_team() = 'website')));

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
    o.late_at IS NOT NULL AND now() > o.late_at AND o.step <> ALL (ARRAY['trial','trial_ended','print','dispatch','live','closed','cancelled']) AS late,
    o.webtara_status
   FROM aiqr.orders o
     LEFT JOIN aiqr.staff s ON s.user_id = o.claimed_by
     CROSS JOIN aiqr.settings st
  WHERE (o.step <> ALL (ARRAY['closed'::text, 'cancelled'::text])) AND aiqr.can_see_order(o.id);
