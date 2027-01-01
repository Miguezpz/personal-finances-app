"use client";

/**
 * Record a payment from a debtor (spec 017, US1): amount, date and note, applied to the whole debt
 * or to one purchase, with a preview of what it covers (the same pure functions that are saved).
 * The money never enters Needs/Wants or the Safe-to-Spend (FR-026a).
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Money } from "@/components/money/Money";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { NewReceivablePayment } from "@/data/provider";
import { applyPayments, isOverdue, openInstallments, splitPayment } from "@/domain/installments";
import { formatCentsAsInput, parseMoneyInput } from "@/domain/parse";
import type { Cents, Installment, Uuid } from "@/domain/types";
import { notifySaveFailed } from "@/features/shared/retry-toast";
import { useToday } from "@/lib/use-today";
import { useAddPayments, useReceivables } from "./hooks";
import { paymentFormSchema, type PaymentFormInput, type PaymentFormOutput } from "./schemas";

type ReceivablesMessageKey = Parameters<ReturnType<typeof useTranslations<"receivables">>>[0];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  debtorId: Uuid;
  /** Preselected purchase; without it the payment goes to the whole debt. */
  receivableId?: Uuid;
  /** What was typed when a save failed (spec 009, "Retry"). */
  draft?: Partial<PaymentFormInput>;
}

const owedOn = (rows: readonly Installment[]) =>
  rows.reduce((s, i) => s + i.amount - i.collected, 0) as Cents;

