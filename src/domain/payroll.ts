/**
 * Spec 016 · Pay verifier engine (FR-010–FR-019). Pure and integer-only: cents and minutes.
 *
 *  expected   = Σ round(segment minutes × rate / 60) + Σ round(paid credited minutes × rate / 60)
 *               + allowances due in the period
 *  documented = CFDI total ?? deposit            diff = documented − expected
 *  paid hours = what `documented` pays for at the period's rate(s); missing = recorded − paid
 *  deposit diff = deposit − CFDI total (an undocumented discount when ≠ 0)
 */
import { addDays, parseIsoDate } from "./dates";
import { cents, sumCents, ZERO_CENTS } from "./money";
import type { Cents, IsoDate } from "./types";
import { periodOfMonth } from "./work-periods";
import { roundDiv } from "./work-time";
import {
  SPECIAL_DAY_KINDS,
  type FrozenAllowanceDebt,
  type Minutes,
  type PeriodEvaluation,
  type RateSegment,
  type SpecialDayKind,
  type WorkAllowance,
  type WorkData,
  type WorkFlag,
  type WorkMonthSummary,
  type WorkPayPeriod,
  type WorkRate,
  type WorkYearSummary,
} from "./work-types";

/** round(n / d) halves away from zero, for any integer n. */
const signedRoundDiv = (n: number, d: number) => (n < 0 ? -roundDiv(-n, d) : roundDiv(n, d));

const amountFor = (minutes: Minutes, rateCents: Cents): Cents =>
  cents(roundDiv(minutes * rateCents, 60));

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------

type DatedRate = WorkRate & { validFrom: IsoDate };
const isDated = (r: WorkRate): r is DatedRate => r.validFrom !== null;

const covers = (r: DatedRate, day: IsoDate) =>
  r.validFrom <= day && (r.validTo === null || day <= r.validTo);

/** The dated rate in effect on `day`; undated ("to be confirmed") rates never count. */
export function rateOn(rates: readonly WorkRate[], day: IsoDate): WorkRate | null {
  return rates.filter(isDated).find((r) => covers(r, day)) ?? null;
}

/** First pair of dated rates that share a day, or null. */
export function findRateOverlap(rates: readonly WorkRate[]): [WorkRate, WorkRate] | null {
  const dated = rates.filter(isDated).sort((a, b) => (a.validFrom < b.validFrom ? -1 : 1));
  for (let i = 1; i < dated.length; i++) {
    const prev = dated[i - 1] as DatedRate;
    const next = dated[i] as DatedRate;
    if (prev.validTo === null || prev.validTo >= next.validFrom) return [prev, next];
  }
  return null;
}

/** The rate segments of a period, or null when the rate is to be confirmed. */
function segmentsOf(period: WorkPayPeriod, rates: readonly WorkRate[]): RateSegment[] | null {
  const daily: WorkRate[] = [];
  for (let day = period.workStart; day <= period.workEnd; day = addDays(day, 1)) {
    const r = rateOn(rates, day);
    if (!r) return null; // a gap
    if (daily.at(-1)?.id !== r.id) daily.push(r);
  }
  const [first, second, ...more] = daily;
  if (!first || more.length > 0) return null;
  if (!second) {
    return [
      {
        rateCents: first.rateCents,
        minutes: period.recordedMinutes,
        amountCents: amountFor(period.recordedMinutes, first.rateCents),
      },
    ];
  }
  const before = period.minutesBeforeRateChange;
  if (before === null || before > period.recordedMinutes) return null;
  const after = period.recordedMinutes - before;
  return [
    {
      rateCents: first.rateCents,
      minutes: before,
      amountCents: amountFor(before, first.rateCents),
    },
    {
      rateCents: second.rateCents,
      minutes: after,
      amountCents: amountFor(after, second.rateCents),
    },
  ];
}

// ---------------------------------------------------------------------------
// Allowances
// ---------------------------------------------------------------------------

const isValidOn = (a: WorkAllowance, day: IsoDate) =>
  a.validFrom <= day && (a.validTo === null || day <= a.validTo);
