"use client";

/** Spec 018 · What mom has transferred for the month. */
import { useTranslations } from "next-intl";
import { Money } from "@/components/money/Money";
import { Button } from "@/components/ui/button";
import type { SharedPayment } from "@/domain/shared-cards-types";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { useRemovePayment } from "./hooks";

export function PaymentList({ payments }: { payments: readonly SharedPayment[] }) {
  const t = useTranslations("sharedCards");
  const locale = usePreferences(selectLocale);
  const remove = useRemovePayment();
  return (
    <details className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer font-medium pointer-coarse:min-h-11">
        {t("momPayments", { count: payments.length })}
      </summary>
      <ul className="mt-2 flex flex-col gap-2">
        {payments.map((p) => (
          <li
            key={p.id}
            data-testid="shared-payment"
            className="flex items-center justify-between gap-3"
          >
            <span className="min-w-0 break-words">
              {[formatDate(p.paidOn, locale, "short"), p.note].filter(Boolean).join(" · ")}
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <Money cents={p.amount} />
              <Button
                variant="ghost"
                size="sm"
                className="pointer-coarse:min-h-11"
                aria-label={t("deletePayment", { date: formatDate(p.paidOn, locale, "short") })}
                onClick={() => remove.mutate(p.id)}
              >
                {t("delete")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
