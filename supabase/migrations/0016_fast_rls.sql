-- 0016: speed. Every security rule called can()/app_role() once PER ROW (7 700 rows → ~0.7 s per query).
-- Wrapped in (SELECT …) PostgreSQL evaluates them once per query. Same rules, same results — only faster.
create or replace function my_boxes() returns smallint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from cash_boxes where depot_id = app_depot()
$$;
grant execute on function my_boxes() to authenticated;

do $$
declare p record; q text; c text; stmt text;
begin
  for p in select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' loop
    q := p.qual; c := p.with_check;
    -- box_ok(col) → one look-up of the user's boxes per query
    q := regexp_replace(q, 'box_ok\((\w+)\)', '((SELECT can(''cash.all_boxes''::text)) OR (\1 IN (SELECT unnest(my_boxes()))))', 'g');
    c := regexp_replace(c, 'box_ok\((\w+)\)', '((SELECT can(''cash.all_boxes''::text)) OR (\1 IN (SELECT unnest(my_boxes()))))', 'g');
    -- can('x'), app_role(), auth.uid(), is_boss() → evaluated once
    q := regexp_replace(q, '(?<!SELECT )can\(''([a-z_.]+)''::text\)', '(SELECT can(''\1''::text))', 'g');
    c := regexp_replace(c, '(?<!SELECT )can\(''([a-z_.]+)''::text\)', '(SELECT can(''\1''::text))', 'g');
    q := regexp_replace(q, '(?<!SELECT )app_role\(\)', '(SELECT app_role())', 'g');
    c := regexp_replace(c, '(?<!SELECT )app_role\(\)', '(SELECT app_role())', 'g');
    q := regexp_replace(q, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    c := regexp_replace(c, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    q := regexp_replace(q, '(?<!SELECT )is_boss\(\)', '(SELECT is_boss())', 'g');
    c := regexp_replace(c, '(?<!SELECT )is_boss\(\)', '(SELECT is_boss())', 'g');
    if q is distinct from p.qual or c is distinct from p.with_check then
      stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
      if q is not null then stmt := stmt || format(' using (%s)', q); end if;
      if c is not null then stmt := stmt || format(' with check (%s)', c); end if;
      execute stmt;
    end if;
  end loop;
end $$;

-- the lists the app reads most
create index if not exists manifest_items_open_idx on manifest_items(manifest_id) where not delivered;
create index if not exists manifest_items_delivered_at_idx on manifest_items(delivered_at) where delivered_at is not null;
create index if not exists price_book_client_idx on price_book(client_id);
