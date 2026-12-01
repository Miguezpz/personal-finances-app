/**
 * Files of the full backup ZIP (Principle I): every snapshot table plus, where the provider has
 * the private Work section (spec 016), its tables. `loadWork` failing never blocks the backup;
 * `workFailed` tells the caller to say what's missing.
 */
import { snapshotToCsvBundle, type CsvNames } from "@/domain/csv";
import type { FinanceSnapshot, IsoDate } from "@/domain/types";
import { workToCsvBundle } from "@/domain/work-csv";
import type { WorkData } from "@/domain/work-types";

export async function buildBackupFiles(input: {
  snapshot: FinanceSnapshot;
  names: Partial<CsvNames>;
  today: IsoDate;
  /** null when the provider has no Work section. */
  loadWork: (() => Promise<WorkData>) | null;
}): Promise<{ files: Record<string, string>; workFailed: boolean }> {
  const files = snapshotToCsvBundle(input.snapshot, input.names);
  if (!input.loadWork) return { files, workFailed: false };
  try {
    return {
      files: { ...files, ...workToCsvBundle(await input.loadWork(), input.today) },
      workFailed: false,
    };
  } catch {
    return { files, workFailed: true };
  }
}
