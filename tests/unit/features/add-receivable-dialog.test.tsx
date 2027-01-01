/**
 * Spec 017 · AddReceivableDialog: loans (US4), editing (US3) and retrying without duplicating the
 * person (US5).
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/data/query-keys";
import { cents } from "@/domain/money";
import type { FinanceSnapshot, Receivable } from "@/domain/types";
import { AddReceivableDialog } from "@/features/receivables/AddReceivableDialog";
import { useUi } from "@/store/ui";
import {
  d,
  emptySnapshot,
  makeCard,
  makeInstallment,
  makePayment,
  makeReceivable,
  testId,
} from "../../utils/fixtures";
import { createMemoryProvider } from "../../utils/memory-provider";
import { createTestQueryClient, renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2027-01-20" }));

const ana = { id: testId(), name: "Ana" };
const card = makeCard({ name: "Gold" });
const phone = makeReceivable({
  debtorId: ana.id,
  cardAccountId: card.id,
  total: cents(100_000),
  termMonths: 1,
});
const stored = makeInstallment({
  receivableId: phone.id,
  amount: cents(100_000),
  dueOn: d("2026-11-01"),
  cardDueOn: d("2026-11-04"),
});
const snapshot = emptySnapshot({
  accounts: [card],
  debtors: [ana],
  receivables: [phone],
  installments: [stored],
  receivablePayments: [makePayment({ receivableId: phone.id, amount: cents(40_000) })],
});

function open(receivable: Receivable | null = null, data: FinanceSnapshot = snapshot) {
  const provider = createMemoryProvider(data);
  // Loaded before mounting, as it is when the dialog opens from the page.
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(queryKeys.snapshot, data);
  renderWithProviders(
    <AddReceivableDialog open onOpenChange={() => {}} receivable={receivable} />,
    { provider, queryClient },
  );
  const type = (label: string | RegExp, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => fireEvent.click(screen.getByTestId("save-receivable"));
  return { provider, type, save };
}

const fillLoan = (type: ReturnType<typeof open>["type"], name: string) => {
  fireEvent.click(screen.getByLabelText("Money lent"));
  type("Name", name);
  type("What it was for", "Car repair");
  type("Total (MXN)", "900");
  type("First collection", "2027-01-31");
};

beforeEach(() => {
  vi.clearAllMocks();
  useUi.setState({ activeDialog: null });
});

describe("AddReceivableDialog", () => {
  it("saves a loan with no card, one payment by default, for the person that already exists", async () => {
    const { provider, type, save } = open();
    fillLoan(type, "  ana ");
    save();
    await waitFor(() => expect(provider.receivables.create).toHaveBeenCalled());
    const [input] = provider.receivables.create.mock.calls[0]!;
    expect(input.receivable).toMatchObject({
      debtorId: ana.id,
      cardAccountId: null,
      termMonths: 1,
      total: 90_000,
    });
    expect(input.installments).toEqual([
      { seq: 1, dueOn: "2027-01-31", cardDueOn: null, amount: 90_000 },
    ]);
    expect(provider.receivables.createDebtor).not.toHaveBeenCalled();
  });

  it("retrying after the purchase failed reuses the person already created", async () => {
    const { provider, type, save } = open();
    provider.receivables.create.mockRejectedValueOnce(new Error("boom"));
    fillLoan(type, "Beto");
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const beto = provider.state.snapshot.debtors.find((x) => x.name === "Beto")!;
    const options = vi.mocked(toast.error).mock.calls[0]![1] as unknown as {
      action: { onClick: () => void };
    };
    options.action.onClick();
    expect(useUi.getState().activeDialog).toMatchObject({
      kind: "receivable",
      draft: { debtorId: beto.id, newDebtorName: "" },
    });
  });

  it("editing only the description keeps the stored dates", async () => {
    const { provider, type, save } = open(phone);
    type("What was bought", "Phone case");
    save();
    await waitFor(() => expect(provider.receivables.update).toHaveBeenCalled());
    expect(provider.receivables.update.mock.calls[0]![1].installments).toEqual([
      { seq: 1, dueOn: "2026-11-01", cardDueOn: "2026-11-04", amount: 100_000 },
    ]);
  });

  it("a total below what was paid is rejected with a message", async () => {
    const { provider, type, save } = open(phone);
    type("Total (MXN)", "399.99");
    save();
    expect(await screen.findByText(/can't be lower than what's already paid/)).toBeVisible();
    expect(provider.receivables.update).not.toHaveBeenCalled();
  });
});
