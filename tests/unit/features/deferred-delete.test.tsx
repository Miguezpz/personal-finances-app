/**
 * Spec 009 · US2: delete with Undo (research.md R3). The row disappears at once from every
 * snapshot reader; Undo brings it back without calling the server; after the toast's 6 s the
 * delete is committed; a failure restores it; the read-only demo never hides it.
 */
import { act, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockProvider } from "@/data/mock/provider";
import { useFinanceSnapshot } from "@/data/useFinanceSnapshot";
import { cents } from "@/domain/money";
import type { FinanceSnapshot, Uuid } from "@/domain/types";
import { UNDO_TOAST_MS } from "@/features/expenses/quick-expense-hooks";
import { ROW_EXIT_MS, useDeferredDelete } from "@/features/shared/use-deferred-delete";
import { usePendingDeletes } from "@/store/pending-deletes";
import {
  d,
  emptySnapshot,
  makeExpense,
  makeGoal,
  makeInstallment,
  makePayment,
  makeReceivable,
  testId,
} from "../../utils/fixtures";
import { createMemoryProvider } from "../../utils/memory-provider";
import { renderHookWithProviders } from "../../utils/renderWithProviders";

const coffee = makeExpense({ amount: cents(5_000), note: "Coffee" });
const snapshot = (): FinanceSnapshot => emptySnapshot({ expenses: [coffee] });
const selectIds = (s: FinanceSnapshot) => s.expenses.map((e) => e.id);

function useHarness() {
  const { remove } = useDeferredDelete();
  const { data } = useFinanceSnapshot(selectIds);
  return { remove, ids: data };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  usePendingDeletes.setState({ entries: [], leaving: new Set() });
});
afterEach(() => vi.useRealTimers());

describe("useDeferredDelete", () => {
  it("fades the row out, hides it, and Undo restores it without calling the server", async () => {
    const provider = createMemoryProvider(snapshot());
    const { result } = renderHookWithProviders(useHarness, { provider });
    await waitFor(() => expect(result.current.ids).toEqual([coffee.id]));

    act(() => result.current.remove({ kind: "expense", id: coffee.id, label: "Deleted" }));
    // Spec 010: first the exit animation…
    expect(usePendingDeletes.getState().leaving.has(`expense:${coffee.id}`)).toBe(true);
    expect(result.current.ids).toEqual([coffee.id]);
    // …then hidden.
    act(() => {
      vi.advanceTimersByTime(ROW_EXIT_MS);
    });
    expect(usePendingDeletes.getState().leaving.size).toBe(0);
    expect(result.current.ids).toEqual([]);

    // Undo = dropping the pending entry (what the toast's action does).
    act(() => usePendingDeletes.getState().remove(`expense:${coffee.id}`));
    expect(result.current.ids).toEqual([coffee.id]);
    expect(provider.expenses.remove).not.toHaveBeenCalled();
  });

  it("commits the delete when the Undo window closes", async () => {
    const provider = createMemoryProvider(snapshot());
    const { result } = renderHookWithProviders(useHarness, { provider });
    await waitFor(() => expect(result.current.ids).toEqual([coffee.id]));

    act(() => result.current.remove({ kind: "expense", id: coffee.id, label: "Deleted" }));
    await act(async () => {
      vi.advanceTimersByTime(UNDO_TOAST_MS);
    });
    await waitFor(() => expect(provider.expenses.remove).toHaveBeenCalledWith(coffee.id));
    expect(provider.state.snapshot.expenses).toEqual([]);
    expect(usePendingDeletes.getState().entries).toEqual([]);
    expect(result.current.ids).toEqual([]);
  });

  it("restores the row when the delete fails", async () => {
    const provider = createMemoryProvider(snapshot());
    provider.expenses.remove.mockRejectedValueOnce(new Error("boom"));
    const { result } = renderHookWithProviders(useHarness, { provider });
    await waitFor(() => expect(result.current.ids).toEqual([coffee.id]));

    act(() => result.current.remove({ kind: "expense", id: coffee.id, label: "Deleted" }));
    await act(async () => {
      vi.advanceTimersByTime(UNDO_TOAST_MS);
    });
    await waitFor(() => expect(provider.expenses.remove).toHaveBeenCalled());
    await waitFor(() => expect(result.current.ids).toEqual([coffee.id]));
  });

  it("deleting a goal drops its Saved moves too (spec 014, FR-014)", async () => {
    const goal = makeGoal({
      kind: "purchase",
      monthly: null,
      annual: null,
      target: cents(900_000),
    });
    const other = makeGoal({ name: "Other" });
    const move = (goalId: Uuid) => ({
      id: testId(),
      goalId,
      movedOn: d("2026-11-13"),
      amount: cents(300_000),
    });
    const provider = createMemoryProvider(
      emptySnapshot({ goals: [goal, other], savedMoves: [move(goal.id), move(other.id)] }),
    );
    const { result } = renderHookWithProviders(
      () => ({
        remove: useDeferredDelete().remove,
        moves: useFinanceSnapshot((s) => s.savedMoves.map((m) => m.goalId)).data,
      }),
      { provider },
    );
    await waitFor(() => expect(result.current.moves).toEqual([goal.id, other.id]));

    act(() => result.current.remove({ kind: "goal", id: goal.id, label: "Deleted" }));
    await act(async () => {
      vi.advanceTimersByTime(UNDO_TOAST_MS);
    });
    await waitFor(() => expect(provider.goals.remove).toHaveBeenCalledWith(goal.id));
    expect(result.current.moves).toEqual([other.id]);
    expect(provider.state.snapshot.goals.map((g) => g.id)).toEqual([other.id]);
  });

  it("the read-only demo never hides the row", async () => {
    const provider = createMockProvider({ snapshot: snapshot() });
    const { result } = renderHookWithProviders(useHarness, { provider });
    await waitFor(() => expect(result.current.ids).toEqual([coffee.id]));

    act(() => result.current.remove({ kind: "expense", id: coffee.id, label: "Deleted" }));
    expect(result.current.ids).toEqual([coffee.id]);
    expect(usePendingDeletes.getState().entries).toEqual([]);
  });
});

