/** First-run defaults, also when a run was cut off between categories and subcategories. */
import { describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import type { DataProvider } from "@/data/provider";
import { DEFAULT_TAXONOMY } from "@/domain/default-taxonomy";
import type { Category, Subcategory } from "@/domain/types";
import { runOnboarding } from "@/features/settings/onboarding";

const stored = DEFAULT_TAXONOMY.map((def, i) => ({ id: `c${i}`, name: def.name }) as Category);

function setup(categories: Category[], subcategories: Subcategory[]) {
  const base = createMockProvider();
  let current = categories;
  const update = vi.fn();
  const insertCategories = vi.fn(async () => {
    current = stored;
    return stored;
  });
  const insertSubcategories = vi.fn(async () => []);
  const provider: DataProvider = {
    ...base,
    capabilities: { ...base.capabilities, canWrite: true },
    settings: { ...base.settings, update },
    taxonomy: {
      ...base.taxonomy,
      listCategories: async () => current,
      listSubcategories: async () => subcategories,
      insertCategories,
      insertSubcategories,
    },
  };
  return { provider, update, insertCategories, insertSubcategories };
}

describe("runOnboarding", () => {
  it("creates settings, categories and subcategories on a new account", async () => {
    const calls = setup([], []);
    await expect(runOnboarding(calls.provider)).resolves.toBe(true);
    expect(calls.update).toHaveBeenCalled();
    expect(calls.insertCategories).toHaveBeenCalled();
    expect(calls.insertSubcategories).toHaveBeenCalled();
  });

  it("adds only the subcategories after a cut-off run", async () => {
    const calls = setup(stored, []);
    await expect(runOnboarding(calls.provider)).resolves.toBe(true);
    expect(calls.update).not.toHaveBeenCalled();
    expect(calls.insertCategories).not.toHaveBeenCalled();
    expect(calls.insertSubcategories).toHaveBeenCalled();
  });

  it("writes nothing once there are subcategories", async () => {
    const calls = setup(stored, [{} as Subcategory]);
    await expect(runOnboarding(calls.provider)).resolves.toBe(false);
    expect(calls.insertSubcategories).not.toHaveBeenCalled();
  });
});
