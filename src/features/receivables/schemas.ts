/**
 * Receivable (MSI for a third party, or a loan) and payment forms (T098, spec 017). Messages are i18n keys of the
 * `receivables` namespace. The debtor is either an existing one or a new name.
 */
import { z } from "zod";
import { isIsoDate } from "@/domain/dates";
import { MAX_TERM_MONTHS } from "@/domain/installments";
import { parseMoneyInput } from "@/domain/parse";
import type { Cents, IsoDate, Uuid } from "@/domain/types";

const money = z.string().transform((value, ctx) => {
  const parsed = parseMoneyInput(value);
  if (parsed === null || parsed <= 0) {
    ctx.addIssue({ code: "custom", message: "invalidAmount" });
    return z.NEVER;
  }
  return parsed as Cents;
});

const isoDate = z
  .string()
  .refine(isIsoDate, "invalidDate")
  .transform((v) => v as IsoDate);

export const receivableFormSchema = z
  .object({
    /** "card" = bought with my card; "loan" = money lent, no card (spec 017). */
    kind: z.enum(["card", "loan"]),
    debtorId: z.string(),
    newDebtorName: z.string().trim().max(80, "debtorNameTooLong"),
    description: z.string().trim().min(1, "descriptionRequired").max(120, "descriptionTooLong"),
    total: money,
    termMonths: z.string().transform((value, ctx) => {
      const n = /^\d{1,2}$/.test(value.trim()) ? Number(value) : Number.NaN;
      if (!Number.isInteger(n) || n < 1 || n > MAX_TERM_MONTHS) {
        ctx.addIssue({ code: "custom", message: "invalidTerm" });
        return z.NEVER;
      }
      return n;
    }),
    cardAccountId: z.string(),
    purchaseDate: isoDate,
    /** Loans only: the first collection date. */
    firstDueOn: z.string(),
  })
  .superRefine((v, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (!v.debtorId && !v.newDebtorName) issue("debtorId", "debtorRequired");
    if (v.kind === "card" && !v.cardAccountId) issue("cardAccountId", "cardRequired");
    if (v.kind === "loan" && !isIsoDate(v.firstDueOn)) issue("firstDueOn", "invalidDate");
  })
  .transform((v) => ({
    debtor: v.debtorId ? { id: v.debtorId as Uuid } : { name: v.newDebtorName },
    description: v.description,
    total: v.total,
    termMonths: v.termMonths,
    cardAccountId: v.kind === "card" ? (v.cardAccountId as Uuid) : null,
    purchaseDate: v.purchaseDate,
    firstDueOn: v.firstDueOn as IsoDate,
  }));

export type ReceivableFormInput = z.input<typeof receivableFormSchema>;
export type ReceivableFormOutput = z.output<typeof receivableFormSchema>;

/** One amount received from a debtor. The maximum (what is owed) is checked in the dialog. */
export const paymentFormSchema = z.object({
  amount: money,
  paidOn: isoDate,
  note: z.string().trim().max(200, "noteTooLong"),
  /** "" = the whole debt. */
  receivableId: z.string(),
});

export type PaymentFormInput = z.input<typeof paymentFormSchema>;
export type PaymentFormOutput = z.output<typeof paymentFormSchema>;
