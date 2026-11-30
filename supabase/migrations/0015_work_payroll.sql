-- =============================================================================
-- 0015 · Spec 016: Work section — pay verifier (quincenas).
--  1. Six owner tables: employer, payers, rates (dated, non-overlapping), allowances, pay periods
--     and their special days. Composite FKs (user_id, …) like the rest of the schema, so a row can
--     never point at another user's data; everything cascades from auth.users.
--  2. Rates: a gist exclusion keeps dated rates of one employer from overlapping (needs
--     btree_gist for the uuid equality). Undated rates ("to be confirmed") are not constrained.
--  3. A special day must fall inside its period (trigger: it spans two tables).
--  4. save_work_period(p_period, p_special_days, p_id = null): inserts (no id) or updates a period
--     and replaces its special days in one transaction. security invoker: RLS applies as usual.
--  5. RLS pattern of 0005/0011: enable + force, one owner policy, nothing for anon, and no
--     TRUNCATE/REFERENCES/TRIGGER for authenticated (Supabase grants them by default, see 0012).
-- No amounts here are real: the owner types their data in the app.
-- =============================================================================

create extension if not exists btree_gist with schema extensions;

create table public.work_employers (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name                   text not null check (length(btrim(name)) between 1 and 120),
  client_name            text not null default '' check (length(client_name) <= 120),
  hired_on               date,
  notes                  text not null default '' check (length(notes) <= 2000),
  weekly_minutes         integer not null default 2640 check (weekly_minutes between 1 and 10080),
  pp1_start_day          smallint not null default 23,
  pp2_start_day          smallint not null default 8,
  tolerance_cents        bigint not null default 100 check (tolerance_cents between 0 and 100000),
  economy_days_per_year  smallint not null default 3 check (economy_days_per_year between 0 and 366),
  sick_days_per_year     smallint not null default 5 check (sick_days_per_year between 0 and 366),
  vacation_days_per_year smallint not null default 12 check (vacation_days_per_year between 0 and 366),
  created_at             timestamptz not null default now(),
  unique (user_id, id),
  check (pp2_start_day between 2 and 28 and pp1_start_day between 2 and 28 and pp2_start_day < pp1_start_day)
);

create table public.work_payers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  employer_id uuid not null,
  name        text not null check (length(btrim(name)) between 1 and 160),
  rfc         text check (rfc ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$'),
  role        text not null check (role in ('contract_payer', 'cfdi_issuer')),
  unique (user_id, id),
  foreign key (user_id, employer_id) references public.work_employers (user_id, id) on delete cascade
);

create table public.work_rates (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  employer_id uuid not null,
  position    text not null check (length(btrim(position)) between 1 and 80),
  rate_cents  bigint not null check (rate_cents > 0),
  valid_from  date,
  valid_to    date,
  source      text not null default 'portal' check (source in ('job_offer', 'portal', 'cfdi')),
  notes       text not null default '' check (length(notes) <= 500),
  unique (user_id, id),
  foreign key (user_id, employer_id) references public.work_employers (user_id, id) on delete cascade,
  check (valid_to is null or valid_from is null or valid_to >= valid_from),
  constraint work_rates_no_overlap exclude using gist (
    user_id with =,
    employer_id with =,
    daterange(valid_from, valid_to, '[]') with &&
  ) where (valid_from is not null)
);

create table public.work_allowances (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  employer_id  uuid not null,
  name         text not null check (length(btrim(name)) between 1 and 80),
  amount_cents bigint not null check (amount_cents > 0),
  paid_with    text not null check (paid_with in ('pp1', 'pp2')),
  valid_from   date not null,
  valid_to     date,
  frozen_from  date,
  unique (user_id, id),
  foreign key (user_id, employer_id) references public.work_employers (user_id, id) on delete cascade,
  check (valid_to is null or valid_to >= valid_from),
  check (frozen_from is null or frozen_from >= valid_from)
);

create table public.work_pay_periods (
  id                          uuid primary key default gen_random_uuid(),
  user_id                     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  employer_id                 uuid not null,
  kind                        text not null check (kind in ('pp1', 'pp2')),
  work_start                  date not null,
  work_end                    date not null,
  expected_pay_date           date not null,
  actual_pay_date             date,
  recorded_minutes            integer not null check (recorded_minutes between 0 and 23040),
  hours_source                text not null check (hours_source in ('time_tracker', 'payroll_portal')),
  minutes_before_rate_change  integer,
  deposited_cents             bigint check (deposited_cents >= 0),
  cfdi_total_cents            bigint check (cfdi_total_cents >= 0),
  notes                       text not null default '' check (length(notes) <= 2000),
  created_at                  timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, employer_id, work_start),
  foreign key (user_id, employer_id) references public.work_employers (user_id, id) on delete cascade,
  check (work_end - work_start between 12 and 15),
  check (minutes_before_rate_change is null
         or minutes_before_rate_change between 0 and recorded_minutes)
);

