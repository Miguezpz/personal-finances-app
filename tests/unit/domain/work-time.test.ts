/** Spec 016 · HH:MM ↔ integer minutes, and integer rounding (half up). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatHhMm, parseHhMm, roundDiv } from "@/domain/work-time";

describe("parseHhMm", () => {
  it("reads hours and minutes as integer minutes", () => {
    expect(parseHhMm("73:19")).toBe(4399);
    expect(parseHhMm("0:00")).toBe(0);
    expect(parseHhMm(" 8:30 ")).toBe(510);
    expect(parseHhMm("103:41")).toBe(6221);
  });

  it("accepts whole hours without minutes", () => {
    expect(parseHhMm("80")).toBe(4800);
  });

  it("rejects minutes ≥ 60, negatives, empty and text", () => {
    for (const bad of ["", "  ", "8:60", "-1:00", "1:-5", "abc", "8:5", "8:", ":30", "1.5"]) {
      expect(parseHhMm(bad), bad).toBeNull();
    }
  });
});

describe("formatHhMm", () => {
  it("pads minutes and keeps the sign", () => {
    expect(formatHhMm(4399)).toBe("73:19");
    expect(formatHhMm(0)).toBe("0:00");
    expect(formatHhMm(-40)).toBe("-0:40");
    expect(formatHhMm(-59)).toBe("-0:59");
  });

  it("round-trips with parseHhMm", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 99_999 }), (m) => parseHhMm(formatHhMm(m)) === m),
    );
  });
});

describe("roundDiv", () => {
  it("rounds half up", () => {
    expect(roundDiv(5, 2)).toBe(3);
    expect(roundDiv(4, 2)).toBe(2);
    expect(roundDiv(29, 60)).toBe(0);
    expect(roundDiv(30, 60)).toBe(1);
    // 4321 min × 5777 ¢/h / 60 = 416,040.28 ¢ → 416,040 ¢
    expect(roundDiv(4321 * 5777, 60)).toBe(416_040);
  });

  it("rejects non-integers, negative numerators and non-positive divisors", () => {
    expect(() => roundDiv(1.5, 2)).toThrow();
    expect(() => roundDiv(-1, 2)).toThrow();
    expect(() => roundDiv(1, 0)).toThrow();
  });
});
