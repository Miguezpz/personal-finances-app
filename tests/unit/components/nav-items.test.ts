import { describe, expect, it } from "vitest";
import {
  isSecondaryRoute,
  MOBILE_BAR_ITEMS,
  navGroupsFor,
  secondaryNavGroupsFor,
} from "@/components/layout/nav-items";

const LIVE = { work: true, sharedCards: true };
const DEMO = { work: false, sharedCards: false };

describe("nav-items (spec 008)", () => {
  it("groups the destinations in the agreed order", () => {
    expect(navGroupsFor(LIVE).map((g) => [g.id, g.items.map((i) => i.href)])).toEqual([
      ["main", ["/dashboard", "/expenses", "/income", "/credit"]],
      ["plan", ["/recurring", "/goals"]],
      ["debts", ["/receivables", "/shared-cards"]],
      ["insights", ["/ledger", "/net-worth", "/work"]],
      ["footer", ["/settings"]],
    ]);
  });

  it("hides Work without the capability (spec 016: not in the demo)", () => {
    const hrefs = (groups: ReturnType<typeof navGroupsFor>) =>
      groups.flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(navGroupsFor(DEMO))).not.toContain("/work");
    expect(hrefs(secondaryNavGroupsFor(DEMO))).not.toContain("/work");
    // Spec 018: same for the shared cards section.
    expect(hrefs(navGroupsFor(DEMO))).not.toContain("/shared-cards");
  });

  it("puts Home, Expenses and Credit in the bottom bar", () => {
    expect(MOBILE_BAR_ITEMS.map((i) => i.href)).toEqual(["/dashboard", "/expenses", "/credit"]);
  });

  it("lists every other destination in the More panel, Income under main", () => {
    expect(secondaryNavGroupsFor(LIVE).map((g) => [g.id, g.items.map((i) => i.href)])).toEqual([
      ["main", ["/income"]],
      ["plan", ["/recurring", "/goals"]],
      ["debts", ["/receivables", "/shared-cards"]],
      ["insights", ["/ledger", "/net-worth", "/work"]],
      ["footer", ["/settings"]],
    ]);
  });

  it.each([
    ["/goals", true],
    ["/settings/rules", true],
    ["/income", true],
    ["/expenses", false],
    ["/credit", false],
    ["/dashboard", false],
    ["/expenses-archive", true],
  ])("isSecondaryRoute(%s) = %s", (path, expected) => {
    expect(isSecondaryRoute(path)).toBe(expected);
  });
});
