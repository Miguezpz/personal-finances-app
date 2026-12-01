/** Spec 016 · CSV of pay periods (synthetic data). */
import { describe, expect, it } from "vitest";
import { cents } from "@/domain/money";
import type { Uuid } from "@/domain/types";
import { workPeriodsToCsv, workToCsvBundle } from "@/domain/work-csv";
import { EMPTY_WORK_DATA, type WorkData } from "@/domain/work-types";
import { d } from "../../utils/fixtures";

const EMP = "emp" as Uuid;

const data: WorkData = {
  ...EMPTY_WORK_DATA,
  rates: [
    {
      id: "r" as Uuid,
      employerId: EMP,
      position: "Agent",
      rateCents: cents(6000),
      validFrom: d("2025-01-01"),
      validTo: null,
      source: "portal",
      notes: "",
    },
  ],
  periods: [
    {
      id: "p" as Uuid,
      employerId: EMP,
      kind: "pp2",
      workStart: d("2026-10-08"),
      workEnd: d("2026-10-22"),
      expectedPayDate: d("2026-10-30"),
      actualPayDate: d("2026-10-30"),
      recordedMinutes: 4800,
      hoursSource: "time_tracker",
      minutesBeforeRateChange: null,
      depositedCents: cents(450_000),
      cfdiTotalCents: cents(476_000),
      notes: "=check",
      specialDays: [
        { id: "s" as Uuid, day: d("2026-10-20"), kind: "economy", paid: false, creditedMinutes: 0 },
      ],
    },
  ],
};

describe("workPeriodsToCsv", () => {
  it("writes one row per period with calculated values and escapes formulas", () => {
    const [header, row] = workPeriodsToCsv(data, d("2026-11-30")).replace("﻿", "").split("\r\n");
    expect(header?.split(",")).toContain("missing_minutes");
    expect(row).toBe(
      "pp2,2026-10-08,2026-10-22,2026-10-30,2026-10-30,80:00,time_tracker,4500.00,4760.00,4800.00,-40.00,79:20,40,-260.00,-300.00,hours_mismatch deposit_mismatch,2026-10-20:economy:unpaid,'=check",
    );
  });
});

describe("workToCsvBundle", () => {
  it("adds one file per Work table to the backup", () => {
    const bundle = workToCsvBundle(data, d("2026-11-30"));
    expect(Object.keys(bundle).sort()).toEqual([
      "work-allowances.csv",
      "work-employer.csv",
      "work-pay-periods.csv",
      "work-payers.csv",
      "work-rates.csv",
    ]);
    expect(bundle["work-rates.csv"]).toContain("Agent,60.00,2025-01-01,,portal,");
    // No employer yet: only the header.
    expect(bundle["work-employer.csv"]?.trim().split("\r\n")).toHaveLength(1);
  });
});
