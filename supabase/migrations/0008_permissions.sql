-- =====================================================================
-- Per-role permissions, editable by the general manager (admin) only.
-- admin always has every permission. Enforced here, in RLS.
-- =====================================================================

create table if not exists role_permissions (
  role text not null check (role in ('manager','agent','driver','viewer')),
  perm text not null,
  primary key (role, perm)
);
alter table role_permissions enable row level security;
revoke all on role_permissions from anon;

create or replace function can(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() = 'admin', false)
      or exists (select 1 from role_permissions where role = app_role() and perm = p)
$$;

create or replace function own_box(b smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cash_boxes where id = b and depot_id = app_depot())
$$;

-- box scope: all boxes, or the box of the user's own depot
create or replace function box_ok(b smallint) returns boolean
language sql stable security definer set search_path = public as $$
  select can('cash.all_boxes') or own_box(b)
$$;

-- a manifest older than the lock period can only be changed with manifests.edit_locked
create or replace function manifest_open(mid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select can('manifests.edit_locked')
      or coalesce((select value::int from settings where key = 'manifest_lock_days'), 0) <= 0
      or exists (select 1 from manifests m where m.id = mid
                 and m.manifest_date >= current_date - (select value::int from settings where key = 'manifest_lock_days'))
$$;

revoke all on function can(text), own_box(smallint), box_ok(smallint), manifest_open(uuid) from public, anon;
grant execute on function can(text), own_box(smallint), box_ok(smallint), manifest_open(uuid) to authenticated;

create policy rp_read on role_permissions for select to authenticated using (app_role() is not null);
create policy rp_admin on role_permissions for all to authenticated
  using (app_role() = 'admin') with check (app_role() = 'admin');

-- ---------- default permissions (same behaviour as before) ------------
insert into role_permissions(role, perm) select 'manager', p from unnest(array[
  'manifests.view','manifests.create','manifests.edit',
  'clients.view','clients.edit','ledger.payment',
  'debts.view','debts.collect',
  'cash.view','cash.all_boxes','cash.entry','cash.edit','cash.count','cash.box_transfer',
  'transfers.view','transfers.create','transfers.pay',
  'trips.view_all','trips.create','trips.edit',
  'employees.view','employees.edit','employees.ledger',
  'issues.view','issues.resolve']) p on conflict do nothing;

insert into role_permissions(role, perm) select 'agent', p from unnest(array[
  'manifests.view','manifests.create','manifests.edit',
  'clients.view','clients.edit','ledger.payment',
  'debts.view','debts.collect',
  'cash.view','cash.entry','cash.count','cash.box_transfer',
  'transfers.view','transfers.create','transfers.pay',
  'trips.view_all','trips.create','trips.edit']) p on conflict do nothing;

insert into role_permissions(role, perm) values ('driver','trips.own') on conflict do nothing;

insert into role_permissions(role, perm) select 'viewer', p from unnest(array[
  'manifests.view','clients.view','debts.view','cash.view','cash.all_boxes',
  'transfers.view','trips.view_all']) p on conflict do nothing;

-- ---------- general settings (defaults) --------------------------------
insert into settings(key, value) values
  ('manifest_lock_days', '0'),
  ('manifest_default_pay_mode', '"origin"'),
  ('manifest_default_commission', '0.25'),
  ('client_phone_required', 'false'),
  ('trip_default_route', '"القرارة ⇄ الجزائر"'),
  ('transfer_commission_rate', '0.0025'),
  ('transfer_commission_min', '0'),
  ('cash_block_negative', 'false'),
  ('cash_large_expense', '0'),
  ('cash_count_tolerance', '0'),
  ('debt_overdue_days', '30'),
  ('idle_logout_minutes', '0')
on conflict (key) do nothing;

update settings set value = value || '{"phone1":"","phone2":"","address_grr":"","address_alg":"","rc":"","nif":""}'::jsonb
 where key = 'company' and not (value ? 'phone1');

-- ---------- rewrite RLS with can() -------------------------------------
do $$
declare r record;
begin
  for r in select tablename, policyname from pg_policies where schemaname = 'public'
           and tablename in ('manifests','manifest_items','victo_loads','clients','client_ledger','money_transfers',
             'cash_movements','cash_counts','box_transfers','trips','trip_expenses','employees','employee_ledger',
             'rent_payments','import_issues','import_runs','audit_log','settings','vehicles','depots','cash_boxes',
             'public_transport_tiers','load_products','load_weight_tariff')
  loop
    execute format('drop policy %I on %I', r.policyname, r.tablename);
  end loop;
end $$;

-- reference data: everyone signed in reads; settings.edit writes
do $$
declare t text;
begin
  foreach t in array array['settings','vehicles','depots','cash_boxes','public_transport_tiers','load_products','load_weight_tariff']
  loop
    execute format('create policy %I on %I for select to authenticated using (app_role() is not null)', t||'_read', t);
    execute format('create policy %I on %I for insert to authenticated with check (can(''settings.edit''))', t||'_ins', t);
    execute format('create policy %I on %I for update to authenticated using (can(''settings.edit'')) with check (can(''settings.edit''))', t||'_upd', t);
    execute format('create policy %I on %I for delete to authenticated using (app_role() = ''admin'')', t||'_del', t);
  end loop;
end $$;

-- manifests
create policy man_read on manifests for select to authenticated
  using (can('manifests.view') or can('debts.view') or can('clients.view'));
create policy man_ins on manifests for insert to authenticated with check (can('manifests.create'));
create policy man_upd on manifests for update to authenticated
  using (can('manifests.edit') and manifest_open(id)) with check (can('manifests.edit'));
create policy man_del on manifests for delete to authenticated using (can('manifests.delete'));

create policy mi_read on manifest_items for select to authenticated
  using (can('manifests.view') or can('debts.view') or can('clients.view'));
create policy mi_ins on manifest_items for insert to authenticated
  with check ((can('manifests.create') or can('manifests.edit')) and manifest_open(manifest_id));
create policy mi_upd on manifest_items for update to authenticated
  using ((can('manifests.edit') and manifest_open(manifest_id)) or can('debts.collect') or can('clients.merge'))
  with check (can('manifests.edit') or can('debts.collect') or can('clients.merge'));
create policy mi_del on manifest_items for delete to authenticated
  using ((can('manifests.edit') and manifest_open(manifest_id)) or can('manifests.delete'));

create policy vl_read on victo_loads for select to authenticated using (can('manifests.view'));
create policy vl_write on victo_loads for all to authenticated using (can('manifests.edit')) with check (can('manifests.edit'));

-- clients & ledger
create policy cl_read on clients for select to authenticated
  using (can('clients.view') or can('manifests.view') or can('debts.view') or can('transfers.view'));
create policy cl_ins on clients for insert to authenticated
  with check (can('clients.edit') or can('manifests.create') or can('manifests.edit'));
create policy cl_upd on clients for update to authenticated
  using (can('clients.edit') or can('clients.merge')) with check (can('clients.edit') or can('clients.merge'));
create policy cl_del on clients for delete to authenticated using (can('clients.delete') or can('clients.merge'));

create policy led_read on client_ledger for select to authenticated using (can('clients.view'));
create policy led_ins on client_ledger for insert to authenticated
  with check (can('ledger.payment') or can('manifests.create') or can('manifests.edit'));
create policy led_upd on client_ledger for update to authenticated
  using (can('clients.merge')) with check (can('clients.merge'));
create policy led_del on client_ledger for delete to authenticated
  using (can('ledger.delete') or (manifest_item_id is not null and (can('manifests.edit') or can('manifests.delete'))));

-- money transfers
create policy mt_read on money_transfers for select to authenticated using (can('transfers.view'));
create policy mt_ins on money_transfers for insert to authenticated with check (can('transfers.create'));
create policy mt_upd on money_transfers for update to authenticated using (can('transfers.pay')) with check (can('transfers.pay'));
create policy mt_del on money_transfers for delete to authenticated using (can('transfers.delete'));

-- cash
create policy cm_read on cash_movements for select to authenticated using (can('cash.view') and box_ok(box_id));
create policy cm_ins on cash_movements for insert to authenticated
  with check (box_ok(box_id) and (can('cash.entry') or can('debts.collect') or can('ledger.payment')
              or can('transfers.create') or can('transfers.pay') or can('employees.ledger')));
create policy cm_upd on cash_movements for update to authenticated
  using (can('cash.edit') and box_ok(box_id)) with check (can('cash.edit') and box_ok(box_id));
create policy cm_del on cash_movements for delete to authenticated using (can('cash.delete') and box_ok(box_id));

create policy cc_read on cash_counts for select to authenticated using (can('cash.view') and box_ok(box_id));
create policy cc_write on cash_counts for all to authenticated
  using (can('cash.count') and box_ok(box_id)) with check (can('cash.count') and box_ok(box_id));

create policy bt_read on box_transfers for select to authenticated
  using (can('cash.view') and (box_ok(from_box) or box_ok(to_box)));
create policy bt_ins on box_transfers for insert to authenticated
  with check (can('cash.box_transfer') and box_ok(from_box));
create policy bt_upd on box_transfers for update to authenticated
  using (can('cash.box_transfer') and box_ok(to_box)) with check (can('cash.box_transfer') and box_ok(to_box));
create policy bt_del on box_transfers for delete to authenticated using (can('cash.delete'));

-- trips
create policy tr_read on trips for select to authenticated
  using (can('trips.view_all') or (can('trips.own') and driver_id = app_employee()));
create policy tr_ins on trips for insert to authenticated with check (can('trips.create'));
create policy tr_upd on trips for update to authenticated
  using (can('trips.edit') or (can('trips.own') and driver_id = app_employee() and status = 'open'))
  with check (can('trips.edit') or (can('trips.own') and driver_id = app_employee() and status = 'open'));
create policy tr_del on trips for delete to authenticated using (can('trips.delete'));

create policy te_read on trip_expenses for select to authenticated
  using (can('trips.view_all') or trip_id in (select id from trips where driver_id = app_employee()));
create policy te_write on trip_expenses for all to authenticated
  using (can('trips.edit') or (can('trips.own') and trip_id in (select id from trips where driver_id = app_employee() and status = 'open')))
  with check (can('trips.edit') or (can('trips.own') and trip_id in (select id from trips where driver_id = app_employee() and status = 'open')));

-- employees
create policy emp_read on employees for select to authenticated
  using (can('employees.view') or can('trips.view_all') or can('trips.create') or can('manifests.edit') or id = app_employee());
create policy emp_write on employees for all to authenticated using (can('employees.edit')) with check (can('employees.edit'));

create policy el_read on employee_ledger for select to authenticated
  using (can('employees.ledger') or employee_id = app_employee());
create policy el_write on employee_ledger for all to authenticated using (can('employees.ledger')) with check (can('employees.ledger'));

create policy rent_all on rent_payments for all to authenticated using (can('employees.ledger')) with check (can('employees.ledger'));

-- admin pages
create policy iss_read on import_issues for select to authenticated using (can('issues.view'));
create policy iss_write on import_issues for update to authenticated using (can('issues.resolve')) with check (can('issues.resolve'));
create policy iss_admin on import_issues for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');
create policy imp_admin on import_runs for all to authenticated using (app_role() = 'admin') with check (app_role() = 'admin');
create policy audit_read on audit_log for select to authenticated using (can('audit.view'));
