"use client";

/**
 * Receivable hooks (T098, spec 017): snapshot selectors + optimistic writes. Purchases and
 * payments only change what the debtor owes — never a bucket (FR-026a).
 */
import type { CreateReceivableInput, NewEntity, NewReceivablePayment } from "@/data/provider";
import { replaceTemp, useSnapshotMutation } from "@/data/snapshot-cache";
import { useFinanceSnapshot } from "@/data/useFinanceSnapshot";
import { applyPayments } from "@/domain/installments";
import type {
  Debtor,
  FinanceSnapshot,
  Installment,
  Receivable,
  ReceivablePayment,
  Uuid,
} from "@/domain/types";

const selectReceivableData = (s: FinanceSnapshot) => ({
  debtors: s.debtors,
  receivables: s.receivables,
  installments: s.installments,
  receivablePayments: s.receivablePayments,
  cards: s.accounts.filter((a) => a.kind === "credit_card"),
  leadDays: s.settings.collectionLeadDays,
});

export function useReceivables() {
  return useFinanceSnapshot(selectReceivableData);
}

const tempId = () => crypto.randomUUID() as Uuid;

/** The snapshot with these payments, the installments of `changed` purchases recalculated. */
export function withPayments(
  s: FinanceSnapshot,
  receivablePayments: readonly ReceivablePayment[],
  changed: readonly Uuid[],
): FinanceSnapshot {
  const ids = new Set(changed);
  const next = new Map(
    applyPayments(
      s.installments.filter((i) => ids.has(i.receivableId)),
      receivablePayments,
    ).map((i) => [i.id, i]),
  );
  return {
    ...s,
    receivablePayments,
    installments: s.installments.map((i) => next.get(i.id) ?? i),
  };
}

const pendingRows = (
  receivableId: Uuid,
  installments: CreateReceivableInput["installments"],
): Installment[] =>
  installments.map((i) => ({
    ...i,
    id: tempId(),
    receivableId,
    collected: 0 as Installment["collected"],
    collectedOn: null,
    status: "pending",
  }));

export function useCreateDebtor() {
  return useSnapshotMutation<NewEntity<Debtor>, Debtor>({
    mutationFn: (provider, input) => provider.receivables.createDebtor(input),
    optimistic: (s, input, { tempId: id }) => ({ ...s, debtors: [...s.debtors, { ...input, id }] }),
    created: (s, debtor, { tempId: id }) => ({ ...s, debtors: replaceTemp(s.debtors, id, debtor) }),
  });
}

export function useCreateReceivable() {
  return useSnapshotMutation<CreateReceivableInput, Receivable>({
    mutationFn: (provider, input) => provider.receivables.create(input),
    optimistic: (s, { receivable, installments }, { tempId: id }) => ({
      ...s,
      receivables: [...s.receivables, { ...receivable, id }],
      installments: [...s.installments, ...pendingRows(id, installments)],
    }),
    // The receivable gets its server id at once; its installments keep temporary ids until the
    // refetch (the create RPC only returns the header).
    created: (s, row, { tempId: id }) => ({
      ...s,
      receivables: replaceTemp(s.receivables, id, row),
      installments: s.installments.map((i) =>
        i.receivableId === id ? { ...i, receivableId: row.id } : i,
      ),
    }),
  });
}

export function useUpdateReceivable() {
  return useSnapshotMutation<{ id: Uuid; input: CreateReceivableInput }, Receivable>({
    mutationFn: (provider, { id, input }) => provider.receivables.update(id, input),
    optimistic: (s, { id, input }) =>
      withPayments(
        {
          ...s,
          receivables: s.receivables.map((r) => (r.id === id ? { ...input.receivable, id } : r)),
          installments: [
            ...s.installments.filter((i) => i.receivableId !== id),
            ...pendingRows(id, input.installments),
          ],
        },
        s.receivablePayments,
        [id],
      ),
  });
}

/** Every row of one payment (same groupId). */
export function useAddPayments() {
  return useSnapshotMutation<readonly NewReceivablePayment[], ReceivablePayment[]>({
    mutationFn: (provider, rows) => provider.receivables.addPayments(rows),
    optimistic: (s, rows) => {
      // "Now", so the optimistic order matches the server's.
      const createdAt = new Date().toISOString();
      return withPayments(
        s,
        [...s.receivablePayments, ...rows.map((p) => ({ ...p, id: tempId(), createdAt }))],
        rows.map((p) => p.receivableId),
      );
    },
    created: (s, saved) => ({
      ...s,
      receivablePayments: [
        ...s.receivablePayments.filter((p) => p.groupId !== saved[0]?.groupId),
        ...saved,
      ],
    }),
  });
}
