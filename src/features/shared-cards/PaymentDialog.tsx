"use client";

/** Spec 018 · Records a transfer from mom. It proposes what is left. */
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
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
import { formatCentsAsInput } from "@/domain/parse";
import type { Cents, IsoDate } from "@/domain/types";
import { formatMonth } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { useAddPayment } from "./hooks";
import { paymentFormSchema, type PaymentFormInput, type PaymentFormOutput } from "./schemas";

type MessageKey = Parameters<ReturnType<typeof useTranslations<"sharedCards">>>[0];

export function PaymentDialog({
  month,
  today,
  pending,
  onClose,
}: {
  month: IsoDate;
  today: IsoDate;
  pending: Cents;
  onClose: () => void;
}) {
  const t = useTranslations("sharedCards");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const add = useAddPayment();
  const form = useForm<PaymentFormInput, unknown, PaymentFormOutput>({
    resolver: zodResolver(paymentFormSchema),
    defaultValues: {
      amount: pending > 0 ? formatCentsAsInput(pending) : "",
      paidOn: today,
      note: "",
    },
  });
  const errors = form.formState.errors;
  const errorText = (key: string | undefined) => (key ? t(key as MessageKey) : null);

  function onSubmit(values: PaymentFormOutput) {
    add.mutate({ month, ...values }, { onSuccess: () => toast.success(t("paymentSaved")) });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("recordPayment")}</DialogTitle>
          <DialogDescription>
            {t("statementOf", { month: formatMonth(month, locale, "long") })}
          </DialogDescription>
        </DialogHeader>
        <form id="shared-payment" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.amount)}>
                <FieldLabel htmlFor="shared-payment-amount">{t("amount")}</FieldLabel>
                <Input
                  id="shared-payment-amount"
                  data-money
                  inputMode="decimal"
                  autoComplete="off"
                  className="tabular-nums"
                  {...form.register("amount")}
                />
                {errors.amount && <FieldError>{errorText(errors.amount.message)}</FieldError>}
              </Field>
              <Field data-invalid={Boolean(errors.paidOn)}>
                <FieldLabel htmlFor="shared-payment-date">{t("date")}</FieldLabel>
                <Input id="shared-payment-date" type="date" {...form.register("paidOn")} />
                {errors.paidOn && <FieldError>{errorText(errors.paidOn.message)}</FieldError>}
              </Field>
            </div>
            <Field data-invalid={Boolean(errors.note)}>
              <FieldLabel htmlFor="shared-payment-note">{t("note")}</FieldLabel>
              <Input id="shared-payment-note" maxLength={200} {...form.register("note")} />
              {errors.note && <FieldError>{errorText(errors.note.message)}</FieldError>}
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="shared-payment" data-testid="save-shared-payment">
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
