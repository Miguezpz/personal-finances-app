/** Spec 016 · The full backup includes the Work tables, and survives a failed Work load. */
import { describe, expect, it, vi } from "vitest";
import { EMPTY_WORK_DATA } from "@/domain/work-types";
import { buildBackupFiles } from "@/features/ledger/backup";
import { d, emptySnapshot } from "../../utils/fixtures";

const base = { snapshot: emptySnapshot(), names: {}, today: d("2026-12-01") };

describe("buildBackupFiles", () => {
  it("adds the work-*.csv files when the provider has the Work section", async () => {
    const { files, workFailed } = await buildBackupFiles({
      ...base,
      loadWork: vi.fn(async () => EMPTY_WORK_DATA),
    });
    expect(workFailed).toBe(false);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["ledger.csv", "work-pay-periods.csv", "work-rates.csv"]),
    );
  });

  it("without the Work section, only the snapshot files", async () => {
    const { files } = await buildBackupFiles({ ...base, loadWork: null });
    expect(Object.keys(files).some((f) => f.startsWith("work-"))).toBe(false);
  });

  it("a failed Work load still returns the backup and says so", async () => {
    const { files, workFailed } = await buildBackupFiles({
      ...base,
      loadWork: () => Promise.reject(new Error("offline")),
    });
    expect(workFailed).toBe(true);
    expect(files["ledger.csv"]).toBeDefined();
  });
});
