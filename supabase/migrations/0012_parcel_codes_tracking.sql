-- =====================================================================
-- v2.3 — every parcel gets a tracking code (printed as text + QR on its receipt),
-- and a public, read-only tracking lookup by code. Existing values are not changed:
-- the code is a new column.
-- =====================================================================

alter table manifest_items add column if not exists code text;

create or replace function new_parcel_code(p_number int, p_line int) returns text
language plpgsql volatile set search_path = public as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; r text; c text;
begin
  loop
    r := '';
    for k in 1..4 loop r := r || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    c := p_number || '-' || lpad(p_line::text, 2, '0') || '-' || r;
    exit when not exists (select 1 from manifest_items where code = c);
  end loop;
  return c;
end $$;

create or replace function parcel_code_default() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.code is null then
    new.code := new_parcel_code((select number from manifests where id = new.manifest_id), new.line_no);
  end if;
  return new;
end $$;
drop trigger if exists parcel_code_default on manifest_items;
create trigger parcel_code_default before insert on manifest_items for each row execute function parcel_code_default();

-- codes for the parcels already in the database (audit trail off for this one-time fill)
alter table manifest_items disable trigger user;
update manifest_items i set code = new_parcel_code(m.number, i.line_no)
  from manifests m where m.id = i.manifest_id and i.code is null;
alter table manifest_items enable trigger user;

create unique index if not exists manifest_items_code_key on manifest_items(code);

-- public tracking: only what the customer needs, nothing else
create or replace function track_parcel(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'code', i.code,
    'trip', m.number,
    'date', m.manifest_date,
    'from', (select name_ar from depots where id = m.from_depot),
    'to', (select name_ar from depots where id = m.to_depot),
    'client', split_part(trim(i.client_name), ' ', 1),
    'qty', i.qty_text,
    'details', i.details,
    'stage', case when i.delivered then 'delivered'
                  when m.status in ('arrived', 'closed') then 'arrived'
                  when m.status = 'loaded' then 'on_road'
                  else 'at_origin' end,
    'delivered_at', i.delivered_at,
    'pay', case when i.pay_mode = 'origin' then 'paid'
                when i.pay_mode = 'free' then 'free'
                when i.pay_mode = 'account' then 'account'
                when i.amount > i.paid_amount then 'due' else 'paid' end,
    'remaining', case when i.pay_mode in ('destination', 'unpaid', 'unknown') then greatest(i.amount - i.paid_amount, 0) else 0 end,
    'to_phone', (select phone from depots where id = m.to_depot),
    'from_phone', (select phone from depots where id = m.from_depot)
  )
  from manifest_items i join manifests m on m.id = i.manifest_id
  where i.code = upper(trim(p_code))
$$;
revoke all on function track_parcel(text) from public;
grant execute on function track_parcel(text) to anon, authenticated;
revoke all on function new_parcel_code(int, int) from public, anon;
