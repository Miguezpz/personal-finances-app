/**
 * MSI purchases for third parties (US5, FR-022…FR-026a, research.md R13).
 *
 * Calendar (shared with credit.ts and the demo seed):
 *  - A purchase is billed on the first statement whose cut-off is ≥ the purchase date (a purchase
 *    on the cut-off day closes with that statement).
 *  - Installment k (1..N) is billed k−1 statements later: cardDueOn = dueDateFor(that cut-off),
 *    i.e. cut-off + offset days moved back to a business day (card-terms.ts, spec 007).
 *  - The debtor is asked to pay `collectionLeadDays` before: dueOn = cardDueOn − lead, with at least
 *    one day of lead so dueOn < cardDueOn always holds (FR-024; settings allow 0).
 *  - Equal installments; the cents remainder goes on the last one (Σ = total, SC-006).
 * Collections never touch any bucket: they only reduce what the debtor owes (FR-026a).
 *
 * Spec 017: each amount received is a ReceivablePayment; `collected`, `collectedOn` and `status`
 * are derived from them (applyPayments mirrors apply_receivable_payments in SQL). Money lent
 * without a card has no card due date and a monthly calendar (buildLoanSchedule).
 */
import { installmentDatesFor, statementCutOffFor } from "./card-terms";
import { addDays, daysBetween, parseIsoDate } from "./dates";
import { InvalidDateError, InvalidMoneyError } from "./errors";
import { clampChargeDay } from "./periods";
import type {
  Account,
  Cents,
  Debtor,
  FinanceSnapshot,
  Installment,
  IsoDate,
  Receivable,
  ReceivablePayment,
  Uuid,
} from "./types";

/** Alerts cover overdue collections and the next 7 days (fixed, FR-025). */
export const COLLECTION_ALERT_WINDOW_DAYS = 7 as const;
export const MAX_TERM_MONTHS = 48;

export function splitInstallments(total: Cents, termMonths: number): Cents[] {
  if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > MAX_TERM_MONTHS) {
    throw new InvalidMoneyError(`Term must be 1–${MAX_TERM_MONTHS} months, got ${termMonths}`);
  }
  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new InvalidMoneyError(`Total must be a positive number of cents, got ${total}`);
  }
  const base = Math.floor(total / termMonths);
  return Array.from(
    { length: termMonths },
    (_, i) => (i === termMonths - 1 ? total - base * (termMonths - 1) : base) as Cents,
  );
}

export interface ScheduledInstallment {
  seq: number;
  /** Suggested collection date from the debtor. */
  dueOn: IsoDate;
  /** Card payment due date for this installment; null for a loan. */
  cardDueOn: IsoDate | null;
  amount: Cents;
}

export { installmentDatesFor, statementCutOffFor };

export function buildCollectionSchedule(
  card: Pick<Account, "cutOffDay" | "paymentDueOffsetDays">,
  total: Cents,
  termMonths: number,
  purchaseDate: IsoDate,
  collectionLeadDays: number,
): Array<ScheduledInstallment & { cardDueOn: IsoDate }> {
  if (card.cutOffDay === null || card.paymentDueOffsetDays === null) {
    throw new InvalidDateError("The card has no cut-off day / payment due offset configured");
  }
  const terms = { cutOffDay: card.cutOffDay, paymentDueOffsetDays: card.paymentDueOffsetDays };
  return splitInstallments(total, termMonths).map((amount, i) => ({
    seq: i + 1,
    ...installmentDatesFor(terms, purchaseDate, i + 1, collectionLeadDays),
    amount,
  }));
}

const owed = (i: Pick<Installment, "amount" | "collected">) => i.amount - i.collected;

/** What a debtor still owes across all their purchases (US5-7). */
export function debtorBalance(
  installments: readonly Installment[],
  receivables: readonly Receivable[],
  debtorId: Receivable["debtorId"],
): Cents {
  const ids = new Set(receivables.filter((r) => r.debtorId === debtorId).map((r) => r.id));
  return installments.reduce((s, i) => (ids.has(i.receivableId) ? s + owed(i) : s), 0) as Cents;
}

/** What is still owed for one purchase. */
export function receivableBalance(
  installments: readonly Installment[],
  receivableId: Receivable["id"],
): Cents {
  return installments.reduce(
    (s, i) => (i.receivableId === receivableId ? s + owed(i) : s),
    0,
  ) as Cents;
}

export interface CollectionAlert {
  installmentId: Installment["id"];
  receivableId: Receivable["id"];
  debtorId: Receivable["debtorId"];
  amountDue: Cents;
  dueOn: IsoDate;
  /** Negative = overdue. */
  daysUntilDue: number;
}

