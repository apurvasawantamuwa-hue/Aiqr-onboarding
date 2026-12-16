-- Lives in its own schema "aiqr" inside the shared Customer-Qualification project.
set search_path = aiqr, public, extensions;
-- A new schema gets no automatic grants. Row-level security still decides which rows each role sees.
grant usage on schema aiqr to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema aiqr to authenticated;
grant all on all tables in schema aiqr to service_role;
grant usage, select on all sequences in schema aiqr to authenticated, service_role;
grant execute on all functions in schema aiqr to service_role;
revoke all on all tables in schema aiqr from anon;
