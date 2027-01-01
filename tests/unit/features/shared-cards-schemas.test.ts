/** Spec 018 · The purchase form and mom's custom part. */
import { describe, expect, it } from "vitest";
import { cents } from "@/domain/money";
import { movementFormSchema, parseMomShare } from "@/features/shared-cards/schemas";

const valid = {
  accountId: "card",
  kind: "purchase",
  description: "  Demo Store ",
  occurredOn: "2026-10-02",
  amount: "1,234.50",
  note: "",
  receivableId: "",
};

describe("movementFormSchema", () => {
  it("trims, turns money into cents and an empty link into null", () => {
    expect(movementFormSchema.parse(valid)).toMatchObject({
      description: "Demo Store",
      amount: 123_450,
      receivableId: null,
    });
  });

  it("signs refunds negative", () => {
    expect(movementFormSchema.parse({ ...valid, kind: "refund" }).amount).toBe(-123_450);
  });

  it.each([
    ["accountId", "", "cardRequired"],
    ["description", " ", "descriptionRequired"],
    ["description", "a".repeat(121), "descriptionTooLong"],
    ["occurredOn", "2026-13-01", "invalidDate"],
    ["amount", "0", "invalidAmount"],
    ["amount", "-5", "invalidAmount"],
    ["note", "a".repeat(201), "noteTooLong"],
  ])("rejects %s = %j", (field, value, message) => {
    const result = movementFormSchema.safeParse({ ...valid, [field]: value });
    expect(result.error?.issues[0]).toMatchObject({ path: [field], message });
  });
});

describe("parseMomShare", () => {
  it("empty means half, and a refund's part is negative", () => {
    expect(parseMomShare(" ", cents(1_000))).toEqual({ share: null });
    expect(parseMomShare("3", cents(1_000))).toEqual({ share: 300 });
    expect(parseMomShare("3", cents(-1_000))).toEqual({ share: -300 });
    expect(parseMomShare("0", cents(-1_000))).toEqual({ share: 0 });
  });

  it("rejects more than the purchase and text", () => {
    expect(parseMomShare("10.01", cents(1_000))).toEqual({ error: "shareTooHigh" });
    expect(parseMomShare("abc", cents(1_000))).toEqual({ error: "invalidAmount" });
  });
});
