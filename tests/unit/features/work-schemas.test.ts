/** Spec 016 · Work section forms: HH:MM, money, rate change, special days, settings. */
import { describe, expect, it } from "vitest";
import {
  allowanceFormSchema,
  employerFormSchema,
  payerFormSchema,
  periodFormSchema,
  type PeriodFormInput,
  rateFormSchema,
} from "@/features/work/schemas";

const period = (over: Partial<PeriodFormInput> = {}): PeriodFormInput => ({
  workedDate: "2026-10-08",
  hours: "80:00",
  hoursSource: "time_tracker",
  deposited: "4,500.00",
  actualPayDate: "",
  cfdiTotal: "",
  crossesRateChange: false,
  hoursBeforeChange: "",
  notes: "",
  specialDays: [],
  ...over,
});

const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);

describe("periodFormSchema", () => {
  it("turns hours and money into integers and empty optionals into null", () => {
    const r = periodFormSchema.parse(period());
    expect(r.recordedMinutes).toBe(4800);
    expect(r.depositedCents).toBe(450_000);
    expect(r.cfdiTotalCents).toBeNull();
    expect(r.actualPayDate).toBeNull();
    expect(r.minutesBeforeRateChange).toBeNull();
  });

  it("rejects bad hours and amounts", () => {
    expect(messages(periodFormSchema.safeParse(period({ hours: "8:75" })))).toContain(
      "invalidHours",
    );
    expect(messages(periodFormSchema.safeParse(period({ deposited: "abc" })))).toContain(
      "invalidAmount",
    );
  });

  it("asks the minutes before a rate change only when the period crosses one", () => {
    const ok = periodFormSchema.parse(
      period({ crossesRateChange: true, hoursBeforeChange: "30:00" }),
    );
    expect(ok.minutesBeforeRateChange).toBe(1800);
    expect(
      messages(
        periodFormSchema.safeParse(period({ crossesRateChange: true, hoursBeforeChange: "90:00" })),
      ),
    ).toContain("invalidHoursBefore");
  });

  it("credits minutes only for paid special days and rejects duplicates", () => {
    const r = periodFormSchema.parse(
      period({
        specialDays: [
          { day: "2026-10-12", kind: "vacation", paid: true, credited: "8:00" },
          { day: "2026-10-13", kind: "economy", paid: false, credited: "8:00" },
        ],
      }),
    );
    expect(r.specialDays.map((d) => d.creditedMinutes)).toEqual([480, 0]);
    const dup = { day: "2026-10-12", kind: "sick", paid: false, credited: "" };
    expect(messages(periodFormSchema.safeParse(period({ specialDays: [dup, dup] })))).toContain(
      "duplicateDay",
    );
  });
});

describe("settings schemas", () => {
  const employer = {
    name: "Acme",
    clientName: "",
    hiredOn: "",
    notes: "",
    weeklyHours: "44:00",
    pp1StartDay: "23",
    pp2StartDay: "8",
    tolerance: "1.00",
    economyDays: "3",
    sickDays: "5",
    vacationDays: "12",
  };

  it("employer: integers, and pp2 must start before pp1", () => {
    const r = employerFormSchema.parse(employer);
    expect([r.weeklyHours, r.pp1StartDay, r.pp2StartDay, r.tolerance]).toEqual([2640, 23, 8, 100]);
    expect(messages(employerFormSchema.safeParse({ ...employer, pp2StartDay: "23" }))).toContain(
      "cutOffOrder",
    );
  });

  it("rate: an empty start date means 'to be confirmed'", () => {
    const r = rateFormSchema.parse({
      position: "Agent",
      rate: "60.00",
      validFrom: "",
      validTo: "",
      source: "job_offer",
      notes: "",
    });
    expect(r.validFrom).toBeNull();
    expect(r.rate).toBe(6000);
  });

  it("payer: RFC optional, upper-cased and validated", () => {
    expect(payerFormSchema.parse({ name: "Payer", rfc: "", role: "cfdi_issuer" }).rfc).toBeNull();
    expect(
      payerFormSchema.parse({ name: "Payer", rfc: "abc010101xy9", role: "cfdi_issuer" }).rfc,
    ).toBe("ABC010101XY9");
    expect(
      messages(payerFormSchema.safeParse({ name: "P", rfc: "nope", role: "cfdi_issuer" })),
    ).toContain("invalidRfc");
  });

  it("allowance: frozen date not before the start", () => {
    const base = {
      name: "Allowance",
      amount: "300",
      paidWith: "pp2",
      validFrom: "2025-01-01",
      validTo: "",
    };
    expect(allowanceFormSchema.parse({ ...base, frozenFrom: "2026-07-01" }).frozenFrom).toBe(
      "2026-07-01",
    );
    expect(
      messages(allowanceFormSchema.safeParse({ ...base, frozenFrom: "2024-01-01" })),
    ).toContain("dateOrder");
  });
});

describe("limits match the database (0015)", () => {
  it("rejects more than 384:00 hours in a period", () => {
    expect(messages(periodFormSchema.safeParse(period({ hours: "384:01" })))).toContain(
      "hoursOutOfRange",
    );
    expect(periodFormSchema.parse(period({ hours: "384:00" })).recordedMinutes).toBe(23_040);
  });

  it("weekly hours 0:01–168:00 and tolerance up to $1,000.00", () => {
    const employer = {
      name: "Acme",
      clientName: "",
      hiredOn: "",
      notes: "",
      weeklyHours: "168:01",
      pp1StartDay: "23",
      pp2StartDay: "8",
      tolerance: "1000.01",
      economyDays: "3",
      sickDays: "5",
      vacationDays: "12",
    };
    const errors = messages(employerFormSchema.safeParse(employer));
    expect(errors).toContain("weeklyHoursOutOfRange");
    expect(errors).toContain("toleranceTooHigh");
    expect(messages(employerFormSchema.safeParse({ ...employer, weeklyHours: "0:00" }))).toContain(
      "weeklyHoursOutOfRange",
    );
  });
});