create table public.work_special_days (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  period_id        uuid not null,
  day              date not null,
  kind             text not null check (kind in ('economy', 'sick', 'vacation', 'holiday')),
  paid             boolean not null default false,
  credited_minutes integer not null default 0 check (credited_minutes between 0 and 1440),
  unique (user_id, id),
  unique (period_id, day),
  foreign key (user_id, period_id) references public.work_pay_periods (user_id, id) on delete cascade,
  check (paid or credited_minutes = 0)
);

create index work_payers_employer_idx on public.work_payers (user_id, employer_id);
create index work_rates_employer_idx on public.work_rates (user_id, employer_id);
create index work_allowances_employer_idx on public.work_allowances (user_id, employer_id);
create index work_special_days_period_idx on public.work_special_days (user_id, period_id);

-- ---------- A special day falls inside its period ----------------------------------------------
create function public.check_work_special_day_in_period()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1 from work_pay_periods p
     where p.id = new.period_id and new.day between p.work_start and p.work_end
  ) then
    raise exception 'special day % is outside its pay period', new.day using errcode = '23514';
  end if;
  return new;
end $$;

create trigger work_special_days_in_period
  before insert or update on public.work_special_days
  for each row execute function public.check_work_special_day_in_period();

-- ---------- RPC: save a period and its special days atomically ---------------------------------
create function public.save_work_period(p_period jsonb, p_special_days jsonb, p_id uuid default null)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_id uuid;
begin
  if p_id is null then
    insert into work_pay_periods (employer_id, kind, work_start, work_end, expected_pay_date,
                                  actual_pay_date, recorded_minutes, hours_source,
                                  minutes_before_rate_change, deposited_cents, cfdi_total_cents, notes)
    values ((p_period ->> 'employer_id')::uuid,
            p_period ->> 'kind',
            (p_period ->> 'work_start')::date,
            (p_period ->> 'work_end')::date,
            (p_period ->> 'expected_pay_date')::date,
            (p_period ->> 'actual_pay_date')::date,
            (p_period ->> 'recorded_minutes')::integer,
            p_period ->> 'hours_source',
            (p_period ->> 'minutes_before_rate_change')::integer,
            (p_period ->> 'deposited_cents')::bigint,
            (p_period ->> 'cfdi_total_cents')::bigint,
            coalesce(p_period ->> 'notes', ''))
    returning id into v_id;
  else
    update work_pay_periods
       set kind                       = p_period ->> 'kind',
           work_start                 = (p_period ->> 'work_start')::date,
           work_end                   = (p_period ->> 'work_end')::date,
           expected_pay_date          = (p_period ->> 'expected_pay_date')::date,
           actual_pay_date            = (p_period ->> 'actual_pay_date')::date,
           recorded_minutes           = (p_period ->> 'recorded_minutes')::integer,
           hours_source               = p_period ->> 'hours_source',
           minutes_before_rate_change = (p_period ->> 'minutes_before_rate_change')::integer,
           deposited_cents            = (p_period ->> 'deposited_cents')::bigint,
           cfdi_total_cents           = (p_period ->> 'cfdi_total_cents')::bigint,
           notes                      = coalesce(p_period ->> 'notes', '')
     where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'pay period % not found', p_id using errcode = 'P0002';
    end if;
    delete from work_special_days where period_id = v_id;
  end if;

  insert into work_special_days (period_id, day, kind, paid, credited_minutes)
  select v_id,
         (d ->> 'day')::date,
         d ->> 'kind',
         coalesce((d ->> 'paid')::boolean, false),
         coalesce((d ->> 'credited_minutes')::integer, 0)
    from jsonb_array_elements(coalesce(p_special_days, '[]'::jsonb)) as d;

  return v_id;
end $$;

-- ---------- RLS and privileges -----------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'work_employers', 'work_payers', 'work_rates', 'work_allowances', 'work_pay_periods',
    'work_special_days']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy %I on public.%I for all to authenticated
                      using (user_id = (select auth.uid()))
                      with check (user_id = (select auth.uid()))$p$, t || '_owner', t);
  end loop;
end $$;

revoke execute on function public.check_work_special_day_in_period() from public, anon, authenticated;
revoke execute on function public.save_work_period(jsonb, jsonb, uuid) from public, anon;
grant execute on function public.save_work_period(jsonb, jsonb, uuid) to authenticated;
