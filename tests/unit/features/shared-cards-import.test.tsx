/**
 * Spec 018 · The import page: reading several files, the suggested card, screenshots together, the
 * password flow and copying the prompt. readPdf is simulated; every value is made up.
 */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import type { DataProvider } from "@/data/provider";
import type { Account, Uuid } from "@/domain/types";
import {
  buildStatements,
  suggestCard,
  type ImportFile,
} from "@/features/shared-cards/import/batch";
import { HIDDEN_WORDS_KEY } from "@/features/shared-cards/import/hidden-words";
import { ImportPage } from "@/features/shared-cards/import/ImportPage";
import { linesOf, looksScanned, readPdf } from "@/features/shared-cards/import/read-pdf";
import { toast } from "sonner";
import { emptySnapshot, makeCard } from "../../utils/fixtures";
import { renderWithProviders } from "../../utils/renderWithProviders";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/features/shared-cards/import/read-pdf", async (original) => ({
  ...(await original<typeof import("@/features/shared-cards/import/read-pdf")>()),
  readPdf: vi.fn(),
}));

const NU: Account = makeCard({ id: "nu" as Uuid, name: "Nu" });
const BBVA: Account = makeCard({ id: "bbva" as Uuid, name: "BBVA Azul" });
const LONG = `Banco Demo ${"compra ficticia ".repeat(30)}`;

function live(): DataProvider {
  const base = createMockProvider({ snapshot: emptySnapshot({ accounts: [NU, BBVA] }) });
  return { ...base, capabilities: { canWrite: true, work: false, sharedCards: true } };
}

const writeText = vi.fn(async (text: string) => void text);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  vi.mocked(readPdf).mockResolvedValue([LONG]);
});

async function render(preferences = {}) {
  renderWithProviders(<ImportPage />, { provider: live(), preferences });
  await screen.findByTestId("statement-files");
}

const choose = (...names: string[]) =>
  fireEvent.change(screen.getByTestId("statement-files"), {
    target: { files: names.map((n) => new File(["fecha,comercio,monto"], n)) },
  });

const fileRow = (name: string) =>
  screen.getAllByTestId("import-file").find((row) => row.textContent.startsWith(name))!;

describe("files", () => {
  it("reads several, and a broken one doesn't stop the rest", async () => {
    vi.mocked(readPdf).mockRejectedValueOnce(new Error("broken"));
    await render();
    choose("roto.pdf", "nu-octubre.pdf", "notas.docx", "bbva.csv");
    await screen.findByTestId("copy-prompt");
    expect(fileRow("roto.pdf")).toHaveTextContent("Couldn't read this file.");
    expect(fileRow("notas.docx")).toHaveTextContent("isn't supported");
    expect(within(fileRow("nu-octubre.pdf")).getByRole("combobox")).toHaveValue("nu");
    expect(within(fileRow("bbva.csv")).getByRole("combobox")).toHaveValue("bbva");
  });

  it("groups the screenshots of one card and asks for the card first", async () => {
    await render();
    choose("captura-1.png", "captura-2.png");
    await waitFor(() => expect(screen.getAllByText("Attach it in the chat")).toHaveLength(2));
    expect(screen.queryByTestId("copy-prompt")).toBeNull();
    for (const select of screen.getAllByRole("combobox"))
      fireEvent.change(select, { target: { value: "nu" } });
    expect(screen.getByTestId("attachments")).toHaveTextContent("captura-1.png");
    expect(screen.getByTestId("prompt-preview").textContent).toContain(
      "archivos adjuntos: captura-1.png, captura-2.png",
    );
    expect(screen.getByTestId("prompt-preview").textContent).toContain("Abajo hay 1 estado");
  });

  it("asks to attach a scanned PDF, and refuses a protected one", async () => {
    vi.mocked(readPdf)
      .mockResolvedValueOnce([""])
      .mockImplementationOnce(async (_file, { askPassword }) => {
        await askPassword(false);
        return [""];
      });
    await render();
    choose("escaneo.pdf", "cifrado.pdf");
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitFor(() => expect(fileRow("cifrado.pdf")).toHaveTextContent("protected scan"));
    expect(fileRow("escaneo.pdf")).toHaveTextContent("Attach it in the chat");
  });
});

