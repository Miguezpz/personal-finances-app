"use client";

/**
 * Everything one person owes (spec 017, US2): their open purchases and the history of what they've
 * paid. Native <details>; the "record payment" button sits outside <summary> (no nested controls).
 */
import { ChevronRight, HandCoins, Trash2, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { Money } from "@/components/money/Money";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { PaymentGroup, PersonView } from "@/domain/installments";
import type { Account } from "@/domain/types";
import { useDeferredDelete } from "@/features/shared/use-deferred-delete";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { openCreate } from "@/store/ui";
import { PurchaseItem } from "./PurchaseItem";

export function PaymentHistory({ payments }: { payments: readonly PaymentGroup[] }) {
  const t = useTranslations("receivables");
  const locale = usePreferences(selectLocale);
  const { remove } = useDeferredDelete();

  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{t("history")}</h3>
      {payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noPayments")}</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {payments.map((p) => {
            const date = formatDate(p.paidOn, locale, "short");
            return (
              <li
                key={p.groupId}
                className="flex items-center justify-between gap-3 text-sm"
                data-testid="payment-row"
              >
                <span className="flex min-w-0 flex-col py-1">
                  <span>{date}</span>
                  {(p.note || p.rows.length > 1) && (
                    <span className="truncate text-xs text-muted-foreground">
                      {[p.note, p.rows.length > 1 && t("spread", { count: p.rows.length })]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <Money cents={p.amount} className="font-medium" />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="pointer-coarse:size-11"
                    aria-label={t("deletePayment", { date })}
                    onClick={() =>
                      remove({
                        kind: "receivablePayment",
                        id: p.groupId,
                        label: t("deletedPayment", { date }),
                      })
                    }
                    data-testid="delete-payment"
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface Props {
  person: PersonView;
  cards: readonly Account[];
  defaultOpen: boolean;
}

export function PersonCard({ person, cards, defaultOpen }: Props) {
  const t = useTranslations("receivables");
  const locale = usePreferences(selectLocale);
  const { debtor, owed, overdue, next, active, payments } = person;

  return (
    <Card data-testid="debtor-card">
      <CardContent className="relative">
        <details className="group/person" open={defaultOpen}>
          <summary className="flex min-h-11 cursor-pointer list-none flex-col gap-1 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
            <h2 className="flex min-h-9 items-center gap-2 pr-40 font-semibold">
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 transition-transform group-open/person:rotate-90"
              />
              <UserRound aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{debtor.name}</span>
            </h2>
            <span className="flex flex-wrap gap-x-4 pl-6 text-sm">
              <span>
                {t("owes")} <Money cents={owed} className="font-semibold" />
              </span>
              {overdue > 0 ? (
                <span className="text-destructive">
                  {t("summaryOverdue")} <Money cents={overdue} className="font-semibold" />
                </span>
              ) : (
                next && (
                  <span className="text-muted-foreground">
                    {t("nextOn", { date: formatDate(next.dueOn, locale, "short") })}
                  </span>
                )
              )}
            </span>
          </summary>
          <div className="mt-4 flex flex-col gap-4">
            {active.map((p) => (
              <PurchaseItem
                key={p.receivable.id}
                purchase={p}
                cardName={cards.find((c) => c.id === p.receivable.cardAccountId)?.name ?? ""}
                paymentCount={
                  payments.filter((g) => g.rows.some((row) => row.receivableId === p.receivable.id))
                    .length
                }
              />
            ))}
            <PaymentHistory payments={payments} />
          </div>
        </details>
        <Button
          variant="outline"
          size="sm"
          className="absolute top-0 right-(--card-spacing) pointer-coarse:min-h-11"
          onClick={() => openCreate({ kind: "payment", debtorId: debtor.id })}
          data-testid="record-payment"
        >
          <HandCoins aria-hidden="true" />
          {t("recordPayment")}
        </Button>
      </CardContent>
    </Card>
  );
}