/** Not fully collected installments due on or before today + windowDays, soonest first. */
export function collectionAlerts(
  installments: readonly Installment[],
  receivables: readonly Receivable[],
  today: IsoDate,
  windowDays: number,
): CollectionAlert[] {
  const byId = new Map(receivables.map((r) => [r.id, r]));
  const limit = addDays(today, windowDays);
  const alerts: CollectionAlert[] = [];
  for (const i of installments) {
    const receivable = byId.get(i.receivableId);
    if (!receivable || owed(i) <= 0 || i.dueOn > limit) continue;
    alerts.push({
      installmentId: i.id,
      receivableId: receivable.id,
      debtorId: receivable.debtorId,
      amountDue: owed(i) as Cents,
      dueOn: i.dueOn,
      daysUntilDue: daysBetween(today, i.dueOn),
    });
  }
  return alerts.sort((a, b) => a.daysUntilDue - b.daysUntilDue);
}

/** Status derived from the collected amount (mirrors the DB CHECK). */
export function installmentStatusFor(collected: number, amount: number): Installment["status"] {
  if (collected <= 0) return "pending";
  return collected < amount ? "partial" : "collected";
}

/** Monthly calendar of a loan: the first day's day of month, clamped in short months. */
export function buildLoanSchedule(
  total: Cents,
  count: number,
  firstDueOn: IsoDate,
): ScheduledInstallment[] {
  const { year, month, day } = parseIsoDate(firstDueOn);
  return splitInstallments(total, count).map((amount, i) => {
    const index = month - 1 + i;
    const dueOn = clampChargeDay(year + Math.floor(index / 12), (index % 12) + 1, day);
    return { seq: i + 1, dueOn, cardDueOn: null, amount };
  });
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const byPaymentOrder = (a: ReceivablePayment, b: ReceivablePayment) =>
  compare(a.paidOn, b.paidOn) || compare(a.createdAt, b.createdAt) || compare(a.id, b.id);

/**
 * Recomputes `collected`, `collectedOn` and `status` from the payments: each purchase's payments
 * cover its installments in `seq` order. Rows that don't change keep their identity.
 */
export function applyPayments(
  installments: readonly Installment[],
  payments: readonly ReceivablePayment[],
): Installment[] {
  const ordered = [...payments].sort(byPaymentOrder);
  const next = new Map<Installment["id"], Installment>();
  const covered = new Map<Receivable["id"], number>();
  for (const i of [...installments].sort((a, b) => a.seq - b.seq)) {
    const lo = covered.get(i.receivableId) ?? 0;
    const hi = lo + i.amount;
    covered.set(i.receivableId, hi);

    let paid = 0;
    let collectedOn: IsoDate | null = null;
    for (const p of ordered) {
      if (p.receivableId !== i.receivableId) continue;
      // The payment covers [paid, paid + amount) of the purchase.
      if (paid < hi && paid + p.amount > lo) collectedOn = p.paidOn;
      paid += p.amount;
    }
    const collected = Math.max(0, Math.min(i.amount, paid - lo)) as Cents;
    const status = installmentStatusFor(collected, i.amount);
    next.set(
      i.id,
      collected === i.collected && collectedOn === i.collectedOn && status === i.status
        ? i
        : { ...i, collected, collectedOn, status },
    );
  }
  return installments.map((i) => next.get(i.id) ?? i);
}

export interface PaymentTarget {
  debtorId: Receivable["debtorId"];
  /** Only this purchase; without it the whole debt. */
  receivableId?: Receivable["id"] | undefined;
}

/** The target's installments with something owed, in the order a payment covers them. */
export function openInstallments(
  installments: readonly Installment[],
  receivables: readonly Receivable[],
  target: PaymentTarget,
): Installment[] {
  const chosen = new Map(
    receivables
      .filter(
        (r) =>
          r.debtorId === target.debtorId && (!target.receivableId || r.id === target.receivableId),
      )
      .map((r) => [r.id, r]),
  );
  return installments
    .flatMap((i) => {
      const r = chosen.get(i.receivableId);
      return r && owed(i) > 0 ? [{ i, r }] : [];
    })
    .sort(
      (a, b) =>
        compare(a.i.dueOn, b.i.dueOn) ||
        compare(a.r.purchaseDate, b.r.purchaseDate) ||
        compare(a.r.id, b.r.id) ||
        a.i.seq - b.i.seq,
    )
    .map(({ i }) => i);
}

/**
 * Splits an amount over the debtor's purchases, earliest collection date first.
 * @throws InvalidMoneyError if the amount isn't positive or exceeds what is owed.
 */
export function splitPayment(
  amount: Cents,
  installments: readonly Installment[],
  receivables: readonly Receivable[],
  target: PaymentTarget,
): Array<{ receivableId: Receivable["id"]; amount: Cents }> {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new InvalidMoneyError(`Payment must be a positive number of cents, got ${amount}`);
  }
  const parts = new Map<Receivable["id"], number>();
  let left: number = amount;
  for (const i of openInstallments(installments, receivables, target)) {
    if (left === 0) break;
    const take = Math.min(left, owed(i));
    parts.set(i.receivableId, (parts.get(i.receivableId) ?? 0) + take);
    left -= take;
  }
  if (left > 0) throw new InvalidMoneyError(`Payment exceeds the debt by ${left} cents`);
  return [...parts].map(([receivableId, part]) => ({ receivableId, amount: part as Cents }));
}

