revoke execute on function audit_trigger() from public, anon, authenticated;
revoke execute on function public_transport_commission(numeric) from anon;
create schema if not exists extensions;
alter extension pg_trgm set schema extensions;
