-- =====================================================================
-- v2.0 — a manifest IS the trip. Driver accounts hang off the trip,
-- payments marked on a trip reach the right depot box, debts can be
-- paid per trip or in total. Stored business data is not changed.
-- =====================================================================

-- driver account of a trip
alter table trips add column if not exists manifest_id uuid references manifests(id) on delete set null;
create index if not exists trips_manifest_idx on trips(manifest_id);

-- let internal re-syncs delete cash rows without the "undo the payment" side effect
create or replace function ledger_cash_link_del() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.cash_sync', true), '') = '1' then return old; end if;
  if tg_table_name = 'client_ledger' then
    delete from cash_movements where ref_table = 'client_ledger' and ref_id = old.id;
  elsif old.ref_table = 'client_ledger' and old.ref_id is not null then
    delete from client_ledger where id = old.ref_id;
  elsif old.ref_table = 'manifest_items' and old.ref_id is not null and old.category = 'transport' and old.direction = 'in' then
    update manifest_items set paid_amount = greatest(paid_amount - old.amount, 0) where id = old.ref_id;
  end if;
  return old;
end $$;

-- after a trip is saved: every line marked paid at the sending depot (origin) or the receiving
-- depot (destination) gets exactly one matching cash entry in that depot's box.
-- Imported trips (created_by is null) are skipped: their money is already in the imported box sheets.
create or replace function sync_manifest_cash(p_manifest uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m record; it record; want_box smallint; have numeric; have_box smallint;
begin
  if not (can('manifests.edit') or can('manifests.create')) then raise exception 'ليست لديك صلاحية'; end if;
  select * into m from manifests where id = p_manifest;
  if not found or m.created_by is null then return; end if;
  perform set_config('app.cash_sync', '1', true);
  for it in select * from manifest_items where manifest_id = p_manifest and pay_mode in ('origin', 'destination') loop
    want_box := case when it.pay_mode = 'origin' then m.from_depot else m.to_depot end;
    select coalesce(sum(amount), 0), min(box_id) into have, have_box from cash_movements
     where ref_table = 'manifest_items' and ref_id = it.id and category = 'transport' and direction = 'in';
    if have = it.paid_amount and (it.paid_amount = 0 or have_box = want_box) then continue; end if;
    delete from cash_movements where ref_table = 'manifest_items' and ref_id = it.id and category = 'transport' and direction = 'in';
    if it.paid_amount > 0 then
      insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
      values (want_box, current_date, 'in', 'transport', it.paid_amount,
              it.line_no || '/' || m.number || ' — ' || coalesce(it.client_name, ''), 'manifest_items', it.id, auth.uid());
    end if;
  end loop;
  perform set_config('app.cash_sync', '', true);
end $$;

-- pay a client's debts: all trips (oldest first) or one trip only
create or replace function pay_client_debt(p_client uuid, p_amount numeric, p_box smallint, p_date date, p_manifest uuid default null)
returns numeric language plpgsql set search_path = public as $$
declare left_ numeric := coalesce(p_amount, 0); owed numeric; it record; part numeric; nm text; refs text := '';
begin
  if not can('debts.collect') then raise exception 'ليست لديك صلاحية التحصيل'; end if;
  if left_ <= 0 then raise exception 'المبلغ غير صحيح'; end if;
  select coalesce(sum(i.amount - i.paid_amount), 0) into owed
    from manifest_items i where i.client_id = p_client and i.pay_mode in ('unpaid', 'unknown', 'destination')
     and i.amount > i.paid_amount and (p_manifest is null or i.manifest_id = p_manifest);
  if p_amount > owed + 0.001 then
    raise exception 'المبلغ أكبر من الدين (%)', to_char(owed, 'FM999,999,990.00');
  end if;
  for it in select i.*, m.number from manifest_items i join manifests m on m.id = i.manifest_id
             where i.client_id = p_client and i.pay_mode in ('unpaid', 'unknown', 'destination') and i.amount > i.paid_amount
               and (p_manifest is null or i.manifest_id = p_manifest)
             order by m.manifest_date, m.number, i.line_no for update of i loop
    exit when left_ <= 0;
    part := least(left_, it.amount - it.paid_amount);
    update manifest_items set paid_amount = paid_amount + part where id = it.id;
    left_ := left_ - part;
    refs := refs || case when refs = '' then '' else '، ' end || it.line_no || '/' || it.number;
  end loop;
  select name into nm from clients where id = p_client;
  insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
  values (p_box, p_date, 'in', 'client_payment', p_amount,
          'تسديد دين ' || coalesce(nm, '') || ' — ' || left(refs, 400), 'clients', p_client, auth.uid());
  return owed - p_amount;
end $$;

revoke all on function sync_manifest_cash(uuid), pay_client_debt(uuid,numeric,smallint,date,uuid) from public, anon;
grant execute on function sync_manifest_cash(uuid), pay_client_debt(uuid,numeric,smallint,date,uuid) to authenticated;

-- lines with an amount but no «خالص» are debts (owner's rule) → they appear in the debts list
create or replace view v_unpaid_items with (security_invoker = true) as
select i.id, m.number, m.manifest_date, m.from_depot, m.to_depot, m.kind, v.code as vehicle, i.line_no,
  i.client_id, i.client_name, i.phone, i.qty_text, i.details, i.amount, i.paid_amount,
  i.amount - i.paid_amount as remaining, i.pay_mode, i.pay_note, m.id as manifest_id
from manifest_items i
join manifests m on m.id = i.manifest_id
left join vehicles v on v.id = m.vehicle_id
where i.pay_mode in ('unpaid', 'destination', 'unknown') and i.amount > i.paid_amount;

create or replace view v_manifest_totals with (security_invoker = true) as
select m.id, m.number, m.manifest_date, m.from_depot, m.to_depot, m.kind, m.status,
  v.code as vehicle, e.full_name as driver,
  count(i.id) as lines,
  coalesce(sum(i.amount), 0) as total,
  coalesce(sum(i.amount) filter (where i.pay_mode = 'origin'), 0) as paid_origin,
  coalesce(sum(i.amount) filter (where i.pay_mode = 'destination'), 0) as to_collect_dest,
  coalesce(sum(i.amount) filter (where i.pay_mode = 'account'), 0) as on_account,
  coalesce(sum(i.amount - i.paid_amount) filter (where i.pay_mode in ('unpaid', 'unknown')), 0) as unpaid,
  count(i.id) filter (where not i.delivered) as not_delivered
from manifests m
left join manifest_items i on i.manifest_id = m.id
left join vehicles v on v.id = m.vehicle_id
left join employees e on e.id = m.driver_id
group by m.id, v.code, e.full_name;

do $$
declare v text;
begin
  foreach v in array array['v_unpaid_items','v_manifest_totals'] loop
    execute format('revoke all on %I from anon', v);
    execute format('revoke insert, update, delete, truncate on %I from authenticated', v);
    execute format('grant select on %I to authenticated', v);
  end loop;
end $$;
