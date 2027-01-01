/** Spec 018 · Carries files dropped on the shared cards page into the import. Memory only. */
import { create } from "zustand";

export const useImportQueue = create<{
  files: File[];
  push: (files: readonly File[]) => void;
  take: () => File[];
}>()((set, get) => ({
  files: [],
  push: (files) => set({ files: [...get().files, ...files] }),
  take: () => {
    const { files } = get();
    if (files.length > 0) set({ files: [] });
    return files;
  },
}));
