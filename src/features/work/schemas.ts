/**
 * Spec 016 · Work section forms. Messages are i18n keys of the `work` namespace. Hours are typed as
 * HH:MM and money as text; both become integers here (minutes, cents).
 */
import { z } from "zod";
import { isIsoDate } from "@/domain/dates";
import { parseMoneyInput } from "@/domain/parse";
import type { Cents, IsoDate } from "@/domain/types";
import { parseHhMm } from "@/domain/work-time";
import { SPECIAL_DAY_KINDS } from "@/domain/work-types";

const money = (opts: { positive?: boolean } = {}) =>
  z.string().transform((value, ctx) => {
    const parsed = parseMoneyInput(value);
    if (parsed === null || (opts.positive && parsed <= 0)) {
      ctx.addIssue({ code: "custom", message: "invalidAmount" });
      return z.NEVER;
    }
    return parsed as Cents;
  });

const optionalMoney = z.string().transform((value, ctx) => {
  if (value.trim() === "") return null;
  const parsed = parseMoneyInput(value);
  if (parsed === null) {
    ctx.addIssue({ code: "custom", message: "invalidAmount" });
    return z.NEVER;
  }
  return parsed as Cents;
});

/** Same limits as the database checks of 0015, so a save never fails on them (spec 016 review). */
export const MAX_PERIOD_MINUTES = 384 * 60;
export const MAX_WEEKLY_MINUTES = 168 * 60;
export const MAX_TOLERANCE_CENTS = 100_000;

const hhMm = z.string().transform((value, ctx) => {
  const parsed = parseHhMm(value);
  if (parsed === null) {
    ctx.addIssue({ code: "custom", message: "invalidHours" });
    return z.NEVER;
  }
  return parsed;
});

const isoDate = z
  .string()
  .refine(isIsoDate, "invalidDate")
  .transform((v) => v as IsoDate);

const optionalDate = z.string().transform((value, ctx) => {
  if (value === "") return null;
  if (!isIsoDate(value)) {
    ctx.addIssue({ code: "custom", message: "invalidDate" });
    return z.NEVER;
  }
  return value as IsoDate;
});

const smallInt = (min: number, max: number) =>
  z.string().transform((value, ctx) => {
    const n = /^\d{1,3}$/.test(value.trim()) ? Number(value) : Number.NaN;
    if (!Number.isInteger(n) || n < min || n > max) {
      ctx.addIssue({ code: "custom", message: "invalidNumber" });
      return z.NEVER;
    }
    return n;
  });

// ---------------------------------------------------------------------------
// Pay period
// ---------------------------------------------------------------------------
export const specialDayFormSchema = z
  .object({
    day: isoDate,
    kind: z.enum(SPECIAL_DAY_KINDS as [string, ...string[]]),
    paid: z.boolean(),
    credited: z.string(),
  })
  .transform((v, ctx) => {
    let creditedMinutes = 0;
    if (v.paid) {
      const parsed = parseHhMm(v.credited);
      if (parsed === null || parsed > 24 * 60) {
        ctx.addIssue({ code: "custom", path: ["credited"], message: "invalidHours" });
        return z.NEVER;
      }
      creditedMinutes = parsed;
    }
    return {
      day: v.day,
      kind: v.kind as (typeof SPECIAL_DAY_KINDS)[number],
      paid: v.paid,
      creditedMinutes,
    };
  });

export const periodFormSchema = z
  .object({
    /** Any worked date; the period (kind, range, pay date) is derived from it. */
    workedDate: isoDate,
    hours: hhMm.refine((m) => m <= MAX_PERIOD_MINUTES, "hoursOutOfRange"),
    hoursSource: z.enum(["time_tracker", "payroll_portal"]),
    deposited: optionalMoney,
    actualPayDate: optionalDate,
    cfdiTotal: optionalMoney,
    /** Only asked when the period crosses a rate change. */
    crossesRateChange: z.boolean(),
    hoursBeforeChange: z.string(),
    notes: z.string().trim().max(2000, "notesTooLong"),
    specialDays: z.array(specialDayFormSchema),
  })
  .transform((v, ctx) => {
    let minutesBeforeRateChange: number | null = null;
    if (v.crossesRateChange) {
      const parsed = parseHhMm(v.hoursBeforeChange);
      if (parsed === null || parsed > v.hours) {
        ctx.addIssue({
          code: "custom",
          path: ["hoursBeforeChange"],
          message: "invalidHoursBefore",
        });
        return z.NEVER;
      }
      minutesBeforeRateChange = parsed;
    }
    const days = v.specialDays.map((d) => d.day);
    if (new Set(days).size !== days.length) {
      ctx.addIssue({ code: "custom", path: ["specialDays"], message: "duplicateDay" });
      return z.NEVER;
    }
    return {
      workedDate: v.workedDate,
      recordedMinutes: v.hours,
      hoursSource: v.hoursSource,
      depositedCents: v.deposited,
      actualPayDate: v.actualPayDate,
      cfdiTotalCents: v.cfdiTotal,
      minutesBeforeRateChange,
      notes: v.notes,
      specialDays: v.specialDays,
    };
  });

