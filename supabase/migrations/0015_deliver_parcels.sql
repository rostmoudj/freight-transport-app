-- 0015: the «التسليم» screen — hand several parcels of one client over at once, set their price and collect the money.
create or replace function deliver_parcels(p_items jsonb, p_box smallint, p_collect boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x jsonb; it record; v_amount numeric; v_rem numeric; collected numeric := 0; n int := 0; synced uuid[] := '{}';
begin
  if not (can('parcels.scan') or can('manifests.edit')) then raise exception 'ليست لديك صلاحية تسليم الطرود'; end if;
  if p_collect and not can('debts.collect') then raise exception 'ليست لديك صلاحية التحصيل'; end if;
  if p_collect and not box_ok(p_box) then raise exception 'لا يمكنك التحصيل في هذا الصندوق'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    select i.*, m.number, m.created_by m_created_by, m.to_depot into it
      from manifest_items i join manifests m on m.id = i.manifest_id where i.id = (x->>'id')::uuid for update of i;
    if not found then raise exception 'الطرد غير موجود'; end if;
    -- the price is written at delivery when it was left empty
    v_amount := coalesce(nullif(x->>'amount', '')::numeric, it.amount);
    if v_amount < 0 then raise exception 'المبلغ غير صحيح'; end if;
    if v_amount <> it.amount and it.paid_amount > 0 then raise exception 'لا يمكن تغيير مبلغ طرد مدفوع جزئيًا: %', it.client_name; end if;
    update manifest_items set amount = v_amount, delivered = true, delivered_at = coalesce(delivered_at, now()),
      loaded_at = coalesce(loaded_at, now()), arrived_at = coalesce(arrived_at, now()), scanned_by = auth.uid()
     where id = it.id;
    n := n + 1;
    v_rem := v_amount - it.paid_amount;
    if p_collect and v_rem > 0 and it.pay_mode in ('destination', 'unpaid', 'unknown') then
      if it.pay_mode = 'destination' and it.m_created_by is not null then
        -- app trips: the trip's own cash sync books it in the receiving depot's box
        update manifest_items set paid_amount = v_amount where id = it.id;
        synced := array_append(synced, it.manifest_id);
      else
        update manifest_items set paid_amount = paid_amount + v_rem where id = it.id;
        insert into cash_movements(box_id, move_date, direction, category, amount, description, ref_table, ref_id, created_by)
        values (p_box, current_date, 'in', 'transport', v_rem,
                'تحصيل عند التسليم ' || coalesce(it.client_name, '') || ' — رحلة ' || it.number || '/' || it.line_no,
                'manifest_items', it.id, auth.uid());
      end if;
      collected := collected + v_rem;
    end if;
  end loop;
  for x in select to_jsonb(u) from (select distinct unnest(synced) u) s loop
    perform sync_manifest_cash((x #>> '{}')::uuid);
  end loop;
  return jsonb_build_object('delivered', n, 'collected', collected);
end $$;
revoke all on function deliver_parcels(jsonb, smallint, boolean) from public, anon;
grant execute on function deliver_parcels(jsonb, smallint, boolean) to authenticated;
