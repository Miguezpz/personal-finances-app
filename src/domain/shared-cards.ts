/** Spec 018 · Every calculation of the shared cards section. Pure: no I/O, no clock. */
import { daysBetween } from "./dates";
import { cents, sumCents, ZERO_CENTS } from "./money";
import type {
  CardUse,
  DraftMovement,
  MovementOwner,
  NewSharedMovement,
  SharedMovement,
  SharedPayment,
} from "./shared-cards-types";
import type { Cents, Installment, Receivable, Uuid } from "./types";

/** Payments to the card, deleted rows and what Receivables already collects never count. */
export const isSplittable = (
  m: Pick<SharedMovement, "kind" | "hidden" | "receivableId">,
): boolean => m.kind !== "payment" && !m.hidden && m.receivableId === null;

/** Half, toward zero: the odd cent is the owner's. Refunds (negative) subtract. */
export const halfOf = (amount: Cents): Cents => cents(Math.trunc(amount / 2) || 0);

export function momShareOf(
  m: Pick<SharedMovement, "kind" | "hidden" | "receivableId" | "owner" | "amount" | "momShare">,
): Cents {
  if (!isSplittable(m)) return ZERO_CENTS;
  if (m.owner === "mom") return m.amount;
  if (m.owner === "shared") return m.momShare ?? halfOf(m.amount);
  return ZERO_CENTS;
}

export interface MonthSummary {
  /** What mom owes for the month; suggestions count. */
  owed: Cents;
  paid: Cents;
  /** owed − paid: > 0 she still owes, < 0 she paid too much. */
  pending: Cents;
  toReview: number;
  suggested: number;
}

export function monthSummary(
  movements: readonly SharedMovement[],
  payments: readonly SharedPayment[],
): MonthSummary {
  const rows = movements.filter(isSplittable);
  const owed = sumCents(rows.map(momShareOf));
  const paid = sumCents(payments.map((p) => p.amount));
  return {
    owed,
    paid,
    pending: cents(owed - paid),
    toReview: rows.filter((m) => m.owner === null).length,
    suggested: rows.filter((m) => m.suggested).length,
  };
}

const LEGAL_WORDS = new Set(["SA", "DE", "CV", "RL", "SAPI", "SC", "MX", "COM"]);

/** First three words of a merchant without accents, digits, symbols or "SA DE CV". */
export const merchantKey = (description: string): string =>
  description
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w.length > 1 && !LEGAL_WORDS.has(w))
    .slice(0, 3)
    .join(" ");

/** Owner confirmed before for the same merchant, only when it was always the same one. */
export function ownerSuggestions(
  history: readonly SharedMovement[],
): (description: string) => MovementOwner | null {
  const seen = new Map<string, Set<MovementOwner>>();
  for (const m of history) {
    const key = merchantKey(m.description);
    if (!key || !m.owner || m.suggested || m.hidden) continue;
    seen.set(key, (seen.get(key) ?? new Set()).add(m.owner));
  }
  return (description) => {
    const owners = seen.get(merchantKey(description));
    return owners?.size === 1 ? ([...owners][0] as MovementOwner) : null;
  };
}

/** Banks round installments differently, so one peso of difference is the same purchase. */
const INSTALLMENT_TOLERANCE_CENTS = 100;
const PURCHASE_DATE_TOLERANCE_DAYS = 7;

/** The purchase of Receivables this movement belongs to, only when there is exactly one candidate. */
export function matchReceivable(
  m: DraftMovement,
  accountId: Uuid,
  receivables: readonly Receivable[],
  installments: readonly Installment[],
): Uuid | null {
  if (m.kind !== "purchase" && m.kind !== "installment") return null;
  const found = receivables.filter((r) => {
    if (r.cardAccountId !== accountId) return false;
    if (m.kind === "purchase")
      return (
        r.termMonths === 1 &&
        r.total === m.amount &&
        Math.abs(daysBetween(r.purchaseDate, m.occurredOn)) <= PURCHASE_DATE_TOLERANCE_DAYS
      );
    return (
      r.termMonths === m.installmentCount &&
      installments.some(
        (i) =>
          i.receivableId === r.id && Math.abs(i.amount - m.amount) <= INSTALLMENT_TOLERANCE_CENTS,
      )
    );
  });
  return found.length === 1 ? (found[0] as Receivable).id : null;
}

