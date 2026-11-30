-- 0017: every record knows who created it and when, who changed it last and when.
-- New columns only; the server fills them (the phone cannot forge them). History comes from audit_log.

-- 1) a row id for tables without "id" (settings, permissions)
create or replace function audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into audit_log(user_id, table_name, row_id, op, old_data, new_data)
  values (auth.uid(), tg_table_name,
          coalesce(j->>'id', j->>'key', nullif(concat_ws(':', j->>'role', j->>'perm'), ''), ''),
          tg_op,
          case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
          case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

-- 2) the stamp: created_* kept forever, updated_* set on every change
create or replace function stamp_row() returns trigger
language plpgsql set search_path = public as $$
declare me uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    new.created_at := case when me is null then coalesce(new.created_at, now()) else now() end;
    -- trips / manifests: an empty creator means «imported from the files» and must stay empty
    if tg_table_name in ('manifests', 'trips') then
      if new.created_by is not null and me is not null then new.created_by := me; end if;
    else
      new.created_by := coalesce(me, new.created_by);
    end if;
  else
    new.created_at := old.created_at; new.created_by := old.created_by;
    if to_jsonb(new) - 'updated_at' - 'updated_by' is distinct from to_jsonb(old) - 'updated_at' - 'updated_by' then
      new.updated_at := now(); new.updated_by := me;
    else
      new.updated_at := old.updated_at; new.updated_by := old.updated_by;
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
  tabs text[] := array['box_transfers','cash_boxes','cash_counts','cash_movements','client_ledger','clients','depots',
    'employee_ledger','employees','load_products','load_weight_tariff','manifest_items','manifests','money_transfers',
    'price_book','profiles','public_transport_tiers','rent_payments','role_permissions','settings','trip_expenses','trips',
    'vehicles','victo_loads'];
  audited text[] := array['cash_boxes','depots','load_products','load_weight_tariff','public_transport_tiers','role_permissions','settings','vehicles'];
begin
  foreach t in array tabs loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table %I add column if not exists created_at timestamptz default now()', t);
    execute format('alter table %I add column if not exists created_by uuid', t);
    execute format('alter table %I add column if not exists updated_at timestamptz', t);
    execute format('alter table %I add column if not exists updated_by uuid', t);
    execute format('drop trigger if exists a_stamp on %I', t);
    execute format('create trigger a_stamp before insert or update on %I for each row execute function stamp_row()', t);
  end loop;
  foreach t in array audited loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop trigger if exists %I on %I', t || '_audit', t);
    execute format('create trigger %I after insert or update or delete on %I for each row execute function audit_trigger()', t || '_audit', t);
  end loop;
end $$;

-- 3) fill the old rows from the history (without touching any value, and without firing the stamp)
do $$
declare t text; imp_from timestamptz; imp_to timestamptz;
  tabs text[] := array['box_transfers','cash_counts','cash_movements','client_ledger','clients','employee_ledger','employees',
    'manifest_items','manifests','money_transfers','rent_payments','trip_expenses','trips','victo_loads'];
begin
  -- the first big import (its rows were written by the import page, they are «from the files»)
  select min(at) - interval '2 minutes', max(at) + interval '2 minutes' into imp_from, imp_to
    from audit_log where at between '2026-11-29 15:04:00+00' and '2026-11-29 15:08:00+00';
  foreach t in array tabs loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('alter table %I disable trigger user', t);
    -- creator: the user of the INSERT, unless it was the import
    execute format($q$
      update %I x set created_by = a.user_id, created_at = coalesce(x.created_at, a.at)
      from (select distinct on (row_id) row_id, user_id, at from audit_log
            where table_name = %L and op = 'INSERT' order by row_id, at) a
      where a.row_id = x.id::text and x.created_by is null and a.user_id is not null
        and not (a.at between %L and %L) and %L not in ('manifests', 'trips')$q$, t, t, imp_from, imp_to, t);
    -- last change
    execute format($q$
      update %I x set updated_at = a.at, updated_by = a.user_id
      from (select distinct on (row_id) row_id, user_id, at from audit_log
            where table_name = %L and op = 'UPDATE' order by row_id, at desc) a
      where a.row_id = x.id::text and x.updated_at is null$q$, t, t);
    execute format('alter table %I enable trigger user', t);
  end loop;
end $$;

-- 4) names of the users (everyone may know who did what, nothing more)
create or replace function user_names() returns table(user_id uuid, full_name text, role text)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.full_name, p.role from profiles p
$$;
revoke all on function user_names() from public, anon;
grant execute on function user_names() to authenticated;

-- 5) the history of one record
insert into role_permissions(role, perm) values ('manager', 'audit.view'), ('manager', 'history.view'), ('agent', 'history.view')
  on conflict do nothing;
create or replace function row_history(p_table text, p_id text) returns setof audit_log
language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('audit.view') or can('history.view')) then raise exception 'ليست لديك صلاحية عرض السجل'; end if;
  return query select * from audit_log where table_name = p_table and row_id = p_id order by at desc, id desc limit 200;
end $$;
revoke all on function row_history(text, text) from public, anon;
grant execute on function row_history(text, text) to authenticated;

create index if not exists audit_log_row_idx on audit_log(table_name, row_id, at desc);
create index if not exists audit_log_at_idx on audit_log(at desc, id desc);
create index if not exists audit_log_user_idx on audit_log(user_id, at desc);
