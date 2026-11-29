-- =====================================================================
-- Security: roles & Row Level Security
--   admin   : everything
--   manager : everything except users/settings management and deletes on finance
--   agent   : depot work (manifests, clients, ledger, transfers, cash of own depot)
--   driver  : only own trips + expenses (read own wages/advances)
--   viewer  : read-only
-- =====================================================================

create function app_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where user_id = auth.uid() and is_active
$$;

create function app_depot() returns smallint
language sql stable security definer set search_path = public as $$
  select depot_id from profiles where user_id = auth.uid() and is_active
$$;

create function app_employee() returns uuid
language sql stable security definer set search_path = public as $$
  select employee_id from profiles where user_id = auth.uid() and is_active
$$;

create function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() in ('admin','manager','agent'), false)
$$;

create function is_boss() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() in ('admin','manager'), false)
$$;

revoke all on function app_role, app_depot, app_employee, is_staff, is_boss from public, anon;
grant execute on function app_role, app_depot, app_employee, is_staff, is_boss to authenticated;

-- enable RLS everywhere
do $$
declare t text;
begin
  foreach t in array array['depots','vehicles','employees','profiles','settings','clients','manifests',
    'manifest_items','client_ledger','cash_boxes','cash_movements','cash_counts','money_transfers',
    'trips','trip_expenses','employee_advances','wage_payments','rent_payments',
    'public_transport_tiers','load_products','load_weight_tariff','victo_loads','audit_log']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;

-- ---------- reference data: everyone signed in reads, boss writes -----
do $$
declare t text;
begin
  foreach t in array array['depots','vehicles','settings','cash_boxes','public_transport_tiers',
                           'load_products','load_weight_tariff']
  loop
    execute format('create policy %I on %I for select to authenticated using (app_role() is not null)', t||'_read', t);
    execute format('create policy %I on %I for all to authenticated using (is_boss()) with check (is_boss())', t||'_write', t);
  end loop;
end $$;

-- ---------- operational data: staff read+write, admin deletes ---------
do $$
declare t text;
begin
  foreach t in array array['clients','manifests','manifest_items','client_ledger','money_transfers','victo_loads']
  loop
    execute format('create policy %I on %I for select to authenticated using (is_staff() or app_role()=''viewer'')', t||'_read', t);
    execute format('create policy %I on %I for insert to authenticated with check (is_staff())', t||'_ins', t);
    execute format('create policy %I on %I for update to authenticated using (is_staff()) with check (is_staff())', t||'_upd', t);
    execute format('create policy %I on %I for delete to authenticated using (app_role()=''admin'')', t||'_del', t);
  end loop;
end $$;

-- ---------- cash: boss sees all; agent only own depot's box -------------
create policy cash_mov_read on cash_movements for select to authenticated
  using (is_boss() or app_role()='viewer'
         or (app_role()='agent' and box_id in (select id from cash_boxes where depot_id = app_depot())));
create policy cash_mov_ins on cash_movements for insert to authenticated
  with check (is_boss() or (app_role()='agent' and box_id in (select id from cash_boxes where depot_id = app_depot())));
create policy cash_mov_upd on cash_movements for update to authenticated
  using (is_boss()) with check (is_boss());
create policy cash_mov_del on cash_movements for delete to authenticated using (app_role()='admin');

create policy cash_cnt_read on cash_counts for select to authenticated
  using (is_boss() or app_role()='viewer'
         or (app_role()='agent' and box_id in (select id from cash_boxes where depot_id = app_depot())));
create policy cash_cnt_write on cash_counts for all to authenticated
  using (is_boss() or (app_role()='agent' and box_id in (select id from cash_boxes where depot_id = app_depot())))
  with check (is_boss() or (app_role()='agent' and box_id in (select id from cash_boxes where depot_id = app_depot())));

-- ---------- employees / HR: boss only (drivers see themselves) ----------
create policy emp_read on employees for select to authenticated
  using (is_staff() or app_role()='viewer' or id = app_employee());
create policy emp_write on employees for all to authenticated using (is_boss()) with check (is_boss());

create policy adv_read on employee_advances for select to authenticated
  using (is_boss() or employee_id = app_employee());
create policy adv_write on employee_advances for all to authenticated using (is_boss()) with check (is_boss());

create policy wage_read on wage_payments for select to authenticated
  using (is_boss() or employee_id = app_employee());
create policy wage_write on wage_payments for all to authenticated using (is_boss()) with check (is_boss());

create policy rent_all on rent_payments for all to authenticated using (is_boss()) with check (is_boss());

-- ---------- trips: staff all; driver own ------------------------------
create policy trips_read on trips for select to authenticated
  using (is_staff() or app_role()='viewer' or driver_id = app_employee());
create policy trips_ins on trips for insert to authenticated with check (is_staff());
create policy trips_upd on trips for update to authenticated
  using (is_staff() or (app_role()='driver' and driver_id = app_employee() and status='open'))
  with check (is_staff() or (app_role()='driver' and driver_id = app_employee()));
create policy trips_del on trips for delete to authenticated using (app_role()='admin');

create policy texp_read on trip_expenses for select to authenticated
  using (is_staff() or app_role()='viewer'
         or trip_id in (select id from trips where driver_id = app_employee()));
create policy texp_write on trip_expenses for all to authenticated
  using (is_staff() or trip_id in (select id from trips where driver_id = app_employee() and status='open'))
  with check (is_staff() or trip_id in (select id from trips where driver_id = app_employee() and status='open'));

-- ---------- profiles: self read; admin manages ------------------------
create policy prof_self on profiles for select to authenticated
  using (user_id = auth.uid() or is_boss());
create policy prof_admin on profiles for all to authenticated
  using (app_role()='admin') with check (app_role()='admin');

-- ---------- audit: admin reads; triggers write -------------------------
create policy audit_read on audit_log for select to authenticated using (app_role()='admin');

create function audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log(user_id, table_name, row_id, op, old_data, new_data)
  values (auth.uid(), tg_table_name,
          coalesce((case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end)->>'id', ''),
          tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['clients','manifests','manifest_items','client_ledger','cash_movements',
    'cash_counts','money_transfers','trips','trip_expenses','employee_advances','wage_payments',
    'rent_payments','employees','profiles','victo_loads']
  loop
    execute format('create trigger %I after insert or update or delete on %I
                    for each row execute function audit_trigger()', t||'_audit', t);
  end loop;
end $$;

-- grants for the API roles
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke insert, update, delete on audit_log from authenticated;
