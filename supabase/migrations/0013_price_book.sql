-- 0013: price memory (ذاكرة الأسعار). Learns the price of each item per client and in general.
-- Nothing in manifest_items changes: the book is a new table filled from history and from new entries.

-- same spelling rules as itemKey() in src/lib/prices.ts
create or replace function item_key(p text) returns text
language plpgsql immutable set search_path = public as $$
declare k text;
begin
  if p is null then return null; end if;
  k := lower(trim(regexp_replace(replace(p, 'ـ', ''), '\s+', ' ', 'g')));
  k := translate(k, 'أإآةى', 'اااهي');
  k := regexp_replace(k, '([^ ])ا', '\1', 'g');           -- كليماتيزور = كليمتيزور
  k := regexp_replace(k, '([^ ])ا', '\1', 'g');
  k := case k when 'كرطن' then 'كرطونه' when 'كرتونه' then 'كرطونه' when 'سشيت' then 'سشي'
              when 'شكير' then 'شكره' when 'شولت' then 'شوله' else k end;
  return nullif(k, '');
end $$;

create table if not exists price_book (
  id bigint generated always as identity primary key,
  item_key text not null,
  item_label text not null,
  client_id uuid references clients(id) on delete cascade,
  unit_price numeric(14,2) not null check (unit_price >= 0),
  uses int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create unique index if not exists price_book_client_key on price_book(item_key, client_id) where client_id is not null;
create unique index if not exists price_book_general_key on price_book(item_key) where client_id is null;
alter table price_book enable row level security;
drop policy if exists price_book_read on price_book;
create policy price_book_read on price_book for select to authenticated using (can('manifests.view') or can('manifests.edit') or can('manifests.create'));
drop policy if exists price_book_write on price_book;
create policy price_book_write on price_book for update to authenticated using (can('prices.edit')) with check (can('prices.edit'));
drop policy if exists price_book_del on price_book;
create policy price_book_del on price_book for delete to authenticated using (can('prices.edit'));
drop policy if exists price_book_ins on price_book;
create policy price_book_ins on price_book for insert to authenticated with check (can('prices.edit'));
insert into role_permissions(role, perm) values ('manager', 'prices.edit') on conflict do nothing;

-- learn from every line typed in the app
create or replace function learn_price() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text := item_key(new.details); u numeric;
begin
  if k is null or coalesce(new.amount, 0) <= 0 or new.pay_mode = 'free' then return new; end if;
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
drop trigger if exists learn_price on manifest_items;
create trigger learn_price after insert or update on manifest_items for each row execute function learn_price();

-- start from the history: per client = its latest price, general = median of the latest 60 lines
insert into price_book(item_key, item_label, client_id, unit_price, uses, updated_at, updated_by)
select distinct on (item_key(i.details), i.client_id) item_key(i.details), trim(i.details), i.client_id,
       round(i.amount / greatest(coalesce(i.qty, 1), 1), 2),
       count(*) over (partition by item_key(i.details), i.client_id), m.manifest_date::timestamptz, null
from manifest_items i join manifests m on m.id = i.manifest_id
where i.client_id is not null and i.amount > 0 and item_key(i.details) is not null and i.pay_mode <> 'free'
order by item_key(i.details), i.client_id, m.manifest_date desc, i.line_no desc
on conflict do nothing;

insert into price_book(item_key, item_label, client_id, unit_price, uses, updated_at, updated_by)
select k, (array_agg(lbl order by d desc))[1], null,
       round(percentile_cont(0.5) within group (order by u)::numeric, -1), count(*), max(d)::timestamptz, null
from (
  select item_key(i.details) k, trim(i.details) lbl, i.amount / greatest(coalesce(i.qty, 1), 1) u, m.manifest_date d,
         row_number() over (partition by item_key(i.details) order by m.manifest_date desc) rn
  from manifest_items i join manifests m on m.id = i.manifest_id
  where i.amount > 0 and item_key(i.details) is not null and i.pay_mode <> 'free'
) x where rn <= 60
group by k
on conflict do nothing;
