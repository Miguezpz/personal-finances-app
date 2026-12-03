/**
 * Neon dark ↔ Neon light: the header button toggles the theme, the choice survives a reload and is applied before
 * the app hydrates (no dark flash on a light reload). Desktop viewport: on phones the button lives in the
 * Appearance sheet.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

test.use({ viewport: { width: 1280, height: 800 } });

const isDark = (page: Page) =>
  page.evaluate(() => document.documentElement.classList.contains("dark"));

test.describe("Theme", { tag: "@demo" }, () => {
  test("starts dark, toggles to light, and stays light after a reload", async ({ page }) => {
    await page.goto("/dashboard");
    expect(await isDark(page)).toBe(true);

    const toggle = page.locator("header").getByTestId("theme-toggle");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(await isDark(page)).toBe(false);
    await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute(
      "content",
      "#F5F5F0",
    );

    // Before any app script runs, the boot script must already have dropped .dark.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __darkAtLoad: boolean }).__darkAtLoad =
          document.documentElement.classList.contains("dark");
      });
    });
    await page.reload();
    expect(
      await page.evaluate(() => (window as unknown as { __darkAtLoad: boolean }).__darkAtLoad),
    ).toBe(false);
    await expect(page.locator("header").getByTestId("theme-toggle")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.locator("header").getByTestId("theme-toggle").click();
    expect(await isDark(page)).toBe(true);
  });
});
