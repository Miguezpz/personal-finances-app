"use client";

/**
 * Spec 016 · Add or edit a pay period (US1, US2, US4). The owner types any worked date and the
 * period (kind, worked range, expected payday, CFDI label) is derived from it. A live preview
 * uses the same engine as the list. On a failed save the dialog stays open with what was typed
 * (FR-024).
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { isProviderError } from "@/data/errors";
import { addDays, isIsoDate, parseIsoDate } from "@/domain/dates";
import { formatCentsAsInput } from "@/domain/parse";
import { evaluatePeriod, rateOn } from "@/domain/payroll";
import type { IsoDate, Uuid } from "@/domain/types";
import { cfdiRangeOf, periodForDate } from "@/domain/work-periods";
import { formatHhMm } from "@/domain/work-time";
import {
  SPECIAL_DAY_KINDS,
  type WorkData,
  type WorkEmployer,
  type WorkPayPeriod,
  type WorkPeriodRange,
} from "@/domain/work-types";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { FlagBadges } from "./PeriodCard";
import { useSavePeriod } from "./hooks";
import { periodFormSchema, type PeriodFormInput, type PeriodFormOutput } from "./schemas";

type WorkKey = Parameters<ReturnType<typeof useTranslations<"work">>>[0];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employer: WorkEmployer;
  data: WorkData;
  today: IsoDate;
  /** Edit this period; otherwise create the one after the latest (or today's). */
  period?: WorkPayPeriod | null;
}

/**
 * The period a worked date belongs to. While editing, a date inside the stored range keeps the
 * stored range, so changing the cut-off days later never moves an existing period's dates.
 */
function rangeOf(
  date: string,
  employer: WorkEmployer,
  editing: WorkPayPeriod | null | undefined,
): WorkPeriodRange | null {
  if (!isIsoDate(date)) return null;
  if (editing && date >= editing.workStart && date <= editing.workEnd) {
    const { year, month } = parseIsoDate(editing.expectedPayDate);
    return {
      kind: editing.kind,
      month: editing.expectedPayDate.slice(0, 7),
      workStart: editing.workStart,
      workEnd: editing.workEnd,
      expectedPayDate: editing.expectedPayDate,
      ...cfdiRangeOf(editing.kind, year, month),
    };
  }
  return periodForDate(date, employer);
}

function defaultsFor(
  period: WorkPayPeriod | null | undefined,
  data: WorkData,
  employer: WorkEmployer,
  today: IsoDate,
): PeriodFormInput {
  if (period) {
    return {
      workedDate: period.workStart,
      hours: formatHhMm(period.recordedMinutes),
      hoursSource: period.hoursSource,
      deposited: period.depositedCents === null ? "" : formatCentsAsInput(period.depositedCents),
      actualPayDate: period.actualPayDate ?? "",
      cfdiTotal: period.cfdiTotalCents === null ? "" : formatCentsAsInput(period.cfdiTotalCents),
      crossesRateChange: period.minutesBeforeRateChange !== null,
      hoursBeforeChange:
        period.minutesBeforeRateChange === null ? "" : formatHhMm(period.minutesBeforeRateChange),
      notes: period.notes,
      specialDays: period.specialDays.map((d) => ({
        day: d.day,
        kind: d.kind,
        paid: d.paid,
        credited: d.paid ? formatHhMm(d.creditedMinutes) : "",
      })),
    };
  }
  const latest = data.periods[0];
  const next = latest
    ? // The day after the latest stored period, so it follows it even if the cut-offs changed.
      periodForDate(addDays(latest.workEnd, 1), employer)
    : periodForDate(today, employer);
  return {
    workedDate: next.workStart,
    hours: "",
    hoursSource: latest?.hoursSource ?? "time_tracker",
    deposited: "",
    actualPayDate: "",
    cfdiTotal: "",
    crossesRateChange: false,
    hoursBeforeChange: "",
    notes: "",
    specialDays: [],
  };
}