export interface StatementCheck {
  /** Everything to split: purchases + installments + fees − refunds. */
  toSplit: Cents;
  result: "match" | "noTotals" | "mismatch";
}

export function checkStatement(draft: {
  movements: readonly DraftMovement[];
  balance: Cents | null;
  charges: Cents | null;
}): StatementCheck {
  const toSplit = sumCents(
    draft.movements.filter((m) => m.kind !== "payment").map((m) => m.amount),
  );
  const gross = sumCents(draft.movements.filter((m) => m.amount > 0).map((m) => m.amount));
  const same = (a: Cents | null, b: Cents) => a !== null && Math.abs(a - b) < 2;
  if (same(draft.balance, toSplit) || same(draft.charges, gross) || same(draft.charges, toSplit))
    return { toSplit, result: "match" };
  return {
    toSplit,
    result: draft.balance === null && draft.charges === null ? "noTotals" : "mismatch",
  };
}

const NO_MARKS = {
  owner: null,
  suggested: false,
  momShare: null,
  note: "",
  manual: false,
  hidden: false,
  receivableId: null,
} as const;

/**
 * The movements to store for an imported statement. What was already marked in the same card and
 * month is kept: first the same date, amount and merchant; then the same date and amount when there
 * is only one left on each side (the AI can write a merchant differently each time).
 * `lost` counts marked movements that aren't in the new file.
 */
export function mergeStatement(input: {
  drafts: readonly DraftMovement[];
  previous: readonly SharedMovement[];
  usedBy: CardUse;
  suggest: (description: string) => MovementOwner | null;
  receivableOf: (m: DraftMovement) => Uuid | null;
}): { movements: NewSharedMovement[]; lost: number } {
  const { drafts, previous, usedBy, suggest, receivableOf } = input;
  const left = new Set(previous);
  const matched = new Map<DraftMovement, SharedMovement>();
  const take = (draft: DraftMovement, found: SharedMovement | undefined) => {
    if (!found) return;
    matched.set(draft, found);
    left.delete(found);
  };
  const sameDay = (a: DraftMovement, b: DraftMovement) =>
    a.occurredOn === b.occurredOn && a.amount === b.amount;

  for (const draft of drafts) {
    const key = merchantKey(draft.description);
    take(
      draft,
      [...left].find((m) => sameDay(m, draft) && merchantKey(m.description) === key),
    );
  }
  for (const draft of drafts) {
    if (matched.has(draft)) continue;
    const mine = [...left].filter((m) => sameDay(m, draft));
    const rivals = drafts.filter((other) => !matched.has(other) && sameDay(other, draft));
    if (mine.length === 1 && rivals.length === 1) take(draft, mine[0]);
  }

  const defaults = (draft: DraftMovement) => {
    if (usedBy !== "both") return { owner: usedBy, suggested: false };
    const owner = suggest(draft.description);
    return { owner, suggested: owner !== null };
  };

  const movements = drafts.map((draft): NewSharedMovement => {
    if (draft.kind === "payment") return { ...draft, ...NO_MARKS };
    const old = matched.get(draft);
    if (!old) {
      const receivableId = receivableOf(draft);
      return receivableId
        ? { ...draft, ...NO_MARKS, receivableId }
        : { ...draft, ...NO_MARKS, ...defaults(draft) };
    }
    const { owner, suggested, momShare, note, hidden, receivableId } = old;
    const marks = { owner, suggested, momShare, note, hidden, receivableId, manual: false };
    return {
      ...draft,
      description: old.description,
      ...marks,
      ...(owner === null && receivableId === null && !hidden ? defaults(draft) : {}),
    };
  });

  // Added by hand and not in the file: they stay, after the imported ones.
  const byHand = [...left]
    .filter((m) => m.manual)
    .map((m): NewSharedMovement => ({
      occurredOn: m.occurredOn,
      description: m.description,
      kind: m.kind,
      amount: m.amount,
      installmentNo: m.installmentNo,
      installmentCount: m.installmentCount,
      owner: m.owner,
      suggested: m.suggested,
      momShare: m.momShare,
      note: m.note,
      manual: true,
      hidden: m.hidden,
      receivableId: m.receivableId,
    }));
  return {
    movements: [...movements, ...byHand],
    lost: [...left].filter((m) => !m.manual && !m.hidden && m.owner !== null && !m.suggested)
      .length,
  };
}
