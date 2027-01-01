/** Spec 018 · Hides what identifies the owner before a statement's text leaves the app. Pure. */

/** Lowercase without accents, one output character per input character. */
const fold = (chars: readonly string[]) =>
  chars.map((c) => (c.normalize("NFD")[0] ?? c).toLowerCase());

export function maskSensitive(text: string, hiddenWords: readonly string[] = []): string {
  let out = text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[CORREO]")
    .replace(/\b[A-ZÑ&]{4}\d{6}[HMX][A-Z]{5}[A-Z\d]\d\b/gi, "[CURP]")
    .replace(/\b[A-ZÑ&]{3,4}-?\d{6}-?[A-Z\d]{3}\b/gi, "[RFC]")
    // Cards 4-4-4-4 and 4-6-5, and CLABE 3-3-11-1: the last digits stay.
    .replace(/\b\d{4}([ -])\d{4}\1\d{4}\1(\d{4})\b/g, "••••$2")
    .replace(/\b\d{4}([ -])\d{6}\1\d(\d{4})\b/g, "••••$2")
    .replace(/\b\d{3}([ -])\d{3}\1\d{8}(\d{3})\1(\d)\b/g, "••••$2$3")
    // Any run of 9+ digits: card, CLABE, customer number, phone, reference.
    .replace(/\b\d{5,}(\d{4})\b/g, "••••$1");

  for (const word of hiddenWords) {
    const needle = fold(Array.from(word.trim()));
    if (needle.length < 3) continue;
    const chars = Array.from(out);
    const folded = fold(chars);
    const kept: string[] = [];
    for (let i = 0; i < chars.length;) {
      if (needle.every((c, k) => folded[i + k] === c)) {
        kept.push("[OCULTO]");
        i += needle.length;
      } else {
        kept.push(chars[i] as string);
        i++;
      }
    }
    out = kept.join("");
  }
  return out;
}
