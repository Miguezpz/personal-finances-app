/**
 * Spec 016 · Work section (pay verifier): types shared by the domain, the provider and the UI.
 * Money is integer MXN cents; time is integer minutes. Nothing here names a real employer.
 */
import type { Cents, IsoDate, Uuid } from "./types";

/** Integer minutes (hours are typed and shown as HH:MM). */
export type Minutes = number;

/** pp1: worked from the previous month's cut-off, paid on the 15th · pp2: paid at month end. */
export type PeriodKind = "pp1" | "pp2";
export type HoursSource = "time_tracker" | "payroll_portal";
export type PayerRole = "contract_payer" | "cfdi_issuer";
export type RateSource = "job_offer" | "portal" | "cfdi";
export type SpecialDayKind = "economy" | "sick" | "vacation" | "holiday";

export const SPECIAL_DAY_KINDS: readonly SpecialDayKind[] = [
  "economy",
  "sick",
  "vacation",
  "holiday",
];

export interface WorkEmployer {
  id: Uuid;
  /** Contracting company. */
  name: string;
  /** Client or campaign the owner works for. */
  clientName: string;
  hiredOn: IsoDate | null;
  notes: string;
  weeklyMinutes: Minutes;
  /** First worked day of a pp1 (default 23, of the previous month). */
  pp1StartDay: number;
  /** First worked day of a pp2 (default 8). Must be lower than pp1StartDay. */
  pp2StartDay: number;
  toleranceCents: Cents;
  economyDaysPerYear: number;
  sickDaysPerYear: number;
  vacationDaysPerYear: number;
}

export interface WorkPayer {
  id: Uuid;
  employerId: Uuid;
  name: string;
  rfc: string | null;
  role: PayerRole;
}

export interface WorkRate {
  id: Uuid;
  employerId: Uuid;
  position: string;
  /** MXN cents per hour. */
  rateCents: Cents;
  /** null = "to be confirmed": stored and listed, never used in calculations. */
  validFrom: IsoDate | null;
  validTo: IsoDate | null;
  source: RateSource;
  notes: string;
}

export interface WorkAllowance {
  id: Uuid;
  employerId: Uuid;
  name: string;
  /** Monthly amount, paid together with one period kind. */
  amountCents: Cents;
  paidWith: PeriodKind;
  validFrom: IsoDate;
  validTo: IsoDate | null;
  /** From this date on the allowance is not paid (but still owed). */
  frozenFrom: IsoDate | null;
}

export interface WorkSpecialDay {
  id: Uuid;
  day: IsoDate;
  kind: SpecialDayKind;
  paid: boolean;
  creditedMinutes: Minutes;
}

export interface WorkPayPeriod {
  id: Uuid;
  employerId: Uuid;
  kind: PeriodKind;
  workStart: IsoDate;
  workEnd: IsoDate;
  expectedPayDate: IsoDate;
  actualPayDate: IsoDate | null;
  recordedMinutes: Minutes;
  hoursSource: HoursSource;
  /** Only when the period crosses a rate change: minutes worked before it. */
  minutesBeforeRateChange: Minutes | null;
  depositedCents: Cents | null;
  /** Typed by hand until the CFDI XML import (spec 017). */
  cfdiTotalCents: Cents | null;
  notes: string;
  specialDays: readonly WorkSpecialDay[];
}

/** Everything the work section needs, in one read. */
export interface WorkData {
  employer: WorkEmployer | null;
  payers: readonly WorkPayer[];
  rates: readonly WorkRate[];
  allowances: readonly WorkAllowance[];
  periods: readonly WorkPayPeriod[];
}

export const EMPTY_WORK_DATA: WorkData = {
  employer: null,
  payers: [],
  rates: [],
  allowances: [],
  periods: [],
};

// ---------------------------------------------------------------------------
// Derived (never stored)
// ---------------------------------------------------------------------------

export interface WorkPeriodRange {
  kind: PeriodKind;
  /** Month the period belongs to (and is paid in), as `YYYY-MM`. */
  month: string;
  workStart: IsoDate;
  workEnd: IsoDate;
  expectedPayDate: IsoDate;
  /** Payroll dates printed on the CFDI: 01–15 (pp1) or 16–last day (pp2). Never worked dates. */
  cfdiFrom: IsoDate;
  cfdiTo: IsoDate;
}

export type WorkFlag =
  "hours_mismatch" | "deposit_mismatch" | "cfdi_pending" | "late_payment" | "rate_unconfirmed";

export interface RateSegment {
  rateCents: Cents;
  minutes: Minutes;
  amountCents: Cents;
}

export interface PeriodEvaluation {
  /** null when no usable rate covers the period ("rate to be confirmed"). */
  expectedCents: Cents | null;
  segments: readonly RateSegment[];
  specialDaysCents: Cents;
  allowancesCents: Cents;
  /** CFDI total if there is one, else the deposit. */
  documentedCents: Cents | null;
  /** documented − expected. */
  diffCents: Cents | null;
  /** Hours the documented amount pays for, at the last segment's rate. */
  paidMinutes: Minutes | null;
  /** recorded − paid. */
  missingMinutes: Minutes | null;
  /** true when the period has two rates (paid hours use the last one). */
  paidMinutesApproximate: boolean;
  /** deposited − CFDI total, only when both exist. */
  depositDiffCents: Cents | null;
  flags: readonly WorkFlag[];
  /** No deposit yet and the expected pay date has not passed. */
  awaitingPayment: boolean;
}

export interface FrozenAllowanceDebt {
  allowanceId: Uuid;
  name: string;
  months: number;
  amountCents: Cents;
}

export interface WorkTotals {
  depositedCents: Cents;
  expectedCents: Cents;
  /** Σ per period of min(0, received − expected), received = deposit ?? CFDI (≤ 0). */
  shortfallCents: Cents;
  periods: number;
}

export interface WorkMonthSummary extends WorkTotals {
  /** `YYYY-MM` of the expected pay date. */
  month: string;
}

export interface WorkYearSummary extends WorkTotals {
  year: number;
  months: readonly WorkMonthSummary[];
  frozenAllowances: readonly FrozenAllowanceDebt[];
}
