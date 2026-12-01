"use client";

/**
 * Spec 016 · Work section data (plan D1): its own query, outside FinanceSnapshot. Each write puts
 * the saved row straight into the cache (no full refetch), so totals update at once (SC-005).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useDataProvider } from "@/data/context";
import { queryKeys } from "@/data/query-keys";
import { useSession } from "@/data/session";
import { UNDO_TOAST_MS } from "@/features/expenses/quick-expense-hooks";
import { notifyDemoReadOnly, notifyOffline } from "@/lib/demo-notice";
import { isBrowserOffline } from "@/lib/network";
import type { DataProvider, SaveInput, SaveWorkPeriodInput } from "@/data/provider";
import type { Uuid } from "@/domain/types";
import type {
  WorkAllowance,
  WorkData,
  WorkEmployer,
  WorkPayer,
  WorkPayPeriod,
  WorkRate,
} from "@/domain/work-types";

const WORK_QUERY_KEY = queryKeys.work;

/** null while loading; needs a session and capabilities.work (the demo never asks). */
export function useWork() {
  const provider = useDataProvider();
  const { data: session } = useSession();
  return useQuery({
    queryKey: WORK_QUERY_KEY,
    queryFn: () => provider.work.load(),
    enabled: provider.capabilities.work && Boolean(session),
  });
}

export function useWorkAvailable(): boolean {
  return useDataProvider().capabilities.work;
}

function upsert<T extends { id: Uuid }>(items: readonly T[], item: T): T[] {
  return items.some((i) => i.id === item.id)
    ? items.map((i) => (i.id === item.id ? item : i))
    : [...items, item];
}

function useWorkMutation<I, R>(
  run: (provider: DataProvider, input: I) => Promise<R>,
  apply: (data: WorkData, result: R, input: I) => WorkData,
) {
  const provider = useDataProvider();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => run(provider, input),
    onSuccess: (result, input) => {
      client.setQueryData<WorkData>(WORK_QUERY_KEY, (data) =>
        data ? apply(data, result, input) : data,
      );
    },
  });
}

const byStartDesc = (a: WorkPayPeriod, b: WorkPayPeriod) => b.workStart.localeCompare(a.workStart);

export const useSaveEmployer = () =>
  useWorkMutation(
    (p, input: SaveInput<WorkEmployer>) => p.work.saveEmployer(input),
    (d, employer) => ({ ...d, employer }),
  );

export const useSavePayer = () =>
  useWorkMutation(
    (p, input: SaveInput<WorkPayer>) => p.work.savePayer(input),
    (d, payer) => ({ ...d, payers: upsert(d.payers, payer) }),
  );

export const useRemovePayer = () =>
  useWorkMutation(
    (p, id: Uuid) => p.work.removePayer(id),
    (d, _r, id) => ({ ...d, payers: d.payers.filter((x) => x.id !== id) }),
  );

export const useSaveRate = () =>
  useWorkMutation(
    (p, input: SaveInput<WorkRate>) => p.work.saveRate(input),
    (d, rate) => ({ ...d, rates: upsert(d.rates, rate) }),
  );

export const useRemoveRate = () =>
  useWorkMutation(
    (p, id: Uuid) => p.work.removeRate(id),
    (d, _r, id) => ({ ...d, rates: d.rates.filter((x) => x.id !== id) }),
  );

export const useSaveAllowance = () =>
  useWorkMutation(
    (p, input: SaveInput<WorkAllowance>) => p.work.saveAllowance(input),
    (d, allowance) => ({ ...d, allowances: upsert(d.allowances, allowance) }),
  );

export const useRemoveAllowance = () =>
  useWorkMutation(
    (p, id: Uuid) => p.work.removeAllowance(id),
    (d, _r, id) => ({ ...d, allowances: d.allowances.filter((x) => x.id !== id) }),
  );

export const useSavePeriod = () =>
  useWorkMutation(
    (p, input: SaveWorkPeriodInput) => p.work.savePeriod(input),
    (d, period) => ({ ...d, periods: upsert(d.periods, period).sort(byStartDesc) }),
  );

// ---------------------------------------------------------------------------
// Delete a pay period with Undo (spec 009 pattern, like use-deferred-delete.ts): the row hides at
// once and a 6 s toast offers Undo; the delete is committed when the toast ends or the page is
// left. Timers live at module level so navigating inside the app doesn't cancel them.
// ---------------------------------------------------------------------------
const pendingCommits = new Map<Uuid, () => void>();
let pagehideBound = false;
function bindPagehide() {
  if (pagehideBound || typeof window === "undefined") return;
  pagehideBound = true;
  window.addEventListener("pagehide", () => {
    for (const commit of [...pendingCommits.values()]) commit();
  });
}

export function useDeferredPeriodDelete(): {
  remove: (id: Uuid) => void;
  hidden: ReadonlySet<Uuid>;
} {
  const provider = useDataProvider();
  const client = useQueryClient();
  const t = useTranslations("work");
  const tc = useTranslations("common");
  const [hidden, setHidden] = useState<ReadonlySet<Uuid>>(new Set());
  const show = useCallback(
    (id: Uuid) => setHidden((prev) => new Set([...prev].filter((x) => x !== id))),
    [],
  );

  const remove = useCallback(
    (id: Uuid) => {
      if (!provider.capabilities.canWrite) return notifyDemoReadOnly();
      if (isBrowserOffline()) return notifyOffline();
      bindPagehide();
      setHidden((prev) => new Set([...prev, id]));
      let done = false;
      const commit = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pendingCommits.delete(id);
        provider.work
          .removePeriod(id)
          .then(() =>
            client.setQueryData<WorkData>(WORK_QUERY_KEY, (d) =>
              d ? { ...d, periods: d.periods.filter((x) => x.id !== id) } : d,
            ),
          )
          .catch(() => toast.error(tc("deleteFailed")))
          .finally(() => show(id));
      };
      const timer = setTimeout(commit, UNDO_TOAST_MS);
      pendingCommits.set(id, commit);
      toast(t("deleted"), {
        duration: UNDO_TOAST_MS,
        action: {
          label: tc("undo"),
          onClick: () => {
            done = true;
            clearTimeout(timer);
            pendingCommits.delete(id);
            show(id);
          },
        },
      });
    },
    [provider, client, t, tc, show],
  );

  return { remove, hidden };
}
