/** Spec 017 · payment form and purchase/loan form rules (the maximum is checked in the dialog). */
import { describe, expect, it } from "vitest";
import { paymentFormSchema, receivableFormSchema } from "@/features/receivables/schemas";

const payment = { amount: "500", paidOn: "2027-01-03", note: "  cash  ", receivableId: "" };

const errorsOf = (r: { success: boolean; error?: { issues: Array<{ message: string }> } }) =>
  r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);

describe("paymentFormSchema", () => {
  it("parses the amount to cents and trims the note", () => {
    expect(paymentFormSchema.parse(payment)).toMatchObject({ amount: 50_000, note: "cash" });
  });

  it("rejects a zero amount, a bad date and a long note", () => {
    const parsed = (o: Partial<typeof payment>) =>
      errorsOf(paymentFormSchema.safeParse({ ...payment, ...o }));
    expect(parsed({ amount: "0" })).toEqual(["invalidAmount"]);
    expect(parsed({ paidOn: "2027-02-30" })).toEqual(["invalidDate"]);
    expect(parsed({ note: "x".repeat(201) })).toEqual(["noteTooLong"]);
  });
});

describe("receivableFormSchema (card or loan)", () => {
  const base = {
    kind: "card",
    debtorId: "",
    newDebtorName: "Ana",
    description: "Phone",
    total: "100",
    termMonths: "1",
    cardAccountId: "",
    purchaseDate: "2027-01-03",
    firstDueOn: "",
  };
  const parse = (o: Record<string, string>) => receivableFormSchema.safeParse({ ...base, ...o });

  it("a card purchase needs a card", () => {
    expect(errorsOf(parse({}))).toEqual(["cardRequired"]);
    expect(parse({ cardAccountId: "abc" }).data?.cardAccountId).toBe("abc");
  });

  it("a loan needs a first collection date and never keeps a card", () => {
    expect(errorsOf(parse({ kind: "loan" }))).toEqual(["invalidDate"]);
    const loan = parse({ kind: "loan", cardAccountId: "abc", firstDueOn: "2027-02-15" });
    expect(loan.data).toMatchObject({ cardAccountId: null, firstDueOn: "2027-02-15" });
  });
});
