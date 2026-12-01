"use client";

/**
 * Spec 016 · One pay period: dates, what was paid vs. expected, paid hours and its flags
 * (FR-011–FR-016). Every amount goes through <Money> (privacy mode).
 */
import { AlertTriangle, CheckCircle2, Clock, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Money } from "@/components/money/Money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { IsoDate } from "@/domain/types";
import { formatHhMm } from "@/domain/work-time";
import type { PeriodEvaluation, WorkPayPeriod } from "@/domain/work-types";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";

export function FlagBadges({ evaluation }: { evaluation: PeriodEvaluation }) {
  const t = useTranslations("work");
  if (evaluation.flags.length === 0) {
    return evaluation.awaitingPayment ? (
      <Badge variant="secondary" data-testid="flag-awaiting">
        <Clock aria-hidden="true" />
        {t("awaitingPayment")}
      </Badge>
    ) : (
      <Badge variant="outline" className="text-success" data-testid="flag-ok">
        <CheckCircle2 aria-hidden="true" />
        {t("ok")}
      </Badge>
    );
  }
  return (
    <ul className="flex flex-wrap gap-1.5">
      {evaluation.flags.map((flag) => (
        <li key={flag}>
          <Badge
            variant={flag === "cfdi_pending" ? "secondary" : "destructive"}
            data-testid={`flag-${flag}`}
          >
            {flag !== "cfdi_pending" && <AlertTriangle aria-hidden="true" />}
            {t(`flags.${flag}`)}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  );
}

interface Props {
  period: WorkPayPeriod;
  evaluation: PeriodEvaluation;
  cfdiFrom: IsoDate;
  cfdiTo: IsoDate;
  onEdit: () => void;
  onDelete: () => void;
}

export function PeriodCard({ period, evaluation: e, cfdiFrom, cfdiTo, onEdit, onDelete }: Props) {
  const t = useTranslations("work");
  const locale = usePreferences(selectLocale);
  // The end of each range carries the year: history spans several years (spec 016 review).
  const date = (d: IsoDate) => formatDate(d, locale, "short");
  const dateWithYear = (d: IsoDate) => formatDate(d, locale, "medium");
  const from = date(period.workStart);
  const to = dateWithYear(period.workEnd);

  return (
    <Card data-testid="work-period" data-period-start={period.workStart}>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle className="text-base">
            {t(`kind.${period.kind}`)} · {t("worked", { from, to })}
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            {t("expectedPayDate")}: {date(period.expectedPayDate)}
            {period.actualPayDate && ` · ${t("actualPayDate")}: ${date(period.actualPayDate)}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("cfdiLabel", { from: date(cfdiFrom), to: dateWithYear(cfdiTo) })}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="icon" onClick={onEdit} aria-label={t("editPeriod")}>
            <Pencil aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onDelete} aria-label={t("deletePeriod")}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <FlagBadges evaluation={e} />
        {e.flags.includes("rate_unconfirmed") && (
          <Link
            href="/settings/work"
            className="w-fit text-sm text-primary underline-offset-4 hover:underline"
            data-testid="review-rates"
          >
            {t("reviewRates")}
          </Link>
        )}
        <dl className="grid gap-x-8 text-sm sm:grid-cols-2">
          <Row label={t("hours")}>{formatHhMm(period.recordedMinutes)}</Row>
          <Row label={t("expected")}>
            {e.expectedCents === null ? "—" : <Money cents={e.expectedCents} />}
          </Row>
          <Row label={t("deposited")}>
            {period.depositedCents === null ? "—" : <Money cents={period.depositedCents} />}
          </Row>
          <Row label={t("cfdiTotal")}>
            {period.cfdiTotalCents === null ? "—" : <Money cents={period.cfdiTotalCents} />}
          </Row>
          <Row
            label={
              period.cfdiTotalCents === null ? t("differenceVsDeposit") : t("differenceVsCfdi")
            }
          >
            {e.diffCents === null ? "—" : <Money cents={e.diffCents} signed />}
          </Row>
          <Row label={t("paidHours")}>
            {e.paidMinutes === null ? (
              "—"
            ) : (
              <span data-testid="paid-hours">
                {formatHhMm(e.paidMinutes)}
                {e.paidMinutesApproximate && ` (${t("approximate")})`}
                {e.missingMinutes !== null && e.missingMinutes !== 0 && (
                  <span className="ml-2 text-muted-foreground" data-testid="missing-minutes">
                    {e.missingMinutes > 0
                      ? t("missingMinutes", { minutes: e.missingMinutes })
                      : t("extraMinutes", { minutes: -e.missingMinutes })}
                  </span>
                )}
              </span>
            )}
          </Row>
          {e.depositDiffCents !== null && e.depositDiffCents !== 0 && (
            <Row label={t("depositVsCfdi")}>
              <Money cents={e.depositDiffCents} signed />
            </Row>
          )}
        </dl>
        {period.specialDays.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t("specialDays")}:{" "}
            {period.specialDays.map((d) => `${date(d.day)} ${t(`dayKind.${d.kind}`)}`).join(", ")}
          </p>
        )}
        {period.notes && <p className="text-sm whitespace-pre-line">{period.notes}</p>}
      </CardContent>
    </Card>
  );
}