const isFrozenOn = (a: WorkAllowance, day: IsoDate) => a.frozenFrom !== null && a.frozenFrom <= day;

/** FR-012: same period kind, valid on the expected pay date and not frozen then. */
function allowancesDue(period: WorkPayPeriod, allowances: readonly WorkAllowance[]): Cents {
  return sumCents(
    allowances
      .filter(
        (a) =>
          a.paidWith === period.kind &&
          isValidOn(a, period.expectedPayDate) &&
          !isFrozenOn(a, period.expectedPayDate),
      )
      .map((a) => a.amountCents),
  );
}

// ---------------------------------------------------------------------------
// One period
// ---------------------------------------------------------------------------

export function evaluatePeriod(
  period: WorkPayPeriod,
  data: Pick<WorkData, "employer" | "rates" | "allowances">,
  today: IsoDate,
): PeriodEvaluation {
  const tolerance = data.employer?.toleranceCents ?? cents(100);
  const segments = segmentsOf(period, data.rates);

  let specialDaysCents: Cents | null = ZERO_CENTS;
  for (const day of period.specialDays) {
    if (!day.paid || day.creditedMinutes === 0) continue;
    const r = rateOn(data.rates, day.day);
    specialDaysCents =
      r && specialDaysCents !== null
        ? cents(specialDaysCents + amountFor(day.creditedMinutes, r.rateCents))
        : null;
  }

  const allowancesCents = allowancesDue(period, data.allowances);
  const expectedCents =
    segments && specialDaysCents !== null
      ? sumCents([...segments.map((s) => s.amountCents), specialDaysCents, allowancesCents])
      : null;

  const documentedCents = period.cfdiTotalCents ?? period.depositedCents;
  const diffCents =
    expectedCents !== null && documentedCents !== null
      ? cents(documentedCents - expectedCents)
      : null;

  // Hours the documented amount pays for: what is left after allowances and paid special days,
  // over the first segment and then the last segment's rate.
  let paidMinutes: Minutes | null = null;
  if (segments && specialDaysCents !== null && documentedCents !== null) {
    const forHours = documentedCents - allowancesCents - specialDaysCents;
    const [first, last] = segments.length === 2 ? segments : [null, segments[0]];
    const rest = forHours - (first?.amountCents ?? 0);
    if (last && last.rateCents > 0) {
      paidMinutes = (first?.minutes ?? 0) + signedRoundDiv(rest * 60, last.rateCents);
    }
  }
  const missingMinutes = paidMinutes === null ? null : period.recordedMinutes - paidMinutes;

  const depositDiffCents =
    period.depositedCents !== null && period.cfdiTotalCents !== null
      ? cents(period.depositedCents - period.cfdiTotalCents)
      : null;

  const unpaid = period.depositedCents === null && period.actualPayDate === null;
  const late =
    (period.actualPayDate !== null && period.actualPayDate > period.expectedPayDate) ||
    (unpaid && today > period.expectedPayDate);

  const flags: WorkFlag[] = [];
  if (expectedCents === null) flags.push("rate_unconfirmed");
  if (diffCents !== null && Math.abs(diffCents) > tolerance) flags.push("hours_mismatch");
  if (depositDiffCents !== null && depositDiffCents !== 0) flags.push("deposit_mismatch");
  if (period.depositedCents !== null && period.cfdiTotalCents === null) flags.push("cfdi_pending");
  if (late) flags.push("late_payment");

  return {
    expectedCents,
    segments: segments ?? [],
    specialDaysCents: specialDaysCents ?? ZERO_CENTS,
    allowancesCents,
    documentedCents,
    diffCents,
    paidMinutes,
    missingMinutes,
    paidMinutesApproximate: (segments?.length ?? 0) > 1,
    depositDiffCents,
    flags,
    awaitingPayment: unpaid && today <= period.expectedPayDate,
  };
}

// ---------------------------------------------------------------------------
// Totals
// ---------------------------------------------------------------------------

const yearOf = (day: IsoDate) => parseIsoDate(day).year;

