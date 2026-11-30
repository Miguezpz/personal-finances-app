/**
 * Spec 016 · Work section (pay verifier). Synthetic numbers only.
 *  - demo (demo-en, demo-es): the section is not in the navigation and its routes say it isn't
 *    part of the demo.
 *  - live (live-en, live-es): set up the job and a $60.00/h rate, record a period with 80:00 hours,
 *    a $4,760.00 CFDI and a $4,500.00 deposit, and see "check hours" + "check deposit"; privacy
 *    mode hides every amount on the page; axe finds no serious issue on /work and /settings/work,
 *    a 375 px phone has no horizontal overflow, deleting a period can be undone, and removing a
 *    rate asks first.
 */
import en from "../../src/i18n/messages/en.json";
import es from "../../src/i18n/messages/es.json";
import type { Locale } from "../../src/domain/types";
import { READABLE_AMOUNT } from "./app-routes";
import { audit } from "./axe-audit";
import { expect, test } from "./fixtures";

const MESSAGES = { en, es } as const;
const localeOf = (metadata: unknown) =>
  ((metadata as { locale?: Locale }).locale ?? "en") as Locale;

test.describe("Spec 016 · Work (demo)", { tag: "@demo" }, () => {
  test("Work is hidden and its routes are unavailable", async ({ page }, testInfo) => {
    const m = MESSAGES[localeOf(testInfo.project.metadata)];
    await page.goto("/dashboard");
    await expect(page.locator(`aside nav a[href="/work"]`)).toHaveCount(0);
    for (const route of ["/work", "/settings/work"]) {
      await page.goto(route);
      await expect(page.getByTestId("work-not-available"), route).toHaveText(m.work.notAvailable);
    }
    await page.goto("/settings");
    await expect(page.locator(`a[href="/settings/work"]`)).toHaveCount(0);
  });
});

test.describe("Spec 016 · Work (live)", { tag: "@live" }, () => {
  test("a period short on hours and deposit shows both flags", async ({
    ownerPage: page,
  }, testInfo) => {
    const m = MESSAGES[localeOf(testInfo.project.metadata)];

    await page.goto("/settings/work");
    await page.locator("#employer-name").fill("Acme");
    await page.getByTestId("save-employer").click();
    await expect(page.getByTestId("work-rates")).toBeVisible();

    await page.getByTestId("work-rates-add").click();
    await page.locator("#rate-position").fill("Agent");
    await page.locator("#rate-amount").fill("60.00");
    await page.locator("#rate-from").fill("2025-01-01");
    await page.getByTestId("work-rate-form-save").click();
    await expect(page.getByTestId("work-rates")).toContainText("Agent");

    await page.goto("/work");
    await page.getByTestId("add-work-period").click();
    await page.locator("#work-worked-date").fill("2026-10-08");
    await page.locator("#work-hours").fill("80:00");
    await page.locator("#work-deposited").fill("4500");
    await page.locator("#work-paid-on").fill("2026-10-30");
    await page.locator("#work-cfdi").fill("4760");
    await page.getByTestId("save-work-period").click();

    const card = page.getByTestId("work-period");
    await expect(card.getByTestId("flag-hours_mismatch")).toHaveText(m.work.flags.hours_mismatch);
    await expect(card.getByTestId("flag-deposit_mismatch")).toHaveText(
      m.work.flags.deposit_mismatch,
    );
    await expect(card.getByTestId("paid-hours")).toContainText("79:20");

    await page.getByTestId("privacy-toggle").click();
    const text = await page.locator("main").innerText();
    expect(READABLE_AMOUNT.exec(text)?.[0] ?? null).toBeNull();
    await page.getByTestId("privacy-toggle").click();

    // Accessibility on both pages, and a phone without horizontal overflow.
    await audit(page, "/work");
    await page.goto("/settings/work");
    await audit(page, "/settings/work");
    await page.setViewportSize({ width: 375, height: 812 });
    for (const route of ["/work", "/settings/work"]) {
      await page.goto(route);
      await expect(
        page.getByTestId(route === "/work" ? "work-period" : "work-rates"),
      ).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${route} overflow`).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    // Deleting a period hides it and Undo brings it back.
    await page.goto("/work");
    await page.getByRole("button", { name: m.work.deletePeriod }).click();
    await expect(page.getByTestId("work-period")).toHaveCount(0);
    await page.locator("[data-sonner-toast]").getByRole("button", { name: m.common.undo }).click();
    await expect(page.getByTestId("work-period")).toHaveCount(1);

    // Removing a rate asks first; cancelling keeps it.
    await page.goto("/settings/work");
    await page
      .getByTestId("work-rates")
      .getByRole("button", { name: m.work.removeItem.replace("{name}", "Agent") })
      .click();
    await expect(page.getByTestId("confirm-remove")).toBeVisible();
    await page.getByRole("button", { name: m.common.cancel }).click();
    await expect(page.getByTestId("work-rates")).toContainText("Agent");
  });
});
