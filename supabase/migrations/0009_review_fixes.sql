-- =====================================================================
-- Fixes from the review committee. No stored business data is changed.
-- =====================================================================

-- ---------- atomic money operations (run with the caller's rights → RLS applies)

-- collect a debt / destination payment
create or replace function collect_item(p_item uuid, p_amount numeric, p_box smallint, p_date date)
returns void language plpgsql set search_path = public as $$
declare it record;
begin
  if not can('debts.collect') then raise exception 'ليست لديك صلاحية التحصيل'; end if;
  select i.*, m.number into it from manifest_items i join manifests m on m.id = i.manifest_id
   where i.id = p_item for update of i;
  if not found then raise exception 'الطرد غير موجود'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'المبلغ غير صحيح'; end if;
  if p_amount > it.amount - it.paid_amount + 0.001 then
    raise exception 'المبلغ أكبر من المتبقي (%)', to_char(it.amount - it.paid_amount, 'FM999,999,990.00');
  end if;
  update manifest_items set paid_amount = paid_amount + p_amount where id = p_item;
  insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
  values (p_box, p_date, 'in', 'transport', p_amount,
          'تحصيل ' || coalesce(it.client_name, '') || ' — قائمة ' || it.number || '/' || it.line_no,
          'manifest_items', p_item, auth.uid());
end $$;

-- client account entry (payment or charge), payment optionally into a box
create or replace function client_entry(p_client uuid, p_kind text, p_date date, p_amount numeric,
  p_desc text, p_ref text, p_qty text, p_box smallint)
returns uuid language plpgsql set search_path = public as $$
declare lid uuid; a numeric := abs(coalesce(p_amount, 0));
begin
  if a = 0 then raise exception 'المبلغ مطلوب'; end if;
  if p_kind not in ('payment', 'charge') then raise exception 'نوع غير معروف'; end if;
  insert into client_ledger(client_id, entry_date, kind, description, ref, qty_text, amount, depot_id, created_by)
  values (p_client, p_date, p_kind, nullif(p_desc, ''), nullif(p_ref, ''), nullif(p_qty, ''),
          case when p_kind = 'payment' then -a else a end, app_depot(), auth.uid())
  returning id into lid;
  if p_kind = 'payment' and p_box is not null then
    insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
    values (p_box, p_date, 'in', 'client_payment', a, nullif(p_desc, ''), 'client_ledger', lid, auth.uid());
  end if;
  return lid;
end $$;

-- new money transfer + its deposit into the sending depot's box
create or replace function create_transfer(p jsonb) returns uuid
language plpgsql set search_path = public as $$
declare tid uuid; a numeric := coalesce((p->>'amount')::numeric, 0);
begin
  if a <= 0 or coalesce(trim(p->>'sender_name'), '') = '' then raise exception 'الاسم والمبلغ مطلوبان'; end if;
  insert into money_transfers(deposit_date, from_depot, to_depot, sender_name, sender_phone, receiver_name, receiver_phone, amount, note, created_by)
  values ((p->>'deposit_date')::date, (p->>'from_depot')::smallint, (p->>'to_depot')::smallint, p->>'sender_name',
          nullif(p->>'sender_phone', ''), nullif(p->>'receiver_name', ''), nullif(p->>'receiver_phone', ''), a,
          nullif(p->>'note', ''), auth.uid())
  returning id into tid;
  insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
  values ((p->>'from_depot')::smallint, (p->>'deposit_date')::date, 'in', 'transfer_in', a,
          'حوالة من ' || (p->>'sender_name'), 'money_transfers', tid, auth.uid());
  return tid;
end $$;

-- pay a transfer to its receiver (once only)
create or replace function pay_transfer(p_id uuid, p_commission numeric, p_date date)
returns void language plpgsql set search_path = public as $$
declare t record; c numeric := coalesce(p_commission, 0);
begin
  select * into t from money_transfers where id = p_id for update;
  if not found then raise exception 'الحوالة غير موجودة'; end if;
  if t.status <> 'pending' then raise exception 'هذه الحوالة دُفعت مسبقًا'; end if;
  if c < 0 or c >= t.amount then raise exception 'العمولة غير صحيحة'; end if;
  update money_transfers set status = 'paid', commission = c, paid_amount = t.amount - c, paid_date = p_date where id = p_id;
  insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
  values (t.to_depot, p_date, 'out', 'transfer_out', t.amount - c,
          'دفع حوالة ' || t.sender_name || ' إلى ' || coalesce(t.receiver_name, ''), 'money_transfers', p_id, auth.uid());
end $$;

-- confirm a box-to-box transfer was received (once only)
create or replace function receive_box_transfer(p_id uuid) returns void
language plpgsql set search_path = public as $$
begin
  update box_transfers set received = true, received_at = now() where id = p_id and not received;
  if not found then raise exception 'التحويل غير موجود أو استُلم مسبقًا'; end if;
end $$;

-- employee ledger entry + matching cash movement
create or replace function employee_entry(p_emp uuid, p_kind text, p_date date, p_amount numeric,
  p_days numeric, p_note text, p_box smallint)
returns void language plpgsql set search_path = public as $$
declare a numeric := abs(coalesce(p_amount, 0)); signed numeric; nm text;
begin
  if a = 0 then raise exception 'المبلغ مطلوب'; end if;
  signed := case when p_kind in ('earned', 'repayment') then a when p_kind = 'adjustment' then p_amount else -a end;
  insert into employee_ledger(employee_id, entry_date, kind, amount, days, note, created_by)
  values (p_emp, p_date, p_kind, signed, p_days, nullif(p_note, ''), auth.uid());
  select full_name into nm from employees where id = p_emp;
  if p_box is not null and p_kind in ('paid', 'advance', 'repayment') then
    insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, created_by)
    values (p_box, p_date, case when p_kind = 'repayment' then 'in' else 'out' end,
            case when p_kind = 'paid' then 'wage' else 'advance' end, a,
            case p_kind when 'paid' then 'أجرة' when 'advance' then 'تسبيق' else 'تسديد تسبيق' end || ' — ' || coalesce(nm, ''),
            'employee_ledger', auth.uid());
  end if;
