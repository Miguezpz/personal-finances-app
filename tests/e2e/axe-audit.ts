/**
 * axe-core audit shared by the a11y sweep (T152) and feature specs (spec 016): no serious or
 * critical WCAG 2.1 A/AA violations once animations have settled.
 */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures";

export async function audit(page: Page, where: string) {
  // Let enter transitions (dialogs, sheets) finish: axe would sample half-faded colors. Checked
  // twice, 150 ms apart: a lazily mounted dialog can start a transition (e.g. a button turning
  // enabled once its data is read) right after the first check.
  const settledAnimations = () =>
    page.waitForFunction(() =>
      document.getAnimations().every(
        (a) =>
          // Scroll-driven animations (the header title, spec 012) never finish: skip them.
          !(a.timeline instanceof DocumentTimeline) ||
          a.playState !== "running" ||
          a.effect?.getTiming().iterations === Infinity,
      ),
    );
  await settledAnimations();
  await page.waitForTimeout(150);
  await settledAnimations();
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // The Next.js dev-tools badge is not part of the app.
    .exclude("nextjs-portal")
    .analyze();
  const serious = violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map(
      (v) =>
        `${v.id} (${v.impact}): ${v.nodes
          .map((n) => n.target.join(" "))
          .slice(0, 3)
          .join(", ")}`,
    );
  expect(serious, `axe on ${where}`).toEqual([]);
}
