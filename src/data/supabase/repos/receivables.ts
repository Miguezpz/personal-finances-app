import type { CreateReceivableInput, ReceivablesRepository } from "../../provider";
import type { AppSupabaseClient } from "../client";
import { toDebtor, toInstallment, toReceivable, toReceivablePayment } from "../mappers";
import { exec, execNullable, selectAll } from "./query";

const rpcArgs = ({ receivable, installments }: CreateReceivableInput) => ({
  p_receivable: {
    debtor_id: receivable.debtorId,
    card_account_id: receivable.cardAccountId,
    description: receivable.description,
    total_cents: receivable.total,
    term_months: receivable.termMonths,
    purchase_date: receivable.purchaseDate,
  },
  p_installments: installments.map((i) => ({
    seq: i.seq,
    due_on: i.dueOn,
    card_due_on: i.cardDueOn,
    amount_cents: i.amount,
  })),
});

export function createReceivablesRepository(db: AppSupabaseClient): ReceivablesRepository {
  const readReceivable = async (id: string) =>
    toReceivable(await exec(db.from("receivables").select("*").eq("id", id).single()));
  return {
    async listDebtors() {
      const rows = await selectAll((from, to) =>
        db.from("debtors").select("*").order("id").range(from, to),
      );
      return rows.map(toDebtor);
    },

    async createDebtor(input) {
      const row = await exec(db.from("debtors").insert({ name: input.name }).select("*").single());
      return toDebtor(row);
    },

    async list() {
      const [receivables, installments, payments] = await Promise.all([
        selectAll((from, to) => db.from("receivables").select("*").order("id").range(from, to)),
        selectAll((from, to) => db.from("installments").select("*").order("id").range(from, to)),
        selectAll((from, to) =>
          db.from("receivable_payments").select("*").order("id").range(from, to),
        ),
      ]);
      return {
        receivables: receivables.map(toReceivable),
        installments: installments.map(toInstallment),
        payments: payments.map(toReceivablePayment),
      };
    },

    async create(input) {
      // Atomic purchase + installments; Σ and count are validated at COMMIT (→ VALIDATION).
      const id = await exec(db.rpc("create_receivable", rpcArgs(input)));
      return readReceivable(id);
    },

    async update(id, input) {
      // Rewrites the calendar and applies the payments again (a total below them → VALIDATION).
      await execNullable(db.rpc("update_receivable", { p_id: id, ...rpcArgs(input) }));
      return readReceivable(id);
    },

    async addPayments(payments) {
      // One insert, so a payment spread over several purchases is all or nothing.
      const rows = await exec(
        db
          .from("receivable_payments")
          .insert(
            payments.map((p) => ({
              receivable_id: p.receivableId,
              group_id: p.groupId,
              paid_on: p.paidOn,
              amount_cents: p.amount,
              note: p.note,
            })),
          )
          .select("*"),
      );
      return rows.map(toReceivablePayment);
    },

    async removePaymentGroup(groupId) {
      await execNullable(db.from("receivable_payments").delete().eq("group_id", groupId));
    },

    async remove(id) {
      await execNullable(db.from("receivables").delete().eq("id", id)); // the rest cascades
    },
  };
}
