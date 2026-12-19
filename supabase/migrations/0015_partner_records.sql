-- Partner phase 1: partner brand, prices and trial switch; Amuwa's fixed price per package; a partner login that sees only its own sales.
set search_path = aiqr, public, extensions;

alter table partners
  add column brand_name text not null default '',
  add column logo_path text,
  add column contact_name text not null default '',
  add column contact_phone text,
  add column contact_email text,
  add column prices jsonb not null default '{}',
  add column trial_enabled boolean not null default false,
  add column gateway_account_id text,
  add column account_status text not null default 'pending' check (account_status in ('pending','active','suspended'));

alter table settings add column partner_fixed_price jsonb not null default '{}';

alter table staff drop constraint staff_role_check;
alter table staff add constraint staff_role_check check (role in ('production','deployment','dispatch','admin','onboarding','partner'));
alter table staff add column partner_id bigint references partners;
alter table staff add constraint staff_partner_link check ((role = 'partner') = (partner_id is not null));

create or replace function my_partner_id() returns bigint
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select partner_id from staff where user_id = auth.uid() and active and role = 'partner'
$$;

create or replace function partner_fixed_prices() returns jsonb
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select partner_fixed_price from settings where id = 1 and staff_role() is not null
$$;

-- A partner must not read Amuwa's switches and settings; it gets the fixed prices through partner_fixed_prices().
drop policy settings_read on settings;
create policy settings_read on settings for select to authenticated using (staff_role() is not null and staff_role() <> 'partner');
create policy partners_self on partners for select to authenticated using (id = my_partner_id());