export function PaymentDialog({ open, onOpenChange, debtorId, receivableId, draft }: Props) {
  const t = useTranslations("receivables");
  const tc = useTranslations("common");
  const locale = useLocale();
  const today = useToday();
  const { data } = useReceivables();
  const add = useAddPayments();

  const form = useForm<PaymentFormInput, unknown, PaymentFormOutput>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      amount: "",
      paidOn: today,
      note: "",
      receivableId: receivableId ?? "",
      ...draft,
    },
  });
  const [typedAmount, targetId] = useWatch({
    control: form.control,
    name: ["amount", "receivableId"],
  });
  const errors = form.formState.errors;
  const errorText = (key: string | undefined) => (key ? t(key as ReceivablesMessageKey) : null);

  const debtor = data?.debtors.find((d) => d.id === debtorId);
  const receivables = data?.receivables ?? [];
  const installments = data?.installments ?? [];
  const purchases = receivables.filter(
    (r) =>
      r.debtorId === debtorId && owedOn(installments.filter((i) => i.receivableId === r.id)) > 0,
  );
  const target = { debtorId, receivableId: (targetId as Uuid) || undefined };
  const pending = openInstallments(installments, receivables, target);
  const max = owedOn(pending);
  const amount = parseMoneyInput(typedAmount);
  const exceeds = amount !== null && amount > max;

  const shortcuts = [
    { key: "shortcutOverdue", value: owedOn(pending.filter((i) => isOverdue(i, today))) },
    { key: "shortcutNext", value: owedOn(pending.slice(0, 1)) },
    { key: "shortcutAll", value: max },
  ] as const;

  const parts =
    data && amount !== null && amount > 0 && !exceeds
      ? splitPayment(amount, installments, receivables, target)
      : [];
  const covers = coverage(parts);
  function coverage(split: typeof parts) {
    if (!data || split.length === 0) return [];
    const ids = new Set(split.map((p) => p.receivableId));
    const after = applyPayments(
      installments.filter((i) => ids.has(i.receivableId)),
      [
        ...data.receivablePayments,
        ...split.map((p, n) => ({
          ...p,
          id: `preview-${n}` as Uuid,
          groupId: "preview" as Uuid,
          paidOn: today,
          note: "",
          createdAt: "9999",
        })),
      ],
    );
    const before = new Map(installments.map((i) => [i.id, i.collected]));
    return after
      .filter((i) => i.collected > (before.get(i.id) ?? 0))
      .sort((a, b) => (a.dueOn < b.dueOn ? -1 : a.dueOn > b.dueOn ? 1 : a.seq - b.seq))
      .map((i) => ({
        installment: i,
        description: receivables.find((r) => r.id === i.receivableId)?.description ?? "",
        added: (i.collected - (before.get(i.id) ?? 0)) as Cents,
      }));
  }

  // Where the money goes: a card's payment, or nowhere for a loan.
  const inTarget = purchases.filter((r) => !targetId || r.id === targetId);
  const cardNames = [
    ...new Set(
      inTarget.flatMap((r) => data?.cards.find((c) => c.id === r.cardAccountId)?.name ?? []),
    ),
  ];
  const hasLoan = inTarget.some((r) => r.cardAccountId === null);
  const notice =
    cardNames.length === 0
      ? t("earmarkedLoan")
      : hasLoan
        ? t("earmarkedBoth")
        : t("earmarked", { card: new Intl.ListFormat(locale).format(cardNames) });

  async function onSubmit(values: PaymentFormOutput) {
    if (!data || values.amount > max) return;
    const typed = form.getValues();
    const groupId = crypto.randomUUID() as Uuid;
    const rows: NewReceivablePayment[] = splitPayment(
      values.amount,
      installments,
      receivables,
      target,
    ).map((p) => ({ ...p, groupId, paidOn: values.paidOn, note: values.note }));
    onOpenChange(false);
    try {
      await add.mutateAsync(rows);
      toast.success(t("paymentSaved"));
    } catch (e) {
      notifySaveFailed(
        e,
        {
          kind: "payment",
          debtorId,
          ...(receivableId ? { receivableId } : {}),
          draft: typed,
        },
        { failed: t("saveFailed"), retry: tc("retry") },
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("paymentTitle", { debtor: debtor?.name ?? "" })}</DialogTitle>
          <DialogDescription className="flex items-center gap-1">
            {t("owes")} <Money cents={max} />
          </DialogDescription>
        </DialogHeader>

        <form
          id="payment-form"
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-5"
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.amount) || exceeds}>
              <FieldLabel htmlFor="payment-amount">{t("amount")}</FieldLabel>
              <Input
                id="payment-amount"
                data-money
                inputMode="decimal"
                autoComplete="off"
                className="tabular-nums"
                {...form.register("amount")}
              />
              {exceeds ? (
                <FieldError>
                  {t("exceeds")} <Money cents={max} />
                </FieldError>
              ) : (
                errors.amount && <FieldError>{errorText(errors.amount.message)}</FieldError>
              )}
              <div className="flex flex-wrap gap-2">
                {shortcuts
                  .filter((s) => s.value > 0)
                  .map((s) => (
                    <Button
                      key={s.key}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="pointer-coarse:min-h-11"
                      data-testid={s.key}
                      onClick={() =>
                        form.setValue("amount", formatCentsAsInput(s.value), {
                          shouldValidate: form.formState.isSubmitted,
                        })
                      }
                    >
                      {t(s.key)}
                    </Button>
                  ))}
              </div>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.paidOn)}>
                <FieldLabel htmlFor="payment-date">{t("paidOn")}</FieldLabel>
                <Input id="payment-date" type="date" {...form.register("paidOn")} />
                {errors.paidOn && <FieldError>{errorText(errors.paidOn.message)}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="payment-target">{t("applyTo")}</FieldLabel>
                <NativeSelect id="payment-target" {...form.register("receivableId")}>
                  <NativeSelectOption value="">{t("wholeDebt")}</NativeSelectOption>
                  {purchases.map((r) => (
                    <NativeSelectOption key={r.id} value={r.id}>
                      {r.description}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            <Field data-invalid={Boolean(errors.note)}>
              <FieldLabel htmlFor="payment-note">{t("note")}</FieldLabel>
              <Input id="payment-note" maxLength={200} {...form.register("note")} />
              {errors.note && <FieldError>{errorText(errors.note.message)}</FieldError>}
            </Field>
          </FieldGroup>

          <section aria-labelledby="payment-preview" className="rounded-lg border p-3 text-sm">
            <h3 id="payment-preview" className="mb-2 font-medium">
              {t("preview")}
            </h3>
            {covers.length === 0 ? (
              <p className="text-muted-foreground">{t("previewEmpty")}</p>
            ) : (
              <>
                <ul className="flex flex-col gap-1" data-testid="payment-preview">
                  {covers.map(({ installment, description, added }) => (
                    <li key={installment.id} className="flex justify-between gap-3">
                      <span className="min-w-0">
                        {t("covers", { description, seq: installment.seq })} ·{" "}
                        <span className="text-muted-foreground">
                          {t(`status.${installment.status}`)}
                        </span>
                      </span>
                      <Money cents={added} />
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex justify-between gap-3 border-t pt-2 font-medium">
                  {t("remainingAfter")} <Money cents={(max - (amount ?? 0)) as Cents} />
                </p>
              </>
            )}
          </section>

          <Alert>
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="payment-form" data-testid="save-payment">
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