export function PeriodDialog({ open, onOpenChange, employer, data, today, period }: Props) {
  const t = useTranslations("work");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const save = useSavePeriod();

  const form = useForm<PeriodFormInput, unknown, PeriodFormOutput>({
    resolver: zodResolver(periodFormSchema),
    defaultValues: defaultsFor(period, data, employer, today),
  });
  const specialDays = useFieldArray({ control: form.control, name: "specialDays" });
  const values = useWatch({ control: form.control });
  const errors = form.formState.errors;
  const errorText = (key: string | undefined) => (key ? t(`errors.${key}` as WorkKey) : null);

  const range = rangeOf(values.workedDate ?? "", employer, period);
  const startRate = range ? rateOn(data.rates, range.workStart) : null;
  const endRate = range ? rateOn(data.rates, range.workEnd) : null;
  const crosses = Boolean(startRate && endRate && startRate.id !== endRate.id);
  useEffect(() => {
    if (form.getValues("crossesRateChange") !== crosses)
      form.setValue("crossesRateChange", crosses);
  }, [crosses, form]);

  // Live preview with the same engine the list uses (cheap: recomputed on each render).
  const preview = (() => {
    if (!range) return null;
    const parsed = periodFormSchema.safeParse({ ...values, crossesRateChange: crosses });
    if (!parsed.success) return null;
    const v = parsed.data;
    return evaluatePeriod(
      {
        id: (period?.id ?? "draft") as Uuid,
        employerId: employer.id,
        kind: range.kind,
        workStart: range.workStart,
        workEnd: range.workEnd,
        expectedPayDate: range.expectedPayDate,
        actualPayDate: v.actualPayDate,
        recordedMinutes: v.recordedMinutes,
        hoursSource: v.hoursSource,
        minutesBeforeRateChange: v.minutesBeforeRateChange,
        depositedCents: v.depositedCents,
        cfdiTotalCents: v.cfdiTotalCents,
        notes: v.notes,
        specialDays: v.specialDays.map((d, i) => ({ ...d, id: `sd-${i}` as Uuid })),
      },
      data,
      today,
    );
  })();

  async function onSubmit(v: PeriodFormOutput) {
    const r = rangeOf(v.workedDate, employer, period);
    if (!r) return;
    const outside = v.specialDays.find((d) => d.day < r.workStart || d.day > r.workEnd);
    if (outside) {
      form.setError("specialDays", { message: "dayOutOfRange" });
      return;
    }
    try {
      await save.mutateAsync({
        id: period?.id ?? null,
        employerId: employer.id,
        kind: r.kind,
        workStart: r.workStart,
        workEnd: r.workEnd,
        expectedPayDate: r.expectedPayDate,
        actualPayDate: v.actualPayDate,
        recordedMinutes: v.recordedMinutes,
        hoursSource: v.hoursSource,
        minutesBeforeRateChange: v.minutesBeforeRateChange,
        depositedCents: v.depositedCents,
        cfdiTotalCents: v.cfdiTotalCents,
        notes: v.notes,
        specialDays: v.specialDays,
      });
      toast.success(t("saved"));
      onOpenChange(false);
    } catch (e) {
      toast.error(isProviderError(e, "CONFLICT") ? t("errors.duplicatePeriod") : t("saveFailed"));
    }
  }

  const date = (d: IsoDate) => formatDate(d, locale, "short");
  const dayLabel = (day: string | undefined) => (isIsoDate(day) ? date(day) : "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{period ? t("editPeriod") : t("addPeriod")}</DialogTitle>
          <DialogDescription>{t("periodDescription")}</DialogDescription>
        </DialogHeader>

        <form
          id="work-period-form"
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="flex flex-col gap-5"
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.workedDate)}>
              <FieldLabel htmlFor="work-worked-date">{t("workedDate")}</FieldLabel>
              <Input id="work-worked-date" type="date" {...form.register("workedDate")} />
              {range && (
                <FieldDescription data-testid="period-range">
                  {t(`kind.${range.kind}`)} ·{" "}
                  {t("worked", { from: date(range.workStart), to: date(range.workEnd) })} ·{" "}
                  {t("expectedPayDate")}: {date(range.expectedPayDate)}
                </FieldDescription>
              )}
              {errors.workedDate && <FieldError>{errorText(errors.workedDate.message)}</FieldError>}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.hours)}>
                <FieldLabel htmlFor="work-hours">{t("hours")}</FieldLabel>
                <Input
                  id="work-hours"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="80:00"
                  className="tabular-nums"
                  {...form.register("hours")}
                />
                {errors.hours && <FieldError>{errorText(errors.hours.message)}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="work-hours-source">{t("hoursSource")}</FieldLabel>
                <NativeSelect id="work-hours-source" {...form.register("hoursSource")}>
                  <NativeSelectOption value="time_tracker">
                    {t("source.time_tracker")}
                  </NativeSelectOption>
                  <NativeSelectOption value="payroll_portal">
                    {t("source.payroll_portal")}
                  </NativeSelectOption>
                </NativeSelect>
              </Field>
            </div>

            {crosses && (
              <Field data-invalid={Boolean(errors.hoursBeforeChange)}>
                <FieldDescription>{t("crossesRateChange")}</FieldDescription>
                <FieldLabel htmlFor="work-hours-before">{t("hoursBeforeChange")}</FieldLabel>
                <Input
                  id="work-hours-before"
                  inputMode="numeric"
                  autoComplete="off"
                  className="tabular-nums"
                  {...form.register("hoursBeforeChange")}
                />
                {errors.hoursBeforeChange && (
                  <FieldError>{errorText(errors.hoursBeforeChange.message)}</FieldError>
                )}
              </Field>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.deposited)}>
                <FieldLabel htmlFor="work-deposited">{t("deposited")}</FieldLabel>
                <Input
                  id="work-deposited"
                  data-money
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={t("optional")}
                  className="tabular-nums"
                  {...form.register("deposited")}
                />
                {errors.deposited && <FieldError>{errorText(errors.deposited.message)}</FieldError>}
              </Field>
              <Field data-invalid={Boolean(errors.actualPayDate)}>
                <FieldLabel htmlFor="work-paid-on">{t("actualPayDate")}</FieldLabel>
                <Input id="work-paid-on" type="date" {...form.register("actualPayDate")} />
                {errors.actualPayDate && (
                  <FieldError>{errorText(errors.actualPayDate.message)}</FieldError>
                )}
              </Field>
            </div>

            <Field data-invalid={Boolean(errors.cfdiTotal)}>
              <FieldLabel htmlFor="work-cfdi">{t("cfdiTotal")}</FieldLabel>
              <Input
                id="work-cfdi"
                data-money
                inputMode="decimal"
                autoComplete="off"
                placeholder={t("optional")}
                className="tabular-nums"
                {...form.register("cfdiTotal")}
              />
              {range && (
                <FieldDescription>
                  {t("cfdiLabel", { from: date(range.cfdiFrom), to: date(range.cfdiTo) })}
                </FieldDescription>
              )}
              {errors.cfdiTotal && <FieldError>{errorText(errors.cfdiTotal.message)}</FieldError>}
            </Field>

            <fieldset className="flex flex-col gap-3">
              <legend className="mb-2 text-sm font-medium">{t("specialDays")}</legend>
              {specialDays.fields.map((field, i) => (
                <div
                  key={field.id}
                  className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 rounded-lg border p-2"
                  data-testid="special-day"
                >
                  <Field>
                    <FieldLabel htmlFor={`sd-day-${i}`}>{t("specialDayDate")}</FieldLabel>
                    <Input
                      id={`sd-day-${i}`}
                      type="date"
                      min={range?.workStart}
                      max={range?.workEnd}
                      {...form.register(`specialDays.${i}.day`)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor={`sd-kind-${i}`}>{t("specialDayKind")}</FieldLabel>
                    <NativeSelect id={`sd-kind-${i}`} {...form.register(`specialDays.${i}.kind`)}>
                      {SPECIAL_DAY_KINDS.map((k) => (
                        <NativeSelectOption key={k} value={k}>
                          {t(`dayKind.${k}`)}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("removeSpecialDay", {
                      day: dayLabel(values.specialDays?.[i]?.day),
                    })}
                    onClick={() => specialDays.remove(i)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                  <div className="col-span-1 flex items-center gap-2 text-sm">
                    <Controller
                      control={form.control}
                      name={`specialDays.${i}.paid`}
                      render={({ field: paid }) => (
                        <Switch
                          id={`sd-paid-${i}`}
                          checked={paid.value}
                          onCheckedChange={paid.onChange}
                        />
                      )}
                    />
                    <label htmlFor={`sd-paid-${i}`}>{t("specialDayPaid")}</label>
                  </div>
                  {values.specialDays?.[i]?.paid && (
                    <Field className="col-span-2">
                      <FieldLabel htmlFor={`sd-credited-${i}`}>
                        {t("specialDayCredited")}
                      </FieldLabel>
                      <Input
                        id={`sd-credited-${i}`}
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder="8:00"
                        {...form.register(`specialDays.${i}.credited`)}
                      />
                      {errors.specialDays?.[i]?.credited && (
                        <FieldError>{errorText(errors.specialDays[i].credited.message)}</FieldError>
                      )}
                    </Field>
                  )}
                </div>
              ))}
              {errors.specialDays?.message && (
                <FieldError>{errorText(errors.specialDays.message)}</FieldError>
              )}
              {errors.specialDays?.root?.message && (
                <FieldError>{errorText(errors.specialDays.root.message)}</FieldError>
              )}
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                onClick={() =>
                  specialDays.append({
                    day: range?.workStart ?? "",
                    kind: "economy",
                    paid: false,
                    credited: "",
                  })
                }
              >
                <Plus aria-hidden="true" />
                {t("addSpecialDay")}
              </Button>
            </fieldset>

            <Field>
              <FieldLabel htmlFor="work-notes">{t("notes")}</FieldLabel>
              <Textarea id="work-notes" rows={2} maxLength={2000} {...form.register("notes")} />
            </Field>
          </FieldGroup>

          {preview && (
            <section
              aria-label={t("expected")}
              className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
              data-testid="period-preview"
            >
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("expected")}</span>
                <span className="tabular-nums">
                  {preview.expectedCents === null ? "—" : <Money cents={preview.expectedCents} />}
                </span>
              </div>
              {preview.diffCents !== null && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {values.cfdiTotal?.trim() ? t("differenceVsCfdi") : t("differenceVsDeposit")}
                  </span>
                  <span className="tabular-nums">
                    <Money cents={preview.diffCents} signed />
                  </span>
                </div>
              )}
              <FlagBadges evaluation={preview} />
            </section>
          )}
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tc("cancel")}
          </Button>
          <Button
            type="submit"
            form="work-period-form"
            disabled={save.isPending}
            data-testid="save-work-period"
          >
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