create or replace function save_partner_settings(p_partner bigint, p_brand text, p_prices jsonb, p_trial boolean, p_logo text default null) returns void
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare fixed jsonb; k text; v jsonb;
begin
  if not (coalesce(staff_role(), '') = 'admin' or coalesce(my_partner_id() = p_partner, false)) then raise exception 'not your partner'; end if;
  if p_logo is not null and p_logo !~ ('^' || p_partner || '/[A-Za-z0-9._-]{1,80}$') then raise exception 'bad logo path'; end if;
  if jsonb_typeof(coalesce(p_prices, '{}')) <> 'object' then raise exception 'prices must be a list of packages'; end if;
  select partner_fixed_price into fixed from settings where id = 1;
  for k, v in select * from jsonb_each(coalesce(p_prices, '{}')) loop
    if k not in ('basic','startup','enterprise') then raise exception 'unknown package: %', k; end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) then
      raise exception 'price must be a whole number: %', k; end if;
    if (v #>> '{}')::numeric > 1000000 then raise exception 'price too high: %', k; end if;
    if jsonb_typeof(fixed -> k) is distinct from 'number' then raise exception 'no fixed price yet: %', k; end if;
    if (v #>> '{}')::numeric < (fixed ->> k)::numeric then raise exception 'price below fixed price: %', k; end if;
  end loop;
  update partners set brand_name = left(trim(coalesce(p_brand, '')), 60), prices = coalesce(p_prices, '{}'), trial_enabled = coalesce(p_trial, false),
    logo_path = coalesce(p_logo, logo_path)
  where id = p_partner;
end $$;

-- Partner sales are paid by the gateway split (phase 2), not by the old % commission; print shops and sales people keep it.
create or replace function orders_commission() returns trigger
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare k text; c text; pct numeric;
begin
  if new.payment_status = 'paid' and old.payment_status is distinct from 'paid' and new.source <> 'amuwa'
     and new.source not like 'partner:%' and switch_on('commission') then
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

revoke execute on function my_partner_id(), partner_fixed_prices(), save_partner_settings(bigint, text, jsonb, boolean, text) from public, anon;
grant execute on function my_partner_id(), partner_fixed_prices(), save_partner_settings(bigint, text, jsonb, boolean, text) to authenticated;

-- Packages a partner can sell right now: priced by the partner, fixed price set by Amuwa, partner price not below it.
create or replace function sellable_prices(p_prices jsonb) returns jsonb
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}')
  from jsonb_each(coalesce(p_prices, '{}')) e, settings s
  where s.id = 1 and e.key in ('basic','startup','enterprise') and jsonb_typeof(e.value) = 'number'
    and case when jsonb_typeof(s.partner_fixed_price -> e.key) = 'number' -- a bad value written to settings is ignored, never an error for the website
      then (e.value #>> '{}')::numeric >= (s.partner_fixed_price ->> e.key)::numeric else false end
$$;

create or replace function partner_live(p_partner bigint) returns boolean
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select exists (select 1 from partners p where p.id = p_partner and p.kind = 'partner' and p.active
    and p.account_status = 'active' and sellable_prices(p.prices) <> '{}')
$$;

-- What the onboarding website needs for a partner link (?p=<code>); anything unknown or not ready is just {"live": false}.
create or replace function public_partner(p_code text) returns jsonb
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select coalesce((
    select jsonb_build_object('live', true, 'code', p.code, 'brand_name', coalesce(nullif(p.brand_name, ''), p.name),
      'logo_path', p.logo_path, 'prices', sellable_prices(p.prices), 'trial', p.trial_enabled)
    from partners p
    where lower(coalesce(p_code, '')) ~ '^[a-z0-9-]{1,30}$' and p.kind = 'partner' and p.code = lower(p_code) and partner_live(p.id)
  ), '{"live": false}'::jsonb)
$$;

-- The signed-in partner's own orders: no phone, no setup details. Expected cut uses today's prices (phase 2 freezes it on the order).
create or replace function partner_sales() returns table (order_no text, shop text, package text, step text, created_at timestamptz, paid boolean, expected_cut int)
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select o.order_no, o.shop, coalesce(o.package, o.plan_choice), o.step, o.created_at, o.payment_status = 'paid',
    case when jsonb_typeof(p.prices -> coalesce(o.package, o.plan_choice)) = 'number' and jsonb_typeof(s.partner_fixed_price -> coalesce(o.package, o.plan_choice)) = 'number'
      then ((p.prices ->> coalesce(o.package, o.plan_choice))::numeric - (s.partner_fixed_price ->> coalesce(o.package, o.plan_choice))::numeric)::int end
  from partners p join orders o on o.source = 'partner:' || p.code cross join settings s
  where p.id = my_partner_id() and s.id = 1
  order by o.created_at desc
$$;

revoke execute on function sellable_prices(jsonb), partner_live(bigint), public_partner(text), partner_sales() from public, anon, authenticated;
grant execute on function public_partner(text) to anon, authenticated;
grant execute on function partner_sales() to authenticated;

-- Partner logos: public to read (shown on the website); admin uploads any, a partner only under its own folder <partner id>/.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('aiqr-partner-logos', 'aiqr-partner-logos', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;
create policy aiqr_partner_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'aiqr-partner-logos' and (aiqr.staff_role() = 'admin' or (storage.foldername(name))[1] = aiqr.my_partner_id()::text));
create policy aiqr_partner_logos_update on storage.objects for update to authenticated
  using (bucket_id = 'aiqr-partner-logos' and (aiqr.staff_role() = 'admin' or (storage.foldername(name))[1] = aiqr.my_partner_id()::text));

-- Signup from a partner link: refused when that partner's site is not live, the trial is off, or the package is not on sale there.
create or replace function partner_signup_check(p_source text, p_choice text) returns text
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select case
    when coalesce(p_source, '') not like 'partner:%' then null
    when not exists (select 1 from partners p where p.kind = 'partner' and 'partner:' || p.code = p_source and partner_live(p.id)) then 'partner_not_live'
    when p_choice = 'trial' then
      case when exists (select 1 from partners p where p.kind = 'partner' and 'partner:' || p.code = p_source and p.trial_enabled) then null else 'trial_off' end
    when exists (select 1 from partners p where p.kind = 'partner' and 'partner:' || p.code = p_source and sellable_prices(p.prices) ? p_choice) then null
    else 'package_not_sold' end
$$;
revoke execute on function partner_signup_check(text, text) from public, anon, authenticated;
grant execute on function partner_signup_check(text, text) to service_role;
