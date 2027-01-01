/**
 * T043 · Shared DataProvider contract, run against BOTH implementations
 * (mock.contract.test.ts, supabase.contract.test.ts) so the demo can't drift from production.
 *
 *  - reads return valid domain values (Zod) with every foreign key resolved;
 *  - loadSnapshot() is coherent with the individual repository reads;
 *  - capabilities.canWrite matches the implementation;
 *  - writable providers: exact-sum violations → ProviderError('VALIDATION'), idempotent writes
 *    stay idempotent, conflicts → 'CONFLICT';
 *  - read-only providers: EVERY write rejects with DemoReadOnlyError and the data is unchanged.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildLedger } from "@/domain/ledger";
import { bps, cents } from "@/domain/money";
import type { FinanceSnapshot, IsoDate, Uuid } from "@/domain/types";
import { EMPTY_SHARED_CARDS } from "@/domain/shared-cards-types";
import { EMPTY_WORK_DATA } from "@/domain/work-types";
import {
  DemoReadOnlyError,
  ProviderError,
  type DataProvider,
  type ProviderContractFactory,
} from "@/data/provider";
import { financeSnapshotSchema, ledgerEntrySchema } from "./schemas";

export interface ContractOptions {
  /** Expected `capabilities.canWrite`. */
  canWrite: boolean;
}

const d = (s: string) => s as IsoDate;
const sortById = <T extends { id: string }>(xs: readonly T[]) =>
  [...xs].sort((a, b) => a.id.localeCompare(b.id));

async function expectProviderError(promise: Promise<unknown>, code: ProviderError["code"]) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error, `expected ProviderError(${code})`).toBeInstanceOf(ProviderError);
  expect((error as ProviderError).code).toBe(code);
}

/** Creates one row of every aggregate through the provider (writable providers start empty). */
async function seedThroughProvider(p: DataProvider) {
  await p.settings.update({ collectionLeadDays: 3 });
  const debit = await p.accounts.create({
    kind: "checking",
    name: "Debit",
    institution: null,
    cutOffDay: null,
    paymentDueOffsetDays: null,
    openingBalance: cents(100_000),
    archived: false,
  });
  const card = await p.accounts.create({
    kind: "credit_card",
    name: "Card",
    institution: "Bank",
    cutOffDay: 10,
    paymentDueOffsetDays: 20,
    openingBalance: cents(0),
    archived: false,
  });
  const stocks = await p.accounts.create({
    kind: "investment",
    name: "Stocks",
    institution: null,
    cutOffDay: null,
    paymentDueOffsetDays: null,
    openingBalance: cents(0),
    archived: false,
  });
  const category = await p.taxonomy.createCategory({
    name: "Home",
    nameKey: null,
    macro: "needs",
    archived: false,
    icon: "house",
  });
  const sub = await p.taxonomy.createSubcategory({
    categoryId: category.id,
    name: "Rent",
    nameKey: null,
    archived: false,
    icon: null,
  });
  const rule = await p.rules.save({
    rule: {
      effectiveFrom: d("2026-11-01"),
      needs: bps(5000),
      wants: bps(3000),
      investment: bps(2000),
      investmentSubrules: [{ accountId: stocks.id, pct: bps(10_000) }],
    },
  });
  await p.incomes.register({
    income: {
      label: "Salary",
      amount: cents(2_000_000),
      receivedOn: d("2026-11-15"),
      fundedPeriodStart: d("2026-11-16"),
      isRecurring: true,
      distributed: true,
      ruleId: rule.id,
      depositAccountId: debit.id,
      incomeType: "salary",
    },
    allocations: [
      { bucket: "needs", accountId: null, amount: cents(1_000_000), periodStart: d("2026-11-16") },
      { bucket: "wants", accountId: null, amount: cents(600_000), periodStart: d("2026-11-16") },
      {
        bucket: "investment",
        accountId: stocks.id,
        amount: cents(400_000),
        periodStart: d("2026-11-16"),
      },
    ],
  });
  const recurring = await p.recurring.create({
    name: "Rent",
    amount: cents(800_000),
    chargeDay: 1,
    subcategoryId: sub.id,
    bucket: "needs",
    paymentAccountId: debit.id,
    startsOn: d("2026-11-01"),
    endedOn: null,
  });
  await p.expenses.create({
    amount: cents(50_000),
    spentOn: d("2026-11-17"),
    subcategoryId: sub.id,
    bucket: "needs",
    paymentAccountId: card.id,
    note: "Groceries",
    origin: "manual",
    recurringExpenseId: null,
    occurrenceDate: null,
  });
  await p.expenses.materializeRecurring([
    {
      amount: cents(800_000),
      spentOn: d("2026-11-01"),
      subcategoryId: sub.id,
      bucket: "needs",
      paymentAccountId: debit.id,
      note: null,
      origin: "recurring",
      recurringExpenseId: recurring.id,
      occurrenceDate: d("2026-11-01"),
    },
  ]);
  await p.statementMarks.create({ cardAccountId: card.id, cutOff: d("2026-11-10") });
  const debtor = await p.receivables.createDebtor({ name: "Ana" });
  const receivable = await p.receivables.create({
    receivable: {
      debtorId: debtor.id,
      cardAccountId: card.id,
      description: "Phone",
      total: cents(1_200_000),
      termMonths: 2,
      purchaseDate: d("2026-11-05"),
    },
    installments: [
      { seq: 1, dueOn: d("2026-11-27"), cardDueOn: d("2026-11-30"), amount: cents(600_000) },
      { seq: 2, dueOn: d("2026-12-27"), cardDueOn: d("2026-12-30"), amount: cents(600_000) },
    ],
  });
  const goal = await p.goals.create({
    kind: "sinking_fund",
    name: "Property tax",
    sourceBucket: "needs",
    targetMonths: null,
    annual: cents(1_200_000),
    monthly: cents(100_000),
    target: null,
    targetMonth: null,
    archived: false,
    completed: false,
  });
  // Spec 014: a purchase with one assignment and one return.
  const purchase = await p.goals.create({
    kind: "purchase",
    name: "Laptop",
    sourceBucket: "investment",
    targetMonths: null,
    annual: null,
    monthly: null,
    target: cents(2_500_000),
    targetMonth: d("2027-03-01"),
    archived: false,
    completed: false,
  });
  await p.goals.addSavedMove({
    goalId: purchase.id,
    movedOn: d("2026-11-13"),
    amount: cents(500_000),
  });
  await p.goals.addSavedMove({
    goalId: purchase.id,
    movedOn: d("2026-11-13"),
    amount: cents(-200_000),
  });
  await p.goals.addContributions([
    {
      goalId: goal.id,
      periodStart: d("2026-11-01"),
      amount: cents(100_000),
      sourceBucket: "needs",
    },
  ]);
  await p.netWorth.upsertMonthly({
    snapshotOn: d("2026-11-01"),
    assets: cents(500_000),
    liabilities: cents(50_000),
    netWorth: cents(450_000),
  });
  const template = await p.expenseTemplates.create({
    name: "Bus",
    amount: cents(2400),
    subcategoryId: sub.id,
    paymentAccountId: card.id,
    sort: 0,
    archived: false,
  });
  return { debit, card, stocks, sub, rule, recurring, receivable, goal, purchase, template };
}

