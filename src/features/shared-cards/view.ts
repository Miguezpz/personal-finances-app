/** Spec 018 · What the page shows for a month: filters, order and groups. Pure. */
import { isSplittable, monthSummary } from "@/domain/shared-cards";
import type { SharedCardsData, SharedMovement, SharedStatement } from "@/domain/shared-cards-types";
import type { IsoDate, Uuid } from "@/domain/types";

export const FILTERS = ["all", "toReview", "mom", "me", "shared"] as const;
export type MovementFilter = (typeof FILTERS)[number];
export type MovementSort = "card" | "date";

export interface ViewRow extends SharedMovement {
  accountId: Uuid;
}

/** The visible movements of a month (no deleted rows, no card payments), with their card. */
export function monthRows(
  statements: readonly SharedStatement[],
  movements: readonly SharedMovement[],
  month: IsoDate,
): ViewRow[] {
  const cards = new Map(
    statements.filter((s) => s.month === month).map((s) => [s.id, s.accountId]),
  );
  return movements.flatMap((m) => {
    const accountId = cards.get(m.statementId);
    return accountId && !m.hidden ? [{ ...m, accountId }] : [];
  });
}

/** Still waiting for the owner: without owner, or only suggested. */
export const isPending = (m: SharedMovement) => isSplittable(m) && (!m.owner || m.suggested);

const matches: Record<MovementFilter, (m: SharedMovement) => boolean> = {
  all: () => true,
  toReview: isPending,
  mom: (m) => isSplittable(m) && m.owner === "mom",
  me: (m) => isSplittable(m) && m.owner === "me",
  shared: (m) => isSplittable(m) && m.owner === "shared",
};

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function filterRows(
  rows: readonly ViewRow[],
  { filter, query, cardId }: { filter: MovementFilter; query: string; cardId: Uuid | null },
): ViewRow[] {
  const needle = fold(query.trim());
  return rows.filter(
    (m) =>
      m.kind !== "payment" &&
      (!cardId || m.accountId === cardId) &&
      matches[filter](m) &&
      (!needle || fold(`${m.description} ${m.note}`).includes(needle)),
  );
}

/** Earlier months where mom still owes something, oldest first. */
export function pendingMonths(
  data: Pick<SharedCardsData, "statements" | "movements" | "payments">,
  before: IsoDate,
): IsoDate[] {
  const months = new Set(data.statements.map((s) => s.month).filter((m) => m < before));
  return [...months].sort().filter((month) => {
    const rows = monthRows(data.statements, data.movements, month);
    return (
      monthSummary(
        rows,
        data.payments.filter((p) => p.month === month),
      ).pending > 0
    );
  });
}

export const countFor = (rows: readonly ViewRow[], filter: MovementFilter, cardId: Uuid | null) =>
  filterRows(rows, { filter, query: "", cardId }).length;

export interface RowGroup {
  key: string;
  rows: ViewRow[];
}

/** Groups by card (in the given card order) or by date (newest first). */
export function groupRows(
  rows: readonly ViewRow[],
  sort: MovementSort,
  cardOrder: readonly Uuid[],
): RowGroup[] {
  const groups = new Map<string, ViewRow[]>();
  const sorted = [...rows].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));
  for (const row of sorted) {
    const key = sort === "card" ? row.accountId : row.occurredOn;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const list = [...groups].map(([key, groupRows]) => ({ key, rows: groupRows }));
  return sort === "card"
    ? list.sort((a, b) => cardOrder.indexOf(a.key as Uuid) - cardOrder.indexOf(b.key as Uuid))
    : list;
}
