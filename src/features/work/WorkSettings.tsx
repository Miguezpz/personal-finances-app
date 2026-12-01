"use client";

/**
 * Spec 016 · Settings › Work (US2, FR-001–FR-003, FR-019): job details, payers, hourly rates
 * (undated = "to be confirmed") and allowances, plus special days used this year vs. quota.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { EmptyState } from "@/components/ui/empty-state";
import { Money } from "@/components/money/Money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { PageLoadError } from "@/components/data/PageQueryState";
import { parseIsoDate } from "@/domain/dates";
import { formatCentsAsInput } from "@/domain/parse";
import { specialDayUsage } from "@/domain/payroll";
import type { IsoDate } from "@/domain/types";
import { formatHhMm } from "@/domain/work-time";
import type { WorkAllowance, WorkEmployer, WorkPayer, WorkRate } from "@/domain/work-types";
import { formatDate } from "@/i18n/format";
import { useToday } from "@/lib/use-today";
import { SettingsHeader } from "@/features/settings/SettingsHeader";
import { settingsIcon } from "@/features/settings/settings-sections";
import { selectLocale, usePreferences } from "@/store/preferences";
import {
  useRemoveAllowance,
  useRemovePayer,
  useRemoveRate,
  useSaveEmployer,
  useWork,
  useWorkAvailable,
} from "./hooks";
import { employerFormSchema, type EmployerFormInput, type EmployerFormOutput } from "./schemas";
import { AllowanceDialog, PayerDialog, RateDialog } from "./WorkSettingsDialogs";

type WorkKey = Parameters<ReturnType<typeof useTranslations<"work">>>[0];

type Editing =
  | { kind: "rate"; item: WorkRate | null }
  | { kind: "payer"; item: WorkPayer | null }
  | { kind: "allowance"; item: WorkAllowance | null }
  | null;

export function WorkSettings() {
  const t = useTranslations("work");
  const available = useWorkAvailable();
  const query = useWork();
  const today = useToday();
  const [editing, setEditing] = useState<Editing>(null);
  const tc = useTranslations("common");
  const removeRate = useRemoveRate();
  const removePayer = useRemovePayer();
  const removeAllowance = useRemoveAllowance();
  // Removing changes history (a rate recalculates every period that used it): always confirm.
  const [confirming, setConfirming] = useState<{
    message: string;
    run: () => Promise<void>;
  } | null>(null);
  const removeWith =
    (remove: (id: WorkRate["id"]) => Promise<void>, id: WorkRate["id"], message: string) => () =>
      setConfirming({ message, run: () => remove(id) });
  async function confirmRemove() {
    if (!confirming) return;
    const { run } = confirming;
    setConfirming(null);
    try {
      await run();
    } catch {
      toast.error(tc("deleteFailed"));
    }
  }
  const data = query.data;
  const employer = data?.employer ?? null;

  return (
    <section className="flex flex-col gap-6">
      <SettingsHeader
        href="/settings/work"
        title={t("settingsTitle")}
        description={t("settingsDescription")}
      />
      {!available ? (
        <EmptyState icon={settingsIcon("/settings/work")} data-testid="work-not-available">
          {t("notAvailable")}
        </EmptyState>
      ) : query.isError ? (
        <PageLoadError onRetry={() => void query.refetch()} />
      ) : !data ? (
        <Skeleton className="h-96" aria-busy="true" />
      ) : (
        <>
          <EmployerCard
            key={employer?.id ?? "new"}
            employer={employer}
            usage={specialDayUsage(data.periods, parseIsoDate(today).year)}
            year={parseIsoDate(today).year}
          />
          {employer && (
            <>
              <ListCard
                title={t("rates")}
                addLabel={t("addRate")}
                empty={t("noRates")}
                onAdd={() => setEditing({ kind: "rate", item: null })}
                testId="work-rates"
              >
                {data.rates.map((r) => (
                  <ItemRow
                    key={r.id}
                    name={r.position}
                    onEdit={() => setEditing({ kind: "rate", item: r })}
                    onRemove={removeWith(
                      removeRate.mutateAsync,
                      r.id,
                      t("confirmRemoveRate", { name: r.position }),
                    )}
                  >
                    <Money cents={r.rateCents} />
                    {t("perHour")} · <RateValidity rate={r} />
                  </ItemRow>
                ))}
              </ListCard>
              <ListCard
                title={t("payers")}
                addLabel={t("addPayer")}
                empty={t("noPayers")}
                onAdd={() => setEditing({ kind: "payer", item: null })}
                testId="work-payers"
              >
                {data.payers.map((p) => (
                  <ItemRow
                    key={p.id}
                    name={p.name}
                    onEdit={() => setEditing({ kind: "payer", item: p })}
                    onRemove={removeWith(
                      removePayer.mutateAsync,
                      p.id,
                      t("confirmRemove", { name: p.name }),
                    )}
                  >
                    {t(`role.${p.role}`)}
                    {p.rfc && ` · ${p.rfc}`}
                  </ItemRow>
                ))}
              </ListCard>
              <ListCard
                title={t("allowances")}
                addLabel={t("addAllowance")}
                empty={t("noAllowances")}
                onAdd={() => setEditing({ kind: "allowance", item: null })}
                testId="work-allowances"
              >
                {data.allowances.map((a) => (
                  <ItemRow
                    key={a.id}
                    name={a.name}
                    onEdit={() => setEditing({ kind: "allowance", item: a })}
                    onRemove={removeWith(
                      removeAllowance.mutateAsync,
                      a.id,
                      t("confirmRemove", { name: a.name }),
                    )}
                  >
                    <Money cents={a.amountCents} /> · {t(`kind.${a.paidWith}`)}
                    {a.frozenFrom && (
                      <Badge variant="secondary" className="ml-2">
                        {t("frozen")}
                      </Badge>
                    )}
                  </ItemRow>
                ))}
              </ListCard>
              {editing?.kind === "rate" && (
                <RateDialog
                  employerId={employer.id}
                  item={editing.item}
                  rates={data.rates}
                  onClose={() => setEditing(null)}
                />
              )}
              {editing?.kind === "payer" && (
                <PayerDialog
                  employerId={employer.id}
                  item={editing.item}
                  onClose={() => setEditing(null)}
                />
              )}
              {editing?.kind === "allowance" && (
                <AllowanceDialog
                  employerId={employer.id}
                  item={editing.item}
                  onClose={() => setEditing(null)}
                />
              )}
            </>
          )}
        </>
      )}
      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("remove")}</DialogTitle>
            <DialogDescription>{confirming?.message}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>
              {tc("cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmRemove()}
              data-testid="confirm-remove"
            >
              {t("remove")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function RateValidity({ rate }: { rate: WorkRate }) {
  const t = useTranslations("work");
  const locale = usePreferences(selectLocale);
  const date = (d: IsoDate) => formatDate(d, locale, "medium");
  if (!rate.validFrom) return <Badge variant="secondary">{t("toBeConfirmed")}</Badge>;
  return (
    <span>
      {date(rate.validFrom)} – {rate.validTo ? date(rate.validTo) : t("openEnded")}
    </span>
  );
}

function ListCard({
  title,
  addLabel,
  empty,
  onAdd,
  testId,
  children,
}: {
  title: string;
  addLabel: string;
  empty: string;
  onAdd: () => void;
  testId: string;
  children: ReactNode[];
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <CardTitle className="text-base">{title}</CardTitle>
        <Button variant="outline" size="sm" onClick={onAdd} data-testid={`${testId}-add`}>
          <Plus aria-hidden="true" />
          {addLabel}
        </Button>
      </CardHeader>
      <CardContent>
        {children.length === 0 ? (
          <p className="text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className="divide-y">{children}</ul>
        )}
      </CardContent>
    </Card>
  );
}

function ItemRow({
  name,
  onEdit,
  onRemove,
  children,
}: {
  name: string;
  onEdit: () => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("work");
  return (
    <li className="flex items-center justify-between gap-3 py-2 text-sm">
      <div className="flex min-w-0 flex-col">
        <span className="font-medium">{name}</span>
        <span className="text-muted-foreground tabular-nums">{children}</span>
      </div>
      <div className="flex shrink-0 gap-1">
        <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`${t("edit")} ${name}`}>
          <Pencil aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={onRemove}
          aria-label={t("removeItem", { name })}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}

function EmployerCard({
  employer,
  usage,
  year,
}: {
  employer: WorkEmployer | null;
  usage: ReturnType<typeof specialDayUsage>;
  year: number;
}) {
  const t = useTranslations("work");
  const save = useSaveEmployer();
  const form = useForm<EmployerFormInput, unknown, EmployerFormOutput>({
    resolver: zodResolver(employerFormSchema),
    defaultValues: {
      name: employer?.name ?? "",
      clientName: employer?.clientName ?? "",
      hiredOn: employer?.hiredOn ?? "",
      notes: employer?.notes ?? "",
      weeklyHours: formatHhMm(employer?.weeklyMinutes ?? 44 * 60),
      pp1StartDay: String(employer?.pp1StartDay ?? 23),
      pp2StartDay: String(employer?.pp2StartDay ?? 8),
      tolerance: formatCentsAsInput(
        employer?.toleranceCents ?? (100 as WorkEmployer["toleranceCents"]),
      ),
      economyDays: String(employer?.economyDaysPerYear ?? 3),
      sickDays: String(employer?.sickDaysPerYear ?? 5),
      vacationDays: String(employer?.vacationDaysPerYear ?? 12),
    },
  });
  const errors = form.formState.errors;
  const errorText = (key: string | undefined) => (key ? t(`errors.${key}` as WorkKey) : null);
  const quotas = useWatch({
    control: form.control,
    name: ["economyDays", "sickDays", "vacationDays"],
  });
  const quotaOf = { economyDays: quotas[0], sickDays: quotas[1], vacationDays: quotas[2] };

  async function onSubmit(v: EmployerFormOutput) {
    try {
      await save.mutateAsync({
        id: employer?.id ?? null,
        name: v.name,
        clientName: v.clientName,
        hiredOn: v.hiredOn,
        notes: v.notes,
        weeklyMinutes: v.weeklyHours,
        pp1StartDay: v.pp1StartDay,
        pp2StartDay: v.pp2StartDay,
        toleranceCents: v.tolerance,
        economyDaysPerYear: v.economyDays,
        sickDaysPerYear: v.sickDays,
        vacationDaysPerYear: v.vacationDays,
      });
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    }
  }

  const text = (
    id: "name" | "clientName" | "hiredOn" | "weeklyHours" | "tolerance",
    label: string,
    props: React.ComponentProps<typeof Input> = {},
    money = false,
  ) => (
    <Field data-invalid={Boolean(errors[id])}>
      <FieldLabel htmlFor={`employer-${id}`}>{label}</FieldLabel>
      <Input
        id={`employer-${id}`}
        data-money={money || undefined}
        {...props}
        {...form.register(id)}
      />
      {errors[id] && <FieldError>{errorText(errors[id]?.message)}</FieldError>}
    </Field>
  );
  const quota = (
    id: "economyDays" | "sickDays" | "vacationDays",
    kind: "economy" | "sick" | "vacation",
  ) => (
    <Field data-invalid={Boolean(errors[id])}>
      <FieldLabel htmlFor={`employer-${id}`}>{t(id)}</FieldLabel>
      <Input id={`employer-${id}`} inputMode="numeric" {...form.register(id)} />
      {employer && (
        <FieldDescription data-testid={`usage-${kind}`}>
          {t("usage", { used: usage[kind], quota: quotaOf[id], year })}
        </FieldDescription>
      )}
      {errors[id] && <FieldError>{errorText(errors[id]?.message)}</FieldError>}
    </Field>
  );

  return (
    <Card data-testid="work-employer">
      <CardHeader>
        <CardTitle className="text-base">{t("employer")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              {text("name", t("employerName"), { maxLength: 120 })}
              {text("clientName", t("clientName"), { maxLength: 120 })}
              {text("hiredOn", t("hiredOn"), { type: "date" })}
              {text("weeklyHours", t("weeklyHours"), { inputMode: "numeric" })}
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field data-invalid={Boolean(errors.pp1StartDay)}>
                <FieldLabel htmlFor="employer-pp1">{t("pp1StartDay")}</FieldLabel>
                <Input id="employer-pp1" inputMode="numeric" {...form.register("pp1StartDay")} />
                {errors.pp1StartDay && (
                  <FieldError>{errorText(errors.pp1StartDay.message)}</FieldError>
                )}
              </Field>
              <Field data-invalid={Boolean(errors.pp2StartDay)}>
                <FieldLabel htmlFor="employer-pp2">{t("pp2StartDay")}</FieldLabel>
                <Input id="employer-pp2" inputMode="numeric" {...form.register("pp2StartDay")} />
                {errors.pp2StartDay && (
                  <FieldError>{errorText(errors.pp2StartDay.message)}</FieldError>
                )}
              </Field>
              {text("tolerance", t("tolerance"), { inputMode: "decimal" }, true)}
            </div>
            <FieldDescription>{t("cutOffHint")}</FieldDescription>
            <fieldset className="grid gap-4 sm:grid-cols-3">
              <legend className="mb-2 text-sm font-medium">{t("quotas")}</legend>
              {quota("economyDays", "economy")}
              {quota("sickDays", "sick")}
              {quota("vacationDays", "vacation")}
            </fieldset>
            <Field>
              <FieldLabel htmlFor="employer-notes">{t("notes")}</FieldLabel>
              <Textarea id="employer-notes" rows={2} maxLength={2000} {...form.register("notes")} />
            </Field>
          </FieldGroup>
          <Button
            type="submit"
            className="w-fit"
            disabled={save.isPending}
            data-testid="save-employer"
          >
            {t("saveEmployer")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
