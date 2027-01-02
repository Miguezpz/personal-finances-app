/**
 * Spec 018 · The purchase dialog. The amount is always typed positive; the kind gives the sign.
 * Messages are i18n keys of the `sharedCards` namespace.
 */
import { z } from "zod";
import { isIsoDate } from "@/domain/dates";
import { cents } from "@/domain/money";
import { parseMoneyInput } from "@/domain/parse";
import type { Cents, IsoDate, Uuid } from "@/domain/types";

/** Kinds added by hand: card payments only come from statements. */
export const MANUAL_KINDS = ["purchase", "installment", "fee", "refund"] as const;

export const movementFormSchema = z
  .object({
    accountId: z.string().min(1, "cardRequired"),
    kind: z.enum(MANUAL_KINDS),
    description: z.string().trim().min(1, "descriptionRequired").max(120, "descriptionTooLong"),
    occurredOn: z
      .string()
      .refine(isIsoDate, "invalidDate")
      .transform((v) => v as IsoDate),
    amount: z.string().transform((value, ctx) => {
      const parsed = parseMoneyInput(value);
      if (parsed === null || parsed <= 0) {
        ctx.addIssue({ code: "custom", message: "invalidAmount" });
        return z.NEVER;
      }
      return parsed;
    }),
    note: z.string().trim().max(200, "noteTooLong"),
    /** "" = not in Receivables. */
    receivableId: z.string(),
  })
  .transform((v) => ({
    ...v,
    accountId: v.accountId as Uuid,
    amount: v.kind === "refund" ? cents(-v.amount) : v.amount,
    receivableId: v.receivableId ? (v.receivableId as Uuid) : null,
  }));

export type MovementFormInput = z.input<typeof movementFormSchema>;
export type MovementFormOutput = z.output<typeof movementFormSchema>;

/** A transfer from mom. */
export const paymentFormSchema = z.object({
  amount: z.string().transform((value, ctx) => {
    const parsed = parseMoneyInput(value);
    if (parsed === null || parsed <= 0) {
      ctx.addIssue({ code: "custom", message: "invalidAmount" });
      return z.NEVER;
    }
    return parsed;
  }),
  paidOn: z
    .string()
    .refine(isIsoDate, "invalidDate")
    .transform((v) => v as IsoDate),
  note: z.string().trim().max(200, "noteTooLong"),
});

export type PaymentFormInput = z.input<typeof paymentFormSchema>;
export type PaymentFormOutput = z.output<typeof paymentFormSchema>;

/** "Mom pays" of a shared purchase, typed positive. "" = half (null). */
export function parseMomShare(
  value: string,
  amount: Cents,
): { share: Cents | null } | { error: "invalidAmount" | "shareTooHigh" } {
  if (value.trim() === "") return { share: null };
  const parsed = parseMoneyInput(value);
  if (parsed === null || parsed < 0) return { error: "invalidAmount" };
  if (parsed > Math.abs(amount)) return { error: "shareTooHigh" };
  return { share: cents(amount < 0 ? -parsed || 0 : parsed) };
}
