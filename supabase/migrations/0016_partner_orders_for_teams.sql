-- Partner orders seen by the teams: partner name on the board, payment must match the partner's price,
-- and the partner page shows "Free trial" with no cut until the owner pays.
set search_path = aiqr, public, extensions;

-- the partner's price for one package on its link, or null when that package is not on sale there
create or replace function partner_price_for(p_source text, p_package text) returns int
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select (sellable_prices(p.prices) ->> p_package)::int from partners p where p.kind = 'partner' and 'partner:' || p.code = p_source
$$;
revoke execute on function partner_price_for(text, text) from public, anon, authenticated;

-- for the order panel: which partner sold it and at what prices (null for our own orders and for partner logins)
create or replace function order_partner(p_order uuid) returns jsonb
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select jsonb_build_object('name', p.name, 'prices', sellable_prices(p.prices))
  from orders o join partners p on p.kind = 'partner' and 'partner:' || p.code = o.source
  where o.id = p_order and coalesce(staff_role(), 'partner') <> 'partner' and can_see_order(o.id)
$$;
revoke execute on function order_partner(uuid) from public, anon;
grant execute on function order_partner(uuid) to authenticated;

create or replace view board_cards as
select o.id, o.order_no, o.shop, o.city, o.package, o.is_trial, o.step, o.claimed_by,
  s.name as claimer_name, o.step_entered_at,
  round(extract(epoch from now() - o.step_entered_at) / 3600.0, 2) as waited_hours,
  (extract(epoch from now() - o.step_entered_at) / 3600.0) > coalesce((st.limits_hours ->> o.step)::numeric, 1e9) as overdue,
  coalesce(array_length(missing_items(o.id), 1), 0) as missing_count,
  o.plan_choice,
  coalesce((select array_agg(distinct t.team) from order_tasks(o.id) t where not t.done), '{}') as open_teams,
  o.trial_ends_at,
  (o.is_trial and o.stand_paid_at is not null and o.stand_shipped_at is null) as stand_due,
  (select p.name from partners p where p.kind = 'partner' and 'partner:' || p.code = o.source) as partner_name
from orders o
left join staff s on s.user_id = o.claimed_by
cross join settings st
where o.step not in ('closed','cancelled') and can_see_order(o.id);

create or replace function confirm_order(p_order uuid, p_amount int, p_ref text, p_trial boolean) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; pkg text; first_step text; price int;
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
  if o.source like 'partner:%' and not p_trial then
    price := partner_price_for(o.source, pkg);
    if price is null then raise exception 'partner does not sell this package'; end if;
    if coalesce(p_amount, 0) <> price then raise exception 'partner price is %', price; end if;
  end if;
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

create or replace function record_trial_payment(p_order uuid, p_package text, p_amount int, p_ref text) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; nxt text; price int;
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step not in ('trial','trial_ended') then raise exception 'not a trial'; end if;
  if p_package is null or p_package not in ('basic','startup','enterprise') then raise exception 'unknown package'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'amount is required'; end if;
  if o.source like 'partner:%' then
    price := partner_price_for(o.source, p_package);
    if price is null then raise exception 'partner does not sell this package'; end if;
    if p_amount <> price then raise exception 'partner price is %', price; end if;
  end if;
  nxt := case when p_package <> 'basic' then 'requirements'
              when o.stand_shipped_at is not null then 'dispatch'
              else 'print' end;
  perform set_config('app.note', 'trial converted, paid ' || p_amount
    || case when nxt = 'dispatch' then ' (stand with AIQR already shipped)' else '' end, true);
  update orders set package = p_package, is_trial = false, step = nxt, step_entered_at = now(), claimed_by = null,
    payment_status = 'paid', payment_amount = p_amount, payment_ref = nullif(p_ref, '')
  where id = p_order;
  if p_package <> 'basic' then
    delete from deploy_checks where order_id = p_order and key = 'requirements_applied';
  end if;
  return nxt;
end $$;

-- an unpaid free trial shows as "trial" with no cut; the package and cut appear once the owner pays
create or replace function partner_sales() returns table (order_no text, shop text, package text, step text, created_at timestamptz, paid boolean, expected_cut int)
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select o.order_no, o.shop, case when o.is_trial and o.payment_status <> 'paid' then 'trial' else coalesce(o.package, o.plan_choice) end,
    o.step, o.created_at, o.payment_status = 'paid',
    case when not (o.is_trial and o.payment_status <> 'paid')
      and jsonb_typeof(p.prices -> coalesce(o.package, o.plan_choice)) = 'number' and jsonb_typeof(s.partner_fixed_price -> coalesce(o.package, o.plan_choice)) = 'number'
      then ((p.prices ->> coalesce(o.package, o.plan_choice))::numeric - (s.partner_fixed_price ->> coalesce(o.package, o.plan_choice))::numeric)::int end
  from partners p join orders o on o.source = 'partner:' || p.code cross join settings s
  where p.id = my_partner_id() and s.id = 1
  order by o.created_at desc
$$;