/** Still owed after its collection date (derived, not a stored status). */
export const isOverdue = (
  installment: Pick<Installment, "amount" | "collected" | "dueOn">,
  today: IsoDate,
): boolean => owed(installment) > 0 && installment.dueOn < today;

export interface PurchaseView {
  receivable: Receivable;
  /** By `seq`. */
  installments: Installment[];
  owed: Cents;
  collected: Cents;
}

/** One payment as the debtor made it: the rows sharing a `groupId`. */
export interface PaymentGroup {
  groupId: Uuid;
  paidOn: IsoDate;
  amount: Cents;
  note: string;
  createdAt: string;
  rows: ReceivablePayment[];
}

export interface NextCollection {
  dueOn: IsoDate;
  amount: Cents;
}

export interface PersonView {
  debtor: Debtor;
  owed: Cents;
  overdue: Cents;
  /** Earliest collection date from today on with something owed. */
  next: NextCollection | null;
  /** Newest purchase first. */
  active: PurchaseView[];
  settled: PurchaseView[];
  /** Newest first. */
  payments: PaymentGroup[];
}

export interface ReceivablesOverview {
  owed: Cents;
  overdue: Cents;
  next: (NextCollection & { debtorId: Debtor["id"] }) | null;
  /** People who owe something: overdue first, then by next collection. */
  people: PersonView[];
  /** People with purchases who owe nothing. */
  settled: PersonView[];
}

function groupPayments(payments: readonly ReceivablePayment[]): PaymentGroup[] {
  const groups = new Map<Uuid, PaymentGroup>();
  for (const p of [...payments].sort(byPaymentOrder).reverse()) {
    const group = groups.get(p.groupId);
    if (group) {
      group.amount = (group.amount + p.amount) as Cents;
      group.rows.push(p);
    } else {
      const { groupId, paidOn, amount, note, createdAt } = p;
      groups.set(groupId, { groupId, paidOn, amount, note, createdAt, rows: [p] });
    }
  }
  return [...groups.values()];
}

const sum = <T>(list: readonly T[], value: (x: T) => number) =>
  list.reduce((s, x) => s + value(x), 0) as Cents;

/** Everything /receivables shows, by person. */
export function receivablesOverview(
  s: Pick<FinanceSnapshot, "debtors" | "receivables" | "installments" | "receivablePayments">,
  today: IsoDate,
): ReceivablesOverview {
  const views = s.debtors.flatMap((debtor): PersonView[] => {
    const purchases = s.receivables
      .filter((r) => r.debtorId === debtor.id)
      .sort((a, b) => compare(b.purchaseDate, a.purchaseDate) || compare(a.id, b.id))
      .map((receivable): PurchaseView => {
        const rows = s.installments
          .filter((i) => i.receivableId === receivable.id)
          .sort((a, b) => a.seq - b.seq);
        return {
          receivable,
          installments: rows,
          owed: sum(rows, owed),
          collected: sum(rows, (i) => i.collected),
        };
      });
    if (purchases.length === 0) return [];

    const rows = purchases.flatMap((p) => p.installments);
    const upcoming = rows.filter((i) => owed(i) > 0 && i.dueOn >= today);
    const dueOn = upcoming.map((i) => i.dueOn).sort()[0];
    const ids = new Set(purchases.map((p) => p.receivable.id));
    return [
      {
        debtor,
        owed: sum(purchases, (p) => p.owed),
        overdue: sum(
          rows.filter((i) => isOverdue(i, today)),
          owed,
        ),
        next: dueOn
          ? {
              dueOn,
              amount: sum(
                upcoming.filter((i) => i.dueOn === dueOn),
                owed,
              ),
            }
          : null,
        active: purchases.filter((p) => p.owed > 0),
        settled: purchases.filter((p) => p.owed <= 0),
        payments: groupPayments(s.receivablePayments.filter((p) => ids.has(p.receivableId))),
      },
    ];
  });

  // The earliest date still owed: an overdue one always precedes an upcoming one.
  const oldest = (p: PersonView) =>
    p.active
      .flatMap((a) => a.installments)
      .filter((i) => owed(i) > 0)
      .map((i) => i.dueOn)
      .sort()[0] ?? "";
  const byName = (a: PersonView, b: PersonView) => a.debtor.name.localeCompare(b.debtor.name);
  const people = views
    .filter((p) => p.owed > 0)
    .sort(
      (a, b) =>
        Number(b.overdue > 0) - Number(a.overdue > 0) ||
        compare(oldest(a), oldest(b)) ||
        byName(a, b),
    );
  const next = people
    .flatMap((p) => (p.next ? [{ debtorId: p.debtor.id, ...p.next }] : []))
    .sort((a, b) => compare(a.dueOn, b.dueOn))[0];

  return {
    owed: sum(people, (p) => p.owed),
    overdue: sum(people, (p) => p.overdue),
    next: next ?? null,
    people,
    settled: views.filter((p) => p.owed <= 0).sort(byName),
  };
}
