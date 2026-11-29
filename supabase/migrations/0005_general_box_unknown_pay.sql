update cash_boxes set name_ar = 'الصندوق العام' where id = 3;
alter table manifest_items drop constraint manifest_items_pay_mode_check;
alter table manifest_items add constraint manifest_items_pay_mode_check
  check (pay_mode in ('origin','destination','account','unpaid','free','unknown'));
-- + box_transfers table, v_cash_balances (with transfers), v_cash_total  (applied 2026-11-29)