end $$;

-- merge two clients in one step
create or replace function merge_clients(p_from uuid, p_to uuid) returns void
language plpgsql set search_path = public as $$
declare ob numeric;
begin
  if not can('clients.merge') then raise exception 'ليست لديك صلاحية دمج الزبائن'; end if;
  if p_from = p_to then raise exception 'لا يمكن دمج الزبون مع نفسه'; end if;
  update manifest_items set client_id = p_to where client_id = p_from;
  update client_ledger set client_id = p_to where client_id = p_from;
  select coalesce(opening_balance, 0) into ob from clients where id = p_from;
  if ob <> 0 then update clients set opening_balance = coalesce(opening_balance, 0) + ob where id = p_to; end if;
  delete from clients where id = p_from;
end $$;

revoke all on function collect_item(uuid,numeric,smallint,date), client_entry(uuid,text,date,numeric,text,text,text,smallint),
  create_transfer(jsonb), pay_transfer(uuid,numeric,date), receive_box_transfer(uuid),
  employee_entry(uuid,text,date,numeric,numeric,text,smallint), merge_clients(uuid,uuid) from public, anon;
grant execute on function collect_item(uuid,numeric,smallint,date), client_entry(uuid,text,date,numeric,text,text,text,smallint),
  create_transfer(jsonb), pay_transfer(uuid,numeric,date), receive_box_transfer(uuid),
  employee_entry(uuid,text,date,numeric,numeric,text,smallint), merge_clients(uuid,uuid) to authenticated;

-- ---------- column guards ------------------------------------------------

-- a driver (or anyone without trips.edit) may only fill the arrival odometer / end date / notes
create or replace function trips_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or can('trips.edit') then return new; end if;
  if (new.driver_id, new.vehicle_id, new.start_date, new.route, new.km_start, new.km_rate, new.road_advance,
      new.status, new.adjustments, new.extra_amount, new.recorded_net)
     is distinct from
     (old.driver_id, old.vehicle_id, old.start_date, old.route, old.km_start, old.km_rate, old.road_advance,
      old.status, old.adjustments, old.extra_amount, old.recorded_net) then
    raise exception 'يمكنك تعديل عداد الوصول والملاحظات فقط';
  end if;
  return new;
end $$;
drop trigger if exists trips_guard on trips;
create trigger trips_guard before update on trips for each row execute function trips_guard();

-- receiving a box transfer may only flip "received"
create or replace function box_transfers_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or can('cash.edit') then return new; end if;
  if (new.from_box, new.to_box, new.amount, new.move_date, new.note) is distinct from
     (old.from_box, old.to_box, old.amount, old.move_date, old.note)
     or (old.received and not new.received) then
    raise exception 'يمكنك تأكيد الاستلام فقط';
  end if;
  return new;
end $$;
drop trigger if exists box_transfers_guard on box_transfers;
create trigger box_transfers_guard before update on box_transfers for each row execute function box_transfers_guard();

-- a client payment and its cash entry are deleted together
create or replace function ledger_cash_link_del() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'client_ledger' then
    delete from cash_movements where ref_table = 'client_ledger' and ref_id = old.id;
  elsif old.ref_table = 'client_ledger' and old.ref_id is not null then
    delete from client_ledger where id = old.ref_id;
  elsif old.ref_table = 'manifest_items' and old.ref_id is not null and old.category = 'transport' and old.direction = 'in' then
    update manifest_items set paid_amount = greatest(paid_amount - old.amount, 0) where id = old.ref_id;
  end if;
  return old;