function expectForeignKeysResolved(s: FinanceSnapshot) {
  const ids = <T extends { id: Uuid }>(xs: readonly T[]) => new Set(xs.map((x) => x.id));
  const accounts = ids(s.accounts);
  const subcategories = ids(s.subcategories);
  const has = (set: Set<Uuid>, id: Uuid | null, what: string) => {
    if (id !== null) expect(set.has(id), `${what} ${id} resolves`).toBe(true);
  };
  const categories = ids(s.categories);
  const rules = ids(s.rules);
  const incomes = ids(s.incomes);
  const recurring = ids(s.recurring);
  const debtors = ids(s.debtors);
  const receivables = ids(s.receivables);
  const goals = ids(s.goals);

  s.subcategories.forEach((x) => has(categories, x.categoryId, "subcategory.categoryId"));
  s.rules.forEach((r) =>
    r.investmentSubrules.forEach((x) => has(accounts, x.accountId, "subrule.accountId")),
  );
  s.incomes.forEach((x) => {
    has(rules, x.ruleId, "income.ruleId");
    has(accounts, x.depositAccountId, "income.depositAccountId");
  });
  s.allocations.forEach((x) => {
    has(incomes, x.incomeId, "allocation.incomeId");
    has(accounts, x.accountId, "allocation.accountId");
  });
  s.recurring.forEach((x) => {
    has(subcategories, x.subcategoryId, "recurring.subcategoryId");
    has(accounts, x.paymentAccountId, "recurring.paymentAccountId");
  });
  s.expenses.forEach((x) => {
    has(subcategories, x.subcategoryId, "expense.subcategoryId");
    has(accounts, x.paymentAccountId, "expense.paymentAccountId");
    has(recurring, x.recurringExpenseId, "expense.recurringExpenseId");
  });
  s.statementMarks.forEach((x) => has(accounts, x.cardAccountId, "statementMark.cardAccountId"));
  s.receivables.forEach((x) => {
    has(debtors, x.debtorId, "receivable.debtorId");
    has(accounts, x.cardAccountId, "receivable.cardAccountId");
  });
  s.installments.forEach((x) => has(receivables, x.receivableId, "installment.receivableId"));
  s.receivablePayments.forEach((x) =>
    has(receivables, x.receivableId, "receivablePayment.receivableId"),
  );
  s.contributions.forEach((x) => has(goals, x.goalId, "contribution.goalId"));
  s.savedMoves.forEach((x) => has(goals, x.goalId, "savedMove.goalId"));
  s.expenseTemplates.forEach((x) => {
    has(subcategories, x.subcategoryId, "expenseTemplate.subcategoryId");
    has(accounts, x.paymentAccountId, "expenseTemplate.paymentAccountId");
  });
}

