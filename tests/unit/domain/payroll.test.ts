/**
 * Spec 016 · Pay verifier engine (FR-010–FR-019). Synthetic numbers only (public repo): a $60.00/h
 * rate reproduces the shapes of the owner's real cases.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cents } from "@/domain/money";
import {
  evaluatePeriod,
  findRateOverlap,
  rateOn,
  specialDayUsage,
  summarize,
} from "@/domain/payroll";
import type { Uuid } from "@/domain/types";
import { periodOfMonth } from "@/domain/work-periods";
import { roundDiv } from "@/domain/work-time";
import type {
  PeriodKind,
  WorkAllowance,
  WorkData,
  WorkEmployer,
  WorkPayPeriod,
  WorkRate,
  WorkSpecialDay,
} from "@/domain/work-types";
import { d } from "../../utils/fixtures";

const id = (s: string) => s as Uuid;
const EMP = id("emp");

const employer: WorkEmployer = {
  id: EMP,
  name: "Acme",
  clientName: "Client",
  hiredOn: d("2025-01-01"),
  notes: "",
  weeklyMinutes: 44 * 60,
  pp1StartDay: 23,
  pp2StartDay: 8,
  toleranceCents: cents(100),
  economyDaysPerYear: 3,
  sickDaysPerYear: 5,
  vacationDaysPerYear: 12,
};

const rate = (over: Partial<WorkRate> = {}): WorkRate => ({
  id: id(`rate-${over.validFrom ?? "x"}`),
  employerId: EMP,
  position: "Agent",
  rateCents: cents(6000),
  validFrom: d("2025-01-01"),
  validTo: null,
  source: "portal",
  notes: "",
  ...over,
});

function period(
  kind: PeriodKind,
  year: number,
  month: number,
  over: Partial<WorkPayPeriod> = {},
): WorkPayPeriod {
  const r = periodOfMonth(kind, year, month);
  return {
    id: id(`p-${kind}-${year}-${month}`),
    employerId: EMP,
    kind,
    workStart: r.workStart,
    workEnd: r.workEnd,
    expectedPayDate: r.expectedPayDate,
    actualPayDate: r.expectedPayDate,
    recordedMinutes: 0,
    hoursSource: "time_tracker",
    minutesBeforeRateChange: null,
    depositedCents: null,
    cfdiTotalCents: null,
    notes: "",
    specialDays: [],
    ...over,
  };
}

const data = (over: Partial<WorkData> = {}): WorkData => ({
  employer,
  payers: [],
  rates: [rate()],
  allowances: [],
  periods: [],
  ...over,
});

const TODAY = d("2026-11-30");

describe("rates", () => {
  it("rateOn picks the dated rate covering the day and ignores undated ones", () => {
    const rates = [
      rate({
        id: id("a"),
        rateCents: cents(5500),
        validFrom: d("2025-01-01"),
        validTo: d("2026-01-11"),
      }),
      rate({ id: id("b"), rateCents: cents(6000), validFrom: d("2026-01-12") }),
      rate({ id: id("c"), rateCents: cents(9900), validFrom: null }),
    ];
    expect(rateOn(rates, d("2026-01-11"))?.id).toBe("a");
    expect(rateOn(rates, d("2026-01-12"))?.id).toBe("b");
    expect(rateOn(rates, d("2024-12-31"))).toBeNull();
  });

  it("findRateOverlap reports two dated rates that share a day", () => {
    const a = rate({ id: id("a"), validFrom: d("2025-01-01"), validTo: d("2026-01-12") });
    const b = rate({ id: id("b"), validFrom: d("2026-01-12") });
    expect(findRateOverlap([a, b])?.map((r) => r.id)).toEqual(["a", "b"]);
    expect(findRateOverlap([a, { ...b, validFrom: d("2026-01-13") }])).toBeNull();
    expect(findRateOverlap([a, rate({ id: id("u"), validFrom: null })])).toBeNull();
  });
});

describe("evaluatePeriod · US1 scenarios", () => {
  it("(a) 40 min short and a deposit below the CFDI ⇒ hours + deposit flags", () => {
    const p = period("pp2", 2026, 10, {
      recordedMinutes: 80 * 60,
      cfdiTotalCents: cents(476_000),
      depositedCents: cents(450_000),
    });
    const e = evaluatePeriod(p, data(), TODAY);
    expect(e.expectedCents).toBe(480_000);
    expect(e.documentedCents).toBe(476_000);
    expect(e.diffCents).toBe(-4_000);
    expect(e.paidMinutes).toBe(79 * 60 + 20);
    expect(e.missingMinutes).toBe(40);
    expect(e.depositDiffCents).toBe(-26_000);
    expect(e.flags).toEqual(["hours_mismatch", "deposit_mismatch"]);
  });

  it("(b) 59 min short, deposit equals CFDI ⇒ hours flag only", () => {
    const p = period("pp1", 2026, 11, {
      recordedMinutes: 90 * 60,
      cfdiTotalCents: cents(534_100),
      depositedCents: cents(534_100),
    });
    const e = evaluatePeriod(p, data(), TODAY);
    expect(e.expectedCents).toBe(540_000);
    expect(e.missingMinutes).toBe(59);
    expect(e.depositDiffCents).toBe(0);
    expect(e.flags).toEqual(["hours_mismatch"]);
  });

  it("(c) +$0.32 without CFDI and an unpaid economy day ⇒ CFDI pending only", () => {
    const p = period("pp2", 2026, 11, {
      recordedMinutes: 70 * 60,
      depositedCents: cents(420_032),
      specialDays: [specialDay("2026-11-20", "economy", false, 0)],
    });
    const e = evaluatePeriod(p, data(), TODAY);
    expect(e.expectedCents).toBe(420_000);
    expect(e.diffCents).toBe(32);
    expect(e.depositDiffCents).toBeNull();
    expect(e.flags).toEqual(["cfdi_pending"]);
  });

  it("matches the integer rounding of a non-round case to the cent", () => {
    const p = period("pp2", 2026, 10, { recordedMinutes: 4321, depositedCents: cents(416_040) });
    const e = evaluatePeriod(p, data({ rates: [rate({ rateCents: cents(5777) })] }), TODAY);
    expect(e.expectedCents).toBe(416_040);
    expect(e.diffCents).toBe(0);
  });
});

function specialDay(
  day: string,
  kind: WorkSpecialDay["kind"],
  paid: boolean,
  creditedMinutes: number,
) {
  return { id: id(`sd-${day}`), day: d(day), kind, paid, creditedMinutes };
}

describe("evaluatePeriod · US2 rates and allowances", () => {
  const twoRates = [
    rate({
      id: id("old"),
      rateCents: cents(5500),
      validFrom: d("2025-01-01"),
      validTo: d("2026-01-11"),
    }),
    rate({ id: id("new"), rateCents: cents(6000), validFrom: d("2026-01-12") }),
  ];

  it("splits a period that crosses a rate change", () => {
    const p = period("pp2", 2026, 1, {
      recordedMinutes: 80 * 60,
      minutesBeforeRateChange: 30 * 60,
    });
    const e = evaluatePeriod(p, data({ rates: twoRates }), TODAY);
    expect(e.segments.map((s) => [s.rateCents, s.minutes, s.amountCents])).toEqual([
      [5500, 1800, 165_000],
      [6000, 3000, 300_000],
    ]);
    expect(e.expectedCents).toBe(465_000);
    expect(e.paidMinutesApproximate).toBe(true);
  });

  it("without the minutes before the change, the rate is to be confirmed", () => {
    const p = period("pp2", 2026, 1, { recordedMinutes: 80 * 60, depositedCents: cents(1) });
    const e = evaluatePeriod(p, data({ rates: twoRates }), TODAY);
    expect(e.expectedCents).toBeNull();
    expect(e.diffCents).toBeNull();
    expect(e.flags).toEqual(["rate_unconfirmed", "cfdi_pending"]);
  });

  it("an undated rate or a gap never computes an expected amount", () => {
    const p = period("pp2", 2026, 10, { recordedMinutes: 60 });
    expect(evaluatePeriod(p, data({ rates: [rate({ validFrom: null })] }), TODAY).flags).toContain(
      "rate_unconfirmed",
    );
    const gap = [
      rate({ validFrom: d("2025-01-01"), validTo: d("2026-10-15") }),
      rate({ id: id("n"), validFrom: d("2026-10-17") }),
    ];
    expect(evaluatePeriod(p, data({ rates: gap }), TODAY).expectedCents).toBeNull();
  });

  const internet: WorkAllowance = {
    id: id("net"),
    employerId: EMP,
    name: "Internet",
    amountCents: cents(30_000),
    paidWith: "pp2",
    validFrom: d("2025-01-01"),
    validTo: null,
    frozenFrom: d("2026-07-01"),
  };

  it("adds an active allowance only to its period kind", () => {
    const active = { ...internet, frozenFrom: null };
    const pp2 = evaluatePeriod(
      period("pp2", 2026, 10, { recordedMinutes: 60 }),
      data({ allowances: [active] }),
      TODAY,
    );
    expect(pp2.allowancesCents).toBe(30_000);
    expect(pp2.expectedCents).toBe(36_000);
    const pp1 = evaluatePeriod(
      period("pp1", 2026, 11, { recordedMinutes: 60 }),
      data({ allowances: [active] }),
      TODAY,
    );
    expect(pp1.allowancesCents).toBe(0);
  });

  it("a frozen allowance is not expected", () => {
    const e = evaluatePeriod(
      period("pp2", 2026, 10, { recordedMinutes: 60 }),
      data({ allowances: [internet] }),
      TODAY,
    );
    expect(e.allowancesCents).toBe(0);
    const before = evaluatePeriod(
      period("pp2", 2026, 6, { recordedMinutes: 60 }),
      data({ allowances: [internet] }),
      TODAY,
    );
    expect(before.allowancesCents).toBe(30_000);
  });
});

describe("evaluatePeriod · US4 special days and payment dates", () => {
  it("a paid vacation day adds its credited minutes", () => {
    const p = period("pp2", 2026, 10, {
      recordedMinutes: 72 * 60,
      specialDays: [specialDay("2026-10-12", "vacation", true, 8 * 60)],
    });
    const e = evaluatePeriod(p, data(), TODAY);
    expect(e.specialDaysCents).toBe(48_000);
    expect(e.expectedCents).toBe(480_000);
  });

  it("a payment after the expected date is late", () => {
    const p = period("pp2", 2026, 10, {
      recordedMinutes: 60,
      depositedCents: cents(6000),
      cfdiTotalCents: cents(6000),
      actualPayDate: d("2026-10-31"),
    });
    expect(evaluatePeriod(p, data(), TODAY).flags).toEqual(["late_payment"]);
  });

  it("no deposit after the expected date is late; before it, awaiting payment", () => {
    const unpaid = period("pp2", 2026, 11, { recordedMinutes: 60, actualPayDate: null });
    expect(evaluatePeriod(unpaid, data(), d("2026-12-01")).flags).toEqual(["late_payment"]);
    const early = evaluatePeriod(unpaid, data(), d("2026-11-30"));
    expect(early.flags).toEqual([]);
    expect(early.awaitingPayment).toBe(true);
  });

  it("counts special days used per kind in a calendar year", () => {
    const periods = [
      period("pp2", 2026, 11, { specialDays: [specialDay("2026-11-20", "economy", false, 0)] }),
      period("pp2", 2026, 10, {
        specialDays: [
          specialDay("2026-10-12", "vacation", true, 480),
          specialDay("2026-10-13", "vacation", true, 480),
        ],
      }),
      period("pp1", 2026, 1, { specialDays: [specialDay("2025-12-24", "holiday", true, 480)] }),
    ];
    expect(specialDayUsage(periods, 2026)).toEqual({
      economy: 1,
      sick: 0,
      vacation: 2,
      holiday: 0,
    });
    expect(specialDayUsage(periods, 2025).holiday).toBe(1);
  });
});

describe("summarize · US3", () => {
  it("groups by the expected pay month and counts frozen allowance months by calendar", () => {
    const periods = [
      period("pp2", 2026, 10, {
        recordedMinutes: 80 * 60,
        cfdiTotalCents: cents(476_000),
        depositedCents: cents(450_000),
      }),
      period("pp1", 2026, 11, {
        recordedMinutes: 90 * 60,
        cfdiTotalCents: cents(534_100),
        depositedCents: cents(534_100),
      }),
      period("pp2", 2026, 11, { recordedMinutes: 70 * 60, depositedCents: cents(420_032) }),
      period("pp1", 2026, 12, { recordedMinutes: 10 * 60, actualPayDate: null }),
    ];
    const internet: WorkAllowance = {
      id: id("net"),
      employerId: EMP,
      name: "Internet",
      amountCents: cents(30_000),
      paidWith: "pp2",
      validFrom: d("2025-01-01"),
      validTo: null,
      frozenFrom: d("2026-07-01"),
    };
    const [year, ...rest] = summarize(data({ periods, allowances: [internet] }), TODAY);
    expect(rest).toEqual([]);
    expect(year?.year).toBe(2026);
    expect(year?.depositedCents).toBe(450_000 + 534_100 + 420_032);
    expect(year?.expectedCents).toBe(480_000 + 540_000 + 420_000 + 60_000);
    // Shortfall = what was received (deposit, else CFDI) minus expected, per period, negatives
    // only: (a) −$300.00 includes the $260.00 the CFDI doesn't document; (b) −$59.00; (c) +$0.32
    // doesn't offset; (d) has nothing received yet.
    expect(year?.shortfallCents).toBe(-30_000 - 5_900);
    expect(year?.months.map((m) => [m.month, m.periods])).toEqual([
      ["2026-12", 1],
      ["2026-11", 2],
      ["2026-10", 1],
    ]);
    // Jul–Nov 2026 pp2 pay dates have passed (Nov 30 is today).
    expect(year?.frozenAllowances).toEqual([
      { allowanceId: "net", name: "Internet", months: 5, amountCents: 150_000 },
    ]);
  });

  it("uses the CFDI as received while there is no deposit", () => {
    const periods = [
      period("pp2", 2026, 10, { recordedMinutes: 80 * 60, cfdiTotalCents: cents(476_000) }),
    ];
    expect(summarize(data({ periods }), TODAY)[0]?.shortfallCents).toBe(-4_000);
  });

  it("is empty without periods or frozen allowances", () => {
    expect(summarize(data(), TODAY)).toEqual([]);
  });
});

describe("SC-003 · expected equals the integer computation for any hours and rate", () => {
  it("one segment", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        (minutes, r) => {
          const p = period("pp2", 2026, 10, { recordedMinutes: minutes });
          const e = evaluatePeriod(p, data({ rates: [rate({ rateCents: cents(r) })] }), TODAY);
          return e.expectedCents === roundDiv(minutes * r, 60);
        },
      ),
    );
  });
});
