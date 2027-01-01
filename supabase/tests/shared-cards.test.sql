-- =============================================================================
-- Spec 018: shared cards tables — privileges, RLS isolation, constraints, the atomic
-- save_shared_statement RPC, unlinking from Receivables and the user cascade.
-- Synthetic data only. Run: pnpm db:test (CI)
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

-- ---------- Privileges ----------------------------------------------------------------------
select table_privs_are('public', t, 'anon', array[]::text[], t || ': anon has no privileges')
  from unnest(array['shared_card_uses','shared_statements','shared_movements',
                    'shared_payments']) as t;
select table_privs_are('public', t, 'authenticated', array['SELECT','INSERT','UPDATE','DELETE'],
                       t || ': authenticated has CRUD only')
  from unnest(array['shared_card_uses','shared_statements','shared_movements',
                    'shared_payments']) as t;
select function_privs_are('public', 'save_shared_statement', array['jsonb','jsonb'], 'anon',
                          array[]::text[], 'anon cannot call save_shared_statement');

-- ---------- Fixtures ------------------------------------------------------------------------
insert into auth.users (id, email, aud, role) values
  ('b1800000-0000-0000-0000-000000000001', 'owner18@test.local', 'authenticated', 'authenticated'),
  ('b1800000-0000-0000-0000-000000000002', 'intruder18@test.local', 'authenticated', 'authenticated');

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

create function pg_temp.bad(p_columns text, p_values text, p_name text) returns text
language sql as $$
  select throws_ok(format(
    'insert into shared_movements (statement_id, occurred_on, %s)
     select id, ''2026-10-01'', %s from shared_statements', p_columns, p_values),
    '23514', null, p_name)
$$;

select pg_temp.as_user('b1800000-0000-0000-0000-000000000001');
insert into accounts (id, kind, name, cut_off_day, payment_due_offset_days) values
  ('a1800000-0000-0000-0000-000000000001', 'credit_card', 'Card', 12, 20);
insert into debtors (id, name) values ('d1800000-0000-0000-0000-000000000001', 'Ana');
insert into receivables (id, debtor_id, card_account_id, description, total_cents, term_months,
                         purchase_date)
values ('c1800000-0000-0000-0000-000000000001', 'd1800000-0000-0000-0000-000000000001',
        'a1800000-0000-0000-0000-000000000001', 'Demo TV', 600000, 12, '2026-08-15');

-- ---------- Atomic save and replace ---------------------------------------------------------
select lives_ok($$select save_shared_statement(
    '{"account_id":"a1800000-0000-0000-0000-000000000001","cut_off_on":"2026-10-12",
      "due_on":"2026-11-01","balance_cents":135050,"charges_cents":145050,"file_name":"demo.pdf"}',
    '[{"occurred_on":"2026-08-15","description":"Demo Store","kind":"installment",
       "amount_cents":50000,"installment_no":2,"installment_count":12,
       "receivable_id":"c1800000-0000-0000-0000-000000000001"},
      {"occurred_on":"2026-09-20","description":"Fake Market","kind":"purchase",
       "amount_cents":80050,"owner":"shared","mom_share_cents":40000},
      {"occurred_on":"2026-10-03","description":"Card payment","kind":"payment",
       "amount_cents":-200000}]')$$,
  'save_shared_statement creates a statement with its movements');
select is((select month from shared_statements), '2026-10-01'::date, 'month comes from the cut-off');
select is((select array_agg(position order by position) from shared_movements), array[0,1,2],
          'movements keep their order');

select lives_ok($$select save_shared_statement(
    '{"account_id":"a1800000-0000-0000-0000-000000000001","cut_off_on":"2026-10-13"}',
    '[{"occurred_on":"2026-08-15","description":"Demo Store","kind":"installment",
       "amount_cents":50000,"installment_no":2,"installment_count":12,
       "receivable_id":"c1800000-0000-0000-0000-000000000001"},
      {"occurred_on":"2026-09-21","description":"Example Cafe","kind":"purchase",
       "amount_cents":15000}]')$$,
  'saving the same card and month replaces it');
select is((select count(*)::int from shared_statements), 1, 'still one statement');
select is((select count(*)::int from shared_movements), 2, 'movements replaced');

select throws_ok($$select save_shared_statement(
    '{"account_id":"a1800000-0000-0000-0000-000000000001","cut_off_on":"2026-10-14"}',
    '[{"occurred_on":"2026-09-21","description":"Bad","kind":"purchase","amount_cents":-1}]')$$,
  '23514', null, 'a movement with the wrong sign is rejected');
select is((select cut_off_on from shared_statements), '2026-10-13'::date,
          'and the whole save rolled back');
select is((select count(*)::int from shared_movements), 2, 'with its movements');

-- ---------- Constraints ---------------------------------------------------------------------
select throws_ok($$insert into shared_card_uses (account_id, used_by)
                   values ('a1800000-0000-0000-0000-000000000001', 'dad')$$,
                 '23514', null, 'unknown card use');
select lives_ok($$insert into shared_card_uses (account_id, used_by)
                  values ('a1800000-0000-0000-0000-000000000001', 'mom')$$, 'card use stored');
select throws_ok($$insert into shared_card_uses (account_id, used_by)
                   values ('a1800000-0000-0000-0000-000000000001', 'me')$$,
                 '23505', null, 'one use per card');

select throws_ok($$insert into shared_statements (account_id, month)
                   values ('a1800000-0000-0000-0000-000000000001', '2026-11-02')$$,
                 '23514', null, 'month must be a first day');
