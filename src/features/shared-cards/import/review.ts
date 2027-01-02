/** Spec 018 · What the review shows and saves for each statement of the answer. Pure. */
import { monthStart } from "@/domain/dates";
import {
  checkStatement,
  matchReceivable,
  mergeStatement,
  ownerSuggestions,
  type StatementCheck,
} from "@/domain/shared-cards";
import type { NewSharedMovement, SharedCardsData } from "@/domain/shared-cards-types";
import type { AnswerStatement } from "@/domain/statement-answer";
import type { Installment, IsoDate, Receivable, Uuid } from "@/domain/types";
import type { SaveSharedStatementInput } from "@/data/provider";

export interface Draft {
  answer: AnswerStatement;
  cardId: Uuid | "";
  cutOffOn: IsoDate | "";
  dueOn: IsoDate | "";
  fileName: string;
}

export interface Collections {
  receivables: readonly Receivable[];
  installments: readonly Installment[];
}

/** The stored statement of that card and month, and what importing over it would keep. */
export function mergeDraft(
  draft: Draft,
  data: SharedCardsData,
  { receivables, installments }: Collections,
): { replaces: boolean; movements: NewSharedMovement[]; lost: number } | null {
  const { cardId, cutOffOn, answer } = draft;
  if (!cardId || !cutOffOn) return null;
  const month = monthStart(cutOffOn);
  const existing = data.statements.find((s) => s.accountId === cardId && s.month === month);
  const merged = mergeStatement({
    drafts: answer.movements,
    previous: data.movements.filter((m) => m.statementId === existing?.id),
    usedBy: data.uses.find((u) => u.accountId === cardId)?.usedBy ?? "both",
    suggest: ownerSuggestions(data.movements),
    receivableOf: (m) => matchReceivable(m, cardId, receivables, installments),
  });
  return { replaces: Boolean(existing), ...merged };
}

/** "<card>·<month>", to find two statements aiming at the same place; null while incomplete. */
export const slotOf = (d: Draft) =>
  d.cardId && d.cutOffOn ? `${d.cardId}·${monthStart(d.cutOffOn)}` : null;

export const checkOf = (d: Draft): StatementCheck => checkStatement(d.answer);

/** Card, date, every line received, and no other statement for the same card and month. */
export function canSave(draft: Draft, all: readonly Draft[]): boolean {
  const slot = slotOf(draft);
  return (
    slot !== null &&
    draft.answer.complete &&
    draft.answer.movements.length > 0 &&
    all.filter((d) => slotOf(d) === slot).length === 1
  );
}

export function saveInput(
  draft: Draft,
  movements: readonly NewSharedMovement[],
): SaveSharedStatementInput {
  return {
    accountId: draft.cardId as Uuid,
    cutOffOn: draft.cutOffOn as IsoDate,
    dueOn: draft.dueOn || null,
    balance: draft.answer.balance,
    charges: draft.answer.charges,
    fileName: draft.fileName.slice(0, 120),
    movements,
  };
}
