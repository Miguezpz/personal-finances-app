/**
 * Spec 016 · Work section repository. Moves rows only; every calculation lives in
 * src/domain/payroll.ts. RLS keeps everything per owner.
 */
import { cents } from "@/domain/money";
import type {
  WorkAllowance,
  WorkEmployer,
  WorkPayer,
  WorkPayPeriod,
  WorkRate,
  WorkSpecialDay,
} from "@/domain/work-types";
import type { WorkRepository } from "../../provider";
import type { AppSupabaseClient } from "../client";
import { centsOrNull, date, dateOrNull, type Row, uuid } from "../mappers";
import { exec, execNullable, selectAll } from "./query";

// ---------------------------------------------------------------------------
// Row → domain
// ---------------------------------------------------------------------------
const toEmployer = (r: Row<"work_employers">): WorkEmployer => ({
  id: uuid(r.id),
  name: r.name,
  clientName: r.client_name,
  hiredOn: dateOrNull(r.hired_on),
  notes: r.notes,
  weeklyMinutes: r.weekly_minutes,
  pp1StartDay: r.pp1_start_day,
  pp2StartDay: r.pp2_start_day,
  toleranceCents: cents(r.tolerance_cents),
  economyDaysPerYear: r.economy_days_per_year,
  sickDaysPerYear: r.sick_days_per_year,
  vacationDaysPerYear: r.vacation_days_per_year,
});

const toPayer = (r: Row<"work_payers">): WorkPayer => ({
  id: uuid(r.id),
  employerId: uuid(r.employer_id),
  name: r.name,
  rfc: r.rfc,
  role: r.role as WorkPayer["role"],
});

const toRate = (r: Row<"work_rates">): WorkRate => ({
  id: uuid(r.id),
  employerId: uuid(r.employer_id),
  position: r.position,
  rateCents: cents(r.rate_cents),
  validFrom: dateOrNull(r.valid_from),
  validTo: dateOrNull(r.valid_to),
  source: r.source as WorkRate["source"],
  notes: r.notes,
});

const toAllowance = (r: Row<"work_allowances">): WorkAllowance => ({
  id: uuid(r.id),
  employerId: uuid(r.employer_id),
  name: r.name,
  amountCents: cents(r.amount_cents),
  paidWith: r.paid_with as WorkAllowance["paidWith"],
  validFrom: date(r.valid_from),
  validTo: dateOrNull(r.valid_to),
  frozenFrom: dateOrNull(r.frozen_from),
});

const toSpecialDay = (r: Row<"work_special_days">): WorkSpecialDay => ({
  id: uuid(r.id),
  day: date(r.day),
  kind: r.kind as WorkSpecialDay["kind"],
  paid: r.paid,
  creditedMinutes: r.credited_minutes,
});

