-- Sir: customers are asked only for basic details on the website. The owner setup link is removed;
-- production fills owner details from the order drawer (staff already update order_setup under RLS).
set search_path = aiqr, public, extensions;

drop function if exists save_setup(text, text, text);
drop function if exists get_setup(text);
drop function if exists setup_order_by_token(text);
drop function if exists setup_fields(text);

-- welcome message no longer carries a setup link
create or replace function orders_step_events() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare wa text := case when switch_on('whatsapp') then 'pending' else 'skipped' end;
begin
  if new.step is distinct from old.step then
    if old.step = 'lead' and new.step not in ('closed','cancelled') then
      insert into outbox (kind, order_id, payload, status)
      values ('welcome', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang), wa);
    end if;
    insert into outbox (kind, order_id, payload, status)
    values ('step_changed', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang,
            'from_step', old.step, 'to_step', new.step, 'courier', new.courier, 'tracking_no', new.tracking_no), wa);
  elsif new.tracking_no is distinct from old.tracking_no and coalesce(new.tracking_no, '') <> '' then
    -- dispatch entered the tracking number: the owner gets it before delivery
    insert into outbox (kind, order_id, payload, status)
    values ('shipped', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang,
            'courier', new.courier, 'tracking_no', new.tracking_no), wa);
  end if;
  return new;
end $$;
