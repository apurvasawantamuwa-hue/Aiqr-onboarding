-- Each team task asks for its deliverable (link, number, text, date, approved/rejected, or a confirmation).
-- Signed-in staff cannot mark a task done with an empty or wrong deliverable; who handed in what goes to the order history.
-- Ticks already made stay done; writes by the database owner (fixes, tests) are not checked.
set search_path = aiqr, public, extensions;

alter table deploy_defs add column kind text not null default 'yes'
  constraint deploy_defs_kind_check check (kind in ('link','number','text','date','choice','yes'));
alter table deploy_defs add column hint text not null default '';

alter table deploy_checks add column value text;
alter table deploy_checks add column note text not null default '';
alter table deploy_checks add column done_by uuid;
alter table deploy_checks add column done_at timestamptz;

insert into deploy_defs (package, team, key, label, trial_only, sort)
select p, 'meta', 'wa_meta_submitted', 'Sent to Meta for verification', false, 9 from unnest(array['startup','enterprise']) p;

update deploy_defs d set kind = v.kind, hint = v.hint from (values
  ('store_created', 'link', 'Store page link'),
  ('rewards_set', 'text', 'Offers on the scratch card'),
  ('wa_meta_submitted', 'date', 'Date sent to Meta'),
  ('wa_meta_verified', 'choice', 'Verified business name, or the reason Meta rejected it'),
  ('wa_number_live', 'number', 'Live WhatsApp number (10 digits)'),
  ('wa_pack_active', 'date', 'Message pack valid until'),
  ('site_domain', 'text', 'Domain, e.g. shopname.in'),
  ('site_live', 'link', 'Website link'),
  ('site_booking', 'link', 'Booking link'),
  ('site_gmb', 'link', 'Google Business Profile link'),
  ('appointo_setup', 'link', 'Appointo booking link'),
  ('crocodial_setup', 'number', 'Business number on CrocoDial'),
  ('cs_tutorial_sent', 'date', 'Date the tutorial was sent'),
  ('cs_owner_ready', 'text', 'Call notes')
) as v(key, kind, hint) where d.key = v.key;

create function deliverable_error(p_kind text, p_value text, p_note text) returns text
language plpgsql immutable set search_path = aiqr, public, extensions as $$
declare v text := trim(coalesce(p_value, '')); n text := trim(coalesce(p_note, ''));
begin
  if p_kind = 'link' and v !~ '^https?://[^\s]+\.[^\s]+$' then return 'Add the full link, starting with https://'; end if;
  if p_kind = 'number' and v !~ '^\d{6,15}$' then return 'Add the number, digits only'; end if;
  if p_kind = 'date' then
    if v !~ '^\d{4}-\d{2}-\d{2}$' then return 'Add a date'; end if;
    begin perform v::date; exception when others then return 'Add a date'; end;
  end if;
  if p_kind = 'text' and v = '' then return 'Fill this in first'; end if;
  if p_kind = 'choice' then
    if v not in ('approved','rejected') then return 'Pick approved or rejected'; end if;
    if n = '' then return case when v = 'rejected' then 'Add the reason' else 'Add the verified business name' end; end if;
  end if;
  return null;
end $$;

create function check_deliverable() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; d deploy_defs; err text; msg text;
begin
  if current_setting('role', true) is distinct from 'authenticated' then return new; end if; -- only signed-in staff writes are checked
  if not can_tick(new.order_id, new.key) then return new; end if; -- row-level security refuses it with its own message
  select * into o from orders where id = new.order_id;
  select * into d from deploy_defs where key = new.key and (package = o.package or package = any(o.addons)) order by sort limit 1;
  if not found then return new; end if;
  new.value := nullif(trim(coalesce(new.value, '')), '');
  new.note := trim(coalesce(new.note, ''));
  if new.done or (d.kind = 'choice' and new.value is not null) then
    err := deliverable_error(d.kind, new.value, new.note);
    if err is not null then raise exception '%', err; end if;
    if d.kind = 'choice' then new.done := new.value = 'approved'; end if;
  end if;
  if tg_op = 'UPDATE' and old.done = new.done and old.value is not distinct from new.value and old.note = new.note then return new; end if;
  new.done_by := auth.uid();
  new.done_at := now();
  msg := case
    when d.kind = 'choice' and new.value = 'rejected' then 'Meta rejected: ' || new.note
    when new.done then 'Handed in: ' || d.label || coalesce(': ' || coalesce(case when d.kind = 'choice' then new.note end, new.value), '')
    when tg_op = 'UPDATE' and old.done then 'Taken back: ' || d.label
  end;
  if msg is not null then
    insert into order_history (order_id, from_step, to_step, actor, note) values (new.order_id, o.step, o.step, auth.uid(), msg);
  end if;
  if new.key = 'store_created' and new.done then update orders set store_link = new.value where id = new.order_id; end if;
  return new;
end $$;

create trigger deploy_checks_deliverable before insert or update on deploy_checks
for each row execute function check_deliverable();

create function order_deliverables(p_order uuid) returns table(key text, kind text, hint text, value text, note text, done_at timestamptz)
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select distinct on (d.key) d.key, d.kind, d.hint, c.value, c.note, c.done_at
  from orders o
  join deploy_defs d on d.package = o.package or d.package = any(o.addons)
  left join deploy_checks c on c.order_id = o.id and c.key = d.key
  where o.id = p_order and can_see_order(p_order)
  order by d.key, d.sort
$$;
revoke execute on function order_deliverables(uuid) from public, anon;
grant execute on function order_deliverables(uuid) to authenticated;