describe("password", () => {
  /** Like pdf.js: asks again until "buena". */
  const locked = () =>
    vi.mocked(readPdf).mockImplementation(async (_file, { askPassword }) => {
      let wrong = false;
      while ((await askPassword(wrong)) !== "buena") wrong = true;
      return [LONG];
    });

  const type = async (value: string) => {
    fireEvent.change(await screen.findByLabelText("Password"), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
  };

  it("stays open after a wrong one, with an empty field, and then opens the file", async () => {
    locked();
    await render();
    choose("nu.pdf");
    await type("mala");
    expect(await screen.findByText("That password didn't open the file.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveValue("");
    await type("buena");
    await waitFor(() => expect(screen.queryByLabelText("Password")).toBeNull());
    expect(fileRow("nu.pdf")).toHaveTextContent("Text ready");
  });

  it("cancels on the second attempt", async () => {
    locked();
    await render();
    choose("nu.pdf");
    await type("mala");
    await screen.findByText("That password didn't open the file.");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(fileRow("nu.pdf")).toHaveTextContent("Cancelled"));
    expect(screen.queryByLabelText("Password")).toBeNull();
  });
});

describe("prompt", () => {
  it("copies it with the owner's words and numbers hidden, and remembers the words", async () => {
    vi.mocked(readPdf).mockResolvedValue([`${LONG} Persona Ficticia 4111 1111 1111 1234`]);
    await render();
    choose("nu.pdf");
    fireEvent.change(await screen.findByLabelText("Words to hide"), {
      target: { value: "persona ficticia" },
    });
    await act(async () => fireEvent.click(screen.getByTestId("copy-prompt")));
    const copied = writeText.mock.calls[0]?.[0] ?? "";
    expect(copied).toContain("[OCULTO] ••••1234");
    expect(copied).not.toContain("4111");
    expect(localStorage.getItem(HIDDEN_WORDS_KEY)).toBe("persona ficticia");
    expect(toast.success).toHaveBeenCalled();
  });

  it("says when the browser doesn't allow copying and still offers the download", async () => {
    writeText.mockRejectedValueOnce(new Error("denied"));
    await render();
    choose("nu.pdf");
    const button = await screen.findByTestId("copy-prompt");
    await act(async () => fireEvent.click(button));
    expect(toast.error).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Download .txt" })).toBeEnabled();
  });

  it("doesn't show the text in privacy mode", async () => {
    await render({ privacyMode: true });
    choose("nu.pdf");
    await screen.findByTestId("copy-prompt");
    expect(screen.queryByTestId("prompt-preview")).toBeNull();
    expect(screen.getByText("Hidden by privacy mode.")).toBeInTheDocument();
  });
});

describe("helpers", () => {
  it("rebuilds lines and columns from the pieces of a page", () => {
    const piece = (str: string, x: number, y: number, width = 10) => ({
      str,
      width,
      transform: [1, 0, 0, 1, x, y],
    });
    expect(linesOf([piece("$5.00", 100, 50), piece("Total", 0, 51), piece("Arriba", 0, 90)])).toBe(
      "Arriba\nTotal  |  $5.00",
    );
  });

  it("tells a scan from a PDF with text", () => {
    expect(looksScanned(["", "  "])).toBe(true);
    expect(looksScanned([LONG])).toBe(false);
  });

  it("suggests a card only when one active card of that bank exists", () => {
    expect(suggestCard("estado.pdf", ["Nu México"], [NU, BBVA])).toBe("nu");
    expect(suggestCard("nu.pdf", null, [NU, { ...NU, id: "nu2" as Uuid }])).toBe("");
    expect(suggestCard("estado.pdf", ["sin banco"], [NU])).toBe("");
  });

  it("numbers the statements with the batch id", () => {
    const file = (key: string, seq: number): ImportFile => ({
      key,
      seq,
      name: `${key}.csv`,
      kind: "text",
      status: "ready",
      error: null,
      pages: ["x"],
      cardId: "",
      progress: "",
    });
    expect(buildStatements([file("a", 1), file("b", 2)], [], [], "K7Q").map((s) => s.id)).toEqual([
      "K7Q-1",
      "K7Q-2",
    ]);
  });
});
