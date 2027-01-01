-- =============================================================================
-- 0017 · Spec 017: every amount a debtor pays is its own row.
--  1. public.receivable_payments: date, amount and note of each payment, per purchase. Rows with
--     the same group_id are one payment spread over several purchases. Insert and delete only.
--  2. Money lent without a card: receivables.card_account_id and installments.card_due_on are
--     nullable (both null for a loan).
--  3. installments.collected_cents / collected_on / status are now derived: a trigger applies the
--     purchase's payments to its installments in seq order. The same rule lives in
--     src/domain/installments.ts (applyPayments) for the optimistic UI and the demo.
--  4. update_receivable rewrites a purchase and its calendar and applies the payments again.
--  5. Backfill: what was already collected becomes payments; no purchase's balance changes.
-- =============================================================================

create temporary table collected_before as
  select receivable_id, sum(collected_cents) as cents from public.installments group by receivable_id;

create table public.receivable_payments (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  receivable_id uuid not null,
  group_id      uuid not null default gen_random_uuid(),
  paid_on       date not null,
  amount_cents  bigint not null check (amount_cents > 0),
  note          text not null default '' check (char_length(note) <= 200),
  created_at    timestamptz not null default now(),
  foreign key (user_id, receivable_id) references public.receivables (user_id, id) on delete cascade
);
create index receivable_payments_user_receivable_idx
  on public.receivable_payments (user_id, receivable_id);
create index receivable_payments_user_group_idx on public.receivable_payments (user_id, group_id);

alter table public.receivable_payments enable row level security;
alter table public.receivable_payments force row level security;
revoke all on public.receivable_payments from anon, public;
grant select, insert, delete on public.receivable_payments to authenticated;
-- Supabase's default privileges grant everything on new tables (see 0012); a payment is never edited.
revoke update, truncate, references, trigger on public.receivable_payments from authenticated;
create policy receivable_payments_owner on public.receivable_payments for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter table public.receivables alter column card_account_id drop not null;
alter table public.installments alter column card_due_on drop not null;

-- ---------- Derive what each installment has collected ---------------------------------------
-- Only rewrites derived columns, under the caller's RLS.
create function public.apply_receivable_payments(p_receivable uuid) returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare v_total bigint; v_paid bigint;
begin
  select total_cents into v_total from public.receivables where id = p_receivable for update;
  if not found then return; end if;   -- deleting the purchase or the user cascades through here

  select coalesce(sum(amount_cents), 0) into v_paid
    from public.receivable_payments where receivable_id = p_receivable;
  if v_paid > v_total then
    raise exception 'payments % exceed receivable total %', v_paid, v_total using errcode = '23514';
  end if;

  with inst as (           -- each installment covers [lo, lo + amount) of the purchase
    select id, amount_cents,
           sum(amount_cents) over (order by seq) - amount_cents as lo
      from public.installments where receivable_id = p_receivable
  ), pay as (              -- and so does each payment, oldest first
    select paid_on, amount_cents,
           sum(amount_cents) over (order by paid_on, created_at, id) - amount_cents as lo
      from public.receivable_payments where receivable_id = p_receivable
  ), calc as (
    select i.id,
           greatest(0, least(i.amount_cents, v_paid - i.lo))::bigint as collected,
           (select max(p.paid_on) from pay p
             where p.lo < i.lo + i.amount_cents and p.lo + p.amount_cents > i.lo) as collected_on
      from inst i
  )
  update public.installments t
     set collected_cents = c.collected,
         collected_on    = c.collected_on,
         status          = case
                             when c.collected = 0 then 'pending'::public.installment_status
                             when c.collected < t.amount_cents then 'partial'::public.installment_status
                             else 'collected'::public.installment_status
                           end
    from calc c
   where t.id = c.id
     and (t.collected_cents is distinct from c.collected
          or t.collected_on is distinct from c.collected_on);
end $$;
revoke all on function public.apply_receivable_payments(uuid) from public, anon;
grant execute on function public.apply_receivable_payments(uuid) to authenticated;