describe("useDeferredDelete · receivables (spec 017)", () => {
  const phone = makeReceivable({ total: cents(100_000), termMonths: 1 });
  const groupId = testId();
  const payment = makePayment({ receivableId: phone.id, amount: cents(100_000), groupId });
  const paid = makeInstallment({
    receivableId: phone.id,
    amount: cents(100_000),
    collected: cents(100_000),
    collectedOn: payment.paidOn,
    status: "collected",
  });
  const data = () =>
    emptySnapshot({ receivables: [phone], installments: [paid], receivablePayments: [payment] });
  const select = (s: FinanceSnapshot) => ({
    receivables: s.receivables.length,
    statuses: s.installments.map((i) => i.status),
    payments: s.receivablePayments.length,
  });
  const useReceivableHarness = () => ({
    remove: useDeferredDelete().remove,
    view: useFinanceSnapshot(select).data,
  });

  const removeAndCommit = async (kind: "receivable" | "receivablePayment", id: Uuid) => {
    const provider = createMemoryProvider(data());
    const { result } = renderHookWithProviders(useReceivableHarness, { provider });
    await waitFor(() => expect(result.current.view?.payments).toBe(1));
    act(() => result.current.remove({ kind, id, label: "Deleted" }));
    act(() => {
      vi.advanceTimersByTime(ROW_EXIT_MS);
    });
    const hidden = result.current.view;
    await act(async () => {
      vi.advanceTimersByTime(UNDO_TOAST_MS);
    });
    return { provider, hidden };
  };

  it("removing a payment recalculates the installments at once", async () => {
    const { provider, hidden } = await removeAndCommit("receivablePayment", groupId);
    expect(hidden).toEqual({ receivables: 1, statuses: ["pending"], payments: 0 });
    await waitFor(() =>
      expect(provider.receivables.removePaymentGroup).toHaveBeenCalledWith(groupId),
    );
  });

  it("removing a purchase takes its installments and payments", async () => {
    const { provider, hidden } = await removeAndCommit("receivable", phone.id);
    expect(hidden).toEqual({ receivables: 0, statuses: [], payments: 0 });
    await waitFor(() => expect(provider.receivables.remove).toHaveBeenCalledWith(phone.id));
  });
});
