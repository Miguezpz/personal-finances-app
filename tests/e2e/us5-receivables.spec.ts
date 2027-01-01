/**
 * T103 · US5 end to end (live-en, live-es), spec 017: register a $12,000 MSI purchase at 6 months
 * for a new debtor → 6 installments of $2,000 that sum exactly and are always collected before the
 * card's due date (US5-1/2, SC-006); two payments leave them owing $10,800; settle it, delete a
 * payment, edit the purchase, lend money without a card and delete the purchase. The Safe-to-Spend
 * never moves, nor is any expense created (US5-5, SC-007).
 */
import { todayIn } from "../../src/domain/periods";
import { currentQuincena, expect, test } from "./fixtures";

const TZ = "America/Mexico_City";

test.describe("US5 · receivables (MSI for third parties)", { tag: "@live" }, () => {
  test("schedule, collection and isolation from the personal budget", async ({
    ownerPage: page,
    admin,
    owner,
    userClient,
  }) => {
    const period = currentQuincena(todayIn(TZ, new Date()));
    const received = period.from;
    const { data: ruleId } = await userClient.rpc("save_distribution_rule", {
      p_rule: { effective_from: received, needs_bps: 5000, wants_bps: 5000, investment_bps: 0 },
      p_subrules: [],
    });
    await userClient.rpc("register_income", {
      p_income: {
        label: "Salary",
        amount_cents: 200_000,
        received_on: received,
        funded_period_start: period.start,
        rule_id: ruleId,
      },
      p_allocations: [
        { bucket: "needs", amount_cents: 100_000, period_start: period.start },
        { bucket: "wants", amount_cents: 100_000, period_start: period.start },
      ],
    });
    const { data: card } = await userClient
      .from("accounts")
      .insert({
        kind: "credit_card",
        name: "Test Card",
        cut_off_day: 10,
        payment_due_offset_days: 20,
      })
      .select("id")
      .single();
    const cardId = card?.id as string;

    // Safe-to-Spend before anything third-party happens.
    await page.goto("/dashboard");
    const needs = page.getByTestId("bucket-needs").locator(".money").first();
    const wants = page.getByTestId("bucket-wants").locator(".money").first();
    await expect(wants).toHaveText("$1,000.00");
    const before = { needs: await needs.innerText(), wants: await wants.innerText() };

    // --- Register the purchase ----------------------------------------------------------
    await page.goto("/receivables");
    await page.getByTestId("add-receivable").click();
    await page.locator("#receivable-debtor-name").fill("Ana");
    await page.locator("#receivable-description").fill("Phone");
    await page.locator("#receivable-total").fill("12,000");
    await page.locator("#receivable-term").fill("6");
    await page.locator("#receivable-card").selectOption(cardId);
    await expect(page.getByTestId("schedule-preview").locator("tbody tr")).toHaveCount(6);
    await page.getByTestId("save-receivable").click();

    const rows = page.getByTestId("installment-row");
    await expect(rows).toHaveCount(6);
    await expect(page.getByTestId("debtor-card")).toContainText("$12,000.00");

    await expect
      .poll(async () => {
        const { data } = await admin
          .from("installments")
          .select("seq, amount_cents, due_on, card_due_on")
          .eq("user_id", owner.id)
          .order("seq");
        return data ?? [];
      })
      .toHaveLength(6);
    const { data: installments } = await admin
      .from("installments")
      .select("seq, amount_cents, due_on, card_due_on")
      .eq("user_id", owner.id)
      .order("seq");
    expect(installments?.reduce((s, i) => s + i.amount_cents, 0)).toBe(1_200_000);
    for (const i of installments ?? []) {
      expect(i.amount_cents).toBe(200_000);
      expect(i.due_on < i.card_due_on!).toBe(true);
    }

    // --- Two payments, each one kept in the history -------------------------------------
    const debtorCard = page.getByTestId("debtor-card");
    const payments = page.getByTestId("payment-row");
    const pay = async (amount: string) => {
      await page.getByTestId("record-payment").click();
      await page.locator("#payment-amount").fill(amount);
      await page.getByTestId("save-payment").click();
    };
    await pay("500");
    await expect(payments).toHaveCount(1);
    await pay("700");
    await expect(payments).toHaveCount(2);
    await expect(debtorCard).toContainText("$10,800.00");
    await expect(rows.first()).toHaveAttribute("data-status", "partial");
    await expect
      .poll(async () => {
        const { data } = await admin
          .from("installments")
          .select("collected_cents, status")
          .eq("user_id", owner.id)
          .eq("seq", 1);
        return data?.[0];
      })
      .toEqual({ collected_cents: 120_000, status: "partial" });

    // --- Settle it, then delete that last payment ----------------------------------------
    await page.getByTestId("record-payment").click();
    await page.getByTestId("shortcutAll").click();
    await page.getByTestId("save-payment").click();
    await expect(debtorCard).toHaveCount(0);
    await page.getByTestId("settled").locator("summary").first().click();
    await expect(payments).toHaveCount(3);

    const paidCount = async () => {
      const { count } = await admin
        .from("receivable_payments")
        .select("*", { count: "exact", head: true })
        .eq("user_id", owner.id);
      return count;
    };
    await expect.poll(paidCount).toBe(3);
    // Newest first: the settling payment. Committed once the Undo window closes.
    await page.getByTestId("delete-payment").first().click();
    await expect(debtorCard).toContainText("$10,800.00");
    await expect.poll(paidCount, { timeout: 20_000 }).toBe(2);

    // --- Edit: a smaller total keeps the payments ----------------------------------------
    await page.getByTestId("edit-receivable").click();
    await page.locator("#receivable-total").fill("6,000");
    await page.getByTestId("save-receivable").click();
    await expect(debtorCard).toContainText("$4,800.00");
    await expect(payments).toHaveCount(2);

    // --- Money lent without a card, to the same person -----------------------------------
    await page.getByTestId("add-receivable").click();
    await page.locator('input[type="radio"][value="loan"]').check();
    await page.locator("#receivable-debtor-name").fill("ana");
    await page.locator("#receivable-description").fill("Cash");
    await page.locator("#receivable-total").fill("300");
    await page.locator("#receivable-first-due").fill(period.end);
    await page.getByTestId("save-receivable").click();
    await expect(debtorCard).toHaveCount(1);
    await expect(debtorCard).toContainText("$5,100.00");

    // --- Delete the purchase: its payments go with it ------------------------------------
    await page
      .getByTestId("receivable-card")
      .filter({ hasText: "Phone" })
      .getByTestId("delete-receivable")
      .click();
    await expect(debtorCard).toContainText("$300.00");
    await expect.poll(paidCount, { timeout: 20_000 }).toBe(0);

    // --- The personal budget never moved -------------------------------------------------
    await page.goto("/dashboard");
    await expect(wants).toHaveText(before.wants);
    await expect(needs).toHaveText(before.needs);
    const { count } = await admin
      .from("expenses")
      .select("*", { count: "exact", head: true })
      .eq("user_id", owner.id);
    expect(count).toBe(0);
  });
});