end $$;
revoke all on function ledger_cash_link_del() from public, anon, authenticated;
drop trigger if exists ledger_cash_link_del on client_ledger;
create trigger ledger_cash_link_del after delete on client_ledger for each row execute function ledger_cash_link_del();
drop trigger if exists cash_ledger_link_del on cash_movements;
create trigger cash_ledger_link_del after delete on cash_movements for each row execute function ledger_cash_link_del();

-- a deleted account line takes its (app-created, linked) charge with it
alter table client_ledger drop constraint client_ledger_manifest_item_id_fkey;
alter table client_ledger add constraint client_ledger_manifest_item_id_fkey
  foreign key (manifest_item_id) references manifest_items(id) on delete cascade;

-- cash counts: agents add, only cash.edit may change or delete
drop policy if exists cc_write on cash_counts;
create policy cc_ins on cash_counts for insert to authenticated with check (can('cash.count') and box_ok(box_id));
create policy cc_upd on cash_counts for update to authenticated
  using (can('cash.edit') and box_ok(box_id)) with check (can('cash.edit') and box_ok(box_id));
create policy cc_del on cash_counts for delete to authenticated using (can('cash.delete') and box_ok(box_id));

-- wages stay private: names for pick-lists come from this function
drop policy if exists emp_read on employees;
create policy emp_read on employees for select to authenticated using (can('employees.view') or id = app_employee());
create or replace function staff_list() returns table(id uuid, full_name text, job text, is_active boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.full_name, e.job, e.is_active from employees e where app_role() is not null order by e.full_name
$$;
revoke all on function staff_list() from public, anon;
grant execute on function staff_list() to authenticated;

-- trips: missing start odometer → arrival reading is the distance; adjustments count in the net
create or replace view v_trips with (security_invoker = true) as
select t.id, t.start_date, t.end_date, t.driver_id, t.vehicle_id, t.route, t.km_start, t.km_end, t.km_rate,
  t.road_advance, t.status, t.notes, t.created_by, t.created_at, t.adjustments, t.extra_amount, t.recorded_net, t.source,
  e.full_name as driver_name, v.code as vehicle,
  case when t.km_start is null then t.km_end else t.km_end - t.km_start end as km,
  round(((case when t.km_start is null then t.km_end else t.km_end - t.km_start end))::numeric * t.km_rate, 2) as km_amount,
  coalesce(x.expenses, 0) as expenses,
  t.road_advance - coalesce(x.expenses, 0) as road_left,
  coalesce(round(((case when t.km_start is null then t.km_end else t.km_end - t.km_start end))::numeric * t.km_rate, 2), 0)
    - (t.road_advance - coalesce(x.expenses, 0)) + t.extra_amount + coalesce(a.adj, 0) as net_due,
  coalesce(a.adj, 0) as adjustments_total
from trips t
join employees e on e.id = t.driver_id
left join vehicles v on v.id = t.vehicle_id
left join (select trip_id, sum(amount) as expenses from trip_expenses group by trip_id) x on x.trip_id = t.id
left join lateral (select sum((j->>'amount')::numeric) as adj
                   from jsonb_array_elements(case when jsonb_typeof(t.adjustments) = 'array' then t.adjustments else '[]'::jsonb end) j
                   where jsonb_typeof(j->'amount') = 'number') a on true;

-- views: no anon access, read-only for signed-in users
do $$
declare v text;
begin
  foreach v in array array['v_cash_balances','v_cash_total','v_client_balances','v_employee_balances','v_manifest_totals','v_trips','v_unpaid_items']
  loop
    execute format('revoke all on %I from anon', v);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', v);
    execute format('grant select on %I to authenticated', v);
  end loop;
end $$;

-- one-time first-admin setup flag
insert into settings(key, value) values ('bootstrap_done', 'true') on conflict (key) do nothing;

-- ---------- indexes ------------------------------------------------------
create index if not exists client_ledger_item_idx on client_ledger(manifest_item_id);
create index if not exists client_ledger_client_idx on client_ledger(client_id);
create index if not exists trip_expenses_trip_idx on trip_expenses(trip_id);
create index if not exists box_transfers_from_idx on box_transfers(from_box);
create index if not exists box_transfers_to_idx on box_transfers(to_box);
create index if not exists cash_movements_ref_idx on cash_movements(ref_table, ref_id);
create index if not exists cash_movements_box_date_idx on cash_movements(box_id, move_date);
create index if not exists manifest_items_client_idx on manifest_items(client_id);
create index if not exists manifest_items_manifest_idx on manifest_items(manifest_id);
create index if not exists trips_driver_idx on trips(driver_id);
