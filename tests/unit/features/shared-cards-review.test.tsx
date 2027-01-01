/** Spec 018 · Pasting, reviewing and saving the AI's answer. Fictional data. */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import type { DataProvider, SaveSharedStatementInput } from "@/data/provider";
import { cents } from "@/domain/money";
import {
  EMPTY_SHARED_CARDS,
  type SharedCardsData,
  type SharedMovement,
  type SharedStatement,
} from "@/domain/shared-cards-types";
import type { Account, Uuid } from "@/domain/types";
import { AnswerStep } from "@/features/shared-cards/import/AnswerStep";
import type { BatchStatement } from "@/features/shared-cards/import/batch";
import { toast } from "sonner";
import { d, emptySnapshot, makeCard } from "../../utils/fixtures";
import { renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const NU: Account = makeCard({ id: "nu" as Uuid, name: "Nu" });
const BBVA: Account = makeCard({ id: "bbva" as Uuid, name: "BBVA" });

const statement = (id: string, over: { bank?: string; balance?: number | null } = {}) => {
  const { bank = "Nu", balance = 100 } = over;
  return [
    JSON.stringify({ e: id, banco: bank, corte: "2026-10-12", saldo: balance }),
    JSON.stringify({ e: id, f: "2026-10-02", d: "Super Ficticio", m: 100, t: "compra" }),
    JSON.stringify({ e: id, fin: true, movs: 1 }),
  ].join("\n");
};

const expected = (n: number, cardId: Uuid): BatchStatement => ({
  id: `K7Q-${n}`,
  cardId,
  card: "Demo",
  pages: ["texto"],
  files: ["demo.pdf"],
  names: ["demo.pdf"],
});

const STORED: SharedCardsData = {
  ...EMPTY_SHARED_CARDS,
  statements: [{ id: "s1" as Uuid, accountId: NU.id, month: d("2026-10-01") } as SharedStatement],
  movements: [
    {
      id: "m1" as Uuid,
      statementId: "s1" as Uuid,
      occurredOn: d("2026-10-02"),
      description: "Super Ficticio",
      kind: "purchase",
      amount: cents(10_000),
      owner: "mom",
      suggested: false,
      momShare: null,
      note: "",
      manual: false,
      hidden: false,
      receivableId: null,
    } as SharedMovement,
    {
      id: "m2" as Uuid,
      statementId: "s1" as Uuid,
      occurredOn: d("2026-10-03"),
      description: "Cafe Perdido",
      amount: cents(500),
      owner: "mom",
      suggested: false,
      manual: false,
      hidden: false,
    } as SharedMovement,
  ],
};

const readText = vi.fn(async () => statement("K7Q-1"));
const writeText = vi.fn(async (text: string) => void text);

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "clipboard", {
    value: { readText, writeText },
    configurable: true,
  });
});

function render({
  data = EMPTY_SHARED_CARDS,
  batch = [expected(1, NU.id)],
  failOn = "",
}: { data?: SharedCardsData; batch?: BatchStatement[]; failOn?: string } = {}) {
  const base = createMockProvider({ snapshot: emptySnapshot({ accounts: [NU, BBVA] }) });
  const saveStatement = vi.fn(async (input: SaveSharedStatementInput) => {
    if (input.accountId === failOn) throw new Error("down");
    return { statement: {} as SharedStatement, movements: [] };
  });
  const provider: DataProvider = {
    ...base,
    capabilities: { canWrite: true, work: false, sharedCards: true },
    sharedCards: { ...base.sharedCards, load: async () => data, saveStatement },
  };
  renderWithProviders(
    <AnswerStep
      batch="K7Q"
      expected={batch}
      cards={[NU, BBVA]}
      data={data}
      collections={{ receivables: [], installments: [] }}
    />,
    { provider },
  );
  return { saveStatement };
}

const paste = (text: string) =>
  fireEvent.change(screen.getByLabelText("AI's answer"), { target: { value: text } });
const reviews = () => screen.queryAllByTestId("review-statement");
const saveButton = (card: HTMLElement) => within(card).getByRole("button", { name: "Save" });

