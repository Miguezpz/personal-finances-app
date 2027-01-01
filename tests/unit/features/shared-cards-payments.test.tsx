/** Spec 018 · Transfers, earlier months, the summary in both languages and the backup. */
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import type { DataProvider } from "@/data/provider";
import { cents } from "@/domain/money";
import { sharedCardsToCsvBundle } from "@/domain/shared-cards-csv";
import {
  EMPTY_SHARED_CARDS,
  type SharedCardsData,
  type SharedMovement,
  type SharedPayment,
  type SharedStatement,
} from "@/domain/shared-cards-types";
import type { Account, Uuid } from "@/domain/types";
import { buildBackupFiles } from "@/features/ledger/backup";
import { SharedCardsPage } from "@/features/shared-cards/SharedCardsPage";
import { toast } from "sonner";
import { d, emptySnapshot, makeCard } from "../../utils/fixtures";
import { renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const CARD: Account = makeCard({ id: "c1" as Uuid, name: "Banco Uno" });
const statement = (id: string, month: string) =>
  ({
    id: id as Uuid,
    accountId: CARD.id,
    month: d(month),
    cutOffOn: null,
    importedAt: null,
  }) as SharedStatement;
const movement = (id: string, statementId: string, over: Partial<SharedMovement>) =>
  ({
    id: id as Uuid,
    statementId: statementId as Uuid,
    occurredOn: d("2026-10-02"),
    description: id,
    kind: "purchase",
    amount: cents(15_000),
    installmentNo: null,
    installmentCount: null,
    owner: "mom",
    suggested: false,
    momShare: null,
    note: "",
    manual: false,
    hidden: false,
    receivableId: null,
    ...over,
  }) as SharedMovement;

const DATA: SharedCardsData = {
  ...EMPTY_SHARED_CARDS,
  statements: [statement("s9", "2026-09-01"), statement("s10", "2026-10-01")],
  movements: [
    movement("Vieja", "s9", {}),
    movement("Café Ejemplo", "s10", { owner: "shared" }),
    movement("Tienda Demo", "s10", {
      occurredOn: d("2026-08-15"),
      amount: cents(50_000),
      kind: "installment",
      installmentNo: 2,
      installmentCount: 12,
    }),
    movement("Sin revisar", "s10", { owner: null }),
  ],
};

const writeText = vi.fn(async (text: string) => void text);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});

function live() {
  const base = createMockProvider({ snapshot: emptySnapshot({ accounts: [CARD] }) });
  let n = 0;
  const addPayment = vi.fn(async (p: Omit<SharedPayment, "id">) => ({
    ...p,
    id: `p${++n}` as Uuid,
  }));
  const removePayment = vi.fn(async () => {});
  const provider: DataProvider = {
    ...base,
    capabilities: { canWrite: true, work: false, sharedCards: true },
    sharedCards: { ...base.sharedCards, load: async () => DATA, addPayment, removePayment },
  };
  return { provider, addPayment, removePayment };
}

const summary = (id: "owed" | "paid" | "pending") => screen.getByTestId(`summary-${id}`);

async function render(options: Parameters<typeof renderWithProviders>[1] = {}) {
  const parts = live();
  renderWithProviders(<SharedCardsPage />, { provider: parts.provider, ...options });
  await screen.findByRole("button", { name: "Tienda Demo" });
  return parts;
}

async function record(amount: string) {
  fireEvent.click(screen.getByRole("button", { name: "Record another amount" }));
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: amount } });
  fireEvent.click(screen.getByTestId("save-shared-payment"));
}

