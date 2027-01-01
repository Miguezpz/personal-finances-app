"use client";

/** Who to collect from (spec 017, US2): total owed, overdue, and the next collection. */
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Money } from "@/components/money/Money";
import { Card, CardContent } from "@/components/ui/card";
import type { ReceivablesOverview } from "@/domain/installments";
import { formatDate } from "@/i18n/format";
import { cn } from "@/lib/utils";
import { selectLocale, usePreferences } from "@/store/preferences";

export function ReceivablesSummary({ overview }: { overview: ReceivablesOverview }) {
  const t = useTranslations("receivables");
  const locale = usePreferences(selectLocale);
  const { next } = overview;
  const nextName = overview.people.find((p) => p.debtor.id === next?.debtorId)?.debtor.name;

  const item = (label: string, value: ReactNode, testId: string, className?: string) => (
    <div className={cn("flex flex-col gap-1", className)} data-testid={testId}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );

  return (
    <Card>
      <CardContent>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {item(t("summaryOwed"), <Money cents={overview.owed} />, "summary-owed")}
          {item(
            t("summaryOverdue"),
            <Money
              cents={overview.overdue}
              className={cn(overview.overdue > 0 && "text-destructive")}
            />,
            "summary-overdue",
          )}
          {item(
            t("summaryNext"),
            next ? (
              <>
                {nextName} · <Money cents={next.amount} /> ·{" "}
                {formatDate(next.dueOn, locale, "short")}
              </>
            ) : (
              <span className="font-normal text-muted-foreground">{t("noNext")}</span>
            ),
            "summary-next",
            "col-span-2 sm:col-span-1",
          )}
        </dl>
      </CardContent>
    </Card>
  );
}