-- SECURITY DEFINER like the sum triggers of 0002: the cascade from auth.users runs as a role
-- without privileges on these tables.
create function public.trg_receivable_payments_fn() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform public.apply_receivable_payments(old.receivable_id);
  else
    perform public.apply_receivable_payments(new.receivable_id);
  end if;
  return null;
end $$;
revoke all on function public.trg_receivable_payments_fn() from public, anon, authenticated;

create trigger trg_receivable_payments
  after insert or delete on public.receivable_payments
  for each row execute function public.trg_receivable_payments_fn();

-- ---------- Create and edit purchases --------------------------------------------------------
create or replace function public.create_receivable(p_receivable jsonb, p_installments jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_id uuid; v_card uuid := nullif(p_receivable ->> 'card_account_id', '')::uuid;
begin
  insert into receivables (debtor_id, card_account_id, description, total_cents, term_months, purchase_date)
  values ((p_receivable ->> 'debtor_id')::uuid, v_card,
          p_receivable ->> 'description', (p_receivable ->> 'total_cents')::bigint,
          (p_receivable ->> 'term_months')::smallint, (p_receivable ->> 'purchase_date')::date)
  returning id into v_id;

  insert into installments (receivable_id, seq, due_on, card_due_on, amount_cents)
  select v_id, (i ->> 'seq')::smallint, (i ->> 'due_on')::date, nullif(i ->> 'card_due_on', '')::date,
         (i ->> 'amount_cents')::bigint
  from jsonb_array_elements(coalesce(p_installments, '[]'::jsonb)) as i;

  -- A card purchase has a card due date on every installment; a loan on none.
  if exists (select 1 from installments
              where receivable_id = v_id and (card_due_on is null) <> (v_card is null)) then
    raise exception 'card and card due dates do not match' using errcode = '23514';
  end if;

  return v_id;          -- Σ and count are validated at COMMIT (deferred triggers)
end $$;

create function public.update_receivable(p_id uuid, p_receivable jsonb, p_installments jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare v_card uuid := nullif(p_receivable ->> 'card_account_id', '')::uuid;
begin
  perform 1 from public.receivables where id = p_id for update;
  if not found then
    raise exception 'receivable % not found', p_id using errcode = 'P0002';   -- → NOT_FOUND
  end if;

  update public.receivables
     set debtor_id       = (p_receivable ->> 'debtor_id')::uuid,
         card_account_id = v_card,
         description     = p_receivable ->> 'description',
         total_cents     = (p_receivable ->> 'total_cents')::bigint,
         term_months     = (p_receivable ->> 'term_months')::smallint,
         purchase_date   = (p_receivable ->> 'purchase_date')::date
   where id = p_id;

  delete from public.installments where receivable_id = p_id;
  insert into public.installments (receivable_id, seq, due_on, card_due_on, amount_cents)
  select p_id, (i ->> 'seq')::smallint, (i ->> 'due_on')::date, nullif(i ->> 'card_due_on', '')::date,
         (i ->> 'amount_cents')::bigint
  from jsonb_array_elements(coalesce(p_installments, '[]'::jsonb)) as i;

  if exists (select 1 from public.installments
              where receivable_id = p_id and (card_due_on is null) <> (v_card is null)) then
    raise exception 'card and card due dates do not match' using errcode = '23514';
  end if;

  perform public.apply_receivable_payments(p_id);   -- rejects a total below what was paid
end $$;
revoke all on function public.update_receivable(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_receivable(uuid, jsonb, jsonb) to authenticated;

-- ---------- Backfill -------------------------------------------------------------------------
-- Runs without auth.uid(): user_id is explicit. The trigger recalculates the installments.
insert into public.receivable_payments (user_id, receivable_id, paid_on, amount_cents)
select user_id, receivable_id, coalesce(collected_on, due_on), collected_cents
  from public.installments
 where collected_cents > 0;

do $$
begin
  if exists (
    select 1
      from collected_before b
      join (select receivable_id, sum(collected_cents) as cents
              from public.installments group by receivable_id) a using (receivable_id)
     where a.cents <> b.cents
  ) then
    raise exception '0017 would change the balance of a purchase: aborted';
  end if;
end $$;

drop table collected_before;
