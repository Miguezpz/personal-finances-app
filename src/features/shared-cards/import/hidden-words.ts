/**
 * Spec 018 · Words the owner hides from the prompt (name, street). Only on this device: never in
 * the database, and cleared on sign-out.
 */
export const HIDDEN_WORDS_KEY = "shared-cards:hidden-words";

export function loadHiddenWords(): string {
  try {
    return globalThis.localStorage?.getItem(HIDDEN_WORDS_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveHiddenWords(text: string): void {
  try {
    if (text) globalThis.localStorage?.setItem(HIDDEN_WORDS_KEY, text);
    else globalThis.localStorage?.removeItem(HIDDEN_WORDS_KEY);
  } catch {
    // Storage blocked or full: the words last until the page closes.
  }
}

/** One word or phrase per line or comma. */
export const splitHiddenWords = (text: string): string[] =>
  text
    .split(/[\n,]/)
    .map((w) => w.trim())
    .filter(Boolean);
