"use client";

/** Spec 018 · Add or edit a purchase by hand. The amount is typed positive; the kind signs it. */
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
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
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cents } from "@/domain/money";
import { formatCentsAsInput } from "@/domain/parse";
import type { Account, IsoDate, Receivable } from "@/domain/types";
import { formatDate, formatMonth } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { useAddMovement, useUpdateMovements } from "./hooks";
import {
  MANUAL_KINDS,
  movementFormSchema,
  type MovementFormInput,
  type MovementFormOutput,
} from "./schemas";
import type { ViewRow } from "./view";

type MessageKey = Parameters<ReturnType<typeof useTranslations<"sharedCards">>>[0];

interface Props {
  /** null = a new purchase. */
  movement: ViewRow | null;
  month: IsoDate;
  today: IsoDate;
  cards: readonly Account[];
  receivables: readonly Receivable[];
  defaultCardId: string;
  onClose: () => void;
}

export function MovementDialog(props: Props) {
  const { movement, month, today, cards, receivables, defaultCardId, onClose } = props;
  const t = useTranslations("sharedCards");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const add = useAddMovement();
  const update = useUpdateMovements();

  const form = useForm<MovementFormInput, unknown, MovementFormOutput>({
    resolver: zodResolver(movementFormSchema),
    defaultValues: movement
      ? {
          accountId: movement.accountId,
          kind: movement.kind === "payment" ? "purchase" : movement.kind,
          description: movement.description,
          occurredOn: movement.occurredOn,
          amount: formatCentsAsInput(cents(Math.abs(movement.amount))),
          note: movement.note,
          receivableId: movement.receivableId ?? "",
        }
      : {
          accountId: defaultCardId,
          kind: "purchase",
          description: "",
          occurredOn: today,
          amount: "",
          note: "",
          receivableId: "",
        },
  });
  const accountId = useWatch({ control: form.control, name: "accountId" });
  const errors = form.formState.errors;
  const errorText = (key: string | undefined) => (key ? t(key as MessageKey) : null);
  const options = receivables.filter((r) => r.cardAccountId === accountId);

  function onSubmit(v: MovementFormOutput) {
    const fields = {
      occurredOn: v.occurredOn,
      description: v.description,
      kind: v.kind,
      amount: v.amount,
      note: v.note,
      receivableId: v.receivableId,
    };
    if (movement) {
      update.mutate({
        ids: [movement.id],
        patch: {
          ...fields,
          // A new amount drops mom's custom part; a link to Receivables drops the owner.
          ...(v.amount !== movement.amount ? { momShare: null } : {}),
          ...(v.receivableId ? { owner: null, suggested: false, momShare: null } : {}),
        },
      });
    } else {
      add.mutate({
        accountId: v.accountId,
        month,
        movement: {
          ...fields,
          installmentNo: null,
          installmentCount: null,
          owner: null,
          suggested: false,
          momShare: null,
          manual: true,
          hidden: false,
        },
      });
    }
    onClose();
  }

  /** Deleting hides it (D22), so a new import doesn't bring it back. */
  function remove() {
    if (!movement) return;
    update.mutate({ ids: [movement.id], patch: { hidden: true } });
    toast(t("movementDeleted"), {
      action: {
        label: tc("undo"),
        onClick: () => update.mutate({ ids: [movement.id], patch: { hidden: false } }),
      },
    });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{movement ? t("editPurchase") : t("addPurchase")}</DialogTitle>
          <DialogDescription>
            {t("statementOf", { month: formatMonth(month, locale, "long") })}
          </DialogDescription>
        </DialogHeader>
        <form id="movement-form" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          <FieldGroup>
            {!movement && (
              <Field data-invalid={Boolean(errors.accountId)}>
                <FieldLabel htmlFor="movement-card">{t("card")}</FieldLabel>
                <NativeSelect id="movement-card" {...form.register("accountId")}>
                  {cards.map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {errors.accountId && <FieldError>{errorText(errors.accountId.message)}</FieldError>}
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="movement-kind">{t("type")}</FieldLabel>
              <NativeSelect id="movement-kind" {...form.register("kind")}>
                {MANUAL_KINDS.map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {t(`kind.${kind}`)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field data-invalid={Boolean(errors.description)}>
              <FieldLabel htmlFor="movement-description">{t("merchant")}</FieldLabel>
              <Input
                id="movement-description"
                maxLength={120}
                autoComplete="off"
                {...form.register("description")}
              />
              {errors.description && (
                <FieldError>{errorText(errors.description.message)}</FieldError>
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.occurredOn)}>
                <FieldLabel htmlFor="movement-date">{t("date")}</FieldLabel>
                <Input id="movement-date" type="date" {...form.register("occurredOn")} />
                {errors.occurredOn && (
                  <FieldError>{errorText(errors.occurredOn.message)}</FieldError>
                )}
              </Field>
              <Field data-invalid={Boolean(errors.amount)}>
                <FieldLabel htmlFor="movement-amount">{t("amount")}</FieldLabel>
                <Input
                  id="movement-amount"
                  data-money
                  inputMode="decimal"
                  autoComplete="off"
                  className="tabular-nums"
                  {...form.register("amount")}
                />
                {errors.amount && <FieldError>{errorText(errors.amount.message)}</FieldError>}
              </Field>
            </div>
            <Field data-invalid={Boolean(errors.note)}>
              <FieldLabel htmlFor="movement-note">{t("note")}</FieldLabel>
              <Input id="movement-note" maxLength={200} {...form.register("note")} />
              {errors.note && <FieldError>{errorText(errors.note.message)}</FieldError>}
            </Field>
            {options.length > 0 && (
              <Field>
                <FieldLabel htmlFor="movement-receivable">{t("inReceivables")}</FieldLabel>
                <NativeSelect id="movement-receivable" {...form.register("receivableId")}>
                  <NativeSelectOption value="">{t("notInReceivables")}</NativeSelectOption>
                  {options.map((r) => (
                    <NativeSelectOption key={r.id} value={r.id}>
                      {[r.description, formatDate(r.purchaseDate, locale, "short")].join(" · ")}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            )}
          </FieldGroup>
        </form>
        <DialogFooter>
          {movement && (
            <Button type="button" variant="ghost" className="sm:mr-auto" onClick={remove}>
              {t("delete")}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="movement-form" data-testid="save-movement">
            {tc("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
