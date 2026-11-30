/**
 * Spec 016 · Worked time as integer minutes. Hours are typed and shown as HH:MM (the format of
 * time trackers and payroll portals); nothing is ever a float.
 */
import { InvalidMoneyError } from "./errors";
import type { Minutes } from "./work-types";

const HH_MM = /^(\d+)(?::(\d{2}))?$/;

/** "73:19" → 4399. Whole hours ("80") are accepted. null for anything else. */
export function parseHhMm(input: string): Minutes | null {
  const m = HH_MM.exec(input.trim());
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = m[2] === undefined ? 0 : Number(m[2]);
  if (minutes >= 60) return null;
  const total = hours * 60 + minutes;
  return Number.isSafeInteger(total) ? total : null;
}

/** 4399 → "73:19"; −40 → "-0:40". */
export function formatHhMm(minutes: Minutes): string {
  const sign = minutes < 0 ? "-" : "";
  const abs = Math.abs(minutes);
  return `${sign}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
}

/** round(n / d), halves up, for integers n ≥ 0 and d > 0. */
export function roundDiv(n: number, d: number): number {
  if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(d) || d <= 0) {
    throw new InvalidMoneyError(`roundDiv needs integers n ≥ 0 and d > 0, got ${n} / ${d}`);
  }
  return Math.floor((2 * n + d) / (2 * d));
}
