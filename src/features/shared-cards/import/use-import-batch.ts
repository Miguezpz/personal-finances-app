"use client";

/**
 * Spec 018 · The files of one import, read one after another in the browser (D25: nothing is
 * stored). Each password request has its own attempt number, so a late close or submit of an
 * earlier one can't touch the current one.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { looksScanned, ImportCancelled, readPdf } from "./read-pdf";
import type { Account, Uuid } from "@/domain/types";
import {
  kindOf,
  MAX_IMAGES,
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  MAX_TEXT_BYTES,
  newBatchId,
  suggestCard,
  type FileError,
  type ImportFile,
} from "./batch";

export interface PasswordRequest {
  attempt: number;
  fileName: string;
  wrong: boolean;
  /** Sent and being checked. */
  busy: boolean;
}

class FileRejected extends Error {
  constructor(readonly reason: FileError) {
    super(reason);
  }
}

async function readText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function useImportBatch(cards: readonly Account[]) {
  const [batch] = useState(newBatchId);
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [password, setPassword] = useState<PasswordRequest | null>(null);
  const attempt = useRef(0);
  const pending = useRef<{ resolve: (p: string) => void; reject: (e: Error) => void } | null>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const removed = useRef(new Set<string>());
  const chain = useRef<Promise<void>>(Promise.resolve());
  const images = useRef(0);
  const added = useRef(0);
  const cardsRef = useRef(cards);
  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);

  const update = useCallback((key: string, patch: Partial<ImportFile>) => {
    setFiles((all) => all.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }, []);

  const read = useCallback(
    async (key: string, file: File, controller: AbortController) => {
      const kind = kindOf(file.name);
      if (kind === "image") return null;
      if (kind === "text") {
        if (file.size > MAX_TEXT_BYTES) throw new FileRejected("tooBig");
        return [await readText(file)];
      }
      if (file.size > MAX_PDF_BYTES) throw new FileRejected("tooBig");
      let encrypted = false;
      const pages = await readPdf(file, {
        signal: controller.signal,
        askPassword: (wrong) => {
          encrypted = true;
          return new Promise((resolve, reject) => {
            pending.current = { resolve, reject };
            attempt.current += 1;
            setPassword({ attempt: attempt.current, fileName: file.name, wrong, busy: false });
          });
        },
        onPage: (n, total) => {
          setPassword(null);
          update(key, { progress: `${n}/${total}` });
        },
      });
      if (pages.length > MAX_PDF_PAGES) throw new FileRejected("tooManyPages");
      if (!looksScanned(pages)) return pages;
      // The AI couldn't open an encrypted scan attached in the chat.
      if (encrypted) throw new FileRejected("scannedEncrypted");
      return null;
    },
    [update],
  );

  const add = useCallback(
    (incoming: readonly File[]) => {
      for (const file of incoming) {
        const key = crypto.randomUUID();
        const kind = kindOf(file.name);
        const seq = ++added.current;
        const error: FileError | null = !kind
          ? "unsupported"
          : kind === "image" && ++images.current > MAX_IMAGES
            ? "tooManyImages"
            : null;
        setFiles((all) => [
          ...all,
          {
            key,
            seq,
            name: file.name,
            kind,
            status: error ? "error" : "reading",
            error,
            pages: null,
            cardId: "",
            progress: "",
          },
        ]);
        if (error) continue;
        chain.current = chain.current.then(async () => {
          if (removed.current.has(key)) return;
          const controller = new AbortController();
          controllers.current.set(key, controller);
          try {
            const pages = await read(key, file, controller);
            update(key, {
              status: "ready",
              pages,
              cardId: suggestCard(file.name, pages, cardsRef.current),
            });
          } catch (e) {
            update(key, {
              status: "error",
              error:
                e instanceof FileRejected
                  ? e.reason
                  : e instanceof ImportCancelled
                    ? "passwordCancelled"
                    : "unreadable",
            });
          } finally {
            controllers.current.delete(key);
            setPassword(null);
          }
        });
      }
    },
    [read, update],
  );

  const remove = useCallback((file: ImportFile) => {
    removed.current.add(file.key);
    controllers.current.get(file.key)?.abort();
    if (file.kind === "image" && file.error !== "tooManyImages") images.current -= 1;
    setFiles((all) => all.filter((f) => f.key !== file.key));
  }, []);

  const setCard = useCallback(
    (key: string, cardId: Uuid | "") => update(key, { cardId }),
    [update],
  );

  const submitPassword = useCallback((number: number, value: string) => {
    if (number !== attempt.current || !pending.current) return;
    const { resolve } = pending.current;
    pending.current = null;
    setPassword((p) => p && { ...p, busy: true });
    resolve(value);
  }, []);

  const cancelPassword = useCallback((number: number) => {
    if (number !== attempt.current) return;
    pending.current?.reject(new ImportCancelled());
    pending.current = null;
    // Already sent and still being checked: stop the file itself.
    for (const controller of controllers.current.values()) controller.abort();
    setPassword(null);
  }, []);

  // Leaving the page stops whatever is being read.
  useEffect(() => {
    const active = controllers.current;
    return () => {
      for (const controller of active.values()) controller.abort();
    };
  }, []);

  return { batch, files, add, remove, setCard, password, submitPassword, cancelPassword };
}
