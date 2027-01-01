-- =============================================================================
-- Spec 017: receivable_payments — installments derived from payments, excess rejected, editing a
-- purchase keeps them, loans without a card, insert/delete-only privileges and RLS isolation.
-- Run: pnpm db:test
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

select has_table('public', 'receivable_payments', 'receivable_payments exists');
select is((select relforcerowsecurity from pg_class where oid = 'public.receivable_payments'::regclass),
  true, 'RLS is forced');
select table_privs_are('public', 'receivable_payments', 'anon', array[]::text[], 'anon has no privileges');
select table_privs_are('public', 'receivable_payments', 'authenticated',
  array['SELECT', 'INSERT', 'DELETE'], 'authenticated can only select, insert and delete');
select function_privs_are('public', 'update_receivable', array['uuid','jsonb','jsonb'], 'anon', array[]::text[]);
select function_privs_are('public', 'apply_receivable_payments', array['uuid'], 'anon', array[]::text[]);
select function_privs_are('public', 'trg_receivable_payments_fn', array[]::text[], 'authenticated', array[]::text[]);

insert into auth.users (id, email, aud, role) values
  ('c1700000-0000-0000-0000-000000000001', 'lender@test.local', 'authenticated', 'authenticated'),
  ('c1700000-0000-0000-0000-000000000002', 'intruder@test.local', 'authenticated', 'authenticated');

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

-- "collected/collected_on/status" of every installment of the 3 × $100 purchase, in order.
create function pg_temp.calendar() returns text language sql as $$
  select string_agg(concat_ws(' ', i.collected_cents, coalesce(i.collected_on::text, '-'), i.status), ', ' order by i.seq)
    from public.installments i join public.receivables r on r.id = i.receivable_id
   where r.description = 'Phone'
$$;

select pg_temp.as_user('c1700000-0000-0000-0000-000000000001');
insert into accounts (id, kind, name, cut_off_day, payment_due_offset_days)
values ('a1700000-0000-0000-0000-000000000001', 'credit_card', 'Card', 10, 20);
insert into debtors (id, name) values ('d1700000-0000-0000-0000-000000000001', 'Ana');
select create_receivable(
  '{"debtor_id":"d1700000-0000-0000-0000-000000000001","card_account_id":"a1700000-0000-0000-0000-000000000001",
    "description":"Phone","total_cents":30000,"term_months":3,"purchase_date":"2026-11-05"}',
  '[{"seq":1,"due_on":"2026-11-27","card_due_on":"2026-11-30","amount_cents":10000},
    {"seq":2,"due_on":"2026-12-27","card_due_on":"2026-12-30","amount_cents":10000},
    {"seq":3,"due_on":"2027-01-26","card_due_on":"2027-01-29","amount_cents":10000}]');

-- ---------- Payments cover installments in order ---------------------------------------------
select lives_ok($$
  insert into receivable_payments (receivable_id, paid_on, amount_cents)
  select id, '2027-01-03', 2500 from receivables where description = 'Phone'
$$, 'a first payment');
insert into receivable_payments (id, receivable_id, paid_on, amount_cents)
select 'f1700000-0000-0000-0000-000000000001', id, '2027-01-09', 12500
  from receivables where description = 'Phone';
select is(pg_temp.calendar(), '10000 2027-01-09 collected, 5000 2027-01-09 partial, 0 - pending',
  'the oldest installment is covered first');

select throws_ok($$
  insert into receivable_payments (receivable_id, paid_on, amount_cents)
  select id, '2027-01-10', 15001 from receivables where description = 'Phone'
$$, '23514', null, 'more than what is owed is rejected');
select throws_ok($$
  insert into receivable_payments (receivable_id, paid_on, amount_cents)
  select id, '2027-01-10', 8000 from receivables, generate_series(1, 2) where description = 'Phone'
$$, '23514', null, 'also when several rows of one insert add up to too much');
select throws_ok($$ update receivable_payments set amount_cents = 1 $$, '42501', null,
  'a payment cannot be edited');

