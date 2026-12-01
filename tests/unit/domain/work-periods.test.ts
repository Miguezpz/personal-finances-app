/** Spec 016 · FR-004–FR-006, SC-002: worked date → pay period, pay date and CFDI label. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDays, daysBetween, isoDate } from "@/domain/dates";
import {
  cfdiRangeForPeriod,
  periodAfter,
  periodForDate,
  periodOfMonth,
} from "@/domain/work-periods";
import { d } from "../../utils/fixtures";

const range = (date: string) => {
  const p = periodForDate(d(date));
  return [p.kind, p.month, p.workStart, p.workEnd];
};

describe("periodForDate", () => {
  it("days 8–22 belong to the pp2 of the same month", () => {
    expect(range("2026-10-08")).toEqual(["pp2", "2026-10", "2026-10-08", "2026-10-22"]);
    expect(range("2026-10-22")).toEqual(["pp2", "2026-10", "2026-10-08", "2026-10-22"]);
  });

  it("day 23 and later belong to the pp1 of the next month", () => {
    expect(range("2026-10-23")).toEqual(["pp1", "2026-11", "2026-10-23", "2026-11-07"]);
    expect(range("2026-10-31")).toEqual(["pp1", "2026-11", "2026-10-23", "2026-11-07"]);
  });

  it("days 1–7 belong to the pp1 of the same month", () => {
    expect(range("2026-11-07")).toEqual(["pp1", "2026-11", "2026-10-23", "2026-11-07"]);
    expect(range("2026-11-01")).toEqual(["pp1", "2026-11", "2026-10-23", "2026-11-07"]);
  });

  it("crosses the year end", () => {
    expect(range("2026-12-28")).toEqual(["pp1", "2027-01", "2026-12-23", "2027-01-07"]);
  });

  it("the March pp1 spans February's end (leap and non-leap)", () => {
    const leap = periodForDate(d("2028-03-01"));
    expect([leap.workStart, leap.workEnd]).toEqual(["2028-02-23", "2028-03-07"]);
    expect(daysBetween(leap.workStart, leap.workEnd) + 1).toBe(14);
    const common = periodForDate(d("2027-03-01"));
    expect(daysBetween(common.workStart, common.workEnd) + 1).toBe(13);
  });

  it("honours custom cut-off days", () => {
    const p = periodForDate(d("2026-10-21"), { pp1StartDay: 21, pp2StartDay: 6 });
    expect([p.kind, p.workStart, p.workEnd]).toEqual(["pp1", "2026-10-21", "2026-11-05"]);
  });
});

describe("expected pay date and CFDI label", () => {
  it("pays on the 15th or the last day, moved back to Friday on weekends", () => {
    expect(periodOfMonth("pp2", 2026, 10).expectedPayDate).toBe("2026-10-30"); // 31 = Sat
    expect(periodOfMonth("pp1", 2026, 11).expectedPayDate).toBe("2026-11-13"); // 15 = Sun
    expect(periodOfMonth("pp2", 2026, 11).expectedPayDate).toBe("2026-11-30"); // Mon
  });

  it("labels the CFDI with payroll dates, not worked dates", () => {
    const pp1 = periodOfMonth("pp1", 2026, 11);
    expect([pp1.cfdiFrom, pp1.cfdiTo]).toEqual(["2026-11-01", "2026-11-15"]);
    const pp2 = periodOfMonth("pp2", 2026, 10);
    expect([pp2.cfdiFrom, pp2.cfdiTo]).toEqual(["2026-10-16", "2026-10-31"]);
  });
});

describe("SC-002 · every date falls in exactly one 13–16 day period", () => {
  const anyDate = fc
    .integer({ min: 0, max: daysBetween(d("2020-01-01"), d("2035-12-31")) })
    .map((n) => addDays(isoDate(2020, 1, 1), n));

  it("contains the date, lasts 13–16 days and is followed by the next day", () => {
    fc.assert(
      fc.property(anyDate, (date) => {
        const p = periodForDate(date);
        const length = daysBetween(p.workStart, p.workEnd) + 1;
        const next = periodAfter(p);
        return (
          p.workStart <= date &&
          date <= p.workEnd &&
          length >= 13 &&
          length <= 16 &&
          next.workStart === addDays(p.workEnd, 1) &&
          next.kind !== p.kind
        );
      }),
    );
  });
});

describe("any cut-off days (2–28, pp2 < pp1)", () => {
  const anyDate = fc
    .integer({ min: 0, max: daysBetween(d("2020-01-01"), d("2035-12-31")) })
    .map((n) => addDays(isoDate(2020, 1, 1), n));
  const anyCuts = fc
    .integer({ min: 2, max: 27 })
    .chain((pp2StartDay) =>
      fc
        .integer({ min: pp2StartDay + 1, max: 28 })
        .map((pp1StartDay) => ({ pp1StartDay, pp2StartDay })),
    );

  it("every date is in exactly one contiguous period of 1–31 days (fits migration 0016)", () => {
    fc.assert(
      fc.property(anyDate, anyCuts, (date, cuts) => {
        const p = periodForDate(date, cuts);
        const length = daysBetween(p.workStart, p.workEnd) + 1;
        const next = periodAfter(p, cuts);
        return (
          p.workStart <= date &&
          date <= p.workEnd &&
          length >= 1 &&
          length <= 31 &&
          next.workStart === addDays(p.workEnd, 1) &&
          next.kind !== p.kind
        );
      }),
    );
  });
});

describe("cfdiRangeForPeriod", () => {
  it("depends only on the kind and the pay month, not on the cut-off days", () => {
    const pp1 = periodForDate(d("2026-10-25"), { pp1StartDay: 25, pp2StartDay: 10 });
    expect(cfdiRangeForPeriod(pp1)).toEqual({ cfdiFrom: "2026-11-01", cfdiTo: "2026-11-15" });
    expect(cfdiRangeForPeriod({ kind: "pp2", expectedPayDate: d("2028-02-29") })).toEqual({
      cfdiFrom: "2028-02-16",
      cfdiTo: "2028-02-29",
    });
  });
});
