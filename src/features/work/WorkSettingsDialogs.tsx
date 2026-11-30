"use client";

/**
 * Spec 016 · Small add/edit dialogs of Settings › Work: rate, payer and allowance (US2).
 * Each stays open with what was typed when saving fails.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useForm, type FieldValues, type UseFormReturn } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { isProviderError } from "@/data/errors";
import { formatCentsAsInput } from "@/domain/parse";
import { findRateOverlap } from "@/domain/payroll";
import type { Uuid } from "@/domain/types";
import type { WorkAllowance, WorkPayer, WorkRate } from "@/domain/work-types";
import { useSaveAllowance, useSavePayer, useSaveRate } from "./hooks";
import {
  allowanceFormSchema,
  type AllowanceFormInput,
  type AllowanceFormOutput,
  payerFormSchema,
  type PayerFormInput,
  type PayerFormOutput,
  rateFormSchema,
  type RateFormInput,
  type RateFormOutput,
} from "./schemas";

type WorkKey = Parameters<ReturnType<typeof useTranslations<"work">>>[0];

interface DialogProps<T> {
  employerId: Uuid;
  /** Edit this item; null = add a new one. */
  item: T | null;
  onClose: () => void;
}

/** Shared frame: title, form body, Cancel/Save. */
function FormDialog<I extends FieldValues, O>({
  id,
  title,
  form,
  onSubmit,
  onClose,
  pending,
  children,
}: {
  id: string;
  title: string;
  form: UseFormReturn<I, unknown, O>;
  onSubmit: (values: O) => Promise<void>;
  onClose: () => void;
  pending: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("work");
  const tc = useTranslations("common");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form id={id} onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <FieldGroup>{children}</FieldGroup>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form={id} disabled={pending} data-testid={`${id}-save`}>
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useErrorText() {
  const t = useTranslations("work");
  return (key: string | undefined) => (key ? t(`errors.${key}` as WorkKey) : null);
}

// ---------------------------------------------------------------------------
// Rate
// ---------------------------------------------------------------------------
export function RateDialog({
  employerId,
  item,
  onClose,
  rates,
}: DialogProps<WorkRate> & { rates: readonly WorkRate[] }) {
  const t = useTranslations("work");
  const errorText = useErrorText();
  const save = useSaveRate();
  const form = useForm<RateFormInput, unknown, RateFormOutput>({
    resolver: zodResolver(rateFormSchema),
    defaultValues: {
      position: item?.position ?? "",
      rate: item ? formatCentsAsInput(item.rateCents) : "",
      validFrom: item?.validFrom ?? "",
      validTo: item?.validTo ?? "",
      source: item?.source ?? "portal",
      notes: item?.notes ?? "",
    },
  });
  const errors = form.formState.errors;

  async function onSubmit(v: RateFormOutput) {
    const rate = {
      id: item?.id ?? null,
      employerId,
      position: v.position,
      rateCents: v.rate,
      validFrom: v.validFrom,
      validTo: v.validTo,
      source: v.source,
      notes: v.notes,
    };
    // Same rule as the database's exclusion constraint, checked before the round trip.
    const others = rates.filter((r) => r.id !== item?.id);
    if (findRateOverlap([...others, { ...rate, id: "candidate" as Uuid }])) {
      form.setError("validFrom", { message: "rateOverlap" });
      return;
    }
    try {
      await save.mutateAsync(rate);
      toast.success(t("saved"));
      onClose();
    } catch (e) {
      toast.error(isProviderError(e, "CONFLICT") ? t("errors.rateOverlap") : t("saveFailed"));
    }
  }

  return (
    <FormDialog
      id="work-rate-form"
      title={item ? t("edit") : t("addRate")}
      form={form}
      onSubmit={onSubmit}
      onClose={onClose}
      pending={save.isPending}
    >
      <div className="grid grid-cols-[1fr_8rem] gap-4">
        <Field data-invalid={Boolean(errors.position)}>
          <FieldLabel htmlFor="rate-position">{t("position")}</FieldLabel>
          <Input id="rate-position" maxLength={80} {...form.register("position")} />
          {errors.position && <FieldError>{errorText(errors.position.message)}</FieldError>}
        </Field>
        <Field data-invalid={Boolean(errors.rate)}>
          <FieldLabel htmlFor="rate-amount">{t("rate")}</FieldLabel>
          <Input
            id="rate-amount"
            data-money
            inputMode="decimal"
            autoComplete="off"
            className="tabular-nums"
            {...form.register("rate")}
          />
          {errors.rate && <FieldError>{errorText(errors.rate.message)}</FieldError>}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field data-invalid={Boolean(errors.validFrom)}>
          <FieldLabel htmlFor="rate-from">{t("validFrom")}</FieldLabel>
          <Input id="rate-from" type="date" {...form.register("validFrom")} />
          {errors.validFrom ? (
            <FieldError>{errorText(errors.validFrom.message)}</FieldError>
          ) : (
            <FieldDescription>{t("validFromHint")}</FieldDescription>
          )}
        </Field>
        <Field data-invalid={Boolean(errors.validTo)}>
          <FieldLabel htmlFor="rate-to">{t("validTo")}</FieldLabel>
          <Input id="rate-to" type="date" {...form.register("validTo")} />
          {errors.validTo && <FieldError>{errorText(errors.validTo.message)}</FieldError>}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="rate-source">{t("rateSourceLabel")}</FieldLabel>
        <NativeSelect id="rate-source" {...form.register("source")}>
          {(["job_offer", "portal", "cfdi"] as const).map((s) => (
            <NativeSelectOption key={s} value={s}>
              {t(`rateSource.${s}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field>
        <FieldLabel htmlFor="rate-notes">{t("notes")}</FieldLabel>
        <Input id="rate-notes" maxLength={500} {...form.register("notes")} />
      </Field>
    </FormDialog>
  );
}

// ---------------------------------------------------------------------------
// Payer
// ---------------------------------------------------------------------------
export function PayerDialog({ employerId, item, onClose }: DialogProps<WorkPayer>) {
  const t = useTranslations("work");
  const errorText = useErrorText();
  const save = useSavePayer();
  const form = useForm<PayerFormInput, unknown, PayerFormOutput>({
    resolver: zodResolver(payerFormSchema),
    defaultValues: {
      name: item?.name ?? "",
      rfc: item?.rfc ?? "",
      role: item?.role ?? "cfdi_issuer",
    },
  });
  const errors = form.formState.errors;

  async function onSubmit(v: PayerFormOutput) {
    try {
      await save.mutateAsync({ id: item?.id ?? null, employerId, ...v });
      toast.success(t("saved"));
      onClose();
    } catch {
      toast.error(t("saveFailed"));
    }
  }

  return (
    <FormDialog
      id="work-payer-form"
      title={item ? t("edit") : t("addPayer")}
      form={form}
      onSubmit={onSubmit}
      onClose={onClose}
      pending={save.isPending}
    >
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="payer-name">{t("payerName")}</FieldLabel>
        <Input id="payer-name" maxLength={160} {...form.register("name")} />
        {errors.name && <FieldError>{errorText(errors.name.message)}</FieldError>}
      </Field>
      <Field data-invalid={Boolean(errors.rfc)}>
        <FieldLabel htmlFor="payer-rfc">{t("rfc")}</FieldLabel>
        <Input id="payer-rfc" maxLength={13} autoComplete="off" {...form.register("rfc")} />
        {errors.rfc && <FieldError>{errorText(errors.rfc.message)}</FieldError>}
      </Field>
      <Field>
        <FieldLabel htmlFor="payer-role">{t("roleLabel")}</FieldLabel>
        <NativeSelect id="payer-role" {...form.register("role")}>
          <NativeSelectOption value="cfdi_issuer">{t("role.cfdi_issuer")}</NativeSelectOption>
          <NativeSelectOption value="contract_payer">{t("role.contract_payer")}</NativeSelectOption>
        </NativeSelect>
      </Field>
    </FormDialog>
  );
}

// ---------------------------------------------------------------------------
// Allowance
// ---------------------------------------------------------------------------
export function AllowanceDialog({ employerId, item, onClose }: DialogProps<WorkAllowance>) {
  const t = useTranslations("work");
  const errorText = useErrorText();
  const save = useSaveAllowance();
  const form = useForm<AllowanceFormInput, unknown, AllowanceFormOutput>({
    resolver: zodResolver(allowanceFormSchema),
    defaultValues: {
      name: item?.name ?? "",
      amount: item ? formatCentsAsInput(item.amountCents) : "",
      paidWith: item?.paidWith ?? "pp2",
      validFrom: item?.validFrom ?? "",
      validTo: item?.validTo ?? "",
      frozenFrom: item?.frozenFrom ?? "",
    },
  });
  const errors = form.formState.errors;

  async function onSubmit(v: AllowanceFormOutput) {
    try {
      await save.mutateAsync({
        id: item?.id ?? null,
        employerId,
        name: v.name,
        amountCents: v.amount,
        paidWith: v.paidWith,
        validFrom: v.validFrom,
        validTo: v.validTo,
        frozenFrom: v.frozenFrom,
      });
      toast.success(t("saved"));
      onClose();
    } catch {
      toast.error(t("saveFailed"));
    }
  }

  return (
    <FormDialog
      id="work-allowance-form"
      title={item ? t("edit") : t("addAllowance")}
      form={form}
      onSubmit={onSubmit}
      onClose={onClose}
      pending={save.isPending}
    >
      <div className="grid grid-cols-[1fr_8rem] gap-4">
        <Field data-invalid={Boolean(errors.name)}>
          <FieldLabel htmlFor="allowance-name">{t("allowanceName")}</FieldLabel>
          <Input id="allowance-name" maxLength={80} {...form.register("name")} />
          {errors.name && <FieldError>{errorText(errors.name.message)}</FieldError>}
        </Field>
        <Field data-invalid={Boolean(errors.amount)}>
          <FieldLabel htmlFor="allowance-amount">{t("amount")}</FieldLabel>
          <Input
            id="allowance-amount"
            data-money
            inputMode="decimal"
            autoComplete="off"
            className="tabular-nums"
            {...form.register("amount")}
          />
          {errors.amount && <FieldError>{errorText(errors.amount.message)}</FieldError>}
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="allowance-paid-with">{t("paidWith")}</FieldLabel>
        <NativeSelect id="allowance-paid-with" {...form.register("paidWith")}>
          <NativeSelectOption value="pp1">{t("kind.pp1")}</NativeSelectOption>
          <NativeSelectOption value="pp2">{t("kind.pp2")}</NativeSelectOption>
        </NativeSelect>
      </Field>
      <div className="grid grid-cols-3 gap-4">
        <Field data-invalid={Boolean(errors.validFrom)}>
          <FieldLabel htmlFor="allowance-from">{t("validFrom")}</FieldLabel>
          <Input id="allowance-from" type="date" {...form.register("validFrom")} />
          {errors.validFrom && <FieldError>{errorText(errors.validFrom.message)}</FieldError>}
        </Field>
        <Field data-invalid={Boolean(errors.validTo)}>
          <FieldLabel htmlFor="allowance-to">{t("validTo")}</FieldLabel>
          <Input id="allowance-to" type="date" {...form.register("validTo")} />
          {errors.validTo && <FieldError>{errorText(errors.validTo.message)}</FieldError>}
        </Field>
        <Field data-invalid={Boolean(errors.frozenFrom)}>
          <FieldLabel htmlFor="allowance-frozen">{t("frozenFrom")}</FieldLabel>
          <Input id="allowance-frozen" type="date" {...form.register("frozenFrom")} />
          {errors.frozenFrom && <FieldError>{errorText(errors.frozenFrom.message)}</FieldError>}
        </Field>
      </div>
    </FormDialog>
  );
}
