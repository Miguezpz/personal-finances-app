/**
 * T096 · Third-party MSI charges never touch personal metrics (US5-5, FR-020, SC-007), and
 * collecting an installment doesn't add to the Safe-to-Spend (US5-6 / clarification 5, FR-026a).
 *
 * The isolation is structural: a purchase for someone else is a Receivable + Installments, never an
 * Expense, and the personal calculations only read allocations / expenses / recurring / goals.
 */
import { describe, expect, it } from "vitest";
import { generateDemoSnapshot } from "@/data/mock/seed";
import { cents } from "@/domain/money";
import { cardStatus } from "@/domain/credit";
import { applyPayments, buildLoanSchedule } from "@/domain/installments";
import { buildPayCalendar, periodOfDate } from "@/domain/pay-calendar";
import { computeCarryChain, computeSafeToSpend } from "@/domain/safe-to-spend";
import type { FinanceSnapshot, IsoDate } from "@/domain/types";
import { d, makeInstallment, makePayment, makeReceivable, testId } from "../../utils/fixtures";

const today = d("2026-11-12") as IsoDate;

function personalMetrics(s: FinanceSnapshot) {
  const calendar = buildPayCalendar(s.settings, s.incomes);
  const input = { ...s, today, calendar, period: periodOfDate(today, calendar) };
  return {
    safeToSpend: computeSafeToSpend(input),
    chain: [...computeCarryChain(input, input.period.key).entries()],
  };
}

describe("third-party isolation", () => {
  const base = generateDemoSnapshot({ today });
  const withoutThirdParty: FinanceSnapshot = {
    ...base,
    receivables: [],
    installments: [],
    receivablePayments: [],
  };

  it("registering MSI purchases for others leaves Safe-to-Spend and the carry chain identical", () => {
    const debtorId = testId();
    const big = makeReceivable({
      debtorId,
      cardAccountId: base.accounts[1]!.id,
      total: cents(5_000_000),
      termMonths: 12,
    });
    const installments = Array.from({ length: 12 }, (_, k) =>
      makeInstallment({
        receivableId: big.id,
        seq: k + 1,
        amount: cents(416_666 + (k === 11 ? 8 : 0)),
      }),
    );
    const withMore = {
      ...base,
      receivables: [...base.receivables, big],
      installments: [...base.installments, ...installments],
    };
    expect(personalMetrics(withMore)).toEqual(personalMetrics(withoutThirdParty));
    expect(personalMetrics(base)).toEqual(personalMetrics(withoutThirdParty));
  });

  it("collecting an installment doesn't change the Safe-to-Spend (US5-6)", () => {
    const pending = base.installments.find((i) => i.status !== "collected");
    if (!pending) throw new Error("demo has no pending installment");
    const collected: FinanceSnapshot = {
      ...base,
      installments: base.installments.map((i) =>
        i.id === pending.id
          ? { ...i, collected: i.amount, collectedOn: today, status: "collected" as const }
          : i,
      ),
    };
    expect(personalMetrics(collected)).toEqual(personalMetrics(base));
  });

  it("loans and payments leave the Safe-to-Spend and the card debt alone (spec 017)", () => {
    const loan = makeReceivable({ cardAccountId: null, total: cents(900_000), termMonths: 3 });
    const rows = buildLoanSchedule(loan.total, 3, today).map((i) =>
      makeInstallment({ ...i, receivableId: loan.id }),
    );
    const payment = makePayment({ receivableId: loan.id, amount: cents(400_000), paidOn: today });
    const withLoan: FinanceSnapshot = {
      ...base,
      receivables: [...base.receivables, loan],
      installments: applyPayments(
        [...base.installments, ...rows],
        [...base.receivablePayments, payment],
      ),
      receivablePayments: [...base.receivablePayments, payment],
    };
    expect(personalMetrics(withLoan)).toEqual(personalMetrics(withoutThirdParty));
    for (const card of base.accounts.filter((a) => a.kind === "credit_card")) {
      expect(cardStatus(card, withLoan, today)).toEqual(cardStatus(card, base, today));
    }
  });
});
