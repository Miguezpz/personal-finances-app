/** Spec 018 · Reads the AI's answer. It's untrusted text: everything is validated here. Pure. */
import { isIsoDate } from "./dates";
import { cents, ZERO_CENTS } from "./money";
import type { DraftMovement, MovementKind } from "./shared-cards-types";
import type { Cents, IsoDate } from "./types";

export interface AnswerStatement {
  id: string;
  bank: string;
  cutOffOn: IsoDate | null;
  dueOn: IsoDate | null;
  balance: Cents | null;
  charges: Cents | null;
  movements: DraftMovement[];
  /** Movement lines without a usable amount or description. */
  skipped: number;
  /** It has its header and its closing line, and the closing count matches. */
  complete: boolean;
}

const KINDS: Record<string, MovementKind> = {
  compra: "purchase",
  msi: "installment",
  cargo: "fee",
  dev: "refund",
  pago: "payment",
};

/**
 * Top-level {...} objects of a text, whatever surrounds them: code fences, brackets, commas, prose
 * or line breaks added by a terminal.
 */
export function jsonObjectsIn(text: string): { objects: unknown[]; broken: number } {
  const objects: unknown[] = [];
  let broken = 0;
  let depth = 0;
  let start = 0;
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"' && depth > 0) inString = true;
    else if (c === "{") {
      if (depth++ === 0) start = i;
    } else if (c === "}" && depth > 0 && --depth === 0) {
      try {
        objects.push(JSON.parse(text.slice(start, i + 1).replace(/\s*\r?\n\s*/g, " ")));
      } catch {
        broken++;
      }
    }
  }
  return { objects, broken: broken + (depth > 0 ? 1 : 0) };
}

/** 1234.5, "1,234.50" or "$1,234.50" → 123450, without sign. null when it isn't an amount. */
export function centsFromAnswer(value: unknown): Cents | null {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? Math.abs(value).toFixed(2)
      : typeof value === "string"
        ? value.replace(/[$\s,-]|MXN/gi, "")
        : "";
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text);
  return m ? cents(Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"))) : null;
}

const dateOr = <T>(value: unknown, fallback: T) => (isIsoDate(value) ? value : fallback);
const textOf = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

function movementOf(row: Record<string, unknown>, cutOffOn: IsoDate | null): DraftMovement | null {
  const description = textOf(row.d, 120);
  const value = centsFromAnswer(row.m);
  const occurredOn = dateOr(row.f, cutOffOn);
  if (!description || value === null || value === ZERO_CENTS || !occurredOn) return null;
  const kind = KINDS[String(row.t)] ?? "purchase";
  const no = Number(row.n);
  const count = Number(row.de);
  const hasTerm =
    Number.isInteger(no) && Number.isInteger(count) && no >= 1 && no <= count && count <= 120;
  return {
    occurredOn,
    description,
    kind,
    amount: kind === "refund" || kind === "payment" ? cents(-value) : value,
    installmentNo: hasTerm ? no : null,
    installmentCount: hasTerm ? count : null,
  };
}

/**
 * Parses one or more pasted answers joined together. A repeated header restarts its statement (the
 * owner asked again); lines without a new header continue it (the AI was cut off and went on).
 */
export function parseAnswer(text: string): { statements: AnswerStatement[]; broken: number } {
  const { objects, broken } = jsonObjectsIn(text);
  const byId = new Map<string, AnswerStatement>();
  const lines = new Map<string, number>();
  for (const value of objects) {
    const row = value as Record<string, unknown>;
    const id = textOf(row.e, 20);
    if (!id) continue;
    if ("corte" in row || "banco" in row) {
      byId.set(id, {
        id,
        bank: textOf(row.banco, 60),
        cutOffOn: dateOr(row.corte, null),
        dueOn: dateOr(row.limite, null),
        balance: centsFromAnswer(row.saldo),
        charges: centsFromAnswer(row.cargos),
        movements: [],
        skipped: 0,
        complete: false,
      });
      lines.set(id, 0);
      continue;
    }
    const statement = byId.get(id);
    if (!statement) continue;
    if (row.fin === true) {
      statement.complete = row.movs === lines.get(id);
      continue;
    }
    lines.set(id, (lines.get(id) ?? 0) + 1);
    const movement = movementOf(row, statement.cutOffOn);
    if (movement) statement.movements.push(movement);
    else statement.skipped++;
  }
  return { statements: [...byId.values()], broken };
}
