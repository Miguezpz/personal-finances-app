/**
 * Spec 016 · CSV of the pay periods with their calculated values (Principle I: manual backup).
 * Same conventions as csv.ts: BOM, CRLF, snake_case headers, amounts in MXN with two decimals.
 */
import { toCsv } from "./csv";
import { formatCentsAsInput } from "./parse";
import { evaluatePeriod, shortfallOf } from "./payroll";
import type { Cents, IsoDate } from "./types";
import { formatHhMm } from "./work-time";
import type { WorkData } from "./work-types";

const money = (v: Cents | null) => (v === null ? null : { raw: formatCentsAsInput(v) });

export function workPeriodsToCsv(data: WorkData, today: IsoDate): string {
  return toCsv(
    [
      "kind",
      "work_start",
      "work_end",
      "expected_pay_date",
      "actual_pay_date",
      "hours",
      "hours_source",
      "deposited_mxn",
      "cfdi_total_mxn",
      "expected_mxn",
      "difference_mxn",
      "paid_hours",
      "missing_minutes",
      "deposit_minus_cfdi_mxn",
      "shortfall_mxn",
      "flags",
      "special_days",
      "notes",
    ],
    [...data.periods]
      .sort((a, b) => (a.workStart < b.workStart ? -1 : 1))
      .map((p) => {
        const e = evaluatePeriod(p, data, today);
        return [
          p.kind,
          p.workStart,
          p.workEnd,
          p.expectedPayDate,
          p.actualPayDate,
          formatHhMm(p.recordedMinutes),
          p.hoursSource,
          money(p.depositedCents),
          money(p.cfdiTotalCents),
          money(e.expectedCents),
          money(e.diffCents),
          e.paidMinutes === null ? null : formatHhMm(e.paidMinutes),
          e.missingMinutes,
          money(e.depositDiffCents),
          money(shortfallOf(p, e)),
          e.flags.join(" "),
          p.specialDays
            .map((d) => `${d.day}:${d.kind}:${d.paid ? formatHhMm(d.creditedMinutes) : "unpaid"}`)
            .join(" "),
          p.notes,
        ];
      }),
  );
}

/** Every Work table for the full backup ZIP (Principle I); file names don't clash with csv.ts. */
export function workToCsvBundle(data: WorkData, today: IsoDate): Record<string, string> {
  const e = data.employer;
  return {
    "work-employer.csv": toCsv(
      [
        "name",
        "client_name",
        "hired_on",
        "weekly_hours",
        "pp1_start_day",
        "pp2_start_day",
        "tolerance_mxn",
        "economy_days_per_year",
        "sick_days_per_year",
        "vacation_days_per_year",
        "notes",
      ],
      e
        ? [
            [
              e.name,
              e.clientName,
              e.hiredOn,
              formatHhMm(e.weeklyMinutes),
              e.pp1StartDay,
              e.pp2StartDay,
              money(e.toleranceCents),
              e.economyDaysPerYear,
              e.sickDaysPerYear,
              e.vacationDaysPerYear,
              e.notes,
            ],
          ]
        : [],
    ),
    "work-payers.csv": toCsv(
      ["name", "rfc", "role"],
      data.payers.map((p) => [p.name, p.rfc, p.role]),
    ),
    "work-rates.csv": toCsv(
      ["position", "rate_mxn_per_hour", "valid_from", "valid_to", "source", "notes"],
      data.rates.map((r) => [
        r.position,
        money(r.rateCents),
        r.validFrom,
        r.validTo,
        r.source,
        r.notes,
      ]),
    ),
    "work-allowances.csv": toCsv(
      ["name", "amount_mxn", "paid_with", "valid_from", "valid_to", "frozen_from"],
      data.allowances.map((a) => [
        a.name,
        money(a.amountCents),
        a.paidWith,
        a.validFrom,
        a.validTo,
        a.frozenFrom,
      ]),
    ),
    "work-pay-periods.csv": workPeriodsToCsv(data, today),
  };
}
