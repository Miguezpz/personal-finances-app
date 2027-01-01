"use client";

/**
 * One purchase or loan of a person (spec 017): progress, edit/delete, and its collection calendar
 * folded away. "Overdue" is derived from the date, it isn't a stored status.
 */
import { ChevronRight, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { RECEIVABLE_STATUS_ICONS } from "@/components/icons/domain-icons";
import { Money } from "@/components/money/Money";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isOverdue, type PurchaseView } from "@/domain/installments";
import type { Installment, IsoDate } from "@/domain/types";
import { useDeferredDelete } from "@/features/shared/use-deferred-delete";
import { formatDate } from "@/i18n/format";
import { useToday } from "@/lib/use-today";
import { cn } from "@/lib/utils";
import { selectLocale, usePreferences } from "@/store/preferences";
import { openCreate } from "@/store/ui";

const STATUS_STYLE = {
  collected: "bg-surface-highlight text-success",
  partial: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  pending: "bg-muted text-foreground",
  overdue: "bg-destructive/10 text-destructive",
} as const;

const displayState = (i: Installment, today: IsoDate) =>
  isOverdue(i, today) ? "overdue" : i.status;

function StatusBadge({ installment, today }: { installment: Installment; today: IsoDate }) {
  const t = useTranslations("receivables");
  const state = displayState(installment, today);
  const Icon = state === "overdue" ? TriangleAlert : RECEIVABLE_STATUS_ICONS[state];
  return (
    <Badge className={cn("font-normal", STATUS_STYLE[state])}>
      <Icon aria-hidden="true" focusable="false" />
      {t(`status.${state}`)}
      {installment.status === "partial" && (
        <>
          {" "}
          · <Money cents={installment.collected} />
        </>
      )}
    </Badge>
  );
}

interface Props {
  purchase: PurchaseView;
  cardName: string;
  paymentCount: number;
}

export function PurchaseItem({ purchase, cardName, paymentCount }: Props) {
  const t = useTranslations("receivables");
  const locale = usePreferences(selectLocale);
  const today = useToday();
  const { remove } = useDeferredDelete();
  const { receivable: r, installments, collected } = purchase;
  const hasCard = r.cardAccountId !== null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3" data-testid="receivable-card">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h3 className="truncate font-medium">{r.description}</h3>
          <p className="text-xs text-muted-foreground">
            {t("purchaseMeta", {
              source: hasCard ? cardName : t("loan"),
              date: formatDate(r.purchaseDate, locale),
              months: r.termMonths,
            })}
          </p>
        </div>
        <div className="flex shrink-0">
          <Button
            variant="ghost"
            size="icon"
            className="pointer-coarse:size-11"
            aria-label={t("editNamed", { name: r.description })}
            onClick={() => openCreate({ kind: "receivable", receivable: r })}
            data-testid="edit-receivable"
          >
            <Pencil aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="pointer-coarse:size-11"
            aria-label={t("deleteNamed", { name: r.description })}
            onClick={() =>
              remove({
                kind: "receivable",
                id: r.id,
                label: t("deletedPurchase", { name: r.description, count: paymentCount }),
              })
            }
            data-testid="delete-receivable"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <progress
          className="h-2 w-full overflow-hidden rounded-full [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary"
          max={r.total}
          value={collected}
          aria-label={t("progressLabel", { name: r.description })}
          // The amounts below are the text alternative (and respect privacy mode).
          aria-valuetext={`${Math.floor((collected * 100) / r.total)}%`}
        />
        <p className="text-xs text-muted-foreground">
          {t("paidSoFar")} <Money cents={collected} /> / <Money cents={r.total} />
        </p>
      </div>

      <details className="group/calendar text-sm" data-testid="calendar">
        <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden="true"
            className="size-4 transition-transform group-open/calendar:rotate-90"
          />
          {t("showCalendar")}
        </summary>
        {/* Spec 009 (FR-018): stacked cards on a phone, the table from md up. */}
        <ul className="mt-2 flex flex-col gap-2 md:hidden">
          {installments.map((i) => (
            <li
              key={i.id}
              className="flex flex-col gap-2 rounded-lg border p-3"
              data-testid="installment-card"
              data-status={displayState(i, today)}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="font-medium">
                  #{i.seq} · {formatDate(i.dueOn, locale, "short")}
                </span>
                <Money cents={i.amount} className="font-semibold" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {i.cardDueOn && `${t("cardDue")}: ${formatDate(i.cardDueOn, locale, "short")}`}
                </span>
                <StatusBadge installment={i} today={today} />
              </div>
            </li>
          ))}
        </ul>
        <div className="mt-2 overflow-x-auto max-md:hidden">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-1 font-normal">#</th>
                <th className="py-1 font-normal">{t("collectBy")}</th>
                {hasCard && <th className="py-1 font-normal">{t("cardDue")}</th>}
                <th className="py-1 text-right font-normal">{t("amount")}</th>
                <th className="py-1 pl-3 font-normal">{t("statusLabel")}</th>
              </tr>
            </thead>
            <tbody>
              {installments.map((i) => (
                <tr
                  key={i.id}
                  className="border-t"
                  data-testid="installment-row"
                  data-status={displayState(i, today)}
                >
                  <td className="py-2">{i.seq}</td>
                  <td className="py-2">{formatDate(i.dueOn, locale, "short")}</td>
                  {hasCard && (
                    <td className="py-2 text-muted-foreground">
                      {i.cardDueOn && formatDate(i.cardDueOn, locale, "short")}
                    </td>
                  )}
                  <td className="py-2 text-right">
                    <Money cents={i.amount} />
                  </td>
                  <td className="py-2 pl-3">
                    <StatusBadge installment={i} today={today} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
