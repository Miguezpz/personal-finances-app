/**
 * Files of the full backup ZIP (Principle I): every snapshot table plus, where the provider has
 * them, the private Work (spec 016) and shared cards (spec 018) tables. A failed load of those
 * never blocks the backup; `workFailed` / `sharedFailed` tell the caller to say what's missing.
 */
import { snapshotToCsvBundle, type CsvNames } from "@/domain/csv";
import { sharedCardsToCsvBundle } from "@/domain/shared-cards-csv";
import type { SharedCardsData } from "@/domain/shared-cards-types";
import type { FinanceSnapshot, IsoDate, Uuid } from "@/domain/types";
import { workToCsvBundle } from "@/domain/work-csv";
import type { WorkData } from "@/domain/work-types";

export async function buildBackupFiles(input: {
  snapshot: FinanceSnapshot;
  names: Partial<CsvNames>;
  today: IsoDate;
  /** null when the provider has no Work section. */
  loadWork: (() => Promise<WorkData>) | null;
  /** null or absent when the provider has no shared cards section. */
  loadShared?: (() => Promise<SharedCardsData>) | null;
}): Promise<{ files: Record<string, string>; workFailed: boolean; sharedFailed: boolean }> {
  const { snapshot, names, today, loadWork, loadShared } = input;
  const files = snapshotToCsvBundle(snapshot, names);
  let workFailed = false;
  let sharedFailed = false;
  if (loadWork) {
    try {
      Object.assign(files, workToCsvBundle(await loadWork(), today));
    } catch {
      workFailed = true;
    }
  }
  if (loadShared) {
    const accountName =
      names.accountName ?? ((id: Uuid) => snapshot.accounts.find((a) => a.id === id)?.name ?? "");
    try {
      Object.assign(files, sharedCardsToCsvBundle(await loadShared(), accountName));
    } catch {
      sharedFailed = true;
    }
  }
  return { files, workFailed, sharedFailed };
}
