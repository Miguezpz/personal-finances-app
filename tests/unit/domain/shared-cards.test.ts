/** Spec 018 · Splitting, suggestions, Receivables links, statement check and re-import. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cents } from "@/domain/money";
import {
  checkStatement,
  halfOf,
  matchReceivable,
  merchantKey,
  mergeStatement,
  momShareOf,
  monthSummary,
  ownerSuggestions,
} from "@/domain/shared-cards";
import type { DraftMovement, SharedMovement, SharedPayment } from "@/domain/shared-cards-types";
import type { Uuid } from "@/domain/types";
import { d, makeInstallment, makeReceivable } from "../../utils/fixtures";

const id = (v: string) => v as Uuid;

const draft = (over: Partial<DraftMovement> = {}): DraftMovement => ({
  occurredOn: d("2026-09-20"),
  description: "Super Ficticio",
  kind: "purchase",
  amount: cents(10_000),
  installmentNo: null,
  installmentCount: null,
  ...over,
});

let seq = 0;
const row = (over: Partial<SharedMovement> = {}): SharedMovement => ({
  ...draft(),
  id: id(`m${++seq}`),
  statementId: id("s1"),
  position: 0,
  owner: null,
  suggested: false,
  momShare: null,
  note: "",
  manual: false,
  hidden: false,
  receivableId: null,
  ...over,
});

const paid = (amount: number): SharedPayment => ({
  id: id(`p${++seq}`),
  month: d("2026-10-01"),
  paidOn: d("2026-10-20"),
  amount: cents(amount),
  note: "",
});

describe("mom's part", () => {
  it("halves toward zero: the odd cent is the owner's", () => {
    expect([101, -101, 1].map((v) => halfOf(cents(v)))).toEqual([50, -50, 0]);
  });

  it("uses the custom part and subtracts mom's refunds", () => {
    expect(momShareOf(row({ owner: "shared", momShare: cents(3_000) }))).toBe(3_000);
    expect(momShareOf(row({ owner: "mom", kind: "refund", amount: cents(-500) }))).toBe(-500);
    expect(momShareOf(row({ owner: "me" }))).toBe(0);
  });

  it("never counts card payments, deleted rows or what Receivables collects", () => {
    const rows = [
      row({ owner: "mom", kind: "payment", amount: cents(-10_000) }),
      row({ owner: "mom", hidden: true }),
      row({ owner: "mom", receivableId: id("r1") }),
    ];
    expect(rows.map(momShareOf)).toEqual([0, 0, 0]);
    expect(monthSummary(rows, [])).toMatchObject({ owed: 0, toReview: 0 });
  });

  it("with her part plus the owner's always equals the amount", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }), (amount) => {
        const mom = momShareOf(row({ owner: "shared", amount: cents(amount) }));
        const mine = amount - mom;
        expect(mom + mine).toBe(amount);
        expect(Math.abs(mine - mom)).toBeLessThanOrEqual(1);
      }),
    );
  });
});

describe("monthSummary", () => {
  const rows = [row({ owner: "mom" }), row({ owner: "mom", suggested: true }), row()];

  it("counts suggestions and partial payments", () => {
    expect(monthSummary(rows, [paid(5_000), paid(1_000)])).toEqual({
      owed: 20_000,
      paid: 6_000,
      pending: 14_000,
      toReview: 1,
      suggested: 1,
    });
  });

  it("goes negative when she paid too much", () => {
    expect(monthSummary(rows, [paid(25_000)]).pending).toBe(-5_000);
  });
});

describe("suggestions", () => {
  it("builds the merchant key without accents, legal suffixes or numbers", () => {
    expect(merchantKey("Café Ejemplo S.A. de C.V. 00123")).toBe("CAFE EJEMPLO");
    expect(merchantKey("12345 99")).toBe("");
  });

  it("suggests only when the merchant was always the same person's", () => {
    const suggest = ownerSuggestions([
      row({ description: "Cafe Uno", owner: "mom" }),
      row({ description: "CAFÉ UNO 22", owner: "mom" }),
      row({ description: "Tienda Dos", owner: "mom" }),
      row({ description: "Tienda Dos", owner: "me" }),
      row({ description: "Gas Tres", owner: "me", suggested: true }),
    ]);
    expect(suggest("cafe uno")).toBe("mom");
    expect(suggest("Tienda Dos")).toBeNull();
    expect(suggest("Gas Tres")).toBeNull();
  });
});

describe("matchReceivable", () => {
  const card = id("card-1");
  const msi = makeReceivable({ id: id("r12"), cardAccountId: card, termMonths: 12 });
  const rows = [makeInstallment({ receivableId: msi.id, amount: cents(50_050) })];
  const monthly = draft({
    kind: "installment",
    amount: cents(50_000),
    installmentNo: 2,
    installmentCount: 12,
  });
  const once = makeReceivable({
    id: id("r1"),
    cardAccountId: card,
    termMonths: 1,
    total: cents(10_000),
    purchaseDate: d("2026-09-12"),
  });

  it("links an installment within the rounding tolerance", () => {
    expect(matchReceivable(monthly, card, [msi], rows)).toBe("r12");
  });

  it("doesn't link another card, two candidates or a purchase 8 days apart", () => {
    expect(matchReceivable(monthly, id("card-2"), [msi], rows)).toBeNull();
    const twin = { ...msi, id: id("r13") };
    expect(
      matchReceivable(
        monthly,
        card,
        [msi, twin],
        [...rows, { ...rows[0]!, receivableId: twin.id }],
      ),
    ).toBeNull();
    expect(matchReceivable(draft(), card, [once], [])).toBeNull();
    expect(matchReceivable(draft({ occurredOn: d("2026-09-19") }), card, [once], [])).toBe("r1");
  });
});

describe("checkStatement", () => {
  const movements = [
    draft({ amount: cents(145_050) }),
    draft({ kind: "refund", amount: cents(-10_000) }),
    draft({ kind: "payment", amount: cents(-200_000) }),
  ];
  const check = (balance: number | null, charges: number | null) =>
    checkStatement({
      movements,
      balance: balance === null ? null : cents(balance),
      charges: charges === null ? null : cents(charges),
    });

  it("matches by balance, gross charges or net charges", () => {
    expect(check(135_050, null)).toEqual({ toSplit: 135_050, result: "match" });
    expect(check(null, 145_050).result).toBe("match");
    expect(check(999, 135_050).result).toBe("match");
  });

  it("tells a missing total from a mismatch", () => {
    expect(check(null, null).result).toBe("noTotals");
    expect(check(999, null).result).toBe("mismatch");
  });
});

describe("mergeStatement", () => {
  const merge = (
    drafts: DraftMovement[],
    previous: SharedMovement[],
    over: Partial<Parameters<typeof mergeStatement>[0]> = {},
  ) =>
    mergeStatement({
      drafts,
      previous,
      usedBy: "both",
      suggest: () => null,
      receivableOf: () => null,
      ...over,
    });

  it("keeps owner, custom part, note and deletion", () => {
    const old = [
      row({ owner: "shared", momShare: cents(2_000), note: "half" }),
      row({ description: "Otro", amount: cents(700), hidden: true }),
    ];
    const { movements, lost } = merge(
      [draft(), draft({ description: "Otro", amount: cents(700) })],
      old,
    );
    expect(movements[0]).toMatchObject({ owner: "shared", momShare: 2_000, note: "half" });
    expect(movements[1]).toMatchObject({ hidden: true });
    expect(lost).toBe(0);
  });

  it("keeps two marks among three identical purchases", () => {
    const { movements } = merge(
      [draft(), draft(), draft()],
      [row({ owner: "mom" }), row({ owner: "me" })],
    );
    expect(movements.map((m) => m.owner)).toEqual(["mom", "me", null]);
  });

  it("matches a renamed merchant by date and amount, keeping the old name", () => {
    const { movements } = merge([draft({ description: "SPR FICT MX" })], [row({ owner: "mom" })]);
    expect(movements[0]).toMatchObject({ owner: "mom", description: "Super Ficticio" });
  });

  it("doesn't duplicate a purchase added by hand and keeps the others", () => {
    const old = [
      row({ owner: "mom", manual: true }),
      row({ owner: "me", manual: true, amount: cents(300) }),
    ];
    const { movements } = merge([draft()], old);
    expect(movements).toHaveLength(2);
    expect(movements[0]).toMatchObject({ owner: "mom", manual: false });
    expect(movements[1]).toMatchObject({ amount: 300, manual: true });
  });

  it("doesn't bring back a link the owner removed", () => {
    const { movements } = merge([draft()], [row({ owner: "me" })], {
      receivableOf: () => id("r1"),
    });
    expect(movements[0]).toMatchObject({ owner: "me", receivableId: null });
  });

  it("links, suggests and applies the card use to new rows only", () => {
    const linked = merge([draft()], [], { receivableOf: () => id("r1") });
    expect(linked.movements[0]).toMatchObject({ receivableId: "r1", owner: null });
    const suggested = merge([draft()], [], { suggest: () => "mom" });
    expect(suggested.movements[0]).toMatchObject({ owner: "mom", suggested: true });
    const hers = merge([draft(), draft({ kind: "payment", amount: cents(-1) })], [], {
      usedBy: "mom",
    });
    expect(hers.movements.map((m) => m.owner)).toEqual(["mom", null]);
  });

  it("counts the confirmed marks that aren't in the new file", () => {
    const old = [
      row({ amount: cents(1), owner: "mom" }),
      row({ amount: cents(2), owner: "mom", suggested: true }),
      row({ amount: cents(3), hidden: true, owner: "me" }),
    ];
    expect(merge([draft()], old).lost).toBe(1);
  });
});
