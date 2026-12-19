-- The Rs 199 trial stand ships with the AIQR print stuck on it. When that owner pays for Basic there is
-- nothing left to print, so the order skips Print and goes to Dispatch (tracking already set), which still
-- waits for Customer support before Live. A stand bought but not shipped yet goes through Print as usual.
set search_path = aiqr, public, extensions;

create or replace function record_trial_payment(p_order uuid, p_package text, p_amount int, p_ref text) returns text
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; nxt text;
begin
  if staff_role() is null or staff_role() not in ('production','admin') then raise exception 'not your step'; end if;
  select * into o from orders where id = p_order for update;
  if not found or o.step not in ('trial','trial_ended') then raise exception 'not a trial'; end if;
  if p_package is null or p_package not in ('basic','startup','enterprise') then raise exception 'unknown package'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'amount is required'; end if;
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
