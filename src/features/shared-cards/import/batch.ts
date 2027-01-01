/** Spec 018 · From the chosen files to the statements of the prompt (D5, D8). Pure. */
import { maskSensitive } from "@/domain/statement-mask";
import type { PromptStatement } from "@/domain/statement-prompt";
import { institutionOf } from "@/domain/institutions";
import type { Account, Uuid } from "@/domain/types";

export const MAX_STATEMENTS = 12;
export const MAX_IMAGES = 20;
export const MAX_PDF_PAGES = 60;
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;

export type FileKind = "pdf" | "image" | "text";
export type FileError =
  | "unsupported"
  | "tooBig"
  | "tooManyPages"
  | "tooManyImages"
  | "scannedEncrypted"
  | "passwordCancelled"
  | "unreadable";

export interface ImportFile {
  key: string;
  /** Order in which it was added; names its statement, so removing another file doesn't. */
  seq: number;
  name: string;
  kind: FileKind | null;
  status: "reading" | "ready" | "error";
  error: FileError | null;
  /** null = the file is attached in the chat (image or scanned PDF). */
  pages: readonly string[] | null;
  cardId: Uuid | "";
  progress: string;
}

export function kindOf(name: string): FileKind | null {
  const extension = name.toLowerCase().split(".").pop() ?? "";
  if (extension === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp", "heic"].includes(extension)) return "image";
  if (extension === "csv" || extension === "txt") return "text";
  return null;
}

/** The only active card of the bank named in the file name or the first lines; "" if unsure. */
export function suggestCard(
  name: string,
  pages: readonly string[] | null,
  cards: readonly Account[],
): Uuid | "" {
  const bankOf = (text: string) => institutionOf({ institution: null, name: text })?.slug;
  const bank = bankOf(name) ?? bankOf((pages ?? []).join("\n").slice(0, 1500));
  const found = cards.filter((c) => !c.archived && bank && institutionOf(c)?.slug === bank);
  return found.length === 1 ? (found[0] as Account).id : "";
}

export interface BatchStatement extends PromptStatement {
  cardId: Uuid | "";
  /** Original names, for the saved statement. */
  names: readonly string[];
}

/** Screenshots of one card are one statement; every other file is its own. */
export function buildStatements(
  files: readonly ImportFile[],
  cards: readonly Account[],
  hiddenWords: readonly string[],
  batch: string,
): BatchStatement[] {
  const mask = (text: string) => maskSensitive(text, hiddenWords);
  const groups = new Map<string, ImportFile[]>();
  for (const file of files) {
    if (file.status !== "ready" || (file.kind === "image" && !file.cardId)) continue;
    const key = file.kind === "image" ? `card:${file.cardId}` : file.key;
    groups.set(key, [...(groups.get(key) ?? []), file]);
  }
  return [...groups.values()].map((group) => {
    const [first] = group as [ImportFile, ...ImportFile[]];
    const card = cards.find((c) => c.id === first.cardId);
    return {
      id: `${batch}-${Math.min(...group.map((f) => f.seq))}`,
      cardId: first.cardId,
      card: card ? mask(card.name) : null,
      pages: first.pages ? first.pages.map(mask) : null,
      files: group.map((f) => mask(f.name)),
      names: group.map((f) => f.name),
    };
  });
}

/** Three characters without look-alikes: tells an old answer pasted by mistake (D5). */
export function newBatchId(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(
    crypto.getRandomValues(new Uint8Array(3)),
    (n) => letters[n % letters.length],
  ).join("");
}
