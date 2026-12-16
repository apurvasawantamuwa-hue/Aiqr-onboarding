-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;
-- Owner setup link: the owner reads and fills only his own order, by token, until it goes live.

create or replace function setup_order_by_token(p_token text) returns orders
language sql stable security definer set search_path = aiqr, public, extensions as $$
  select * from orders
  where p_token is not null and char_length(p_token) = 43 and setup_token = p_token
    and step not in ('lead','live','closed','cancelled')
$$;

create or replace function setup_fields(p_package text) returns table(key text, label text, required boolean, is_file boolean)
language sql immutable as $$
  select * from (values
    ('name', 'Your name', true, false),
    ('business_name', 'Business name', true, false),
    ('location', 'Shop location (Google Maps link)', true, false),
    ('logo', 'Logo', true, true),
    ('delivery_address', 'Delivery address for the stand', true, false),
    ('pincode', 'Pincode', true, false),
    ('social_links', case when p_package = 'basic' then 'Instagram, website and WhatsApp links' else 'Social media links' end, false, false),
    ('youtube', 'YouTube link', false, false),
    ('google_reviews', 'Google reviews link', false, false),
    ('website', 'Website', false, false),
    ('catalogue', 'Catalogue (PDF or images)', false, true),
    ('menu', 'Menu card (PDF or images)', false, true),
    ('banner', 'Banner image', false, true)
  ) f(key, label, required, is_file)
$$;

create or replace function get_setup(p_token text) returns jsonb
language plpgsql stable security definer set search_path = aiqr, public, extensions as $$
declare o orders; d jsonb;
begin
  o := setup_order_by_token(p_token);
  if o.id is null then return null; end if;
  select coalesce(data, '{}') into d from order_setup where order_id = o.id;
  d := coalesce(d, '{}');
  return jsonb_build_object(
    'order_no', o.order_no, 'shop', o.shop, 'package', o.package,
    'fields', (select jsonb_agg(jsonb_build_object('key', f.key, 'label', f.label, 'required', f.required, 'is_file', f.is_file,
                 'value', case when f.is_file then (case when coalesce(d ->> f.key, '') <> '' then 'uploaded' else '' end) else coalesce(d ->> f.key, '') end))
               from setup_fields(o.package) f),
    'missing', (select coalesce(jsonb_agg(f.key), '[]') from setup_fields(o.package) f where f.required and coalesce(d ->> f.key, '') = ''));
end $$;

create or replace function save_setup(p_token text, p_key text, p_value text) returns jsonb
language plpgsql security definer set search_path = aiqr, public, extensions as $$
declare o orders; f record;
begin
  o := setup_order_by_token(p_token);
  if o.id is null then raise exception 'link expired'; end if;
  select * into f from setup_fields(o.package) s where s.key = p_key;
  if not found or f.is_file then raise exception 'unknown field'; end if;
  if char_length(coalesce(p_value, '')) > 2000 then raise exception 'too long'; end if;
  insert into order_setup (order_id, data) values (o.id, jsonb_build_object(p_key, trim(coalesce(p_value, ''))))
  on conflict (order_id) do update set data = order_setup.data || jsonb_build_object(p_key, trim(coalesce(p_value, '')));
  return (get_setup(p_token)) -> 'missing';
end $$;

revoke execute on function setup_order_by_token(text) from public, anon, authenticated;
grant execute on function get_setup(text), save_setup(text, text, text) to anon, authenticated;
