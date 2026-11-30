"use client";

/**
 * Spec 016 · Work: totals per year and month (US3) and every pay period with its flags (US1).
 * Hidden in the demo through capabilities.work (FR-022).
 */
import { Download, Plus, Settings } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PageLoadError } from "@/components/data/PageQueryState";
import { navIcon } from "@/components/layout/nav-items";
import { PageHeader } from "@/components/layout/PageHeader";
import { Money } from "@/components/money/Money";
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
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { evaluatePeriod, summarize } from "@/domain/payroll";
import { workPeriodsToCsv } from "@/domain/work-csv";
import { periodForDate } from "@/domain/work-periods";
import type { IsoDate } from "@/domain/types";
import type { WorkPayPeriod } from "@/domain/work-types";
import { formatDate, formatMonth } from "@/i18n/format";
import { downloadBlob } from "@/lib/download";
import { useToday } from "@/lib/use-today";
import { selectLocale, usePreferences } from "@/store/preferences";
import { PeriodCard } from "./PeriodCard";
import { PeriodDialog } from "./PeriodDialog";
import { useRemovePeriod, useWork, useWorkAvailable } from "./hooks";

type Editing = { period: WorkPayPeriod | null } | null;

export function WorkPage() {
  const t = useTranslations("work");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const today = useToday();
  const available = useWorkAvailable();
  const query = useWork();
  const remove = useRemovePeriod();
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<WorkPayPeriod | null>(null);

  const data = query.data;
  const employer = data?.employer ?? null;
  const years = useMemo(() => (data ? summarize(data, today) : []), [data, today]);

  function exportCsv() {
    if (!data) return;
    downloadBlob(
      `work-pay-periods-${today}.csv`,
      new Blob([workPeriodsToCsv(data, today)], { type: "text/csv;charset=utf-8" }),
    );
  }

  async function confirmDelete() {
    if (!deleting) return;
    const target = deleting;
    setDeleting(null);
    try {
      await remove.mutateAsync(target.id);
      toast.success(t("deleted"));
    } catch {
      toast.error(tc("deleteFailed"));
    }
  }

  const header = (
    <PageHeader
      icon={navIcon("/work")}
      title={t("title")}
      description={t("description")}
      actions={
        employer ? (
          <>
            <Button variant="outline" onClick={exportCsv} disabled={!data?.periods.length}>
              <Download aria-hidden="true" />
              {t("exportCsv")}
            </Button>
            <Button onClick={() => setEditing({ period: null })} data-testid="add-work-period">
              <Plus aria-hidden="true" />
              {t("addPeriod")}
            </Button>
          </>
        ) : undefined
      }
    />
  );

  if (!available) {
    return (
      <section className="flex flex-col gap-6">
        {header}
        <EmptyState icon={navIcon("/work")} data-testid="work-not-available">
          {t("notAvailable")}
        </EmptyState>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      {header}

      {query.isError ? (
        <PageLoadError onRetry={() => void query.refetch()} />
      ) : !data ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-24" />
          <Skeleton className="h-64" />
        </div>
      ) : !employer ? (
        <EmptyState
          icon={navIcon("/work")}
          action={
            <Button asChild variant="outline">
              <Link href="/settings/work">
                <Settings aria-hidden="true" />
                {t("goToSettings")}
              </Link>
            </Button>
          }
        >
          {t("noEmployer")}
        </EmptyState>
      ) : (
        <>
          {years.map((y) => (
            <Card key={y.year} data-testid="work-year">
              <CardHeader>
                <CardTitle className="text-base">
                  {t("summary")} · {y.year}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="py-1 font-normal">{t("month")}</th>
                        <th className="py-1 text-right font-normal">{t("deposited")}</th>
                        <th className="py-1 text-right font-normal">{t("expected")}</th>
                        <th className="py-1 text-right font-normal">{t("shortfall")}</th>
                      </tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {y.months.map((m) => (
                        <tr key={m.month} className="border-t">
                          <td className="py-1">
                            {formatMonth(`${m.month}-01` as IsoDate, locale, "long")}
                          </td>
                          <td className="py-1 text-right">
                            <Money cents={m.depositedCents} />
                          </td>
                          <td className="py-1 text-right">
                            <Money cents={m.expectedCents} />
                          </td>
                          <td className="py-1 text-right">
                            <Money cents={m.shortfallCents} />
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t font-medium" data-testid="work-year-total">
                        <td className="py-1">{y.year}</td>
                        <td className="py-1 text-right">
                          <Money cents={y.depositedCents} />
                        </td>
                        <td className="py-1 text-right">
                          <Money cents={y.expectedCents} />
                        </td>
                        <td className="py-1 text-right">
                          <Money cents={y.shortfallCents} />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {y.frozenAllowances.map((f) => (
                  <p key={f.allowanceId} className="text-sm" data-testid="frozen-owed">
                    {t("frozenOwed", { name: f.name, months: f.months })}:{" "}
                    <Money cents={f.amountCents} />
                  </p>
                ))}
              </CardContent>
            </Card>
          ))}

          {data.periods.length === 0 ? (
            <EmptyState icon={navIcon("/work")}>{t("noPeriods")}</EmptyState>
          ) : (
            <ul className="flex flex-col gap-4">
              {data.periods.map((p) => {
                const range = periodForDate(p.workStart, employer);
                return (
                  <li key={p.id}>
                    <PeriodCard
                      period={p}
                      evaluation={evaluatePeriod(p, data, today)}
                      cfdiFrom={range.cfdiFrom}
                      cfdiTo={range.cfdiTo}
                      onEdit={() => setEditing({ period: p })}
                      onDelete={() => setDeleting(p)}
                    />
                  </li>
                );
              })}
            </ul>
          )}

          {editing && (
            <PeriodDialog
              key={editing.period?.id ?? "new"}
              open
              onOpenChange={(open) => !open && setEditing(null)}
              employer={employer}
              data={data}
              today={today}
              period={editing.period}
            />
          )}

          <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("deletePeriod")}</DialogTitle>
                <DialogDescription>
                  {deleting &&
                    t("confirmDelete", {
                      from: formatDate(deleting.workStart, locale, "short"),
                      to: formatDate(deleting.workEnd, locale, "short"),
                    })}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDeleting(null)}>
                  {tc("cancel")}
                </Button>
                <Button variant="destructive" onClick={() => void confirmDelete()}>
                  {t("delete")}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </section>
  );
}
