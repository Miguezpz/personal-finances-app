/**
 * Spec 017 · PaymentDialog (US1): shortcuts fill the amount, the preview says what it covers, an
 * amount over the debt saves nothing, one payment over two purchases shares a groupId, and "Retry"
 * reopens with what was typed.
 */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "@/data/query-keys";
import { cents } from "@/domain/money";
import { PaymentDialog } from "@/features/receivables/PaymentDialog";
import { useUi } from "@/store/ui";
import {
  d,
  emptySnapshot,
  makeCard,
  makeInstallment,
  makeReceivable,
  testId,
} from "../../utils/fixtures";
import { createMemoryProvider } from "../../utils/memory-provider";
import { createTestQueryClient, renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/use-today", () => ({ useToday: () => "2027-01-20" }));

const ana = { id: testId(), name: "Ana" };
const card = makeCard({ name: "Gold" });
const laptop = makeReceivable({
  debtorId: ana.id,
  cardAccountId: card.id,
  description: "Laptop",
  total: cents(200_000),
  termMonths: 2,
});
const loan = makeReceivable({
  debtorId: ana.id,
  cardAccountId: null,
  description: "Loan",
  total: cents(50_000),
  termMonths: 1,
});
const snapshot = emptySnapshot({
  accounts: [card],
  debtors: [ana],
  receivables: [laptop, loan],
  installments: [
    makeInstallment({
      receivableId: laptop.id,
      seq: 1,
      dueOn: d("2027-01-15"),
      amount: cents(100_000),
    }),
    makeInstallment({
      receivableId: laptop.id,
      seq: 2,
      dueOn: d("2027-02-15"),
      amount: cents(100_000),
    }),
    makeInstallment({
      receivableId: loan.id,
      dueOn: d("2027-02-01"),
      amount: cents(50_000),
      cardDueOn: null,
    }),
  ],
});

function open(draft?: { amount: string; note: string }) {
  const provider = createMemoryProvider(snapshot);
  // Loaded before mounting, as it is when the dialog opens from the page.
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(queryKeys.snapshot, snapshot);
  renderWithProviders(
    <PaymentDialog open onOpenChange={() => {}} debtorId={ana.id} {...(draft ? { draft } : {})} />,
    { provider, queryClient },
  );
  const amount = () => screen.getByLabelText("Amount");
  const type = (value: string) => fireEvent.change(amount(), { target: { value } });
  const save = () => fireEvent.click(screen.getByTestId("save-payment"));
  return { provider, amount, type, save };
}

beforeEach(() => {
  vi.clearAllMocks();
  useUi.setState({ activeDialog: null });
});

describe("PaymentDialog", () => {
  it("the shortcuts fill overdue, next installment and everything", () => {
    const { amount } = open();
    fireEvent.click(screen.getByTestId("shortcutAll"));
    expect(amount()).toHaveValue("2500.00");
    fireEvent.click(screen.getByTestId("shortcutOverdue"));
    expect(amount()).toHaveValue("1000.00");
    fireEvent.click(screen.getByTestId("shortcutNext"));
    expect(amount()).toHaveValue("1000.00");
  });

  it("previews what it covers and saves one payment across purchases", async () => {
    const { provider, type, save } = open();
    type("1200");
    const preview = screen.getByTestId("payment-preview");
    expect(preview).toHaveTextContent("Laptop #1");
    expect(preview).toHaveTextContent("Loan #1");
    expect(preview).not.toHaveTextContent("Laptop #2");
    save();
    await waitFor(() => expect(provider.receivables.addPayments).toHaveBeenCalled());
    const rows = provider.receivables.addPayments.mock.calls[0]![0];
    expect(rows.map((r) => [r.receivableId, r.amount, r.paidOn])).toEqual([
      [laptop.id, 100_000, "2027-01-20"],
      [loan.id, 20_000, "2027-01-20"],
    ]);
    expect(new Set(rows.map((r) => r.groupId)).size).toBe(1);
    expect(screen.getByRole("dialog")).toHaveTextContent("What belongs to your cards");
  });

  it("over the debt shows the maximum and saves nothing", async () => {
    const { provider, type, save } = open();
    type("2500.01");
    expect(screen.getByText(/The maximum is/)).toBeInTheDocument();
    save();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(provider.receivables.addPayments).not.toHaveBeenCalled();
  });

  it('a failed save offers "Retry" with what was typed', async () => {
    const { provider, save } = open({ amount: "300", note: "cash" });
    provider.receivables.addPayments.mockRejectedValueOnce(new Error("boom"));
    save();
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    const options = vi.mocked(toast.error).mock.calls[0]![1] as unknown as {
      action: { onClick: () => void };
    };
    options.action.onClick();
    expect(useUi.getState().activeDialog).toMatchObject({
      kind: "payment",
      debtorId: ana.id,
      draft: { amount: "300", note: "cash" },
    });
  });
});
