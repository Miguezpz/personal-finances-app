/**
 * Spec 016 · Pay periods of an hourly job paid twice a month (FR-004–FR-006).
 *
 * With cut-off days P1 = 23 and P2 = 8 (configurable, 2–28, P2 < P1), a worked date D belongs to:
 *  - P2 ≤ day(D) < P1 → pp2 of D's month: [M-08, M-22], paid on the last day of M;
 *  - day(D) ≥ P1      → pp1 of the next month: [M-23, (M+1)-07], paid on the 15th of M+1;
 *  - day(D) < P2      → pp1 of D's month: [(M−1)-23, M-07], paid on the 15th of M.
 * A pay date on Saturday or Sunday moves to the previous Friday. The CFDI is labelled with payroll
 * dates (01–15 / 16–last), which are NOT the worked dates; they only say which period it pays.
 */
import { addDays, addMonthsToMonthStart, daysInMonth, isoDate, parseIsoDate } from "./dates";
import { InvalidDateError } from "./errors";
import { toPrevFridayIfWeekend } from "./pay-calendar";
import type { IsoDate } from "./types";
import type { PeriodKind, WorkPeriodRange } from "./work-types";

export interface CutOffDays {
  pp1StartDay: number;
  pp2StartDay: number;
}

export const DEFAULT_CUT_OFF_DAYS: CutOffDays = { pp1StartDay: 23, pp2StartDay: 8 };

export function assertCutOffDays({ pp1StartDay, pp2StartDay }: CutOffDays): void {
  const ok = (d: number) => Number.isInteger(d) && d >= 2 && d <= 28;
  if (!ok(pp1StartDay) || !ok(pp2StartDay) || pp2StartDay >= pp1StartDay) {
    throw new InvalidDateError(
      `Cut-off days must be 2–28 with pp2 < pp1, got pp1=${pp1StartDay} pp2=${pp2StartDay}`,
    );
  }
}

const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;

/**
 * Payroll dates printed on the CFDI of a period: 01–15 (pp1) or 16–last day (pp2) of the month it
 * is paid in. They depend only on the kind and that month, never on the cut-off days.
 */
export function cfdiRangeOf(
  kind: PeriodKind,
  year: number,
  month: number,
): { cfdiFrom: IsoDate; cfdiTo: IsoDate } {
  return kind === "pp1"
    ? { cfdiFrom: isoDate(year, month, 1), cfdiTo: isoDate(year, month, 15) }
    : {
        cfdiFrom: isoDate(year, month, 16),
        cfdiTo: isoDate(year, month, daysInMonth(year, month)),
      };
}

/** CFDI dates of a stored period (paid in the month of its expected pay date). */
export function cfdiRangeForPeriod(period: { kind: PeriodKind; expectedPayDate: IsoDate }): {
  cfdiFrom: IsoDate;
  cfdiTo: IsoDate;
} {
  const { year, month } = parseIsoDate(period.expectedPayDate);
  return cfdiRangeOf(period.kind, year, month);
}

/** The period of kind `kind` paid in `year`-`month`. */
export function periodOfMonth(
  kind: PeriodKind,
  year: number,
  month: number,
  cuts: CutOffDays = DEFAULT_CUT_OFF_DAYS,
): WorkPeriodRange {
  assertCutOffDays(cuts);
  const last = daysInMonth(year, month);
  if (kind === "pp2") {
    return {
      kind,
      month: monthKey(year, month),
      workStart: isoDate(year, month, cuts.pp2StartDay),
      workEnd: isoDate(year, month, cuts.pp1StartDay - 1),
      expectedPayDate: toPrevFridayIfWeekend(isoDate(year, month, last)),
      ...cfdiRangeOf(kind, year, month),
    };
  }
  const prev = parseIsoDate(addMonthsToMonthStart(isoDate(year, month, 1), -1));
  return {
    kind,
    month: monthKey(year, month),
    workStart: isoDate(prev.year, prev.month, cuts.pp1StartDay),
    workEnd: isoDate(year, month, cuts.pp2StartDay - 1),
    expectedPayDate: toPrevFridayIfWeekend(isoDate(year, month, 15)),
    ...cfdiRangeOf(kind, year, month),
  };
}

/** The period a worked date belongs to (FR-004). Every date falls in exactly one. */
export function periodForDate(
  date: IsoDate,
  cuts: CutOffDays = DEFAULT_CUT_OFF_DAYS,
): WorkPeriodRange {
  const { year, month, day } = parseIsoDate(date);
  if (day >= cuts.pp2StartDay && day < cuts.pp1StartDay)
    return periodOfMonth("pp2", year, month, cuts);
  if (day < cuts.pp2StartDay) return periodOfMonth("pp1", year, month, cuts);
  const next = parseIsoDate(addMonthsToMonthStart(date, 1));
  return periodOfMonth("pp1", next.year, next.month, cuts);
}

/** The period right after `range`. */
export function periodAfter(
  range: WorkPeriodRange,
  cuts: CutOffDays = DEFAULT_CUT_OFF_DAYS,
): WorkPeriodRange {
  return periodForDate(addDays(range.workEnd, 1), cuts);
}
