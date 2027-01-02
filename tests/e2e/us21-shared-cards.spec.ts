/**
 * Spec 018 · Shared cards. Synthetic data only.
 *  - demo (demo-en, demo-es): the section is not in the navigation and its routes say it isn't
 *    part of the demo.
 *  - live (live-en, live-es): import a text statement, paste an answer with the ids of the
 *    prompt, save, mark everything as mom's, record a transfer; privacy mode hides every amount;
 *    axe finds no serious issue on both pages and a 375 px phone has no horizontal overflow.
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

const STATEMENT = [
  "Banco Uno - estado de cuenta",
  "Fecha de corte 12 OCT 2026",
  "02 OCT Comercio Ficticio Uno 100.00",
  "03 OCT Comercio Ficticio Dos 150.50",
  "Saldo al corte 250.50",
].join("\n");

const answerFor = (id: string) =>
  [
    { e: id, banco: "Banco Uno", corte: "2026-10-12", limite: "2026-11-01", saldo: 250.5 },
    { e: id, f: "2026-10-02", d: "Comercio Ficticio Uno", m: 100, t: "compra" },
    { e: id, f: "2026-10-03", d: "Comercio Ficticio Dos", m: 150.5, t: "compra" },
    { e: id, fin: true, movs: 2 },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n");

test.describe("Spec 018 · Shared cards (demo)", { tag: "@demo" }, () => {
  test("the section is hidden and its routes are unavailable", async ({ page }, testInfo) => {
    const m = MESSAGES[localeOf(testInfo.project.metadata)];
    await page.goto("/dashboard");
    await expect(page.locator(`aside nav a[href="/shared-cards"]`)).toHaveCount(0);
    for (const route of ["/shared-cards", "/shared-cards/import"]) {
      await page.goto(route);
      await expect(page.getByTestId("shared-not-available"), route).toContainText(
        m.sharedCards.notAvailable,
      );
    }
  });
});

test.describe("Spec 018 · Shared cards (live)", { tag: "@live" }, () => {
  test("from a statement to what mom transferred", async ({
    ownerPage: page,
    userClient,
  }, testInfo) => {
    const m = MESSAGES[localeOf(testInfo.project.metadata)];
    const { error } = await userClient.from("accounts").insert({
      kind: "credit_card",
      name: "Banco Uno",
      cut_off_day: 12,
      payment_due_offset_days: 20,
    });
    expect(error).toBeNull();

    await page.goto("/shared-cards/import");
    await page.getByTestId("statement-files").setInputFiles({
      name: "banco-uno.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(STATEMENT),
    });
    const preview = page.getByTestId("prompt-preview");
    await expect(preview).toContainText("<<<INICIO ");
    const id = /<<<INICIO ([A-Z0-9]+-\d+)>>>/.exec((await preview.textContent()) ?? "")?.[1];
    expect(id).toBeDefined();

    await page.getByRole("textbox", { name: m.sharedCards.answer }).fill(answerFor(id!));
    const review = page.getByTestId("review-statement");
    await expect(review.getByTestId("statement-check")).toHaveText(m.sharedCards.check.match);
    // A made-up bank: the card is never suggested, so it's chosen by hand.
    await review.getByLabel(m.sharedCards.card).selectOption({ label: "Banco Uno" });
    await page.getByTestId("save-matching").click();
    await page.getByRole("link", { name: m.sharedCards.goToSharedCards }).click();

    await expect(page.getByTestId("shared-movement")).toHaveCount(2);
    await page.getByRole("button", { name: m.sharedCards.allMom }).click();
    await expect(page.getByTestId("summary-owed")).toContainText("250.50");

    await page.getByRole("button", { name: m.sharedCards.otherAmount }).click();
    await page.locator("#shared-payment-amount").fill("200");
    await page.getByTestId("save-shared-payment").click();
    await expect(page.getByTestId("summary-pending")).toContainText("50.50");
    await page.reload();
    await expect(page.getByTestId("summary-pending")).toContainText("50.50");

    await page.getByTestId("privacy-toggle").click();
    const text = await page.locator("main").innerText();
    expect(READABLE_AMOUNT.exec(text)?.[0] ?? null).toBeNull();
    await page.getByTestId("privacy-toggle").click();

    await audit(page, "/shared-cards");
    await page.goto("/shared-cards/import");
    await audit(page, "/shared-cards/import");
    await page.setViewportSize({ width: 375, height: 812 });
    for (const route of ["/shared-cards", "/shared-cards/import"]) {
      await page.goto(route);
      await expect(
        page.getByTestId(route === "/shared-cards" ? "summary-owed" : "statement-files"),
      ).toBeAttached();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${route} overflow`).toBeLessThanOrEqual(0);
    }
  });
});
