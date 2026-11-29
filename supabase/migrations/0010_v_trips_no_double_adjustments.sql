-- adjustments already folded into extra_amount by the importer must not be added twice
create or replace view v_trips with (security_invoker = true) as
select t.id, t.start_date, t.end_date, t.driver_id, t.vehicle_id, t.route, t.km_start, t.km_end, t.km_rate,
  t.road_advance, t.status, t.notes, t.created_by, t.created_at, t.adjustments, t.extra_amount, t.recorded_net, t.source,
  e.full_name as driver_name, v.code as vehicle,
  case when t.km_start is null then t.km_end else t.km_end - t.km_start end as km,
  round(((case when t.km_start is null then t.km_end else t.km_end - t.km_start end))::numeric * t.km_rate, 2) as km_amount,
  coalesce(x.expenses, 0) as expenses,
  t.road_advance - coalesce(x.expenses, 0) as road_left,
  coalesce(round(((case when t.km_start is null then t.km_end else t.km_end - t.km_start end))::numeric * t.km_rate, 2), 0)
    - (t.road_advance - coalesce(x.expenses, 0)) + t.extra_amount
    + case when t.extra_amount = 0 then coalesce(a.adj, 0) else 0 end as net_due,
  case when t.extra_amount = 0 then coalesce(a.adj, 0) else 0 end as adjustments_total
from trips t
join employees e on e.id = t.driver_id
left join vehicles v on v.id = t.vehicle_id
left join (select trip_id, sum(amount) as expenses from trip_expenses group by trip_id) x on x.trip_id = t.id
left join lateral (select sum((j->>'amount')::numeric) as adj
                   from jsonb_array_elements(case when jsonb_typeof(t.adjustments) = 'array' then t.adjustments else '[]'::jsonb end) j
                   where jsonb_typeof(j->'amount') = 'number') a on true;
revoke all on v_trips from anon;
revoke insert, update, delete, truncate on v_trips from authenticated;
grant select on v_trips to authenticated;