export type PeriodFormInput = z.input<typeof periodFormSchema>;
export type PeriodFormOutput = z.output<typeof periodFormSchema>;

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
export const employerFormSchema = z
  .object({
    name: z.string().trim().min(1, "nameRequired").max(120, "nameTooLong"),
    clientName: z.string().trim().max(120, "nameTooLong"),
    hiredOn: optionalDate,
    notes: z.string().trim().max(2000, "notesTooLong"),
    weeklyHours: hhMm.refine((m) => m > 0 && m <= MAX_WEEKLY_MINUTES, "weeklyHoursOutOfRange"),
    pp1StartDay: smallInt(2, 28),
    pp2StartDay: smallInt(2, 28),
    tolerance: money().refine((c) => c <= MAX_TOLERANCE_CENTS, "toleranceTooHigh"),
    economyDays: smallInt(0, 366),
    sickDays: smallInt(0, 366),
    vacationDays: smallInt(0, 366),
  })
  .superRefine((v, ctx) => {
    if (v.pp2StartDay >= v.pp1StartDay) {
      ctx.addIssue({ code: "custom", path: ["pp2StartDay"], message: "cutOffOrder" });
    }
  });

export type EmployerFormInput = z.input<typeof employerFormSchema>;
export type EmployerFormOutput = z.output<typeof employerFormSchema>;

export const rateFormSchema = z
  .object({
    position: z.string().trim().min(1, "nameRequired").max(80, "nameTooLong"),
    rate: money({ positive: true }),
    validFrom: optionalDate,
    validTo: optionalDate,
    source: z.enum(["job_offer", "portal", "cfdi"]),
    notes: z.string().trim().max(500, "notesTooLong"),
  })
  .superRefine((v, ctx) => {
    if (v.validFrom && v.validTo && v.validTo < v.validFrom) {
      ctx.addIssue({ code: "custom", path: ["validTo"], message: "dateOrder" });
    }
  });

export type RateFormInput = z.input<typeof rateFormSchema>;
export type RateFormOutput = z.output<typeof rateFormSchema>;

const RFC_RE = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

export const payerFormSchema = z.object({
  name: z.string().trim().min(1, "nameRequired").max(160, "nameTooLong"),
  rfc: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => v === "" || RFC_RE.test(v), "invalidRfc")
    .transform((v) => (v === "" ? null : v)),
  role: z.enum(["contract_payer", "cfdi_issuer"]),
});

export type PayerFormInput = z.input<typeof payerFormSchema>;
export type PayerFormOutput = z.output<typeof payerFormSchema>;

export const allowanceFormSchema = z
  .object({
    name: z.string().trim().min(1, "nameRequired").max(80, "nameTooLong"),
    amount: money({ positive: true }),
    paidWith: z.enum(["pp1", "pp2"]),
    validFrom: isoDate,
    validTo: optionalDate,
    frozenFrom: optionalDate,
  })
  .superRefine((v, ctx) => {
    if (v.validTo && v.validTo < v.validFrom) {
      ctx.addIssue({ code: "custom", path: ["validTo"], message: "dateOrder" });
    }
    if (v.frozenFrom && v.frozenFrom < v.validFrom) {
      ctx.addIssue({ code: "custom", path: ["frozenFrom"], message: "dateOrder" });
    }
  });

export type AllowanceFormInput = z.input<typeof allowanceFormSchema>;
export type AllowanceFormOutput = z.output<typeof allowanceFormSchema>;
