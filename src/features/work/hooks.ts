"use client";

/**
 * Spec 016 · Work section data (plan D1): its own query, outside FinanceSnapshot. Each write puts
 * the saved row straight into the cache (no full refetch), so totals update at once (SC-005).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDataProvider } from "@/data/context";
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

export const WORK_QUERY_KEY = ["work"] as const;

/** null while loading; `enabled` follows capabilities.work (the demo never asks). */
export function useWork() {
  const provider = useDataProvider();
  return useQuery({
    queryKey: WORK_QUERY_KEY,
    queryFn: () => provider.work.load(),
    enabled: provider.capabilities.work,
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

const byStartDesc = (a: WorkPayPeriod, b: WorkPayPeriod) => (a.workStart < b.workStart ? 1 : -1);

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

export const useRemovePeriod = () =>
  useWorkMutation(
    (p, id: Uuid) => p.work.removePeriod(id),
    (d, _r, id) => ({ ...d, periods: d.periods.filter((x) => x.id !== id) }),
  );