/** FR-018: one month per frozen month whose pay date has passed, registered or not. */
function frozenDebts(data: WorkData, today: IsoDate): Map<number, FrozenAllowanceDebt[]> {
  const byYear = new Map<number, FrozenAllowanceDebt[]>();
  const cuts = data.employer ?? undefined;
  for (const a of data.allowances) {
    if (!a.frozenFrom) continue;
    const start = parseIsoDate(a.frozenFrom);
    const end = parseIsoDate(today);
    const counts = new Map<number, number>();
    for (let y = start.year, m = start.month; y < end.year || (y === end.year && m <= end.month);) {
      const payDate = periodOfMonth(a.paidWith, y, m, cuts).expectedPayDate;
      if (payDate >= a.frozenFrom && payDate <= today && isValidOn(a, payDate)) {
        counts.set(y, (counts.get(y) ?? 0) + 1);
      }
      [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
    }
    for (const [year, months] of counts) {
      const list = byYear.get(year) ?? [];
      list.push({
        allowanceId: a.id,
        name: a.name,
        months,
        amountCents: cents(months * a.amountCents),
      });
      byYear.set(year, list);
    }
  }
  return byYear;
}

/**
 * A period's shortfall (≤ 0): what reached the owner (the deposit, else the CFDI total while the
 * deposit isn't typed) minus what was expected, only when negative. Unlike `diffCents` (CFDI vs
 * expected, i.e. hours), it also counts a discount the CFDI doesn't document. null when either
 * side is unknown. Used by the totals and the CSV so both say the same.
 */
export function shortfallOf(p: WorkPayPeriod, e: PeriodEvaluation): Cents | null {
  const received = p.depositedCents ?? p.cfdiTotalCents;
  if (received === null || e.expectedCents === null) return null;
  return cents(Math.min(0, received - e.expectedCents));
}

/** FR-017: per year (newest first), per month of the expected pay date (newest first). */
export function summarize(data: WorkData, today: IsoDate): WorkYearSummary[] {
  const months = new Map<string, WorkMonthSummary>();
  for (const p of data.periods) {
    const e = evaluatePeriod(p, data, today);
    const key = p.expectedPayDate.slice(0, 7);
    const m = months.get(key) ?? {
      month: key,
      depositedCents: ZERO_CENTS,
      expectedCents: ZERO_CENTS,
      shortfallCents: ZERO_CENTS,
      periods: 0,
    };
    months.set(key, {
      month: key,
      depositedCents: cents(m.depositedCents + (p.depositedCents ?? 0)),
      expectedCents: cents(m.expectedCents + (e.expectedCents ?? 0)),
      shortfallCents: cents(m.shortfallCents + (shortfallOf(p, e) ?? 0)),
      periods: m.periods + 1,
    });
  }

  const debts = frozenDebts(data, today);
  const years = new Set<number>([...debts.keys()]);
  for (const key of months.keys()) years.add(Number(key.slice(0, 4)));

  return [...years]
    .sort((a, b) => b - a)
    .map((year) => {
      const ms = [...months.values()]
        .filter((m) => m.month.startsWith(`${year}-`))
        .sort((a, b) => (a.month < b.month ? 1 : -1));
      return {
        year,
        depositedCents: sumCents(ms.map((m) => m.depositedCents)),
        expectedCents: sumCents(ms.map((m) => m.expectedCents)),
        shortfallCents: sumCents(ms.map((m) => m.shortfallCents)),
        periods: ms.reduce((n, m) => n + m.periods, 0),
        months: ms,
        frozenAllowances: debts.get(year) ?? [],
      };
    });
}

/** FR-019: special days used per kind in a calendar year. */
export function specialDayUsage(
  periods: readonly WorkPayPeriod[],
  year: number,
): Record<SpecialDayKind, number> {
  const usage = Object.fromEntries(SPECIAL_DAY_KINDS.map((k) => [k, 0])) as Record<
    SpecialDayKind,
    number
  >;
  for (const p of periods) {
    for (const day of p.specialDays) if (yearOf(day.day) === year) usage[day.kind] += 1;
  }
  return usage;
}
