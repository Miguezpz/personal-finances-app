"use client";

/**
 * Register or edit what someone owes (T099, FR-022…024; spec 017): an MSI purchase on my card, or
 * money lent without one. Live preview of the collection calendar, computed by the same pure
 * function that is saved; purchase + installments go through the atomic RPC.
 * It is NOT an expense: it never touches Needs/Wants (FR-020).
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { notifySaveFailed } from "@/features/shared/retry-toast";
import { Money } from "@/components/money/Money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useFinanceSnapshot } from "@/data/useFinanceSnapshot";
import { isIsoDate } from "@/domain/dates";
import {
  buildCollectionSchedule,
  buildLoanSchedule,
  MAX_TERM_MONTHS,
  type ScheduledInstallment,
} from "@/domain/installments";
import { formatCentsAsInput, parseMoneyInput } from "@/domain/parse";
import type { Cents, FinanceSnapshot, Receivable, Uuid } from "@/domain/types";
import { formatDate } from "@/i18n/format";
import { useToday } from "@/lib/use-today";
import { selectLocale, usePreferences } from "@/store/preferences";
import { useCreateDebtor, useCreateReceivable, useUpdateReceivable } from "./hooks";
import {
  receivableFormSchema,
  type ReceivableFormInput,
  type ReceivableFormOutput,
} from "./schemas";

type ReceivablesMessageKey = Parameters<ReturnType<typeof useTranslations<"receivables">>>[0];

const selectFormData = (s: FinanceSnapshot) => ({
  debtors: s.debtors,
  cards: s.accounts.filter((a) => a.kind === "credit_card"),
  installments: s.installments,
  payments: s.receivablePayments,
  leadDays: s.settings.collectionLeadDays,
});

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The purchase to edit; null = a new one. */
  receivable?: Receivable | null;
  /** What was typed when a save failed (spec 009, "Retry"). */
  draft?: Partial<ReceivableFormInput>;
}

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

