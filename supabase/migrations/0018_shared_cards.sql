-- =============================================================================
-- 0018 · Spec 018: shared cards ("Cuentas con mamá").
--  1. Four owner tables: who uses each card, one statement per card and month, its movements, and
--     what mom has transferred for each month. They reuse public.accounts (credit cards).
--  2. Composite FKs (user_id, …) like the rest of the schema. Deleting a statement deletes its
--     movements; deleting a purchase from Receivables only unlinks the movement.
--  3. save_shared_statement(p_statement, p_movements): creates or replaces the statement of a card
--     and month with all its movements in one transaction. security invoker: RLS applies.
--  4. RLS pattern of 0015: enable + force, one owner policy, nothing for anon.
-- Amounts are signed MXN cents: purchases, installments and fees > 0; refunds and payments < 0.
-- =============================================================================

create table public.shared_card_uses (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id uuid not null,
  used_by    text not null check (used_by in ('both', 'mom', 'me')),
  unique (user_id, account_id),
  foreign key (user_id, account_id) references public.accounts (user_id, id) on delete cascade
);

create table public.shared_statements (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  account_id    uuid not null,
  month         date not null check (extract(day from month) = 1),
  cut_off_on    date,          -- null = nothing imported yet, only movements added by hand
  due_on        date,
  balance_cents bigint,
  charges_cents bigint,
  file_name     text not null default '' check (char_length(file_name) <= 120),
  imported_at   timestamptz,
  unique (user_id, id),
  unique (user_id, account_id, month),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  check (cut_off_on is null or date_trunc('month', cut_off_on::timestamp)::date = month),
  check ((cut_off_on is null) = (imported_at is null))
);

create table public.shared_movements (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  statement_id      uuid not null,
  position          integer not null default 0 check (position between 0 and 5000),
  occurred_on       date not null,
  description       text not null check (char_length(btrim(description)) between 1 and 120),
  kind              text not null check (kind in ('purchase', 'installment', 'fee', 'refund', 'payment')),
  amount_cents      bigint not null,
  installment_no    smallint,
  installment_count smallint,
  owner             text check (owner in ('me', 'mom', 'shared')),
  suggested         boolean not null default false,
  mom_share_cents   bigint,
  note              text not null default '' check (char_length(note) <= 200),
  manual            boolean not null default false,
  hidden            boolean not null default false,
  receivable_id     uuid,
  foreign key (user_id, statement_id) references public.shared_statements (user_id, id) on delete cascade,
  -- Only the link is cleared (a plain `set null` would also null user_id, see 0001).
  foreign key (user_id, receivable_id) references public.receivables (user_id, id)
    on delete set null (receivable_id),
  check (case when kind in ('refund', 'payment') then amount_cents < 0 else amount_cents > 0 end),
  check ((installment_no is null) = (installment_count is null)),
  check (installment_no is null or (installment_no between 1 and installment_count
                                    and installment_count <= 120)),
  check (kind <> 'payment' or (owner is null and receivable_id is null)),
  check (receivable_id is null or owner is null),
  check (not suggested or owner is not null),
  check (mom_share_cents is null or (
    owner is not distinct from 'shared'
    and abs(mom_share_cents) <= abs(amount_cents)
    and mom_share_cents * sign(amount_cents) >= 0))
);

create table public.shared_payments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month        date not null check (extract(day from month) = 1),
  paid_on      date not null,
  amount_cents bigint not null check (amount_cents > 0),
  note         text not null default '' check (char_length(note) <= 200),
  created_at   timestamptz not null default now()
);

create index shared_movements_statement_idx on public.shared_movements (user_id, statement_id);
create index shared_movements_receivable_idx on public.shared_movements (user_id, receivable_id)
  where receivable_id is not null;
create index shared_payments_month_idx on public.shared_payments (user_id, month);

-- ---------- RPC: create or replace a statement and its movements atomically -------------------
create function public.save_shared_statement(p_statement jsonb, p_movements jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare v_id uuid;
begin
  insert into public.shared_statements
    (account_id, month, cut_off_on, due_on, balance_cents, charges_cents, file_name, imported_at)
  values ((p_statement ->> 'account_id')::uuid,
          date_trunc('month', (p_statement ->> 'cut_off_on')::timestamp)::date,
          (p_statement ->> 'cut_off_on')::date,
          (p_statement ->> 'due_on')::date,
          (p_statement ->> 'balance_cents')::bigint,
          (p_statement ->> 'charges_cents')::bigint,
          coalesce(p_statement ->> 'file_name', ''),
          now())
  on conflict (user_id, account_id, month) do update
     set cut_off_on    = excluded.cut_off_on,
         due_on        = excluded.due_on,
         balance_cents = excluded.balance_cents,
         charges_cents = excluded.charges_cents,
         file_name     = excluded.file_name,
         imported_at   = excluded.imported_at
  returning id into v_id;

  delete from public.shared_movements where statement_id = v_id;

  insert into public.shared_movements
    (statement_id, position, occurred_on, description, kind, amount_cents, installment_no,
     installment_count, owner, suggested, mom_share_cents, note, manual, hidden, receivable_id)
  select v_id,
         (m.ord - 1)::integer,
         (m.v ->> 'occurred_on')::date,
         m.v ->> 'description',
         m.v ->> 'kind',
         (m.v ->> 'amount_cents')::bigint,
         (m.v ->> 'installment_no')::smallint,
         (m.v ->> 'installment_count')::smallint,
         m.v ->> 'owner',
         coalesce((m.v ->> 'suggested')::boolean, false),
         (m.v ->> 'mom_share_cents')::bigint,
         coalesce(m.v ->> 'note', ''),
         coalesce((m.v ->> 'manual')::boolean, false),
         coalesce((m.v ->> 'hidden')::boolean, false),
         (m.v ->> 'receivable_id')::uuid
    from jsonb_array_elements(p_movements) with ordinality as m(v, ord);

  return v_id;
end $$;

-- ---------- RLS and privileges -----------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'shared_card_uses', 'shared_statements', 'shared_movements', 'shared_payments']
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

revoke execute on function public.save_shared_statement(jsonb, jsonb) from public, anon;
grant execute on function public.save_shared_statement(jsonb, jsonb) to authenticated;