select throws_ok($$insert into shared_statements (account_id, month, cut_off_on, imported_at)
                   values ('a1800000-0000-0000-0000-000000000001', '2026-11-01', '2026-12-12', now())$$,
                 '23514', null, 'cut-off must be in the month');
select throws_ok($$insert into shared_statements (account_id, month, cut_off_on)
                   values ('a1800000-0000-0000-0000-000000000001', '2026-11-01', '2026-11-12')$$,
                 '23514', null, 'a cut-off needs an import date');
select throws_ok($$insert into shared_statements (account_id, month)
                   values ('a1800000-0000-0000-0000-000000000001', '2026-10-01')$$,
                 '23505', null, 'one statement per card and month');

select pg_temp.bad('description, kind, amount_cents', $v$'  ', 'purchase', 1$v$, 'blank description');
select pg_temp.bad('description, kind, amount_cents', $v$'x', 'gift', 1$v$, 'unknown kind');
select pg_temp.bad('description, kind, amount_cents', $v$'x', 'refund', 1$v$, 'positive refund');
select pg_temp.bad('description, kind, amount_cents', $v$'x', 'fee', 0$v$, 'zero amount');
select pg_temp.bad('description, kind, amount_cents, position', $v$'x', 'fee', 1, 5001$v$,
                   'position out of range');
select pg_temp.bad('description, kind, amount_cents, installment_no',
                   $v$'x', 'installment', 1, 1$v$, 'half an installment');
select pg_temp.bad('description, kind, amount_cents, installment_no, installment_count',
                   $v$'x', 'installment', 1, 13, 12$v$, 'installment 13 of 12');
select pg_temp.bad('description, kind, amount_cents, owner', $v$'x', 'payment', -1, 'mom'$v$,
                   'a card payment has no owner');
select pg_temp.bad('description, kind, amount_cents, owner, receivable_id',
                   $v$'x', 'purchase', 1, 'mom', 'c1800000-0000-0000-0000-000000000001'$v$,
                   'a linked purchase has no owner');
select pg_temp.bad('description, kind, amount_cents, suggested', $v$'x', 'purchase', 1, true$v$,
                   'a suggestion needs an owner');
select pg_temp.bad('description, kind, amount_cents, owner, mom_share_cents',
                   $v$'x', 'purchase', 10, 'mom', 5$v$, 'a custom part only when shared');
select pg_temp.bad('description, kind, amount_cents, owner, mom_share_cents',
                   $v$'x', 'purchase', 10, 'shared', 11$v$, 'a part above the amount');
select pg_temp.bad('description, kind, amount_cents, owner, mom_share_cents',
                   $v$'x', 'refund', -10, 'shared', 5$v$, 'a part with the opposite sign');
select pg_temp.bad('description, kind, amount_cents, note', $v$'x', 'fee', 1, repeat('a', 201)$v$,
                   'long note');

select throws_ok($$insert into shared_payments (month, paid_on, amount_cents)
                   values ('2026-10-01', '2026-10-20', 0)$$, '23514', null, 'a payment is positive');
select throws_ok($$insert into shared_payments (month, paid_on, amount_cents)
                   values ('2026-10-02', '2026-10-20', 1)$$, '23514', null,
                 'payment month must be a first day');
select lives_ok($$insert into shared_payments (month, paid_on, amount_cents)
                  values ('2026-10-01', '2026-10-20', 40000)$$, 'payment stored');

-- ---------- RLS isolation -------------------------------------------------------------------
select pg_temp.as_user('b1800000-0000-0000-0000-000000000002');
select is((select count(*)::int from shared_card_uses), 0, 'intruder sees no card use');
select is((select count(*)::int from shared_statements), 0, 'intruder sees no statement');
select is((select count(*)::int from shared_movements), 0, 'intruder sees no movement');
select is((select count(*)::int from shared_payments), 0, 'intruder sees no payment');
select throws_ok($$select save_shared_statement(
    '{"account_id":"a1800000-0000-0000-0000-000000000001","cut_off_on":"2026-10-13"}', '[]')$$,
  '23503', null, 'intruder cannot save a statement on another user''s card');
select throws_ok($$insert into shared_payments (user_id, month, paid_on, amount_cents)
                   values ('b1800000-0000-0000-0000-000000000001', '2026-10-01', '2026-10-20', 1)$$,
                 '42501', null, 'intruder cannot write as another user');

-- ---------- Unlink and cascade --------------------------------------------------------------
select pg_temp.as_user('b1800000-0000-0000-0000-000000000001');
delete from receivables where id = 'c1800000-0000-0000-0000-000000000001';
select is((select count(*)::int from shared_movements where receivable_id is not null), 0,
          'deleting the purchase in Receivables unlinks the movement');
select is((select count(*)::int from shared_movements), 2, 'and keeps it');
select throws_ok($$delete from accounts where id = 'a1800000-0000-0000-0000-000000000001'$$,
                 '23503', null, 'a card with statements cannot be deleted');

reset role;
delete from auth.users where id = 'b1800000-0000-0000-0000-000000000001';
select is((select count(*)::int from shared_card_uses), 0, 'deleting the user removes card uses');
select is((select count(*)::int from shared_statements), 0, 'and statements');
select is((select count(*)::int from shared_movements), 0, 'and movements');
select is((select count(*)::int from shared_payments), 0, 'and payments');

select * from finish();
rollback;
