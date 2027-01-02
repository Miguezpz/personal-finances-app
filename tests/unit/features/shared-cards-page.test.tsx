/** Spec 018 · The page: its states, marking purchases and what a failed save does. Synthetic. */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import type { DataProvider, MovementPatch } from "@/data/provider";
import { cents } from "@/domain/money";
import type { SharedCardsData, SharedMovement } from "@/domain/shared-cards-types";
import type { Account, FinanceSnapshot, Uuid } from "@/domain/types";
import { SharedCardsPage } from "@/features/shared-cards/SharedCardsPage";
import { toast } from "sonner";
import { d, emptySnapshot, makeCard } from "../../utils/fixtures";
import { renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const CARD: Account = makeCard({ id: "card-1" as Uuid, name: "Demo Card", cutOffDay: 12 });

const movement = (id: string, over: Partial<SharedMovement> = {}): SharedMovement => ({
  id: id as Uuid,
  statementId: "s1" as Uuid,
  position: 0,
  occurredOn: d("2026-09-20"),
  description: id,
  kind: "purchase",
  amount: cents(10_000),
  installmentNo: null,
  installmentCount: null,
  owner: null,
  suggested: false,
  momShare: null,
  note: "",
  manual: false,
  hidden: false,
  receivableId: null,
  ...over,
});

const DATA: SharedCardsData = {
  uses: [],
  statements: [
    {
      id: "s1" as Uuid,
      accountId: CARD.id,
      month: d("2026-10-01"),
      cutOffOn: d("2026-10-12"),
      dueOn: null,
      balance: null,
      charges: null,
      fileName: "demo.pdf",
      importedAt: "2026-10-13T00:00:00Z",
    },
  ],
  movements: [
    movement("Super Ficticio", { amount: cents(80_000) }),
    movement("Café Ejemplo", { owner: "mom", suggested: true, amount: cents(15_000) }),
    movement("Tienda Demo", { owner: "me", amount: cents(5_000) }),
    movement("Su Pago", { kind: "payment", amount: cents(-20_000) }),
  ],
  payments: [],
};

const snapshot: FinanceSnapshot = emptySnapshot({ accounts: [CARD] });

function live({
  data = DATA,
  load,
  fail = false,
}: { data?: SharedCardsData; load?: () => Promise<SharedCardsData>; fail?: boolean } = {}) {
  const base = createMockProvider({ snapshot });
  // Keeps what was saved, like the server.
  let stored = data.movements;
  const updateMovements = vi.fn(async (ids: readonly Uuid[], patch: MovementPatch) => {
    if (fail) throw new Error("down");
    stored = stored.map((m) => (ids.includes(m.id) ? { ...m, ...patch } : m));
    return stored.filter((m) => ids.includes(m.id));
  });
  const provider: DataProvider = {
    ...base,
    capabilities: { canWrite: true, work: false, sharedCards: true },
    sharedCards: { ...base.sharedCards, load: load ?? (async () => data), updateMovements },
  };
  return { provider, updateMovements };
}

const render = (options = live(), preferences = {}) => {
  renderWithProviders(<SharedCardsPage />, { provider: options.provider, preferences });
  return options;
};

const row = (name: string) =>
  screen.getByRole("button", { name }).closest("[data-testid=shared-movement]") as HTMLElement;
const chip = (name: string, owner: string) =>
  within(row(name)).getByRole("button", { name: owner });
const lastUndo = () => {
  const action = vi.mocked(toast).mock.calls.at(-1)?.[1]?.action;
  if (!action || typeof action !== "object" || !("onClick" in action)) throw new Error("no Undo");
  action.onClick({} as never);
};
const owed = () => screen.getByTestId("summary-owed");

beforeEach(() => vi.clearAllMocks());

describe("states", () => {
  it("isn't part of the demo", () => {
    renderWithProviders(<SharedCardsPage />);
    expect(screen.getByTestId("shared-not-available")).toBeInTheDocument();
  });

  it("shows skeletons while loading", async () => {
    render(live({ load: () => new Promise(() => {}) }));
    expect(document.querySelector("[aria-busy=true]")).not.toBeNull();
  });

  it("offers a retry when loading fails", async () => {
    render(
      live({
        load: async () => {
          throw new Error("down");
        },
      }),
    );
    expect(await screen.findByTestId("page-error")).toBeInTheDocument();
  });

  it("asks for a credit card first", async () => {
    const base = live();
    renderWithProviders(<SharedCardsPage />, {
      provider: { ...base.provider, loadSnapshot: async () => emptySnapshot() },
    });
    expect(await screen.findByRole("link", { name: "Go to accounts" })).toHaveAttribute(
      "href",
      "/settings/accounts",
    );
  });

  it("says when the month has no purchases", async () => {
    render(live({ data: { ...DATA, movements: [] } }));
    expect(await screen.findByText("No purchases this month.")).toBeInTheDocument();
  });
});

describe("marking", () => {
  it("adds up mom's part, suggestions included, and lists card payments apart", async () => {
    render();
    await screen.findByRole("button", { name: "Super Ficticio" });
    expect(owed()).toHaveTextContent("$150.00");
    expect(screen.getByTestId("summary-review")).toHaveTextContent("1 to review · 1 to confirm");
    expect(screen.getAllByTestId("shared-movement")).toHaveLength(3);
    expect(screen.getByText("Payments to the card (1)")).toBeInTheDocument();
  });

  it("marks, unmarks and confirms a suggestion", async () => {
    const { updateMovements } = render();
    await screen.findByRole("button", { name: "Super Ficticio" });
    fireEvent.click(chip("Super Ficticio", "Mom"));
    await waitFor(() => expect(owed()).toHaveTextContent("$950.00"));
    fireEvent.click(chip("Super Ficticio", "Mom"));
    await waitFor(() => expect(owed()).toHaveTextContent("$150.00"));
    fireEvent.click(chip("Café Ejemplo", "Mom"));
    await waitFor(() =>
      expect(updateMovements).toHaveBeenLastCalledWith(["Café Ejemplo"], {
        owner: "mom",
        suggested: false,
        momShare: null,
      }),
    );
  });

  it("takes a custom part of a shared purchase and refuses one above it", async () => {
    render();
    await screen.findByRole("button", { name: "Super Ficticio" });
    fireEvent.click(chip("Super Ficticio", "Shared"));
    const input = await within(row("Super Ficticio")).findByLabelText("Mom pays");
    await waitFor(() => expect(owed()).toHaveTextContent("$550.00"));
    fireEvent.change(input, { target: { value: "900" } });
    fireEvent.blur(input);
    expect(screen.getByRole("alert")).toHaveTextContent("It can't be more than the purchase.");
    fireEvent.change(input, { target: { value: "300" } });
    fireEvent.blur(input);
    await waitFor(() => expect(owed()).toHaveTextContent("$450.00"));
  });

  it("marks everything pending at once and undoes it", async () => {
    render();
    await screen.findByRole("button", { name: "Super Ficticio" });
    fireEvent.click(screen.getByRole("button", { name: "All mom's" }));
    await waitFor(() => expect(owed()).toHaveTextContent("$950.00"));
    // The confirmed one of the owner's is left alone.
    expect(chip("Tienda Demo", "Mine")).toHaveAttribute("aria-pressed", "true");
    lastUndo();
    await waitFor(() => expect(owed()).toHaveTextContent("$150.00"));
    expect(screen.getByTestId("summary-review")).toHaveTextContent("1 to review · 1 to confirm");
  });

  it("puts the mark back when saving fails", async () => {
    render(live({ fail: true }));
    await screen.findByRole("button", { name: "Super Ficticio" });
    fireEvent.click(chip("Super Ficticio", "Mom"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(chip("Super Ficticio", "Mom")).toHaveAttribute("aria-pressed", "false");
    expect(owed()).toHaveTextContent("$150.00");
  });

  it("filters and searches without accents, and clears", async () => {
    render();
    await screen.findByRole("button", { name: "Super Ficticio" });
    fireEvent.click(screen.getByTestId("filter-me"));
    expect(screen.getAllByTestId("shared-movement")).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cafe" } });
    expect(screen.getByText("No purchases match.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getAllByTestId("shared-movement")).toHaveLength(3);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "cafe" } });
    expect(screen.getAllByTestId("shared-movement")).toHaveLength(1);
  });

  it("masks amounts and hides the bars in privacy mode", async () => {
    render(live(), { privacyMode: true });
    await screen.findByRole("button", { name: "Super Ficticio" });
    expect(owed()).toHaveTextContent("••••");
    expect(screen.queryByTestId("split-bar")).toBeNull();
    expect(screen.queryByText("$150.00")).toBeNull();
  });
});
