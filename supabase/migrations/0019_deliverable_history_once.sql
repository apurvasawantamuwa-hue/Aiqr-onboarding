-- A hand-in saved with insert-or-update wrote its history line twice (insert trigger, then update trigger). Write it once.
set search_path = aiqr, public, extensions;

create or replace function check_deliverable() returns trigger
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
  -- the page saves with insert-or-update: when the row exists, the update that follows writes the history once
  if tg_op = 'INSERT' and exists (select 1 from deploy_checks c where c.order_id = new.order_id and c.key = new.key) then return new; end if;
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