const toPeriod = (
  r: Row<"work_pay_periods">,
  days: readonly Row<"work_special_days">[],
): WorkPayPeriod => ({
  id: uuid(r.id),
  employerId: uuid(r.employer_id),
  kind: r.kind as WorkPayPeriod["kind"],
  workStart: date(r.work_start),
  workEnd: date(r.work_end),
  expectedPayDate: date(r.expected_pay_date),
  actualPayDate: dateOrNull(r.actual_pay_date),
  recordedMinutes: r.recorded_minutes,
  hoursSource: r.hours_source as WorkPayPeriod["hoursSource"],
  minutesBeforeRateChange: r.minutes_before_rate_change,
  depositedCents: centsOrNull(r.deposited_cents),
  cfdiTotalCents: centsOrNull(r.cfdi_total_cents),
  notes: r.notes,
  specialDays: days
    .filter((d) => d.period_id === r.id)
    .map(toSpecialDay)
    .sort((a, b) => (a.day < b.day ? -1 : 1)),
});

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------
export function createWorkRepository(db: AppSupabaseClient): WorkRepository {
  async function loadPeriod(id: string): Promise<WorkPayPeriod> {
    const [row, days] = await Promise.all([
      exec(db.from("work_pay_periods").select("*").eq("id", id).single()),
      exec(db.from("work_special_days").select("*").eq("period_id", id)),
    ]);
    return toPeriod(row, days);
  }

  return {
    async load() {
      const [employers, payers, rates, allowances, periods, days] = await Promise.all([
        exec(db.from("work_employers").select("*").order("created_at").limit(1)),
        selectAll((f, t) => db.from("work_payers").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("work_rates").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("work_allowances").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("work_pay_periods").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("work_special_days").select("*").order("id").range(f, t)),
      ]);
      const employer = employers[0] ? toEmployer(employers[0]) : null;
      const mine = <R extends { employer_id: string }>(rows: R[]) =>
        rows.filter((r) => r.employer_id === employer?.id);
      return {
        employer,
        payers: mine(payers).map(toPayer),
        rates: mine(rates)
          .map(toRate)
          // Newest dated rate first; undated ("to be confirmed") ones last. A total order: ties keep
          // the id order of the query.
          .sort((a, b) => (b.validFrom ?? "").localeCompare(a.validFrom ?? "")),
        allowances: mine(allowances).map(toAllowance),
        periods: mine(periods)
          .map((p) => toPeriod(p, days))
          .sort((a, b) => b.workStart.localeCompare(a.workStart)),
      };
    },

    async saveEmployer({ id, ...e }) {
      const row = {
        name: e.name,
        client_name: e.clientName,
        hired_on: e.hiredOn,
        notes: e.notes,
        weekly_minutes: e.weeklyMinutes,
        pp1_start_day: e.pp1StartDay,
        pp2_start_day: e.pp2StartDay,
        tolerance_cents: e.toleranceCents,
        economy_days_per_year: e.economyDaysPerYear,
        sick_days_per_year: e.sickDaysPerYear,
        vacation_days_per_year: e.vacationDaysPerYear,
      };
      const q = id
        ? db.from("work_employers").update(row).eq("id", id)
        : db.from("work_employers").insert(row);
      return toEmployer(await exec(q.select("*").single()));
    },

    async savePayer({ id, ...p }) {
      const row = { employer_id: p.employerId, name: p.name, rfc: p.rfc, role: p.role };
      const q = id
        ? db.from("work_payers").update(row).eq("id", id)
        : db.from("work_payers").insert(row);
      return toPayer(await exec(q.select("*").single()));
    },

    async removePayer(id) {
      await execNullable(db.from("work_payers").delete().eq("id", id));
    },

    async saveRate({ id, ...r }) {
      const row = {
        employer_id: r.employerId,
        position: r.position,
        rate_cents: r.rateCents,
        valid_from: r.validFrom,
        valid_to: r.validTo,
        source: r.source,
        notes: r.notes,
      };
      const q = id
        ? db.from("work_rates").update(row).eq("id", id)
        : db.from("work_rates").insert(row);
      return toRate(await exec(q.select("*").single()));
    },

    async removeRate(id) {
      await execNullable(db.from("work_rates").delete().eq("id", id));
    },

    async saveAllowance({ id, ...a }) {
      const row = {
        employer_id: a.employerId,
        name: a.name,
        amount_cents: a.amountCents,
        paid_with: a.paidWith,
        valid_from: a.validFrom,
        valid_to: a.validTo,
        frozen_from: a.frozenFrom,
      };
      const q = id
        ? db.from("work_allowances").update(row).eq("id", id)
        : db.from("work_allowances").insert(row);
      return toAllowance(await exec(q.select("*").single()));
    },

    async removeAllowance(id) {
      await execNullable(db.from("work_allowances").delete().eq("id", id));
    },

    async savePeriod({ id, specialDays, ...p }) {
      const savedId = await exec(
        db.rpc("save_work_period", {
          ...(id ? { p_id: id } : {}),
          p_period: {
            employer_id: p.employerId,
            kind: p.kind,
            work_start: p.workStart,
            work_end: p.workEnd,
            expected_pay_date: p.expectedPayDate,
            actual_pay_date: p.actualPayDate,
            recorded_minutes: p.recordedMinutes,
            hours_source: p.hoursSource,
            minutes_before_rate_change: p.minutesBeforeRateChange,
            deposited_cents: p.depositedCents,
            cfdi_total_cents: p.cfdiTotalCents,
            notes: p.notes,
          },
          p_special_days: specialDays.map((d) => ({
            day: d.day,
            kind: d.kind,
            paid: d.paid,
            credited_minutes: d.creditedMinutes,
          })),
        }),
      );
      return loadPeriod(savedId);
    },

    async removePeriod(id) {
      await execNullable(db.from("work_pay_periods").delete().eq("id", id));
    },
  };
}
