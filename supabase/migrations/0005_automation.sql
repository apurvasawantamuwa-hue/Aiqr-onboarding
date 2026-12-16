-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;
-- AIQR Operations: automation. Events go to the outbox; n8n sends them. A switched-off service marks its rows "skipped".

create or replace function switch_on(p_name text) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select coalesce((switches ->> p_name)::boolean, false) from settings where id = 1
$$;

create or replace function orders_new_lead() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
begin
  insert into outbox (kind, order_id, payload, status)
  values ('new_lead', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang, 'city', new.city, 'plan_choice', new.plan_choice),
          case when switch_on('ai_call') then 'pending' else 'skipped' end);
  return new;
end $$;
create trigger orders_new_lead after insert on orders for each row execute function orders_new_lead();

create or replace function orders_step_events() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare wa text := case when switch_on('whatsapp') then 'pending' else 'skipped' end;
  link text := case when new.setup_token is not null then 'https://apurvasawantamuwa-hue.github.io/Aiqr-onboarding/ops/setup.html?t=' || new.setup_token end;
begin
  if new.step is distinct from old.step then
    if old.step = 'lead' and new.step not in ('closed','cancelled') then
      insert into outbox (kind, order_id, payload, status)
      values ('welcome', new.id, jsonb_build_object('order_no', new.order_no, 'shop', new.shop, 'phone', new.phone, 'lang', new.lang, 'setup_link', link), wa);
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
create trigger orders_step_events after update on orders for each row execute function orders_step_events();

create or replace function orders_commission() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare k text; c text; pct numeric;
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' and new.source <> 'amuwa' and switch_on('commission') then
    k := split_part(new.source, ':', 1);
    c := split_part(new.source, ':', 2);
    select nullif(commission_pct, 0) into pct from partners where kind = k and code = c and active;
    pct := coalesce(pct, (select (commission_pct ->> k)::numeric from settings where id = 1), 0);
    insert into commissions (order_id, source, amount)
    values (new.id, new.source, round(coalesce(new.payment_amount, 0) * pct / 100))
    on conflict (order_id) do nothing;
  end if;
  return new;
end $$;
create trigger orders_commission after update on orders for each row execute function orders_commission();

-- every 15 minutes: one alert per order per overdue step, and close orders live for 7 days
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
    where o.step in ('requirements','deployment','print','dispatch')
      and extract(epoch from now() - o.step_entered_at) / 3600.0 > coalesce((st.limits_hours ->> o.step)::numeric, 1e9)
      and not exists (select 1 from outbox x where x.order_id = o.id and x.kind = 'overdue' and x.payload ->> 'step' = o.step and x.created_at >= o.step_entered_at);
  end if;
  perform set_config('app.note', 'auto-closed 7 days after live', true);
  update orders set step = 'closed', closed_at = now()
  where step = 'live' and coalesce(live_at, step_entered_at) < now() - interval '7 days';
end $$;
revoke execute on function scan_overdue(), switch_on(text) from public, anon, authenticated;

select cron.schedule('aiqr-scan-overdue', '*/15 * * * *', 'select aiqr.scan_overdue()');
