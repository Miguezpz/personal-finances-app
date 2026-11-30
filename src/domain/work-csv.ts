/**
 * Spec 016 · CSV of the pay periods with their calculated values (Principle I: manual backup).
 * Same conventions as csv.ts: BOM, CRLF, snake_case headers, amounts in MXN with two decimals.
 */
import { toCsv } from "./csv";
import { formatCentsAsInput } from "./parse";
import { evaluatePeriod } from "./payroll";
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
          e.flags.join(" "),
          p.specialDays
            .map((d) => `${d.day}:${d.kind}:${d.paid ? formatHhMm(d.creditedMinutes) : "unpaid"}`)
            .join(" "),
          p.notes,
        ];
      }),
  );
}
