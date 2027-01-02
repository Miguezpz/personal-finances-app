/**
 * Spec 018 · Shared cards repository. Moves rows only; every calculation lives in
 * src/domain/shared-cards.ts. RLS keeps everything per owner.
 */
import { cents } from "@/domain/money";
import type {
  NewSharedMovement,
  SharedCardUse,
  SharedMovement,
  SharedPayment,
  SharedStatement,
} from "@/domain/shared-cards-types";
import type { SharedCardsRepository } from "../../provider";
import type { AppSupabaseClient } from "../client";
import { centsOrNull, date, dateOrNull, type Row, uuid, uuidOrNull } from "../mappers";
import { chunk, exec, execNullable, selectAll } from "./query";

// ---------------------------------------------------------------------------
// Row ⇄ domain
// ---------------------------------------------------------------------------
const toUse = (r: Row<"shared_card_uses">): SharedCardUse => ({
  accountId: uuid(r.account_id),
  usedBy: r.used_by as SharedCardUse["usedBy"],
});

const toStatement = (r: Row<"shared_statements">): SharedStatement => ({
  id: uuid(r.id),
  accountId: uuid(r.account_id),
  month: date(r.month),
  cutOffOn: dateOrNull(r.cut_off_on),
  dueOn: dateOrNull(r.due_on),
  balance: centsOrNull(r.balance_cents),
  charges: centsOrNull(r.charges_cents),
  fileName: r.file_name,
  importedAt: r.imported_at,
});

const toMovement = (r: Row<"shared_movements">): SharedMovement => ({
  id: uuid(r.id),
  statementId: uuid(r.statement_id),
  position: r.position,
  occurredOn: date(r.occurred_on),
  description: r.description,
  kind: r.kind as SharedMovement["kind"],
  amount: cents(r.amount_cents),
  installmentNo: r.installment_no,
  installmentCount: r.installment_count,
  owner: r.owner as SharedMovement["owner"],
  suggested: r.suggested,
  momShare: centsOrNull(r.mom_share_cents),
  note: r.note,
  manual: r.manual,
  hidden: r.hidden,
  receivableId: uuidOrNull(r.receivable_id),
});

const toPayment = (r: Row<"shared_payments">): SharedPayment => ({
  id: uuid(r.id),
  month: date(r.month),
  paidOn: date(r.paid_on),
  amount: cents(r.amount_cents),
  note: r.note,
});

const movementRow = (m: NewSharedMovement) => ({
  occurred_on: m.occurredOn,
  description: m.description,
  kind: m.kind,
  amount_cents: m.amount,
  installment_no: m.installmentNo,
  installment_count: m.installmentCount,
  owner: m.owner,
  suggested: m.suggested,
  mom_share_cents: m.momShare,
  note: m.note,
  manual: m.manual,
  hidden: m.hidden,
  receivable_id: m.receivableId,
});

// ---------------------------------------------------------------------------
// Repository
// ---------------------------------------------------------------------------
export function createSharedCardsRepository(db: AppSupabaseClient): SharedCardsRepository {
  const movementsOf = async (statementId: string) =>
    (
      await selectAll((f, t) =>
        db
          .from("shared_movements")
          .select("*")
          .eq("statement_id", statementId)
          .order("id")
          .range(f, t),
      )
    )
      .map(toMovement)
      .sort((a, b) => a.position - b.position);

  return {
    async load() {
      const [uses, statements, movements, payments] = await Promise.all([
        selectAll((f, t) => db.from("shared_card_uses").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("shared_statements").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("shared_movements").select("*").order("id").range(f, t)),
        selectAll((f, t) => db.from("shared_payments").select("*").order("id").range(f, t)),
      ]);
      return {
        uses: uses.map(toUse),
        statements: statements.map(toStatement),
        movements: movements.map(toMovement).sort((a, b) => a.position - b.position),
        payments: payments.map(toPayment).sort((a, b) => a.paidOn.localeCompare(b.paidOn)),
      };
    },

    async saveCardUse({ accountId, usedBy }) {
      return toUse(
        await exec(
          db
            .from("shared_card_uses")
            .upsert(
              { account_id: accountId, used_by: usedBy },
              { onConflict: "user_id,account_id" },
            )
            .select("*")
            .single(),
        ),
      );
    },

    async saveStatement(input) {
      const id = await exec(
        db.rpc("save_shared_statement", {
          p_statement: {
            account_id: input.accountId,
            cut_off_on: input.cutOffOn,
            due_on: input.dueOn,
            balance_cents: input.balance,
            charges_cents: input.charges,
            file_name: input.fileName,
          },
          p_movements: input.movements.map(movementRow),
        }),
      );
      const [row, movements] = await Promise.all([
        exec(db.from("shared_statements").select("*").eq("id", id).single()),
        movementsOf(id),
      ]);
      return { statement: toStatement(row), movements };
    },

    async removeStatement(id) {
      await execNullable(db.from("shared_statements").delete().eq("id", id));
    },

    async addMovement({ accountId, month }, movement) {
      await execNullable(
        db
          .from("shared_statements")
          .upsert(
            { account_id: accountId, month },
            { onConflict: "user_id,account_id,month", ignoreDuplicates: true },
          ),
      );
      const statement = await exec(
        db
          .from("shared_statements")
          .select("*")
          .eq("account_id", accountId)
          .eq("month", month)
          .single(),
      );
      const row = await exec(
        db
          .from("shared_movements")
          .insert({ ...movementRow(movement), manual: true, statement_id: statement.id })
          .select("*")
          .single(),
      );
      return { statement: toStatement(statement), movement: toMovement(row) };
    },

    async updateMovements(ids, patch) {
      // Only the keys in the patch: supabase-js drops the undefined ones.
      const row = movementRow(patch as NewSharedMovement);
      const saved: SharedMovement[] = [];
      for (const some of chunk(ids, 100)) {
        const rows = await exec(db.from("shared_movements").update(row).in("id", some).select("*"));
        saved.push(...rows.map(toMovement));
      }
      return saved;
    },

    async addPayment(p) {
      return toPayment(
        await exec(
          db
            .from("shared_payments")
            .insert({ month: p.month, paid_on: p.paidOn, amount_cents: p.amount, note: p.note })
            .select("*")
            .single(),
        ),
      );
    },

    async removePayment(id) {
      await execNullable(db.from("shared_payments").delete().eq("id", id));
    },
  };
}
