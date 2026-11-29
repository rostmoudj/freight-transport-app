-- 0014: parcel scanning (load / arrive / deliver), client brief, multi-item lines skip price learning.
-- Only new columns; existing values stay as they are.
alter table manifest_items add column if not exists loaded_at timestamptz;
alter table manifest_items add column if not exists arrived_at timestamptz;
alter table manifest_items add column if not exists scanned_by uuid;
insert into role_permissions(role, perm) values ('agent', 'parcels.scan'), ('manager', 'parcels.scan') on conflict do nothing;

-- «2 كرطونة + 1 موطو» is several items: its total is not one item's price
create or replace function learn_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text := item_key(new.details); u numeric;
begin
  if k is null or position('+' in k) > 0 or coalesce(new.amount, 0) <= 0 or new.pay_mode = 'free' then return new; end if;
  if tg_op = 'UPDATE' and old.amount is not distinct from new.amount and old.details is not distinct from new.details
     and old.qty is not distinct from new.qty and old.client_id is not distinct from new.client_id then return new; end if;
  u := round(new.amount / greatest(coalesce(new.qty, 1), 1), 2);
  if new.client_id is not null then
    insert into price_book(item_key, item_label, client_id, unit_price) values (k, trim(new.details), new.client_id, u)
      on conflict (item_key, client_id) where client_id is not null
      do update set unit_price = excluded.unit_price, item_label = excluded.item_label, uses = price_book.uses + 1, updated_at = now(), updated_by = auth.uid();
  end if;
  insert into price_book(item_key, item_label, client_id, unit_price) values (k, trim(new.details), null, u)
    on conflict (item_key) where client_id is null
    do update set unit_price = excluded.unit_price, item_label = excluded.item_label, uses = price_book.uses + 1, updated_at = now(), updated_by = auth.uid();
  return new;
end $$;

-- what the trip page shows when a known client is picked
create or replace function client_brief(p_client uuid, p_exclude uuid default null) returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'debt', coalesce((select sum(remaining) from v_unpaid_items where client_id = p_client and manifest_id is distinct from p_exclude), 0),
    'debt_lines', (select count(*) from v_unpaid_items where client_id = p_client and manifest_id is distinct from p_exclude),
    'balance', (select balance from v_client_balances where id = p_client and has_account),
    'last', coalesce((select jsonb_agg(x) from (
        select i.details, i.qty_text, i.amount, i.pay_mode, m.number, m.manifest_date, m.id manifest_id
        from manifest_items i join manifests m on m.id = i.manifest_id
        where i.client_id = p_client and i.manifest_id is distinct from p_exclude
        order by m.manifest_date desc, i.line_no desc limit 3) x), '[]'::jsonb)
  )
$$;
grant execute on function client_brief(uuid, uuid) to authenticated;

-- one scan of a parcel code: «load» at the sending depot, «arrive» at the receiving one, «deliver» to the client
create or replace function scan_parcel(p_code text, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i manifest_items; m manifests; already boolean := false; v_code text := upper(trim(p_code));
begin
  if not (can('parcels.scan') or can('manifests.edit')) then raise exception 'ليست لديك صلاحية مسح الطرود'; end if;
  v_code := coalesce(substring(v_code from '([0-9]+-[0-9]{2}-[A-Z0-9]{4})'), v_code);
  select * into i from manifest_items where code = v_code;
  if not found then raise exception 'لا يوجد طرد بهذا الكود: %', v_code; end if;
  select * into m from manifests where id = i.manifest_id;
  if p_action = 'load' then
    already := i.loaded_at is not null;
    update manifest_items set loaded_at = coalesce(loaded_at, now()), scanned_by = auth.uid() where id = i.id;
    update manifests set status = 'loaded' where id = m.id and status = 'open';
  elsif p_action = 'arrive' then
    already := i.arrived_at is not null;
    update manifest_items set loaded_at = coalesce(loaded_at, now()), arrived_at = coalesce(arrived_at, now()), scanned_by = auth.uid() where id = i.id;
    update manifests set status = 'arrived' where id = m.id and status in ('open', 'loaded');
  elsif p_action = 'deliver' then
    already := i.delivered;
    update manifest_items set loaded_at = coalesce(loaded_at, now()), arrived_at = coalesce(arrived_at, now()),
      delivered = true, delivered_at = coalesce(delivered_at, now()), scanned_by = auth.uid() where id = i.id;
  elsif p_action <> 'look' then raise exception 'عملية غير معروفة';
  end if;
  select * into i from manifest_items where id = i.id;
  select * into m from manifests where id = m.id;
  return jsonb_build_object(
    'id', i.id, 'code', i.code, 'already', already, 'action', p_action,
    'client', i.client_name, 'phone', i.phone, 'qty', i.qty_text, 'details', i.details, 'amount', i.amount,
    'pay_mode', i.pay_mode, 'remaining', case when i.pay_mode in ('destination', 'unpaid', 'unknown') then greatest(i.amount - i.paid_amount, 0) else 0 end,
    'loaded_at', i.loaded_at, 'arrived_at', i.arrived_at, 'delivered', i.delivered,
    'manifest_id', m.id, 'trip', m.number, 'date', m.manifest_date, 'from', m.from_depot, 'to', m.to_depot, 'status', m.status,
    'total', (select count(*) from manifest_items where manifest_id = m.id),
    'loaded', (select count(*) from manifest_items where manifest_id = m.id and loaded_at is not null),
    'arrived', (select count(*) from manifest_items where manifest_id = m.id and arrived_at is not null),
    'delivered_n', (select count(*) from manifest_items where manifest_id = m.id and delivered),
    'missing', coalesce((select jsonb_agg(jsonb_build_object('code', x.code, 'client', x.client_name, 'details', x.details, 'qty', x.qty_text) order by x.line_no)
        from manifest_items x where x.manifest_id = m.id and case when p_action = 'arrive' then x.arrived_at is null
          when p_action = 'deliver' then not x.delivered else x.loaded_at is null end), '[]'::jsonb)
  );
end $$;
revoke all on function scan_parcel(text, text) from public, anon;
grant execute on function scan_parcel(text, text) to authenticated;

-- the public tracking page also knows the scans
create or replace function track_parcel(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', i.code, 'trip', m.number, 'date', m.manifest_date,
    'from', (select name_ar from depots where id = m.from_depot), 'to', (select name_ar from depots where id = m.to_depot),
    'client', split_part(trim(i.client_name), ' ', 1), 'qty', i.qty_text, 'details', i.details,
    'stage', case when i.delivered then 'delivered'
                  when i.arrived_at is not null or m.status in ('arrived', 'closed') then 'arrived'
                  when i.loaded_at is not null or m.status = 'loaded' then 'on_road'
                  else 'at_origin' end,
    'loaded_at', i.loaded_at, 'arrived_at', i.arrived_at, 'delivered_at', i.delivered_at,
    'pay', case when i.pay_mode = 'origin' then 'paid' when i.pay_mode = 'free' then 'free' when i.pay_mode = 'account' then 'account'
                when i.amount > i.paid_amount then 'due' else 'paid' end,
    'remaining', case when i.pay_mode in ('destination', 'unpaid', 'unknown') then greatest(i.amount - i.paid_amount, 0) else 0 end,
    'to_phone', (select phone from depots where id = m.to_depot), 'from_phone', (select phone from depots where id = m.from_depot)
  )
  from manifest_items i join manifests m on m.id = i.manifest_id
  where i.code = upper(trim(p_code))
$$;