describe("review", () => {
  it("pastes from the clipboard and says when the sum matches", async () => {
    render();
    fireEvent.click(screen.getByRole("button", { name: "Paste" }));
    expect(await screen.findByText("The sum matches the statement.")).toBeInTheDocument();
    expect(screen.getByTestId("save-matching")).toHaveTextContent("(1)");
  });

  it("says when there is nothing to read", () => {
    render();
    paste("no sé leer eso");
    expect(screen.getByText(/We found no movements/)).toBeInTheDocument();
  });

  it("names what is missing, copies only that and doesn't let a partial one be saved", async () => {
    render({ batch: [expected(1, NU.id), expected(2, BBVA.id)] });
    paste(statement("K7Q-1").split("\n").slice(0, 2).join("\n"));
    expect(screen.getByText("Part of the answer is missing: K7Q-1, K7Q-2")).toBeInTheDocument();
    expect(saveButton(reviews()[0]!)).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Copy the missing ones" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    expect(writeText.mock.calls[0]?.[0]).toContain("<<<INICIO K7Q-2>>>");
  });

  it("warns about an answer of another import and can go on without the files", () => {
    render();
    paste(statement("ZZZ-1", { bank: "BBVA" }));
    expect(screen.getByText("This answer belongs to another import.")).toBeInTheDocument();
    expect(reviews()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Continue without the files" }));
    expect(within(reviews()[0]!).getByLabelText("Card")).toHaveValue("bbva");
  });

  it("counts damaged and left-out lines", () => {
    render();
    paste(`${statement("K7Q-1")}\n{"e":"K7Q-1","d":"x"}\n{"e": roto}`);
    expect(screen.getByText(/1 damaged line/)).toBeInTheDocument();
    expect(screen.getByText(/1 line left out/)).toBeInTheDocument();
  });

  it("tells apart no total and a mismatch", () => {
    render();
    paste(statement("K7Q-1", { balance: null }));
    expect(screen.getByText("The file has no total to compare.")).toBeInTheDocument();
    paste(statement("K7Q-1", { balance: 999 }));
    expect(screen.getByTestId("statement-check")).toHaveTextContent("$100.00");
    expect(screen.getByTestId("statement-check")).toHaveTextContent("$999.00");
    expect(screen.queryByTestId("save-matching")).toBeNull();
  });

  it("requires a card and a cut-off date", () => {
    render({ batch: [] });
    paste(statement("K7Q-1", { bank: "Banco Raro" }).replace('"2026-10-12"', "null"));
    expect(screen.getByText("Choose a card.")).toBeInTheDocument();
    expect(screen.getByText("Enter a valid date.")).toBeInTheDocument();
    expect(saveButton(reviews()[0]!)).toBeDisabled();
  });

  it("refuses two statements for the same card and month", () => {
    render({ batch: [expected(1, NU.id), expected(2, NU.id)] });
    paste(`${statement("K7Q-1")}\n${statement("K7Q-2")}`);
    expect(screen.getAllByText(/Two statements have the same card/)).toHaveLength(2);
    expect(screen.queryByTestId("save-matching")).toBeNull();
  });
});

describe("saving", () => {
  it("re-imports keeping the marks and says which ones are lost", async () => {
    const { saveStatement } = render({ data: STORED });
    paste(statement("K7Q-1"));
    expect(screen.getByText(/replaces the stored one/)).toBeInTheDocument();
    expect(screen.getByText("1 mark has no match in the new file.")).toBeInTheDocument();
    fireEvent.click(saveButton(reviews()[0]!));
    await waitFor(() => expect(saveStatement).toHaveBeenCalled());
    expect(saveStatement.mock.calls[0]?.[0]).toMatchObject({
      accountId: "nu",
      cutOffOn: "2026-10-12",
      fileName: "demo.pdf",
      movements: [{ owner: "mom", amount: 10_000 }],
    });
    expect(await screen.findByTestId("saved-summary")).toHaveTextContent("1 statement saved");
    expect(reviews()).toHaveLength(0);
  });

  it("keeps what was saved when one fails, and leaves that one on screen", async () => {
    const { saveStatement } = render({
      batch: [expected(1, NU.id), expected(2, BBVA.id)],
      failOn: "nu",
    });
    paste(`${statement("K7Q-1")}\n${statement("K7Q-2", { bank: "BBVA" })}`);
    fireEvent.click(screen.getByTestId("save-matching"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(saveStatement).toHaveBeenCalledTimes(2);
    expect(reviews()).toHaveLength(1);
    expect(reviews()[0]).toHaveTextContent("K7Q-1");
    expect(screen.getByTestId("saved-summary")).toHaveTextContent("1 statement saved");
  });
});
