/** Spec 018 · The summary the owner sends to mom. Pure: formatting and words come from outside. */
import { cents, ZERO_CENTS } from "@/domain/money";
import { momShareOf, type MonthSummary } from "@/domain/shared-cards";
import type { Cents, IsoDate, Uuid } from "@/domain/types";
import type { ViewRow } from "./view";

export interface SummaryWords {
  heading: string;
  installment: (no: number, count: number) => string;
  partOf: (share: string, amount: string) => string;
  total: string;
  transferred: string;
  left: string;
}

export function buildSummaryText({
  rows,
  cards,
  summary,
  money,
  day,
  words,
}: {
  rows: readonly ViewRow[];
  /** In the order they're listed. */
  cards: ReadonlyArray<{ id: Uuid; name: string }>;
  summary: MonthSummary;
  money: (value: Cents) => string;
  day: (date: IsoDate) => string;
  words: SummaryWords;
}): string {
  const blocks = cards.flatMap((card) => {
    const mine = rows
      .filter((m) => m.accountId === card.id && momShareOf(m) !== ZERO_CENTS)
      .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));
    if (mine.length === 0) return [];
    const total = mine.reduce((sum, m) => cents(sum + momShareOf(m)), ZERO_CENTS);
    const lines = mine.map((m) => {
      const share = momShareOf(m);
      const name =
        m.installmentNo !== null && m.installmentCount !== null
          ? `${m.description} (${words.installment(m.installmentNo, m.installmentCount)})`
          : m.description;
      const amount =
        share === m.amount ? money(share) : words.partOf(money(share), money(m.amount));
      return `${day(m.occurredOn)}  ${name}  ${amount}`;
    });
    return [[`${card.name}: ${money(total)}`, ...lines].join("\n")];
  });

  const totals = [`${words.total}: ${money(summary.owed)}`];
  if (summary.paid > 0)
    totals.push(
      `${words.transferred}: ${money(summary.paid)}`,
      `${words.left}: ${money(summary.pending)}`,
    );
  return [words.heading, ...blocks, totals.join("\n")].join("\n\n");
}
