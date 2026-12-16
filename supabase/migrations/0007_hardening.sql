-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;
alter function role_owns(text, text) set search_path = aiqr, public, extensions;
alter function route_for(text) set search_path = aiqr, public, extensions;
alter function setup_fields(text) set search_path = aiqr, public, extensions;
-- nothing in aiqr is callable unless granted below
revoke execute on all functions in schema aiqr from public, anon, authenticated;
grant execute on function staff_role(), route_for(text), role_owns(text, text), missing_items(uuid), can_see_order(uuid), can_see_path(text),
  confirm_order(uuid, int, text, boolean), claim_order(uuid), advance_order(uuid, text), admin_move(uuid, text, text),
  set_dispatch(uuid, text, text), set_store_link(uuid, text) to authenticated;
grant execute on function get_setup(text), save_setup(text, text, text) to anon, authenticated;
grant execute on all functions in schema aiqr to service_role;