describe("transfers", () => {
  it("closes a month with partial payments, and goes in her favor when she pays too much", async () => {
    await render();
    expect(summary("pending")).toHaveTextContent("$575.00");
    await record("500");
    await waitFor(() => expect(summary("pending")).toHaveTextContent("$75.00"));
    await record("100");
    await waitFor(() => expect(summary("pending")).toHaveTextContent("In her favor$25.00"));
    expect(screen.getAllByTestId("shared-payment")).toHaveLength(2);
    expect(screen.getByTestId("mark-transferred")).toBeDisabled();
  });

  it("marks what is left as transferred, says what is unreviewed, and undoes it", async () => {
    const { addPayment, removePayment } = await render();
    fireEvent.click(screen.getByTestId("mark-transferred"));
    await waitFor(() => expect(summary("paid")).toHaveTextContent("$575.00"));
    expect(addPayment).toHaveBeenCalledWith(
      expect.objectContaining({ month: "2026-10-01", amount: 57_500 }),
    );
    const [message, options] = vi.mocked(toast).mock.calls.at(-1)!;
    expect(message).toContain("1 purchase is still to review");
    const action = options?.action as unknown as { onClick: () => void };
    action.onClick();
    await waitFor(() => expect(removePayment).toHaveBeenCalledWith("p1"));
    await waitFor(() => expect(summary("paid")).toHaveTextContent("$0.00"));
  });

  it("points to earlier months with a balance", async () => {
    await render();
    const alert = screen.getByTestId("earlier-months");
    fireEvent.click(screen.getByRole("button", { name: "September 2026" }));
    await screen.findByRole("button", { name: "Vieja" });
    expect(alert).not.toBeInTheDocument();
  });
});

describe("summary to copy", () => {
  const copied = async (name: string) => {
    fireEvent.click(screen.getByRole("button", { name }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    return (writeText.mock.calls[0]?.[0] ?? "").replaceAll(" ", " ");
  };

  it("lists mom's part by card and date, in English", async () => {
    await render();
    expect(await copied("Copy summary")).toBe(
      [
        "Cards, October 2026",
        "",
        "Banco Uno: $575.00",
        "Aug 15  Tienda Demo (2 of 12)  $500.00",
        "Oct 2  Café Ejemplo  $75.00 of $150.00",
        "",
        "Total to transfer: $575.00",
      ].join("\n"),
    );
  });

  it("writes it in Spanish, with what was already transferred", async () => {
    await render({ locale: "es" });
    fireEvent.click(screen.getByTestId("mark-transferred"));
    await waitFor(() => expect(summary("paid")).toHaveTextContent("575"));
    const text = await copied("Copiar resumen");
    expect(text).toContain("(2 de 12)");
    expect(text).toContain("Ya transfirió: $575.00\nFalta: $0.00");
  });

  it("is disabled in privacy mode, and shows the text if copying is denied", async () => {
    await render({ preferences: { privacyMode: true } });
    expect(screen.getByRole("button", { name: "Copy summary" })).toBeDisabled();
  });

  it("opens a dialog with the text when the browser denies the copy", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"));
    await render();
    fireEvent.click(screen.getByRole("button", { name: "Copy summary" }));
    const box = await screen.findByRole("textbox", { name: "Copy summary" });
    expect((box as HTMLTextAreaElement).value).toContain("Banco Uno");
  });
});

describe("backup", () => {
  const base = { snapshot: emptySnapshot({ accounts: [CARD] }), names: {}, today: d("2026-12-01") };

  it("writes four files with card names and mom's part", () => {
    const files = sharedCardsToCsvBundle(DATA, () => "Banco Uno");
    expect(Object.keys(files)).toEqual([
      "shared-card-uses.csv",
      "shared-statements.csv",
      "shared-movements.csv",
      "shared-payments.csv",
    ]);
    expect(files["shared-movements.csv"]).toContain(
      "Banco Uno,2026-10-01,2026-10-02,Café Ejemplo,purchase,150.00,,,shared,false,75.00",
    );
  });

  it("includes them, and a failed load doesn't block the rest", async () => {
    const ok = await buildBackupFiles({ ...base, loadWork: null, loadShared: async () => DATA });
    expect(ok.files["shared-movements.csv"]).toBeDefined();
    expect(ok.sharedFailed).toBe(false);
    const failed = await buildBackupFiles({
      ...base,
      loadWork: null,
      loadShared: () => Promise.reject(new Error("offline")),
    });
    expect(failed.sharedFailed).toBe(true);
    expect(failed.files["ledger.csv"]).toBeDefined();
  });
});