export function AddReceivableDialog({ open, onOpenChange, receivable = null, draft }: Props) {
  const t = useTranslations("receivables");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const today = useToday();
  const { data } = useFinanceSnapshot(selectFormData);
  const createDebtor = useCreateDebtor();
  const createReceivable = useCreateReceivable();
  const updateReceivable = useUpdateReceivable();
  const current = useMemo(
    () =>
      (data?.installments ?? [])
        .filter((i) => i.receivableId === receivable?.id)
        .sort((a, b) => a.seq - b.seq),
    [data, receivable],
  );
  const paid = (data?.payments ?? []).reduce(
    (sum, p) => (p.receivableId === receivable?.id ? sum + p.amount : sum),
    0,
  ) as Cents;
  // Archived cards aren't offered, except the one this purchase already uses.
  const cards = (data?.cards ?? []).filter(
    (c) => !c.archived || c.id === receivable?.cardAccountId,
  );

  const form = useForm<ReceivableFormInput, unknown, ReceivableFormOutput>({
    resolver: zodResolver(receivableFormSchema),
    defaultValues: {
      kind: receivable && receivable.cardAccountId === null ? "loan" : "card",
      debtorId: receivable?.debtorId ?? "",
      newDebtorName: "",
      description: receivable?.description ?? "",
      total: receivable ? formatCentsAsInput(receivable.total) : "",
      termMonths: String(receivable?.termMonths ?? 6),
      cardAccountId: receivable?.cardAccountId ?? "",
      purchaseDate: receivable?.purchaseDate ?? today,
      firstDueOn: receivable && receivable.cardAccountId === null ? (current[0]?.dueOn ?? "") : "",
      ...draft,
    },
  });
  const [kind, debtorId, total, termMonths, cardAccountId, purchaseDate, firstDueOn] = useWatch({
    control: form.control,
    name: [
      "kind",
      "debtorId",
      "total",
      "termMonths",
      "cardAccountId",
      "purchaseDate",
      "firstDueOn",
    ],
  });
  const isLoan = kind === "loan";
  const errors = form.formState.errors;
  const errorText = (key: string | undefined) => (key ? t(key as ReceivablesMessageKey) : null);

  /**
   * The calendar to save, or null while the fields that define it are incomplete. An edit that
   * leaves them untouched keeps the stored dates, so renaming a purchase never moves them.
   */
  function scheduleFor(v: {
    total: number | null;
    termMonths: number;
    cardAccountId: string | null;
    purchaseDate: string;
    firstDueOn: string;
  }): ScheduledInstallment[] | null {
    const { total, termMonths: term, cardAccountId: cardId, purchaseDate, firstDueOn } = v;
    if (!total || !Number.isInteger(term) || term < 1 || term > MAX_TERM_MONTHS) return null;
    const unchanged =
      receivable !== null &&
      current.length === term &&
      receivable.total === total &&
      receivable.cardAccountId === cardId &&
      (cardId === null
        ? current[0]?.dueOn === firstDueOn
        : receivable.purchaseDate === purchaseDate);
    if (unchanged) {
      return current.map(({ seq, dueOn, cardDueOn, amount }) => ({
        seq,
        dueOn,
        cardDueOn,
        amount,
      }));
    }
    try {
      if (cardId === null) {
        return isIsoDate(firstDueOn) ? buildLoanSchedule(total as Cents, term, firstDueOn) : null;
      }
      const card = data?.cards.find((c) => c.id === cardId);
      if (!card || !isIsoDate(purchaseDate)) return null;
      return buildCollectionSchedule(card, total as Cents, term, purchaseDate, data?.leadDays ?? 3);
    } catch {
      return null;
    }
  }

  const preview =
    isLoan || cardAccountId
      ? scheduleFor({
          total: parseMoneyInput(total),
          termMonths: Number(termMonths),
          cardAccountId: isLoan ? null : cardAccountId,
          purchaseDate,
          firstDueOn,
        })
      : null;

  async function onSubmit(values: ReceivableFormOutput) {
    if (values.total < paid) {
      form.setError("total", { message: "totalBelowPaid" });
      return;
    }
    let typed = form.getValues();
    const schedule = scheduleFor(values);
    if (!schedule) return;
    onOpenChange(false);
    try {
      let debtorIdToUse: Uuid;
      if ("id" in values.debtor) debtorIdToUse = values.debtor.id;
      else {
        // A person typed again (or by a retried save) is the one that already exists.
        const name = values.debtor.name;
        const existing = data?.debtors.find((d) => sameName(d.name, name));
        debtorIdToUse = existing?.id ?? (await createDebtor.mutateAsync({ name })).id;
        typed = { ...typed, debtorId: debtorIdToUse, newDebtorName: "" };
      }
      const input = {
        receivable: {
          debtorId: debtorIdToUse,
          cardAccountId: values.cardAccountId,
          description: values.description,
          total: values.total,
          termMonths: values.termMonths,
          purchaseDate: values.purchaseDate,
        },
        installments: schedule,
      };
      if (receivable) await updateReceivable.mutateAsync({ id: receivable.id, input });
      else await createReceivable.mutateAsync(input);
      toast.success(t(receivable ? "updated" : "saved"));
    } catch (e) {
      notifySaveFailed(
        e,
        { kind: "receivable", receivable, draft: typed },
        { failed: t("saveFailed"), retry: tc("retry") },
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(receivable ? "editTitle" : "addTitle")}</DialogTitle>
          <DialogDescription>
            {t(isLoan ? "addDescriptionLoan" : "addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form
          id="receivable-form"
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-5"
        >
          <FieldGroup>
            <FieldSet>
              <FieldLegend variant="label">{t("kindLegend")}</FieldLegend>
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                {(["card", "loan"] as const).map((value) => (
                  <label
                    key={value}
                    className="flex items-center gap-2 text-sm pointer-coarse:min-h-11"
                  >
                    <input
                      type="radio"
                      value={value}
                      className="size-4 accent-primary"
                      {...form.register("kind", {
                        // One payment is the usual loan; six months the usual card purchase.
                        onChange: () => {
                          if (!receivable && !form.getFieldState("termMonths").isDirty) {
                            form.setValue("termMonths", value === "loan" ? "1" : "6");
                          }
                        },
                      })}
                    />
                    {t(value === "card" ? "kindCard" : "kindLoan")}
                  </label>
                ))}
              </div>
            </FieldSet>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.debtorId)}>
                <FieldLabel htmlFor="receivable-debtor">{t("debtor")}</FieldLabel>
                <NativeSelect id="receivable-debtor" {...form.register("debtorId")}>
                  <NativeSelectOption value="">{t("newDebtor")}</NativeSelectOption>
                  {(data?.debtors ?? []).map((debtor) => (
                    <NativeSelectOption key={debtor.id} value={debtor.id}>
                      {debtor.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {errors.debtorId && <FieldError>{errorText(errors.debtorId.message)}</FieldError>}
              </Field>
              {!debtorId && (
                <Field data-invalid={Boolean(errors.newDebtorName)}>
                  <FieldLabel htmlFor="receivable-debtor-name">{t("newDebtorName")}</FieldLabel>
                  <Input
                    id="receivable-debtor-name"
                    maxLength={80}
                    {...form.register("newDebtorName")}
                  />
                  {errors.newDebtorName && (
                    <FieldError>{errorText(errors.newDebtorName.message)}</FieldError>
                  )}
                </Field>
              )}
            </div>

            <Field data-invalid={Boolean(errors.description)}>
              <FieldLabel htmlFor="receivable-description">
                {t(isLoan ? "loanDescription" : "itemDescription")}
              </FieldLabel>
              <Input
                id="receivable-description"
                maxLength={120}
                placeholder={t(isLoan ? "loanPlaceholder" : "descriptionPlaceholder")}
                {...form.register("description")}
              />
              {errors.description && (
                <FieldError>{errorText(errors.description.message)}</FieldError>
              )}
            </Field>

            <div className="grid grid-cols-[1fr_7rem] gap-4">
              <Field data-invalid={Boolean(errors.total)}>
                <FieldLabel htmlFor="receivable-total">{t("total")}</FieldLabel>
                <Input
                  id="receivable-total"
                  data-money
                  inputMode="decimal"
                  autoComplete="off"
                  className="tabular-nums"
                  {...form.register("total")}
                />
                {errors.total && (
                  <FieldError>
                    {errorText(errors.total.message)}
                    {errors.total.message === "totalBelowPaid" && (
                      <>
                        {" "}
                        <Money cents={paid} />
                      </>
                    )}
                  </FieldError>
                )}
              </Field>
              <Field data-invalid={Boolean(errors.termMonths)}>
                <FieldLabel htmlFor="receivable-term">
                  {t(isLoan ? "paymentCount" : "termMonths")}
                </FieldLabel>
                <Input
                  id="receivable-term"
                  inputMode="numeric"
                  autoComplete="off"
                  {...form.register("termMonths")}
                />
              </Field>
            </div>
            {errors.termMonths && <FieldError>{errorText(errors.termMonths.message)}</FieldError>}

            <div className="grid gap-4 sm:grid-cols-2">
              {!isLoan && (
                <Field data-invalid={Boolean(errors.cardAccountId)}>
                  <FieldLabel htmlFor="receivable-card">{t("card")}</FieldLabel>
                  <NativeSelect id="receivable-card" {...form.register("cardAccountId")}>
                    <NativeSelectOption value="">{t("chooseCard")}</NativeSelectOption>
                    {cards.map((c) => (
                      <NativeSelectOption key={c.id} value={c.id}>
                        {c.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {cards.length === 0 && <FieldDescription>{t("noCards")}</FieldDescription>}
                  {errors.cardAccountId && (
                    <FieldError>{errorText(errors.cardAccountId.message)}</FieldError>
                  )}
                </Field>
              )}
              <Field data-invalid={Boolean(errors.purchaseDate)}>
                <FieldLabel htmlFor="receivable-date">
                  {t(isLoan ? "loanDate" : "purchaseDate")}
                </FieldLabel>
                <Input id="receivable-date" type="date" {...form.register("purchaseDate")} />
                {errors.purchaseDate && (
                  <FieldError>{errorText(errors.purchaseDate.message)}</FieldError>
                )}
              </Field>
              {isLoan && (
                <Field data-invalid={Boolean(errors.firstDueOn)}>
                  <FieldLabel htmlFor="receivable-first-due">{t("firstDueOn")}</FieldLabel>
                  <Input id="receivable-first-due" type="date" {...form.register("firstDueOn")} />
                  {errors.firstDueOn && (
                    <FieldError>{errorText(errors.firstDueOn.message)}</FieldError>
                  )}
                </Field>
              )}
            </div>
          </FieldGroup>

          <section aria-labelledby="schedule-preview" className="rounded-lg border p-3">
            <h3 id="schedule-preview" className="mb-2 text-sm font-medium">
              {t("schedulePreview")}
            </h3>
            {preview ? (
              <table className="w-full text-sm" data-testid="schedule-preview">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 font-normal">#</th>
                    <th className="py-1 font-normal">{t("collectBy")}</th>
                    {!isLoan && <th className="py-1 font-normal">{t("cardDue")}</th>}
                    <th className="py-1 text-right font-normal">{t("amount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.map((i) => (
                    <tr key={i.seq} className="border-t">
                      <td className="py-1">{i.seq}</td>
                      <td className="py-1">{formatDate(i.dueOn, locale, "short")}</td>
                      {!isLoan && (
                        <td className="py-1 text-muted-foreground">
                          {i.cardDueOn && formatDate(i.cardDueOn, locale, "short")}
                        </td>
                      )}
                      <td className="py-1 text-right">
                        <Money cents={i.amount} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t(isLoan ? "previewHintLoan" : "previewHint")}
              </p>
            )}
          </section>
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="receivable-form" data-testid="save-receivable">
            {receivable ? tc("save") : t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
