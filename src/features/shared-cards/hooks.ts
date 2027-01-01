"use client";

/**
 * Spec 018 · Shared cards data (plan D10): its own query, outside FinanceSnapshot. Writes change
 * the cache at once; if one fails, only the rows it touched go back. One mutation scope, so two
 * quick taps reach the server in order.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useDataProvider } from "@/data/context";
import { isNotifiedGlobally } from "@/data/errors";
import { ProviderError, type DataProvider, type MovementPatch } from "@/data/provider";
import { queryKeys } from "@/data/query-keys";
import { useSession } from "@/data/session";
import type {
  NewSharedMovement,
  SharedCardsData,
  SharedCardUse,
  SharedMovement,
  SharedPayment,
  SharedStatement,
} from "@/domain/shared-cards-types";
import type { IsoDate, Uuid } from "@/domain/types";
import { isBrowserOffline } from "@/lib/network";

const KEY = queryKeys.sharedCards;
const SCOPE = { id: "shared-cards" };

/** null while loading; needs a session and capabilities.sharedCards (the demo never asks). */
export function useSharedCards() {
  const provider = useDataProvider();
  const { data: session } = useSession();
  return useQuery({
    queryKey: KEY,
    queryFn: () => provider.sharedCards.load(),
    enabled: provider.capabilities.sharedCards && Boolean(session),
  });
}

interface Change<I, R> {
  run: (provider: DataProvider, input: I) => Promise<R>;
  /** Applied at once; returns how to undo exactly that. */
  optimistic?: (data: SharedCardsData, input: I) => (data: SharedCardsData) => SharedCardsData;
  apply?: (data: SharedCardsData, result: R, input: I) => SharedCardsData;
  patch?: (data: SharedCardsData, input: I) => SharedCardsData;
}

function useChange<I, R>({ run, optimistic, apply, patch }: Change<I, R>) {
  const provider = useDataProvider();
  const client = useQueryClient();
  const t = useTranslations("sharedCards");
  const edit = (change: (data: SharedCardsData) => SharedCardsData) =>
    client.setQueryData<SharedCardsData>(KEY, (data) => (data ? change(data) : data));

  return useMutation({
    scope: SCOPE,
    mutationFn: (input: I) =>
      isBrowserOffline()
        ? Promise.reject(new ProviderError("OFFLINE", "No connection: the write was not sent"))
        : run(provider, input),
    onMutate: async (input: I) => {
      await client.cancelQueries({ queryKey: KEY });
      const data = client.getQueryData<SharedCardsData>(KEY);
      if (!data || !patch) return { undo: undefined };
      const undo = optimistic?.(data, input);
      edit((d) => patch(d, input));
      return { undo };
    },
    onError: (error, _input, context) => {
      if (context?.undo) edit(context.undo);
      if (!isNotifiedGlobally(error)) toast.error(t("saveFailed"));
    },
    onSuccess: (result, input) => {
      if (apply) edit((d) => apply(d, result, input));
    },
  });
}

/** Replaces the rows with the same id, keeping the order. */
const replace = <T extends { id: Uuid }>(items: readonly T[], saved: readonly T[]): T[] => {
  const byId = new Map(saved.map((s) => [s.id, s]));
  return items.map((i) => byId.get(i.id) ?? i);
};

const withStatement = (data: SharedCardsData, statement: SharedStatement) =>
  data.statements.some((s) => s.id === statement.id)
    ? data.statements
    : [...data.statements, statement];

export const useUpdateMovements = () =>
  useChange<{ ids: readonly Uuid[]; patch: MovementPatch }, SharedMovement[]>({
    run: (p, { ids, patch }) => p.sharedCards.updateMovements(ids, patch),
    patch: (d, { ids, patch }) => ({
      ...d,
      movements: d.movements.map((m) => (ids.includes(m.id) ? { ...m, ...patch } : m)),
    }),
    optimistic: (data, { ids }) => {
      const before = data.movements.filter((m) => ids.includes(m.id));
      return (d) => ({ ...d, movements: replace(d.movements, before) });
    },
    apply: (d, saved) => ({ ...d, movements: replace(d.movements, saved) }),
  });

export const useAddMovement = () =>
  useChange<
    { accountId: Uuid; month: IsoDate; movement: NewSharedMovement },
    { statement: SharedStatement; movement: SharedMovement }
  >({
    run: (p, { accountId, month, movement }) =>
      p.sharedCards.addMovement({ accountId, month }, movement),
    apply: (d, { statement, movement }) => ({
      ...d,
      statements: withStatement(d, statement),
      movements: [...d.movements, movement],
    }),
  });

export const useRemoveStatement = () =>
  useChange<Uuid, void>({
    run: (p, id) => p.sharedCards.removeStatement(id),
    apply: (d, _r, id) => ({
      ...d,
      statements: d.statements.filter((s) => s.id !== id),
      movements: d.movements.filter((m) => m.statementId !== id),
    }),
  });

export const useSaveCardUse = () =>
  useChange<SharedCardUse, SharedCardUse>({
    run: (p, use) => p.sharedCards.saveCardUse(use),
    apply: (d, use) => ({
      ...d,
      uses: [...d.uses.filter((u) => u.accountId !== use.accountId), use],
    }),
  });

export const useAddPayment = () =>
  useChange<Omit<SharedPayment, "id">, SharedPayment>({
    run: (p, payment) => p.sharedCards.addPayment(payment),
    apply: (d, payment) => ({ ...d, payments: [...d.payments, payment] }),
  });

export const useRemovePayment = () =>
  useChange<Uuid, void>({
    run: (p, id) => p.sharedCards.removePayment(id),
    apply: (d, _r, id) => ({ ...d, payments: d.payments.filter((p) => p.id !== id) }),
  });
