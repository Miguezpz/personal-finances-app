/** Spec 018 · Reading the AI's answer: wrapped, cut off, repeated or wrong. Fictional data. */
import { describe, expect, it } from "vitest";
import { checkStatement } from "@/domain/shared-cards";
import { centsFromAnswer, parseAnswer } from "@/domain/statement-answer";

const HEADER =
  '{"e":"K7Q-1","banco":"Banco Uno","corte":"2026-10-12","limite":"2026-11-01","saldo":1350.50,"cargos":1450.50}';
const ROWS = [
  '{"e":"K7Q-1","f":"2026-08-15","d":"Tienda Demo","m":500.00,"t":"msi","n":2,"de":12}',
  '{"e":"K7Q-1","f":"2026-09-20","d":"Super Ficticio","m":800.50,"t":"compra"}',
  '{"e":"K7Q-1","f":"2026-10-02","d":"Café Ejemplo","m":150.00,"t":"compra"}',
  '{"e":"K7Q-1","f":"2026-10-03","d":"Su Pago Gracias","m":2000.00,"t":"pago"}',
  '{"e":"K7Q-1","f":"2026-10-05","d":"Devolución Super Ficticio","m":100.00,"t":"dev"}',
];
const END = '{"e":"K7Q-1","fin":true,"movs":5}';
const ANSWER = [HEADER, ...ROWS, END].join("\n");

const one = (text: string) => parseAnswer(text).statements[0]!;

describe("parseAnswer", () => {
  it("reads the example of the plan, and it matches the balance", () => {
    const statement = one(ANSWER);
    expect(statement).toMatchObject({
      id: "K7Q-1",
      bank: "Banco Uno",
      cutOffOn: "2026-10-12",
      dueOn: "2026-11-01",
      balance: 135_050,
      complete: true,
      skipped: 0,
    });
    expect(statement.movements.map((m) => m.amount)).toEqual([
      50_000, 80_050, 15_000, -200_000, -10_000,
    ]);
    expect(statement.movements[0]).toMatchObject({ installmentNo: 2, installmentCount: 12 });
    expect(checkStatement(statement)).toEqual({ toSplit: 135_050, result: "match" });
  });

  it.each([
    ["surrounded by prose and fences", "Claro:\n```json\n" + ANSWER + "\n```\nListo."],
    ["inside an array", `[${[HEADER, ...ROWS, END].join(",\n")}]`],
    [
      "with a line wrapped by the terminal",
      ANSWER.replace('"Super Ficticio",', '"Super\n  Ficticio",'),
    ],
  ])("reads it %s", (_name, text) => {
    expect(one(text)).toMatchObject({ complete: true });
    expect(one(text).movements).toHaveLength(5);
  });

  it("flags a cut-off answer, and completes it with the rest", () => {
    const first = [HEADER, ROWS[0], ROWS[1]!.slice(0, 30)].join("\n");
    expect(parseAnswer(first)).toMatchObject({ broken: 1 });
    expect(one(first).complete).toBe(false);
    const rest = [...ROWS.slice(1), END].join("\n");
    expect(one(`${[HEADER, ROWS[0]].join("\n")}\n${rest}`).complete).toBe(true);
  });

  it("restarts a repeated statement and checks the closing count", () => {
    expect(one(`${ANSWER}\n${ANSWER}`).movements).toHaveLength(5);
    expect(one(ANSWER.replace('"movs":5', '"movs":6')).complete).toBe(false);
  });

  it("reads amounts as text, falls back to the cut-off and treats unknown kinds as purchases", () => {
    const row = '{"e":"K7Q-1","f":"ayer","d":"Demo","m":"$1,234.50","t":"otro","n":13,"de":12}';
    expect(one(`${HEADER}\n${row}`).movements).toEqual([
      {
        occurredOn: "2026-10-12",
        description: "Demo",
        kind: "purchase",
        amount: 123_450,
        installmentNo: null,
        installmentCount: null,
      },
    ]);
  });

  it("counts lines without amount or merchant", () => {
    expect(
      one(`${HEADER}\n{"e":"K7Q-1","d":"","m":1}\n{"e":"K7Q-1","d":"x","m":"n/a"}`).skipped,
    ).toBe(2);
    expect(centsFromAnswer(-5)).toBe(500);
    expect(centsFromAnswer(null)).toBeNull();
  });
});
