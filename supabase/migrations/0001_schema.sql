-- =====================================================================
-- TRANS SPEED (نقل البضائع حلوى) — القرارة ⇄ الجزائر
-- Schema v1
-- =====================================================================

create extension if not exists pg_trgm;

-- ---------- Reference ------------------------------------------------
create table depots (
  id          smallint primary key,
  code        text not null unique,            -- GRR / ALG
  name_ar     text not null,
  phone       text
);
insert into depots values (1,'GRR','القرارة','0697.51.35.86'), (2,'ALG','الجزائر','0697.51.35.78');

create table vehicles (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,            -- HD 19, HD 20, ISUZU
  label       text,
  plate       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table employees (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  phone         text,
  job           text not null default 'worker'
                check (job in ('manager','depot_agent','driver','worker','other')),
  depot_id      smallint references depots(id),
  daily_wage    numeric(12,2),
  monthly_wage  numeric(12,2),
  hired_on      date,
  left_on       date,
  is_active     boolean not null default true,
  notes         text,
  created_at    timestamptz not null default now()
);

-- App users (linked to Supabase auth) ---------------------------------
create table profiles (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  full_name    text not null,
  phone        text unique,
  role         text not null default 'agent'
               check (role in ('admin','manager','agent','driver','viewer')),
  depot_id     smallint references depots(id),
  employee_id  uuid references employees(id),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

create table settings (
  key    text primary key,
  value  jsonb not null
);
insert into settings values
  ('km_rate_default', '7.5'),
  ('km_rates', '[7.5, 8.5]'),
  ('trip_road_advance', '20000'),
  ('company', '{"name_ar":"نقل البضائع حلوى","name_lat":"Transpeed","hours":"السبت – الخميس 08:00–13:00 / 14:00–16:30، الخميس 08:00–13:00"}');

-- ---------- Clients & accounts --------------------------------------
create table clients (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  phone           text,
  phone2          text,
  city            text,
  has_account     boolean not null default false,   -- زبون بالحساب (BON TRANSPORT)
  opening_balance numeric(14,2) not null default 0, -- SOLDE 2025
  notes           text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
create index clients_name_trgm on clients using gin (name gin_trgm_ops);
create index clients_phone_idx on clients (phone);

-- ---------- Manifests (القوائم) --------------------------------------
create table manifests (
  id            uuid primary key default gen_random_uuid(),
  number        integer not null,                 -- رقم القائمة 685…
  manifest_date date not null,
  from_depot    smallint not null references depots(id),
  to_depot      smallint not null references depots(id),
  vehicle_id    uuid references vehicles(id),
  driver_id     uuid references employees(id),
  kind          text not null default 'regular'
                check (kind in ('regular','course','public')),  -- عادية / كورسة / نقل عمومي
  route_note    text,                                 -- مثلا: وهران ----- القرارة
  status        text not null default 'open'
                check (status in ('open','loaded','arrived','closed')),
  notes         text,
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  check (from_depot <> to_depot or kind = 'course'),
  unique (number, from_depot)
);
create index manifests_date_idx on manifests (manifest_date desc);

create table manifest_items (
  id             uuid primary key default gen_random_uuid(),
  manifest_id    uuid not null references manifests(id) on delete cascade,
  line_no        integer not null,
  client_id      uuid references clients(id),
  client_name    text not null,                    -- الاسم كما كُتب
  phone          text,
  qty_text       text,                             -- "39+35"
  qty            numeric(10,2),                    -- المجموع المحسوب
  details        text,                             -- التفاصيل
  amount         numeric(14,2) not null default 0, -- المبلغ
  pay_mode       text not null default 'origin'
                 check (pay_mode in ('origin','destination','account','unpaid','free')),
                 -- خالص في الانطلاق / يدفع في الوصول / على الحساب / مرفوع (دين) / مجاني
  paid_amount    numeric(14,2) not null default 0,
  pay_note       text,                             -- "بقيت 500دج"
  declared_value numeric(14,2),                    -- أمانة 34500
  delivered      boolean not null default false,
  delivered_at   timestamptz,
  created_at     timestamptz not null default now(),
  unique (manifest_id, line_no)
);
create index manifest_items_client_idx on manifest_items (client_id);
create index manifest_items_name_trgm on manifest_items using gin (client_name gin_trgm_ops);

-- Client ledger (حساب الزبون / BON TRANSPORT) ---------------------------
-- amount > 0 : على الزبون (نقل، سلعة، سلف)   amount < 0 : دفع / تسوية / شراء منه
create table client_ledger (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references clients(id) on delete cascade,
  entry_date       date not null,
  kind             text not null default 'charge'
                   check (kind in ('charge','payment','adjustment','advance','purchase')),
  description      text,
  qty_text         text,
  ref              text,                            -- 713/73
  amount           numeric(14,2) not null,
  manifest_item_id uuid references manifest_items(id) on delete set null,
  depot_id         smallint references depots(id),
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now()
);
create index client_ledger_client_idx on client_ledger (client_id, entry_date);

-- ---------- Cash (الصناديق) ------------------------------------------
create table cash_boxes (
  id        smallint primary key,
  name_ar   text not null,
  depot_id  smallint references depots(id)
);
insert into cash_boxes values (1,'صندوق القرارة',1),(2,'صندوق الجزائر',2),(3,'الصندوق المركزي',null);

create table cash_movements (
  id           uuid primary key default gen_random_uuid(),
  box_id       smallint not null references cash_boxes(id),
  move_date    date not null,
  direction    text not null check (direction in ('in','out')),
  category     text not null default 'other',
               -- transport, client_payment, transfer_in, transfer_out, fuel, food, road,
               -- wage, advance, rent, electricity, purchase, box_transfer, other
  amount       numeric(14,2) not null check (amount >= 0),
  description  text,
  ref_table    text,
  ref_id       uuid,
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now()
);
create index cash_movements_box_idx on cash_movements (box_id, move_date);

create table cash_counts (                         -- العد بالفئات
  id            uuid primary key default gen_random_uuid(),
  box_id        smallint not null references cash_boxes(id),
  count_date    date not null,
  denominations jsonb not null,                    -- {"2000":55,"1000":61,...}
  total         numeric(14,2) not null,
  note          text,
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  unique (box_id, count_date)
);

-- ---------- Money transfers (الحوالات) -------------------------------
create table money_transfers (
  id            uuid primary key default gen_random_uuid(),
  deposit_date  date not null,
  from_depot    smallint not null references depots(id),
  to_depot      smallint not null references depots(id),
  sender_name   text not null,
  sender_phone  text,
  receiver_name text,
  receiver_phone text,
  amount        numeric(14,2) not null check (amount > 0),
  commission    numeric(14,2) not null default 0,
  paid_amount   numeric(14,2),
  paid_date     date,
  status        text not null default 'pending' check (status in ('pending','paid','cancelled')),
  note          text,
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now()
);

-- ---------- Trips & driver expenses (الرحلات ومصاريف السائق) --------
create table trips (
  id            uuid primary key default gen_random_uuid(),
  start_date    date not null,
  end_date      date,
  driver_id     uuid not null references employees(id),
  vehicle_id    uuid references vehicles(id),
  route         text,
  km_start      integer,
  km_end        integer,
  km_rate       numeric(6,2) not null default 7.5,
  road_advance  numeric(14,2) not null default 0,     -- المبلغ المدفوع لمصاريف الطريق
  status        text not null default 'open' check (status in ('open','done')),
  notes         text,
  created_by    uuid references auth.users(id),
  created_at    timestamptz not null default now(),
  check (km_end is null or km_start is null or km_end >= km_start)
);

create table trip_expenses (
  id          uuid primary key default gen_random_uuid(),
  trip_id     uuid not null references trips(id) on delete cascade,
  category    text not null check (category in ('fuel','food','road','repair','other')),
  place       text,
  amount      numeric(14,2) not null check (amount >= 0),
  note        text,
  receipt_path text,
  created_at  timestamptz not null default now()
);

-- ---------- Advances & wages (السلف والأجور) ------------------------
create table employee_advances (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references employees(id),
  adv_date     date not null,
  amount       numeric(14,2) not null,            -- + سلفة / - إرجاع
  note         text,
  created_at   timestamptz not null default now()
);

create table wage_payments (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references employees(id),
  period_month date not null,                      -- أول يوم من الشهر
  days_worked  numeric(5,2),
  gross        numeric(14,2) not null,
  advances_deducted numeric(14,2) not null default 0,
  net_paid     numeric(14,2) not null,
  paid_date    date,
  note         text,
  created_at   timestamptz not null default now(),
  unique (employee_id, period_month)
);

-- ---------- Rent (الكراء) -------------------------------------------
create table rent_payments (
  id           uuid primary key default gen_random_uuid(),
  depot_id     smallint not null references depots(id),
  period_start date not null,
  period_end   date not null,
  amount       numeric(14,2) not null,
  paid_by      text,
  received_by  text,
  paid_date    date,
  note         text,
  created_at   timestamptz not null default now()
);

-- ---------- Public transport (النقل العمومي) ------------------------
create table public_transport_tiers (
  min_amount  numeric(14,2) not null,
  max_amount  numeric(14,2) not null,
  rate        numeric(5,4) not null,
  primary key (min_amount)
);
insert into public_transport_tiers values
  (1000,10000,0.10),(10000,15000,0.15),(15000,20000,0.20),
  (20000,25000,0.25),(25000,30000,0.30),(30000,40000,0.40);

-- ---------- VICTO load agreement (اتفاقية الحمولة مع فيكتو) ----------
create table load_products (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,                 -- بالفرنسية: Tuyau gaz, Waterstop…
  unit_price numeric(12,2) not null,
  is_active  boolean not null default true
);

create table load_weight_tariff (                   -- السعر حسب الوزن والمسافة
  weight_min  integer not null,
  weight_max  integer not null,
  km_max      integer not null,
  price       numeric(12,2) not null,
  primary key (weight_min, km_max)
);

create table victo_loads (
  id           uuid primary key default gen_random_uuid(),
  load_date    date not null,
  vehicle_id   uuid references vehicles(id),
  destination  text,
  mode         text not null check (mode in ('price','km')),
  km           integer,
  weight_kg    integer,
  items        jsonb not null default '[]',         -- [{product, unit_price, qty}]
  total        numeric(14,2) not null default 0,
  client_ledger_id uuid references client_ledger(id) on delete set null,
  note         text,
  created_at   timestamptz not null default now()
);

-- ---------- Audit ---------------------------------------------------
create table audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  table_name text not null,
  row_id     text,
  op         text not null,
  old_data   jsonb,
  new_data   jsonb
);

-- =====================================================================
-- Computed views
-- =====================================================================
create view v_client_balances with (security_invoker = true) as
select c.id, c.name, c.phone, c.has_account,
       c.opening_balance,
       coalesce(sum(l.amount),0)                          as movements,
       c.opening_balance + coalesce(sum(l.amount),0)      as balance,
       max(l.entry_date)                                  as last_entry
from clients c
left join client_ledger l on l.client_id = c.id
group by c.id;

create view v_unpaid_items with (security_invoker = true) as   -- قائمة الديون
select i.id, m.number, m.manifest_date, m.from_depot, m.to_depot, m.kind,
       v.code as vehicle, i.line_no, i.client_id, i.client_name, i.phone,
       i.qty_text, i.details, i.amount, i.paid_amount,
       i.amount - i.paid_amount as remaining, i.pay_mode, i.pay_note
from manifest_items i
join manifests m on m.id = i.manifest_id
left join vehicles v on v.id = m.vehicle_id
where i.pay_mode in ('unpaid','destination') and i.amount > i.paid_amount;

create view v_cash_balances with (security_invoker = true) as
select b.id, b.name_ar,
       coalesce(sum(case when m.direction='in'  then m.amount end),0) as total_in,
       coalesce(sum(case when m.direction='out' then m.amount end),0) as total_out,
       coalesce(sum(case when m.direction='in' then m.amount else -m.amount end),0) as balance
from cash_boxes b left join cash_movements m on m.box_id = b.id
group by b.id;

create view v_trips with (security_invoker = true) as
select t.*, e.full_name as driver_name, v.code as vehicle,
       (t.km_end - t.km_start)                                  as km,
       (t.km_end - t.km_start) * t.km_rate                      as km_amount,
       coalesce(x.expenses,0)                                   as expenses,
       t.road_advance - coalesce(x.expenses,0)                  as road_left
from trips t
join employees e on e.id = t.driver_id
left join vehicles v on v.id = t.vehicle_id
left join (select trip_id, sum(amount) expenses from trip_expenses group by trip_id) x on x.trip_id = t.id;

create view v_manifest_totals with (security_invoker = true) as
select m.id, m.number, m.manifest_date, m.from_depot, m.to_depot, m.kind, m.status,
       v.code as vehicle, e.full_name as driver,
       count(i.id)                                                     as lines,
       coalesce(sum(i.amount),0)                                       as total,
       coalesce(sum(i.amount) filter (where i.pay_mode='origin'),0)      as paid_origin,
       coalesce(sum(i.amount) filter (where i.pay_mode='destination'),0) as to_collect_dest,
       coalesce(sum(i.amount) filter (where i.pay_mode='account'),0)     as on_account,
       coalesce(sum(i.amount - i.paid_amount) filter (where i.pay_mode='unpaid'),0) as unpaid,
       count(i.id) filter (where not i.delivered)                      as not_delivered
from manifests m
left join manifest_items i on i.manifest_id = m.id
left join vehicles v on v.id = m.vehicle_id
left join employees e on e.id = m.driver_id
group by m.id, v.code, e.full_name;

-- public transport commission for an amount
create function public_transport_commission(p_amount numeric)
returns numeric language sql stable set search_path = public as $$
  select coalesce(round(p_amount * (select rate from public_transport_tiers
           where p_amount >= min_amount and p_amount < max_amount
           order by min_amount desc limit 1), 2), 0)
$$;
