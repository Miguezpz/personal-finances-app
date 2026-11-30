-- =============================================================================
-- Spec 016 (T007): Work section tables — privileges, RLS isolation, rate overlap exclusion,
-- special days inside their period, the atomic save_work_period RPC and the user cascade.
-- Synthetic data only. Run: pnpm db:test (CI)
-- =============================================================================
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

-- ---------- Privileges ----------------------------------------------------------------------
select table_privs_are('public', t, 'anon', array[]::text[], t || ': anon has no privileges')
  from unnest(array['work_employers','work_payers','work_rates','work_allowances',
                    'work_pay_periods','work_special_days']) as t;
select table_privs_are('public', t, 'authenticated', array['SELECT','INSERT','UPDATE','DELETE'],
                       t || ': authenticated has CRUD only')
  from unnest(array['work_employers','work_payers','work_rates','work_allowances',
                    'work_pay_periods','work_special_days']) as t;
select function_privs_are('public', 'save_work_period', array['jsonb','jsonb','uuid'], 'anon',
                          array[]::text[], 'anon cannot call save_work_period');

-- ---------- Fixtures ----------------------------------------------------------------------
insert into auth.users (id, email, aud, role) values
  ('b1600000-0000-0000-0000-000000000001', 'worker@test.local', 'authenticated', 'authenticated'),
  ('b1600000-0000-0000-0000-000000000002', 'intruder@test.local', 'authenticated', 'authenticated');

create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end $$;

select pg_temp.as_user('b1600000-0000-0000-0000-000000000001');
insert into work_employers (id, name) values ('e1600000-0000-0000-0000-000000000001', 'Acme');
insert into work_rates (employer_id, position, rate_cents, valid_from, valid_to)
values ('e1600000-0000-0000-0000-000000000001', 'Agent', 5500, '2025-01-01', '2026-01-11');

-- ---------- Rates ---------------------------------------------------------------------------
select lives_ok($$insert into work_rates (employer_id, position, rate_cents, valid_from)
                  values ('e1600000-0000-0000-0000-000000000001', 'Agent', 6000, '2026-01-12')$$,
                'adjacent dated rates are fine');
select throws_ok($$insert into work_rates (employer_id, position, rate_cents, valid_from, valid_to)
                   values ('e1600000-0000-0000-0000-000000000001', 'Agent', 6100, '2026-01-01', '2026-01-31')$$,
                 '23P01', null, 'overlapping dated rates are rejected');
select lives_ok($$insert into work_rates (employer_id, position, rate_cents, valid_from)
                  values ('e1600000-0000-0000-0000-000000000001', 'Agent', 6200, null)$$,
                'an undated rate ("to be confirmed") is not constrained');

-- ---------- Periods and special days ------------------------------------------------------------
select lives_ok($$select save_work_period(
    '{"employer_id":"e1600000-0000-0000-0000-000000000001","kind":"pp2","work_start":"2026-10-08",
      "work_end":"2026-10-22","expected_pay_date":"2026-10-30","recorded_minutes":4800,
      "hours_source":"time_tracker","deposited_cents":450000,"cfdi_total_cents":476000}',
    '[{"day":"2026-10-12","kind":"vacation","paid":true,"credited_minutes":480}]')$$,
  'save_work_period creates a period with its special days');
select is((select count(*)::int from work_special_days), 1, 'one special day stored');

select throws_ok($$select save_work_period(
    '{"employer_id":"e1600000-0000-0000-0000-000000000001","kind":"pp1","work_start":"2026-10-23",
      "work_end":"2026-11-07","expected_pay_date":"2026-11-13","recorded_minutes":60,
      "hours_source":"time_tracker"}',
    '[{"day":"2026-11-20","kind":"economy"}]')$$,
  '23514', null, 'a special day outside its period is rejected');
select is((select count(*)::int from work_pay_periods), 1, 'and the whole save rolled back');

select lives_ok($$select save_work_period(
    '{"employer_id":"e1600000-0000-0000-0000-000000000001","kind":"pp2","work_start":"2026-10-08",
      "work_end":"2026-10-22","expected_pay_date":"2026-10-30","recorded_minutes":4860,
      "hours_source":"payroll_portal"}',
    '[]', (select id from work_pay_periods))$$,
  'save_work_period updates and replaces the special days');
select is((select recorded_minutes from work_pay_periods), 4860, 'period updated');
select is((select count(*)::int from work_special_days), 0, 'special days replaced');

select throws_ok($$select save_work_period('{"kind":"pp2"}', '[]', 'f1600000-0000-0000-0000-00000000dead')$$,
                 'P0002', null, 'updating an unknown period fails');

select throws_ok($$insert into work_special_days (period_id, day, kind, paid, credited_minutes)
                   select id, '2026-10-09', 'economy', false, 60 from work_pay_periods$$,
                 '23514', null, 'an unpaid day cannot credit minutes');

-- Spec 016 fix (0016): custom cut-offs (28/2) give short and long periods; both are valid.
select lives_ok($$select save_work_period(
    '{"employer_id":"e1600000-0000-0000-0000-000000000001","kind":"pp2","work_start":"2026-12-02",
      "work_end":"2026-12-27","expected_pay_date":"2026-12-31","recorded_minutes":60,
      "hours_source":"time_tracker"}', '[]')$$,
  'a 26-day period (cut-offs 28/2) is accepted');
select throws_ok($$select save_work_period(
    '{"employer_id":"e1600000-0000-0000-0000-000000000001","kind":"pp1","work_start":"2027-01-10",
      "work_end":"2027-01-01","expected_pay_date":"2027-01-15","recorded_minutes":60,
      "hours_source":"time_tracker"}', '[]')$$,
  '23514', null, 'a reversed range is rejected');

-- ---------- RLS isolation -----------------------------------------------------------------
select pg_temp.as_user('b1600000-0000-0000-0000-000000000002');
select is((select count(*)::int from work_employers), 0, 'intruder sees no employer');
select is((select count(*)::int from work_pay_periods), 0, 'intruder sees no period');
select throws_ok($$insert into work_rates (employer_id, position, rate_cents, valid_from)
                   values ('e1600000-0000-0000-0000-000000000001', 'X', 1, '2030-01-01')$$,
                 '23503', null, 'intruder cannot attach a rate to another user''s employer');

-- ---------- Cascade -------------------------------------------------------------------------
reset role;
delete from auth.users where id = 'b1600000-0000-0000-0000-000000000001';
select is((select count(*)::int from work_employers), 0, 'deleting the user removes the employer');
select is((select count(*)::int from work_rates), 0, 'and the rates');
select is((select count(*)::int from work_pay_periods), 0, 'and the periods');

select * from finish();
rollback;
