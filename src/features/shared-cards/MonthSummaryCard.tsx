"use client";

/** Spec 018 · What mom owes for the month, what she already transferred and what is left. */
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Money } from "@/components/money/Money";
import { Card, CardContent } from "@/components/ui/card";
import type { MonthSummary } from "@/domain/shared-cards";
import { cents } from "@/domain/money";

export function MonthSummaryCard({
  summary,
  actions,
}: {
  summary: MonthSummary;
  actions: ReactNode;
}) {
  const t = useTranslations("sharedCards");
  const over = summary.pending < 0;
  const item = (label: string, value: ReactNode, testId: string) => (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {item(t("momOwes"), <Money cents={summary.owed} />, "summary-owed")}
          {item(t("transferred"), <Money cents={summary.paid} />, "summary-paid")}
          {item(
            over ? t("inHerFavor") : t("left"),
            <Money cents={cents(Math.abs(summary.pending))} />,
            "summary-pending",
          )}
        </dl>
        <p className="text-sm text-muted-foreground" data-testid="summary-review">
          {summary.toReview + summary.suggested === 0
            ? t("allReviewed")
            : t("pendingReview", { toReview: summary.toReview, suggested: summary.suggested })}
        </p>
        {actions}
      </CardContent>
    </Card>
  );
}
