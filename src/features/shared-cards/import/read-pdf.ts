/**
 * Spec 018 · Text of a PDF, read in the browser. pdf.js loads only here, on demand, from our own
 * origin (CSP). The legacy build covers older phones. The password goes from the dialog to pdf.js
 * and nowhere else.
 */
export class ImportCancelled extends Error {}

interface TextPiece {
  str: string;
  transform: number[];
  width: number;
}

/** Rebuilds the lines of a page: same height (±3) = same line; a wide gap becomes a column. */
export function linesOf(items: readonly TextPiece[]): string {
  const lines: { y: number; pieces: { x: number; text: string; width: number }[] }[] = [];
  for (const { str, transform, width } of items) {
    if (!str.trim()) continue;
    const x = transform[4] ?? 0;
    const y = transform[5] ?? 0;
    let line = lines.find((l) => Math.abs(l.y - y) < 3);
    if (!line) lines.push((line = { y, pieces: [] }));
    line.pieces.push({ x, text: str, width });
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map(({ pieces }) => {
      let out = "";
      let end: number | null = null;
      for (const { x, text, width } of pieces.sort((a, b) => a.x - b.x)) {
        if (end !== null) out += x - end > 12 ? "  |  " : x - end > 1 ? " " : "";
        out += text;
        end = x + width;
      }
      return out;
    })
    .join("\n");
}

/** A scanned PDF has almost no text. */
export const looksScanned = (pages: readonly string[]): boolean =>
  pages.join("").replace(/\s/g, "").length < 150 * Math.min(2, pages.length);

export async function readPdf(
  file: File,
  options: {
    signal: AbortSignal;
    /** Resolves with the password; rejects with ImportCancelled. */
    askPassword: (wrong: boolean) => Promise<string>;
    onPage?: (page: number, total: number) => void;
  },
): Promise<string[]> {
  const { signal, askPassword, onPage } = options;
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useSystemFonts: true,
    useWasm: false,
  });
  let cancel!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(new ImportCancelled());
  });
  cancelled.catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  task.onPassword = (submit: (password: string) => void, reason: number) => {
    askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then(submit, cancel);
  };

  try {
    if (signal.aborted) throw new ImportCancelled();
    const pdf = await Promise.race([task.promise, cancelled]);
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      onPage?.(n, pdf.numPages);
      const page = await Promise.race([pdf.getPage(n), cancelled]);
      const content = await Promise.race([page.getTextContent(), cancelled]);
      pages.push(linesOf(content.items.filter((i) => "str" in i)));
    }
    return pages;
  } finally {
    signal.removeEventListener("abort", cancel);
    void task.destroy();
  }
}