delete from receivable_payments where id = 'f1700000-0000-0000-0000-000000000001';
select is(pg_temp.calendar(), '2500 2027-01-03 partial, 0 - pending, 0 - pending',
  'deleting a payment recalculates');

-- ---------- Editing a purchase keeps its payments --------------------------------------------
select lives_ok($$
  select update_receivable(id,
    '{"debtor_id":"d1700000-0000-0000-0000-000000000001","card_account_id":"a1700000-0000-0000-0000-000000000001",
      "description":"Phone","total_cents":4000,"term_months":2,"purchase_date":"2026-11-05"}',
    '[{"seq":1,"due_on":"2026-11-27","card_due_on":"2026-11-30","amount_cents":2000},
      {"seq":2,"due_on":"2026-12-27","card_due_on":"2026-12-30","amount_cents":2000}]')
  from receivables where description = 'Phone';
  set constraints all immediate;
  set constraints all deferred;
$$, 'the owner can edit a purchase');
select is(pg_temp.calendar(), '2000 2027-01-03 collected, 500 2027-01-03 partial',
  'payments apply to the new calendar');
select throws_ok($$
  select update_receivable(id,
    '{"debtor_id":"d1700000-0000-0000-0000-000000000001","card_account_id":"a1700000-0000-0000-0000-000000000001",
      "description":"Phone","total_cents":2000,"term_months":1,"purchase_date":"2026-11-05"}',
    '[{"seq":1,"due_on":"2026-11-27","card_due_on":"2026-11-30","amount_cents":2000}]')
  from receivables where description = 'Phone'
$$, '23514', null, 'a total below what was paid is rejected');
select throws_ok($$
  select update_receivable('00000000-0000-0000-0000-000000000000', '{}', '[]')
$$, 'P0002', null, 'a missing purchase is not found');

-- ---------- Loans -------------------------------------------------------------------------
select lives_ok($$
  select create_receivable(
    '{"debtor_id":"d1700000-0000-0000-0000-000000000001","card_account_id":null,
      "description":"Loan","total_cents":5000,"term_months":1,"purchase_date":"2026-11-05"}',
    '[{"seq":1,"due_on":"2026-12-01","card_due_on":null,"amount_cents":5000}]')
$$, 'money lent without a card');
select throws_ok($$
  select create_receivable(
    '{"debtor_id":"d1700000-0000-0000-0000-000000000001","card_account_id":"a1700000-0000-0000-0000-000000000001",
      "description":"Bad","total_cents":100,"term_months":1,"purchase_date":"2026-11-05"}',
    '[{"seq":1,"due_on":"2026-12-01","amount_cents":100}]')
$$, '23514', null, 'a card purchase needs card due dates');
select throws_ok($$
  select create_receivable(
    '{"debtor_id":"d1700000-0000-0000-0000-000000000001","description":"Bad","total_cents":100,
      "term_months":1,"purchase_date":"2026-11-05"}',
    '[{"seq":1,"due_on":"2026-12-01","card_due_on":"2026-12-04","amount_cents":100}]')
$$, '23514', null, 'a loan has no card due dates');

-- ---------- Another user ---------------------------------------------------------------------
create temporary table phone as select id from receivables where description = 'Phone';
grant select on phone to authenticated;

select pg_temp.as_user('c1700000-0000-0000-0000-000000000002');
select is_empty('select * from receivable_payments', 'another user sees no payments');
select throws_ok($$
  insert into receivable_payments (receivable_id, paid_on, amount_cents)
  select id, '2027-01-10', 100 from phone
$$, '23503', null, 'cannot pay into another user''s purchase (composite FK)');
select results_eq(
  $$ with d as (delete from receivable_payments returning 1) select count(*)::int from d $$,
  array[0], 'deletes 0 payments');

-- ---------- Deleting a purchase takes its payments with it -----------------------------------
select pg_temp.as_user('c1700000-0000-0000-0000-000000000001');
select lives_ok($$ delete from receivables where description = 'Phone' $$, 'the purchase is deleted');
select is((select count(*)::int from receivable_payments), 0, 'its payments went with it');

select * from finish();
rollback;
