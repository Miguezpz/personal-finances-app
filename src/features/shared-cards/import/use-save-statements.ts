"use client";

/**
 * Spec 018 · Saves the reviewed statements one by one. Data is asked again before each one, so
 * marks made on another device aren't overwritten. A failure keeps what was saved.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useDataProvider } from "@/data/context";
import { isNotifiedGlobally } from "@/data/errors";
import { ProviderError } from "@/data/provider";
import { queryKeys } from "@/data/query-keys";
import { isBrowserOffline } from "@/lib/network";
import { mergeDraft, saveInput, type Collections, type Draft } from "./review";

export function useSaveStatements(collections: Collections) {
  const provider = useDataProvider();
  const client = useQueryClient();
  const t = useTranslations("sharedCards");
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());

  const mutation = useMutation({
    scope: { id: "shared-cards" },
    mutationFn: async (drafts: readonly Draft[]) => {
      if (isBrowserOffline())
        throw new ProviderError("OFFLINE", "No connection: the write was not sent");
      let done = 0;
      let failed = 0;
      for (const draft of drafts) {
        try {
          const data = await client.fetchQuery({
            queryKey: queryKeys.sharedCards,
            queryFn: () => provider.sharedCards.load(),
            staleTime: 0,
          });
          const merged = mergeDraft(draft, data, collections);
          if (!merged) continue;
          await provider.sharedCards.saveStatement(saveInput(draft, merged.movements));
          setSaved((ids) => new Set([...ids, draft.answer.id]));
          done++;
        } catch (error) {
          if (isNotifiedGlobally(error)) throw error;
          failed++;
        }
      }
      return { done, failed };
    },
    onSuccess: ({ done, failed }) => {
      if (done > 0) toast.success(t("savedStatements", { count: done }));
      if (failed > 0) toast.error(t("saveStatementsFailed", { count: failed }));
    },
    onSettled: () => client.invalidateQueries({ queryKey: queryKeys.sharedCards }),
  });

  return { save: mutation.mutate, saving: mutation.isPending, saved };
}