export function runDataProviderContract(
  name: string,
  factory: ProviderContractFactory,
  options: ContractOptions,
) {
  describe(`DataProvider contract · ${name}`, () => {
    let provider: DataProvider;
    let dispose: () => Promise<void> = async () => {};

    beforeAll(async () => {
      const created = await factory();
      provider = created.provider;
      dispose = created.dispose;
      if (options.canWrite) await seedThroughProvider(provider);
    }, 60_000);

    afterAll(async () => {
      await dispose();
    });

    it(`reports capabilities.canWrite = ${options.canWrite}`, () => {
      expect(provider.capabilities.canWrite).toBe(options.canWrite);
    });

    it("spec 016: the Work section exists only where the provider can write", async () => {
      expect(provider.capabilities.work).toBe(options.canWrite);
      if (!options.canWrite) expect(await provider.work.load()).toEqual(EMPTY_WORK_DATA);
    });

    it("spec 018: shared cards exist only where the provider can write", async () => {
      expect(provider.capabilities.sharedCards).toBe(options.canWrite);
      if (!options.canWrite) expect(await provider.sharedCards.load()).toEqual(EMPTY_SHARED_CARDS);
    });

    it("loadSnapshot returns valid domain types with every foreign key resolved", async () => {
      const snapshot = await provider.loadSnapshot();
      const parsed = financeSnapshotSchema.safeParse(snapshot);
      expect(
        parsed.success,
        parsed.success ? "" : JSON.stringify(parsed.error.issues.slice(0, 5), null, 2),
      ).toBe(true);
      expect(snapshot.accounts.length).toBeGreaterThan(0);
      expect(snapshot.incomes.length).toBeGreaterThan(0);
      expect(snapshot.expenses.length).toBeGreaterThan(0);
      expectForeignKeysResolved(snapshot);
    });

    it("keeps exact sums: allocations = income, installments = total", async () => {
      const s = await provider.loadSnapshot();
      for (const income of s.incomes.filter((i) => i.distributed)) {
        const sum = s.allocations
          .filter((a) => a.incomeId === income.id)
          .reduce((t, a) => t + a.amount, 0);
        expect(sum, `allocations of ${income.id}`).toBe(income.amount);
      }
      for (const r of s.receivables) {
        const rows = s.installments.filter((i) => i.receivableId === r.id);
        expect(rows).toHaveLength(r.termMonths);
        expect(rows.reduce((t, i) => t + i.amount, 0)).toBe(r.total);
      }
    });

    it("loadSnapshot is coherent with the individual reads", async () => {
      const s = await provider.loadSnapshot();
      const [
        settings,
        accounts,
        rules,
        categories,
        subcategories,
        incomes,
        recurring,
        expenses,
        statementMarks,
        debtors,
        receivables,
        goals,
        netWorth,
        templates,
      ] = await Promise.all([
        provider.settings.get(),
        provider.accounts.list({ includeArchived: true }),
        provider.rules.list(),
        provider.taxonomy.listCategories(),
        provider.taxonomy.listSubcategories(),
        provider.incomes.list(),
        provider.recurring.list(),
        provider.expenses.list(),
        provider.statementMarks.list(),
        provider.receivables.listDebtors(),
        provider.receivables.list(),
        provider.goals.list(),
        provider.netWorth.list(),
        provider.expenseTemplates.list(),
      ]);
      expect(settings).toEqual(s.settings);
      expect(sortById(accounts)).toEqual(sortById(s.accounts));
      expect(sortById(rules)).toEqual(sortById(s.rules));
      expect(sortById(categories)).toEqual(sortById(s.categories));
      expect(sortById(subcategories)).toEqual(sortById(s.subcategories));
      expect(sortById(incomes.incomes)).toEqual(sortById(s.incomes));
      expect(sortById(incomes.allocations)).toEqual(sortById(s.allocations));
      expect(sortById(recurring)).toEqual(sortById(s.recurring));
      expect(sortById(expenses)).toEqual(sortById(s.expenses));
      expect(sortById(statementMarks)).toEqual(sortById(s.statementMarks));
      expect(sortById(debtors)).toEqual(sortById(s.debtors));
      expect(sortById(receivables.receivables)).toEqual(sortById(s.receivables));
      expect(sortById(receivables.installments)).toEqual(sortById(s.installments));
      expect(sortById(receivables.payments)).toEqual(sortById(s.receivablePayments));
      expect(sortById(goals.goals)).toEqual(sortById(s.goals));
      expect(sortById(goals.contributions)).toEqual(sortById(s.contributions));
      expect(sortById(goals.savedMoves)).toEqual(sortById(s.savedMoves));
      expect(sortById(netWorth)).toEqual(sortById(s.netWorthSnapshots));
      expect(sortById(templates)).toEqual(sortById(s.expenseTemplates));
    });

    it("range filters return only rows inside the range", async () => {
      const s = await provider.loadSnapshot();
      const some = s.expenses[0];
      if (!some) throw new Error("no expenses to filter");
      const range = { from: some.spentOn, to: some.spentOn };
      const filtered = await provider.expenses.list(range);
      expect(filtered.length).toBeGreaterThan(0);
      expect(filtered.every((e) => e.spentOn === some.spentOn)).toBe(true);
    });

    it("the ledger returns valid signed entries, third-party collections flagged", async () => {
      const entries = await provider.ledger.list();
      expect(entries.length).toBeGreaterThan(0);
      for (const e of entries) {
        expect(ledgerEntrySchema.safeParse(e).success).toBe(true);
        if (e.type === "income" || e.type === "installment_collection")
          expect(e.amount).toBeGreaterThan(0);
        else expect(e.amount).toBeLessThan(0);
        expect(e.isThirdParty).toBe(e.type === "installment_collection");
      }
    });

    it("the ledger read matches buildLedger() over the snapshot (view and domain agree)", async () => {
      const [entries, s] = await Promise.all([provider.ledger.list(), provider.loadSnapshot()]);
      expect(sortById(entries)).toEqual(sortById(buildLedger(s)));
    });

    if (options.canWrite) {
      it("rejects allocations that don't sum to the income with VALIDATION", async () => {
        await expectProviderError(
          provider.incomes.register({
            income: {
              label: "Bad",
              amount: cents(100_000),
              receivedOn: d("2026-11-15"),
              fundedPeriodStart: d("2026-11-16"),
              isRecurring: true,
              distributed: true,
              ruleId: null,
              depositAccountId: null,
              incomeType: "other",
            },
            allocations: [
              {
                bucket: "needs",
                accountId: null,
                amount: cents(99_999),
                periodStart: d("2026-11-16"),
              },
            ],
          }),
          "VALIDATION",
        );
      });

      it("accepts a one-off income added whole to one bucket, without a rule (spec 015)", async () => {
        const s = await provider.loadSnapshot();
        const vehicle = s.accounts.find((a) => a.kind === "investment");
        if (!vehicle) throw new Error("seed missing");
        for (const [bucket, accountId] of [
          ["wants", null],
          ["investment", vehicle.id],
        ] as const) {
          const income = await provider.incomes.register({
            income: {
              label: `Gift to ${bucket}`,
              amount: cents(50_000),
              receivedOn: d("2026-11-17"),
              fundedPeriodStart: d("2026-11-16"),
              isRecurring: false,
              distributed: true,
              ruleId: null,
              depositAccountId: null,
              incomeType: "gift",
            },
            allocations: [
              { bucket, accountId, amount: cents(50_000), periodStart: d("2026-11-16") },
            ],
          });
          expect(income).toMatchObject({ distributed: true, ruleId: null });
          const after = await provider.loadSnapshot();
          expect(after.allocations.filter((a) => a.incomeId === income.id)).toMatchObject([
            { bucket, accountId, amount: 50_000 },
          ]);
        }
      });

      it("rejects installments that don't sum to the total with VALIDATION", async () => {
        const s = await provider.loadSnapshot();
        const card = s.accounts.find((a) => a.kind === "credit_card");
        const debtor = s.debtors[0];
        if (!card || !debtor) throw new Error("seed missing");
        await expectProviderError(
          provider.receivables.create({
            receivable: {
              debtorId: debtor.id,
              cardAccountId: card.id,
              description: "Bad",
              total: cents(1000),
              termMonths: 1,
              purchaseDate: d("2026-11-05"),
            },
            installments: [
              { seq: 1, dueOn: d("2026-11-27"), cardDueOn: d("2026-11-30"), amount: cents(999) },
            ],
          }),
          "VALIDATION",
        );
      });

      it("materializing the same recurring occurrence twice inserts nothing (idempotent)", async () => {
        const s = await provider.loadSnapshot();
        const applied = s.expenses.find((e) => e.origin === "recurring");
        if (!applied) throw new Error("seed missing");
        const again = Object.fromEntries(
          Object.entries(applied).filter(([k]) => k !== "id"),
        ) as Omit<typeof applied, "id">;
        expect(await provider.expenses.materializeRecurring([again])).toEqual([]);
        const after = await provider.expenses.list();
        expect(after.filter((e) => e.origin === "recurring")).toHaveLength(1);
      });

      it("the monthly net worth snapshot is idempotent", async () => {
        const first = (await provider.netWorth.list())[0];
        if (!first) throw new Error("seed missing");
        const again = await provider.netWorth.upsertMonthly({
          snapshotOn: first.snapshotOn,
          assets: cents(1),
          liabilities: cents(0),
          netWorth: cents(1),
        });
        expect(again).toEqual(first);
      });

      it("goal contributions are idempotent per (goal, period)", async () => {
        const { contributions } = await provider.goals.list();
        const first = contributions[0];
        if (!first) throw new Error("seed missing");
        const again = await provider.goals.addContributions([
          {
            goalId: first.goalId,
            periodStart: first.periodStart,
            amount: cents(1),
            sourceBucket: first.sourceBucket,
          },
        ]);
        expect(again).toEqual([]);
        expect((await provider.goals.list()).contributions).toHaveLength(contributions.length);
      });

      it("statement marks: idempotent per cut-off, removable, owned (spec 011)", async () => {
        const s = await provider.loadSnapshot();
        const card = s.accounts.find((a) => a.kind === "credit_card");
        if (!card) throw new Error("seed missing a card");
        const first = await provider.statementMarks.create({
          cardAccountId: card.id,
          cutOff: d("2026-10-10"),
        });
        const again = await provider.statementMarks.create({
          cardAccountId: card.id,
          cutOff: d("2026-10-10"),
        });
        expect(again.id).toBe(first.id);
        expect(
          (await provider.statementMarks.list()).filter((m) => m.id === first.id),
        ).toHaveLength(1);
        await provider.statementMarks.remove(first.id);
        await provider.statementMarks.remove(first.id); // unknown id doesn't fail
        expect((await provider.statementMarks.list()).some((m) => m.id === first.id)).toBe(false);
      });

      it("work: employer, rates, a period with special days; overlap rejected (spec 016)", async () => {
        const w = provider.work;
        const employer = await w.saveEmployer({
          id: null,
          name: "Acme",
          clientName: "Client",
          hiredOn: d("2025-01-01"),
          notes: "",
          weeklyMinutes: 2640,
          pp1StartDay: 23,
          pp2StartDay: 8,
          toleranceCents: cents(100),
          economyDaysPerYear: 3,
          sickDaysPerYear: 5,
          vacationDaysPerYear: 12,
        });
        const rate = {
          id: null,
          employerId: employer.id,
          position: "Agent",
          rateCents: cents(6000),
          validFrom: d("2025-01-01"),
          validTo: null,
          source: "portal" as const,
          notes: "",
        };
        await w.saveRate(rate);
        const overlap = await w.saveRate({ ...rate, validFrom: d("2026-01-01") }).then(
          () => null,
          (e: unknown) => e,
        );
        expect(overlap).toMatchObject({ code: "CONFLICT" });

        const period = await w.savePeriod({
          id: null,
          employerId: employer.id,
          kind: "pp2",
          workStart: d("2026-10-08"),
          workEnd: d("2026-10-22"),
          expectedPayDate: d("2026-10-30"),
          actualPayDate: null,
          recordedMinutes: 4800,
          hoursSource: "time_tracker",
          minutesBeforeRateChange: null,
          depositedCents: cents(450_000),
          cfdiTotalCents: cents(476_000),
          notes: "",
          specialDays: [
            { day: d("2026-10-12"), kind: "vacation", paid: true, creditedMinutes: 480 },
          ],
        });
        expect(period.specialDays).toHaveLength(1);

        const edited = await w.savePeriod({ ...period, recordedMinutes: 4860, specialDays: [] });
        expect(edited.id).toBe(period.id);
        expect(edited.recordedMinutes).toBe(4860);
        expect(edited.specialDays).toEqual([]);

        const loaded = await w.load();
        expect(loaded.employer?.id).toBe(employer.id);
        expect(loaded.rates).toHaveLength(1);
        expect(loaded.periods.map((p) => p.id)).toEqual([period.id]);

        await w.removePeriod(period.id);
        expect((await w.load()).periods).toEqual([]);
      });

      it("sharedCards: by hand, import over it, mark, pay and remove (spec 018)", async () => {
        const s = provider.sharedCards;
        const card = (await provider.accounts.list()).find((a) => a.kind === "credit_card");
        if (!card) throw new Error("seed missing");
        const movement = {
          occurredOn: d("2026-09-20"),
          description: "Demo Store",
          kind: "purchase",
          amount: cents(80_050),
          installmentNo: null,
          installmentCount: null,
          owner: null,
          suggested: false,
          momShare: null,
          note: "",
          manual: false,
          hidden: false,
          receivableId: null,
        } as const;

        await s.saveCardUse({ accountId: card.id, usedBy: "both" });
        await s.saveCardUse({ accountId: card.id, usedBy: "mom" });

        const byHand = await s.addMovement(
          { accountId: card.id, month: d("2026-10-01") },
          movement,
        );
        expect(byHand.statement).toMatchObject({ cutOffOn: null, importedAt: null });
        expect(byHand.movement).toMatchObject({ manual: true, amount: 80_050 });

        const saved = await s.saveStatement({
          accountId: card.id,
          cutOffOn: d("2026-10-12"),
          dueOn: d("2026-11-01"),
          balance: cents(95_050),
          charges: null,
          fileName: "demo.pdf",
          movements: [
            movement,
            { ...movement, description: "Example Cafe", amount: cents(15_000) },
          ],
        });
        expect(saved.statement.id).toBe(byHand.statement.id);
        expect(saved.movements.map((m) => m.description)).toEqual(["Demo Store", "Example Cafe"]);

        const ids = saved.movements.map((m) => m.id);
        const marked = await s.updateMovements(ids, { owner: "shared" });
        expect(marked.map((m) => m.owner)).toEqual(["shared", "shared"]);
        const [custom] = await s.updateMovements([ids[0]!], { momShare: cents(100), note: "n" });
        expect(custom).toMatchObject({ owner: "shared", momShare: 100, note: "n" });

        const payment = await s.addPayment({
          month: d("2026-10-01"),
          paidOn: d("2026-10-20"),
          amount: cents(40_000),
          note: "",
        });

        const loaded = await s.load();
        expect(loaded.uses).toEqual([{ accountId: card.id, usedBy: "mom" }]);
        expect(loaded.statements.map((x) => x.id)).toEqual([saved.statement.id]);
        expect(loaded.movements).toHaveLength(2);
        expect(loaded.payments).toEqual([payment]);

        await s.removePayment(payment.id);
        await s.removeStatement(saved.statement.id);
        const after = await s.load();
        expect([after.statements, after.movements, after.payments]).toEqual([[], [], []]);
      });

      it("settings.update round-trips saveSurplus (spec 013)", async () => {
        expect((await provider.settings.update({ saveSurplus: true })).saveSurplus).toBe(true);
        expect((await provider.settings.get()).saveSurplus).toBe(true);
        expect((await provider.settings.update({ saveSurplus: false })).saveSurplus).toBe(false);
        expect((await provider.settings.get()).saveSurplus).toBe(false);
      });

      it("purchase goals and saved moves round-trip (spec 014)", async () => {
        const { goals, savedMoves } = await provider.goals.list();
        const laptop = goals.find((g) => g.kind === "purchase");
        expect(laptop).toMatchObject({
          target: 2_500_000,
          targetMonth: "2027-03-01",
          monthly: null,
          completed: false,
        });
        const net = savedMoves
          .filter((m) => m.goalId === laptop?.id)
          .reduce((s, m) => s + m.amount, 0);
        expect(net).toBe(300_000);

        const done = await provider.goals.update(laptop!.id, { archived: true, completed: true });
        expect(done).toMatchObject({ archived: true, completed: true });
        const back = await provider.goals.update(laptop!.id, { archived: false, completed: false });
        expect(back).toMatchObject({ archived: false, completed: false });
      });

      it("refuses to archive a card with pending installments (CONFLICT)", async () => {
        const card = (await provider.accounts.list()).find((a) => a.kind === "credit_card");
        if (!card) throw new Error("seed missing");
        await expectProviderError(provider.accounts.archive(card.id), "CONFLICT");
      });

      it("refuses to delete a subcategory with movements (CONFLICT)", async () => {
        const sub = (await provider.taxonomy.listSubcategories())[0];
        if (!sub) throw new Error("seed missing");
        await expectProviderError(provider.taxonomy.remove("subcategory", sub.id), "CONFLICT");
      });

      it("renaming a default category drops its i18n key (the typed name wins)", async () => {
        const created = await provider.taxonomy.createCategory({
          name: "Groceries",
          nameKey: "taxonomy.groceries",
          macro: "needs",
          archived: false,
          icon: "shopping-cart",
        });
        await provider.taxonomy.update("category", created.id, { name: "Super" });
        const renamed = (await provider.taxonomy.listCategories()).find((c) => c.id === created.id);
        // C4: the typed name drops the i18n key but keeps the icon.
        expect(renamed).toMatchObject({ name: "Super", nameKey: null, icon: "shopping-cart" });
        await provider.taxonomy.remove("category", created.id);
      });

      // ---------- Spec 004: icons and income types (contracts/data-provider.md) ----------
      it("C1 · stores a category icon", async () => {
        const created = await provider.taxonomy.createCategory({
          name: "Utilities 004",
          nameKey: null,
          macro: "needs",
          archived: false,
          icon: "plug",
        });
        expect(created.icon).toBe("plug");
        const listed = (await provider.taxonomy.listCategories()).find((c) => c.id === created.id);
        expect(listed?.icon).toBe("plug");
        await provider.taxonomy.remove("category", created.id);
      });

      it("C2 · sets and clears a subcategory's own icon without touching its name or key", async () => {
        const category = await provider.taxonomy.createCategory({
          name: "Food 004",
          nameKey: "taxonomy.categories.restaurants",
          macro: "wants",
          archived: false,
          icon: "utensils",
        });
        const sub = await provider.taxonomy.createSubcategory({
          categoryId: category.id,
          name: "Coffee",
          nameKey: null,
          archived: false,
          icon: null,
        });
        await provider.taxonomy.update("subcategory", sub.id, { icon: "coffee" });
        const find = async () =>
          (await provider.taxonomy.listSubcategories()).find((x) => x.id === sub.id);
        expect(await find()).toMatchObject({ name: "Coffee", nameKey: null, icon: "coffee" });
        await provider.taxonomy.update("subcategory", sub.id, { icon: null });
        expect(await find()).toMatchObject({ name: "Coffee", icon: null });
        await provider.taxonomy.update("category", category.id, { icon: "coffee" });
        const cat = (await provider.taxonomy.listCategories()).find((c) => c.id === category.id);
        expect(cat).toMatchObject({ icon: "coffee", nameKey: "taxonomy.categories.restaurants" });
        await provider.taxonomy.remove("subcategory", sub.id);
        await provider.taxonomy.remove("category", category.id);
      });

      it("C3 · rejects an icon with an invalid format with VALIDATION", async () => {
        const category = (await provider.taxonomy.listCategories())[0];
        if (!category) throw new Error("seed missing");
        await expectProviderError(
          provider.taxonomy.update("category", category.id, { icon: "Not Valid!" }),
          "VALIDATION",
        );
      });

      it("C9 · bulk inserts create the missing rows once and skip existing names", async () => {
        const defs = [
          { name: "Bulk A", nameKey: null, macro: "needs" as const, archived: false, icon: "tag" },
          { name: "Bulk B", nameKey: null, macro: "wants" as const, archived: false, icon: null },
        ];
        const first = await provider.taxonomy.insertCategories(defs);
        expect(first.map((c) => c.name).sort()).toEqual(["Bulk A", "Bulk B"]);
        expect(await provider.taxonomy.insertCategories(defs)).toEqual([]);
        const a = first.find((c) => c.name === "Bulk A");
        if (!a) throw new Error("insert missing");
        const subs = [
          { categoryId: a.id, name: "One", nameKey: null, archived: false, icon: null },
          { categoryId: a.id, name: "Two", nameKey: null, archived: false, icon: "coffee" },
        ];
        expect(await provider.taxonomy.insertSubcategories(subs)).toHaveLength(2);
        expect(await provider.taxonomy.insertSubcategories(subs)).toEqual([]);
        const listed = (await provider.taxonomy.listSubcategories()).filter(
          (x) => x.categoryId === a.id,
        );
        expect(listed.map((x) => [x.name, x.icon]).sort()).toEqual([
          ["One", null],
          ["Two", "coffee"],
        ]);
        for (const x of listed) await provider.taxonomy.remove("subcategory", x.id);
        for (const c of first) await provider.taxonomy.remove("category", c.id);
      });

      it("C5/C6 · stores the income type and replaces it without changing the split", async () => {
        const income = {
          label: "Gift 004",
          amount: cents(50_000),
          receivedOn: d("2026-11-20"),
          fundedPeriodStart: d("2026-12-01"),
          isRecurring: false,
          distributed: false,
          ruleId: null,
          depositAccountId: null,
          incomeType: "salary" as const,
        };
        const created = await provider.incomes.register({ income, allocations: [] });
        expect(created.incomeType).toBe("salary");
        const replaced = await provider.incomes.replace(created.id, {
          income: { ...income, incomeType: "gift" },
          allocations: [],
        });
        expect(replaced).toMatchObject({ incomeType: "gift", amount: 50_000, distributed: false });
        const { incomes, allocations } = await provider.incomes.list();
        expect(incomes.find((i) => i.id === created.id)?.incomeType).toBe("gift");
        expect(allocations.filter((a) => a.incomeId === created.id)).toEqual([]);
        await provider.incomes.remove(created.id);
      });

      // ---------- Spec 017 · payments from debtors ------------------------------------------
      describe("receivable payments (spec 017)", () => {
        const month = (m: number) => ({
          seq: m,
          dueOn: d(`2027-0${m}-01`),
          cardDueOn: d(`2027-0${m}-05`),
          amount: cents(10_000),
        });

        const setup = async () => {
          const s = await provider.loadSnapshot();
          const card = s.accounts.find((a) => a.kind === "credit_card");
          if (!card) throw new Error("seed missing a card");
          const debtor = await provider.receivables.createDebtor({
            name: `Debtor ${crypto.randomUUID().slice(0, 8)}`,
          });
          const purchase = (description: string, cardAccountId: Uuid | null = card.id) => ({
            debtorId: debtor.id,
            cardAccountId,
            description,
            total: cents(20_000),
            termMonths: 2,
            purchaseDate: d("2026-11-05"),
          });
          const buy = (description: string) =>
            provider.receivables.create({
              receivable: purchase(description),
              installments: [month(1), month(2)],
            });
          return { card, debtor, purchase, laptop: await buy("Laptop"), phone: await buy("Phone") };
        };

        const row = (
          receivableId: Uuid,
          amount: number,
          paidOn: string,
          groupId = crypto.randomUUID() as Uuid,
        ) => ({ receivableId, groupId, paidOn: d(paidOn), amount: cents(amount), note: "cash" });

        const calendar = async (receivableId: Uuid) =>
          (await provider.receivables.list()).installments
            .filter((i) => i.receivableId === receivableId)
            .sort((a, b) => a.seq - b.seq)
            .map((i) => [i.collected, i.collectedOn, i.status]);

        const paymentsOf = async (receivableId: Uuid) =>
          (await provider.receivables.list()).payments.filter(
            (p) => p.receivableId === receivableId,
          );

        it("two payments add up, oldest installment first", async () => {
          const { laptop } = await setup();
          await provider.receivables.addPayments([row(laptop.id, 4_000, "2027-01-03")]);
          await provider.receivables.addPayments([row(laptop.id, 9_000, "2027-01-09")]);
          expect(await paymentsOf(laptop.id)).toHaveLength(2);
          expect(await calendar(laptop.id)).toEqual([
            [10_000, "2027-01-09", "collected"],
            [3_000, "2027-01-09", "partial"],
          ]);
        });

        it("one payment over two purchases is removed as one", async () => {
          const { laptop, phone } = await setup();
          const groupId = crypto.randomUUID() as Uuid;
          const rows = await provider.receivables.addPayments([
            row(laptop.id, 5_000, "2027-01-03", groupId),
            row(phone.id, 2_000, "2027-01-03", groupId),
          ]);
          expect(rows.map((r) => r.groupId)).toEqual([groupId, groupId]);
          await provider.receivables.removePaymentGroup(groupId);
          expect(await paymentsOf(laptop.id)).toEqual([]);
          expect(await calendar(phone.id)).toEqual([
            [0, null, "pending"],
            [0, null, "pending"],
          ]);
        });

        it("rejects more than what is owed, and saves none of the rows", async () => {
          const { laptop, phone } = await setup();
          await expectProviderError(
            provider.receivables.addPayments([
              row(laptop.id, 1_000, "2027-01-03"),
              row(phone.id, 20_001, "2027-01-03"),
            ]),
            "VALIDATION",
          );
          expect(await paymentsOf(laptop.id)).toEqual([]);
        });

        it("editing keeps the payments; a total below them is rejected", async () => {
          const { laptop, purchase } = await setup();
          await provider.receivables.addPayments([row(laptop.id, 12_000, "2027-01-03")]);
          const edit = (total: number) => ({
            receivable: { ...purchase("Laptop 2"), total: cents(total), termMonths: 1 },
            installments: [{ ...month(1), amount: cents(total) }],
          });
          expect(await provider.receivables.update(laptop.id, edit(15_000))).toMatchObject({
            id: laptop.id,
            description: "Laptop 2",
          });
          expect(await calendar(laptop.id)).toEqual([[12_000, "2027-01-03", "partial"]]);
          await expectProviderError(
            provider.receivables.update(laptop.id, edit(11_999)),
            "VALIDATION",
          );
          expect(await calendar(laptop.id)).toEqual([[12_000, "2027-01-03", "partial"]]);
        });

        it("money lent without a card has no card dates", async () => {
          const { purchase } = await setup();
          const loan = await provider.receivables.create({
            receivable: purchase("Loan", null),
            installments: [
              { ...month(1), cardDueOn: null },
              { ...month(2), cardDueOn: null },
            ],
          });
          expect(loan.cardAccountId).toBeNull();
          await provider.receivables.addPayments([row(loan.id, 20_000, "2027-01-03")]);
          expect((await calendar(loan.id)).map((c) => c[2])).toEqual(["collected", "collected"]);
          await provider.receivables.remove(loan.id);
          expect(await paymentsOf(loan.id)).toEqual([]);
        });
      });

      // ---------- Spec 005 · quick expenses (contracts/data-provider.md T1–T7) ----------
      describe("card terms + MSI rescheduling (spec 007, C1–C6)", () => {
        const setup = async () => {
          const make = (name: string, cutOffDay: number) =>
            provider.accounts.create({
              kind: "credit_card",
              name,
              institution: null,
              cutOffDay,
              paymentDueOffsetDays: 20,
              openingBalance: cents(0),
              archived: false,
            });
          const card = await make(`Terms ${Math.random().toString(36).slice(2, 8)}`, 15);
          const other = await make(`Other ${Math.random().toString(36).slice(2, 8)}`, 1);
          const debtor = await provider.receivables.createDebtor({
            name: `Debtor ${Math.random().toString(36).slice(2, 8)}`,
          });
          const buy = (cardAccountId: Uuid, termMonths: number) =>
            provider.receivables.create({
              receivable: {
                debtorId: debtor.id,
                cardAccountId,
                description: "MSI",
                total: cents(30_000 * termMonths),
                termMonths,
                purchaseDate: d("2026-10-20"),
              },
              installments: Array.from({ length: termMonths }, (_, i) => ({
                seq: i + 1,
                dueOn: d(`2027-0${i + 1}-01`),
                cardDueOn: d(`2027-0${i + 1}-05`),
                amount: cents(30_000),
              })),
            });
          const purchase = await buy(card.id, 3);
          const foreignPurchase = await buy(other.id, 1);
          const { installments } = await provider.receivables.list();
          const of = (id: Uuid) =>
            installments.filter((i) => i.receivableId === id).sort((a, b) => a.seq - b.seq);
          const [first, second, third] = of(purchase.id);
          const [foreign] = of(foreignPurchase.id);
          if (!first || !second || !third || !foreign) throw new Error("setup failed");
          await provider.receivables.addPayments([
            {
              receivableId: purchase.id,
              groupId: crypto.randomUUID() as Uuid,
              paidOn: d("2027-01-01"),
              amount: first.amount,
              note: "",
            },
          ]);
          return { card, first, second, third, foreign };
        };
        const installment = async (id: Uuid) =>
          (await provider.receivables.list()).installments.find((i) => i.id === id);
        const move = (id: Uuid, month: number) => ({
          id,
          dueOn: d(`2027-0${month}-02`),
          cardDueOn: d(`2027-0${month}-04`),
        });

        it("C1: changes the terms and the not-collected installments together", async () => {
          const { card, second, third } = await setup();
          const updated = await provider.accounts.update(
            card.id,
            { cutOffDay: 14, paymentDueOffsetDays: 21 },
            [move(second.id, 2), move(third.id, 3)],
          );
          expect(updated).toMatchObject({ id: card.id, cutOffDay: 14, paymentDueOffsetDays: 21 });
          expect(await installment(second.id)).toMatchObject(move(second.id, 2));
          expect(await installment(third.id)).toMatchObject(move(third.id, 3));
        });

        it("C2: a collected installment rejects everything (VALIDATION)", async () => {
          const { card, first, second } = await setup();
          await expectProviderError(
            provider.accounts.update(card.id, { cutOffDay: 14 }, [
              move(second.id, 2),
              move(first.id, 1),
            ]),
            "VALIDATION",
          );
          const accounts = await provider.accounts.list();
          expect(accounts.find((a) => a.id === card.id)?.cutOffDay).toBe(15);
          expect(await installment(second.id)).toMatchObject({ cardDueOn: second.cardDueOn });
          expect(await installment(first.id)).toMatchObject({ cardDueOn: first.cardDueOn });
        });

        it("C3: another card's installment rejects everything (VALIDATION)", async () => {
          const { card, foreign } = await setup();
          await expectProviderError(
            provider.accounts.update(card.id, { cutOffDay: 14 }, [move(foreign.id, 1)]),
            "VALIDATION",
          );
          const accounts = await provider.accounts.list();
          expect(accounts.find((a) => a.id === card.id)?.cutOffDay).toBe(15);
          expect(await installment(foreign.id)).toMatchObject({ cardDueOn: foreign.cardDueOn });
        });

        it("C4: an empty patch only moves the installments", async () => {
          const { card, third } = await setup();
          const updated = await provider.accounts.update(card.id, {}, [move(third.id, 4)]);
          expect(updated).toMatchObject({ cutOffDay: 15, paymentDueOffsetDays: 20 });
          expect(await installment(third.id)).toMatchObject(move(third.id, 4));
        });

        it("C5: without reschedule, the installments do not change", async () => {
          const { card, second } = await setup();
          const renamed = `${card.name} X`;
          expect(await provider.accounts.update(card.id, { name: renamed })).toMatchObject({
            name: renamed,
          });
          expect(await installment(second.id)).toMatchObject({ cardDueOn: second.cardDueOn });
        });

        it("C6: an unknown account is NOT_FOUND", async () => {
          const { second } = await setup();
          await expectProviderError(
            provider.accounts.update("00000000-0000-4000-8000-0000000000ff" as Uuid, {}, [
              move(second.id, 2),
            ]),
            "NOT_FOUND",
          );
        });
      });

      describe("expense templates", () => {
        const missingId = "00000000-0000-4000-8000-0000000fffff" as Uuid;
        const subId = async () => {
          const s = await provider.loadSnapshot();
          const sub = s.subcategories[0];
          if (!sub) throw new Error("seed missing");
          return sub.id;
        };
        const newTemplate = async (name: string, sort = 0) => ({
          name,
          amount: cents(2400),
          subcategoryId: await subId(),
          paymentAccountId: null,
          sort,
          archived: false,
        });

        it("T1 · creates a template that list() and the snapshot include", async () => {
          const input = await newTemplate("Transporte");
          const created = await provider.expenseTemplates.create(input);
          expect(created).toEqual({ ...input, id: expect.any(String) });
          expect(await provider.expenseTemplates.list()).toContainEqual(created);
          expect((await provider.loadSnapshot()).expenseTemplates).toContainEqual(created);
        });

        it("T2 · update changes only the patched fields", async () => {
          const created = await provider.expenseTemplates.create(await newTemplate("Café"));
          const updated = await provider.expenseTemplates.update(created.id, {
            amount: cents(3000),
          });
          expect(updated).toEqual({ ...created, amount: 3000 });
        });

        it("T3 · remove archives it and leaves expenses with the same note alone", async () => {
          const input = await newTemplate("Metro");
          const created = await provider.expenseTemplates.create(input);
          const expense = await provider.expenses.create({
            amount: input.amount,
            spentOn: d("2026-11-05"),
            subcategoryId: input.subcategoryId,
            bucket: "needs",
            paymentAccountId: null,
            note: "Metro",
            origin: "manual",
            recurringExpenseId: null,
            occurrenceDate: null,
          });
          await provider.expenseTemplates.remove(created.id);
          const listed = (await provider.expenseTemplates.list()).find((t) => t.id === created.id);
          expect(listed).toEqual({ ...created, archived: true });
          expect(await provider.expenses.list()).toContainEqual(expense);
        });

        it("T4 · reorder writes sort = index of each id", async () => {
          const a = await provider.expenseTemplates.create(await newTemplate("A", 0));
          const b = await provider.expenseTemplates.create(await newTemplate("B", 1));
          await provider.expenseTemplates.reorder([b.id, a.id]);
          const list = await provider.expenseTemplates.list();
          expect(list.find((t) => t.id === a.id)?.sort).toBe(1);
          expect(list.find((t) => t.id === b.id)?.sort).toBe(0);
        });

        it("T5 · rejects a 41-character name or a zero amount with VALIDATION", async () => {
          await expectProviderError(
            provider.expenseTemplates.create(await newTemplate("x".repeat(41))),
            "VALIDATION",
          );
          await expectProviderError(
            provider.expenseTemplates.create({ ...(await newTemplate("Zero")), amount: cents(0) }),
            "VALIDATION",
          );
        });

        it("T6 · rejects an unknown subcategory like an expense does", async () => {
          const expenseError = await provider.expenses
            .create({
              amount: cents(100),
              spentOn: d("2026-11-05"),
              subcategoryId: missingId,
              bucket: "needs",
              paymentAccountId: null,
              note: null,
              origin: "manual",
              recurringExpenseId: null,
              occurrenceDate: null,
            })
            .then(
              () => null,
              (e: unknown) => e,
            );
          expect(expenseError).toBeInstanceOf(ProviderError);
          await expectProviderError(
            provider.expenseTemplates.create({
              ...(await newTemplate("Ghost")),
              subcategoryId: missingId,
            }),
            (expenseError as ProviderError).code,
          );
        });

        it("T7 · update and remove of an unknown id reject with NOT_FOUND", async () => {
          await expectProviderError(
            provider.expenseTemplates.update(missingId, { amount: cents(1) }),
            "NOT_FOUND",
          );
          await expectProviderError(provider.expenseTemplates.remove(missingId), "NOT_FOUND");
        });
      });
    } else {
      it("T8 · the demo has exactly one active quick expense: Transporte $24 in Public transport", async () => {
        const s = await provider.loadSnapshot();
        const active = s.expenseTemplates.filter((t) => !t.archived);
        expect(active).toHaveLength(1);
        const [template] = active;
        expect(template).toMatchObject({ name: "Transporte", amount: 2400, sort: 0 });
        const sub = s.subcategories.find((x) => x.id === template?.subcategoryId);
        const category = s.categories.find((c) => c.id === sub?.categoryId);
        expect(sub?.name).toBe("Public transport");
        expect(category?.nameKey).toBe("taxonomy.categories.transportGas");
      });

      it("C7 · the demo uses the 26 default categories and typed incomes", async () => {
        const s = await provider.loadSnapshot();
        expect(s.categories).toHaveLength(26);
        expect(s.subcategories).toHaveLength(68);
        expect(s.categories.every((c) => c.icon !== null)).toBe(true);
        expect(s.incomes.length).toBeGreaterThan(0);
      });

      it("rejects EVERY write with DemoReadOnlyError and leaves the data unchanged", async () => {
        const before = structuredClone(await provider.loadSnapshot());
        const anyId = "00000000-0000-4000-8000-000000000001" as Uuid;
        const p = provider;
        const writes: Array<[string, () => Promise<unknown>]> = [
          ["auth.signIn", () => p.auth.signIn("x@example.com", "secret")],
          [
            "auth.signInWithGoogle",
            () => p.auth.signInWithGoogle("http://localhost/auth/callback"),
          ],
          ["settings.update", () => p.settings.update({ collectionLeadDays: 5 })],
          ["accounts.create", () => p.accounts.create(before.accounts[0] as never)],
          ["accounts.update", () => p.accounts.update(anyId, { name: "x" })],
          // C7 (spec 007): rescheduling installments is a write too.
          [
            "accounts.update",
            () =>
              p.accounts.update(anyId, {}, [
                { id: anyId, dueOn: d("2026-12-01"), cardDueOn: d("2026-12-04") },
              ]),
          ],
          ["accounts.archive", () => p.accounts.archive(anyId)],
          ["rules.save", () => p.rules.save({ rule: before.rules[0] as never })],
          [
            "taxonomy.createCategory",
            () => p.taxonomy.createCategory(before.categories[0] as never),
          ],
          [
            "taxonomy.createSubcategory",
            () => p.taxonomy.createSubcategory(before.subcategories[0] as never),
          ],
          ["taxonomy.update", () => p.taxonomy.update("category", anyId, { name: "x" })],
          ["taxonomy.insertCategories", () => p.taxonomy.insertCategories([])],
          ["taxonomy.insertSubcategories", () => p.taxonomy.insertSubcategories([])],
          // C8: changing an icon is a write like any other.
          ["taxonomy.update", () => p.taxonomy.update("category", anyId, { icon: "plug" })],
          ["taxonomy.remove", () => p.taxonomy.remove("subcategory", anyId)],
          [
            "incomes.register",
            () => p.incomes.register({ income: before.incomes[0] as never, allocations: [] }),
          ],
          [
            "incomes.replace",
            () => p.incomes.replace(anyId, { income: before.incomes[0] as never, allocations: [] }),
          ],
          ["incomes.remove", () => p.incomes.remove(anyId)],
          ["expenses.create", () => p.expenses.create(before.expenses[0] as never)],
          ["expenses.update", () => p.expenses.update(anyId, { note: "x" })],
          ["expenses.remove", () => p.expenses.remove(anyId)],
          [
            "expenses.materializeRecurring",
            () => p.expenses.materializeRecurring([before.expenses[0] as never]),
          ],
          ["recurring.create", () => p.recurring.create(before.recurring[0] as never)],
          ["recurring.update", () => p.recurring.update(anyId, { name: "x" })],
          ["recurring.end", () => p.recurring.end(anyId, d("2026-11-01"))],
          ["recurring.remove", () => p.recurring.remove(anyId)],
          [
            "statementMarks.create",
            () => p.statementMarks.create({ cardAccountId: anyId, cutOff: d("2026-11-10") }),
          ],
          ["statementMarks.remove", () => p.statementMarks.remove(anyId)],
          ["receivables.createDebtor", () => p.receivables.createDebtor({ name: "x" })],
          [
            "receivables.create",
            () =>
              p.receivables.create({
                receivable: before.receivables[0] as never,
                installments: [],
              }),
          ],
          [
            "receivables.update",
            () =>
              p.receivables.update(anyId, {
                receivable: before.receivables[0] as never,
                installments: [],
              }),
          ],
          ["receivables.addPayments", () => p.receivables.addPayments([])],
          ["receivables.removePaymentGroup", () => p.receivables.removePaymentGroup(anyId)],
          ["receivables.remove", () => p.receivables.remove(anyId)],
          ["goals.create", () => p.goals.create(before.goals[0] as never)],
          ["goals.update", () => p.goals.update(anyId, { name: "x" })],
          ["goals.addContributions", () => p.goals.addContributions([])],
          [
            "goals.addSavedMove",
            () =>
              p.goals.addSavedMove({ goalId: anyId, movedOn: d("2026-11-13"), amount: cents(1) }),
          ],
          ["goals.remove", () => p.goals.remove(anyId)],
          [
            "netWorth.upsertMonthly",
            () => p.netWorth.upsertMonthly(before.netWorthSnapshots[0] as never),
          ],
          // T9 · spec 005: quick expense templates are read-only too.
          [
            "expenseTemplates.create",
            () => p.expenseTemplates.create(before.expenseTemplates[0] as never),
          ],
          ["expenseTemplates.update", () => p.expenseTemplates.update(anyId, { amount: cents(1) })],
          ["expenseTemplates.remove", () => p.expenseTemplates.remove(anyId)],
          ["expenseTemplates.reorder", () => p.expenseTemplates.reorder([anyId])],
          // Spec 016: the Work section is read-only (and empty) too.
          ["work.saveEmployer", () => p.work.saveEmployer({ id: null } as never)],
          ["work.savePayer", () => p.work.savePayer({ id: null } as never)],
          ["work.removePayer", () => p.work.removePayer(anyId)],
          ["work.saveRate", () => p.work.saveRate({ id: null } as never)],
          ["work.removeRate", () => p.work.removeRate(anyId)],
          ["work.saveAllowance", () => p.work.saveAllowance({ id: null } as never)],
          ["work.removeAllowance", () => p.work.removeAllowance(anyId)],
          ["work.savePeriod", () => p.work.savePeriod({ id: null } as never)],
          ["work.removePeriod", () => p.work.removePeriod(anyId)],
          // Spec 018: shared cards are read-only (and empty) too.
          ["sharedCards.saveCardUse", () => p.sharedCards.saveCardUse({} as never)],
          ["sharedCards.saveStatement", () => p.sharedCards.saveStatement({} as never)],
          ["sharedCards.removeStatement", () => p.sharedCards.removeStatement(anyId)],
          ["sharedCards.addMovement", () => p.sharedCards.addMovement({} as never, {} as never)],
          ["sharedCards.updateMovements", () => p.sharedCards.updateMovements([anyId], {})],
          ["sharedCards.addPayment", () => p.sharedCards.addPayment({} as never)],
          ["sharedCards.removePayment", () => p.sharedCards.removePayment(anyId)],
        ];
        for (const [name, write] of writes) {
          const error = await write().then(
            () => null,
            (e: unknown) => e,
          );
          expect(error, `${name} must reject`).toBeInstanceOf(DemoReadOnlyError);
          expect((error as DemoReadOnlyError).attempted).toBe(name);
        }
        expect(await provider.loadSnapshot()).toEqual(before);
      });
    }
  });
}
