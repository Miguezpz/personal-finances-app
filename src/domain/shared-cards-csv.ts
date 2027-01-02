/**
 * Spec 018 · CSV of the shared cards section (Principle I: manual backup). Same conventions as
 * csv.ts: snake_case headers, amounts in MXN with two decimals.
 */
import { toCsv } from "./csv";
import { formatCentsAsInput } from "./parse";
import { momShareOf } from "./shared-cards";
import type { SharedCardsData } from "./shared-cards-types";
import type { Cents, Uuid } from "./types";

const money = (v: Cents | null) => (v === null ? null : { raw: formatCentsAsInput(v) });

export function sharedCardsToCsvBundle(
  data: SharedCardsData,
  accountName: (id: Uuid) => string,
): Record<string, string> {
  const statements = new Map(data.statements.map((s) => [s.id, s]));
  return {
    "shared-card-uses.csv": toCsv(
      ["card", "used_by"],
      data.uses.map((u) => [accountName(u.accountId), u.usedBy]),
    ),
    "shared-statements.csv": toCsv(
      [
        "card",
        "month",
        "cut_off_on",
        "due_on",
        "balance_mxn",
        "charges_mxn",
        "file_name",
        "imported_at",
      ],
      [...data.statements]
        .sort((a, b) => a.month.localeCompare(b.month))
        .map((s) => [
          accountName(s.accountId),
          s.month,
          s.cutOffOn,
          s.dueOn,
          money(s.balance),
          money(s.charges),
          s.fileName,
          s.importedAt,
        ]),
    ),
    "shared-movements.csv": toCsv(
      [
        "card",
        "month",
        "occurred_on",
        "description",
        "kind",
        "amount_mxn",
        "installment_no",
        "installment_count",
        "owner",
        "suggested",
        "mom_part_mxn",
        "note",
        "manual",
        "hidden",
        "in_receivables",
      ],
      [...data.movements]
        .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn))
        .map((m) => {
          const statement = statements.get(m.statementId);
          return [
            statement ? accountName(statement.accountId) : "",
            statement?.month ?? null,
            m.occurredOn,
            m.description,
            m.kind,
            money(m.amount),
            m.installmentNo,
            m.installmentCount,
            m.owner,
            m.suggested,
            money(momShareOf(m)),
            m.note,
            m.manual,
            m.hidden,
            m.receivableId !== null,
          ];
        }),
    ),
    "shared-payments.csv": toCsv(
      ["month", "paid_on", "amount_mxn", "note"],
      data.payments.map((p) => [p.month, p.paidOn, money(p.amount), p.note]),
    ),
  };
}
