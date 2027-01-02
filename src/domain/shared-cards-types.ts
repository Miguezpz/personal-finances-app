/** Spec 018 · Shared cards: what one person owes for purchases on the owner's credit cards. */
import type { Cents, IsoDate, Uuid } from "./types";

export type CardUse = "both" | "mom" | "me";
export type MovementOwner = "me" | "mom" | "shared";
export type MovementKind = "purchase" | "installment" | "fee" | "refund" | "payment";

export interface SharedCardUse {
  accountId: Uuid;
  usedBy: CardUse;
}

export interface SharedStatement {
  id: Uuid;
  accountId: Uuid;
  /** First day of the cut-off's month. */
  month: IsoDate;
  /** null = nothing imported yet, only movements added by hand. */
  cutOffOn: IsoDate | null;
  dueOn: IsoDate | null;
  balance: Cents | null;
  charges: Cents | null;
  fileName: string;
  importedAt: string | null;
}

/** Signed amount: purchases, installments and fees > 0; refunds and payments < 0. */
export interface DraftMovement {
  occurredOn: IsoDate;
  description: string;
  kind: MovementKind;
  amount: Cents;
  installmentNo: number | null;
  installmentCount: number | null;
}

export interface MovementMarks {
  owner: MovementOwner | null;
  /** true = proposed from earlier purchases; it counts, but it's still to be confirmed. */
  suggested: boolean;
  /** Only for "shared"; null = half. */
  momShare: Cents | null;
  note: string;
  manual: boolean;
  /** Deleted by the owner; kept so a new import doesn't bring it back. */
  hidden: boolean;
  /** Already collected in Receivables: never counted here. */
  receivableId: Uuid | null;
}

export interface SharedMovement extends DraftMovement, MovementMarks {
  id: Uuid;
  statementId: Uuid;
  position: number;
}

export type NewSharedMovement = DraftMovement & MovementMarks;

export interface SharedPayment {
  id: Uuid;
  month: IsoDate;
  paidOn: IsoDate;
  amount: Cents;
  note: string;
}

export interface SharedCardsData {
  uses: readonly SharedCardUse[];
  statements: readonly SharedStatement[];
  movements: readonly SharedMovement[];
  payments: readonly SharedPayment[];
}

export const EMPTY_SHARED_CARDS: SharedCardsData = {
  uses: [],
  statements: [],
  movements: [],
  payments: [],
};
