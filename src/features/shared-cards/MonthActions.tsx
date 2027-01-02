"use client";

/** Spec 018 · "Mark as transferred", another amount and copying the summary for mom. */
import { Check, Copy, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useShouldMask } from "@/components/money/Money";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { MonthSummary } from "@/domain/shared-cards";
import type { IsoDate, Uuid } from "@/domain/types";
import { formatDate, formatMoney, formatMonth } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { useAddPayment, useRemovePayment } from "./hooks";
import { buildSummaryText } from "./summary-text";
import type { ViewRow } from "./view";

interface Props {
  month: IsoDate;
  today: IsoDate;
  summary: MonthSummary;
  rows: readonly ViewRow[];
  cards: ReadonlyArray<{ id: Uuid; name: string }>;
  onOtherAmount: () => void;
}

export function MonthActions({ month, today, summary, rows, cards, onOtherAmount }: Props) {
  const t = useTranslations("sharedCards");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const masked = useShouldMask();
  const add = useAddPayment();
  const remove = useRemovePayment();
  const [text, setText] = useState<string | null>(null);

  function markTransferred() {
    add.mutate(
      { month, paidOn: today, amount: summary.pending, note: "" },
      {
        onSuccess: (payment) =>
          toast(
            summary.toReview > 0
              ? t("markedWithPending", { count: summary.toReview })
              : t("paymentSaved"),
            { action: { label: tc("undo"), onClick: () => remove.mutate(payment.id) } },
          ),
      },
    );
  }

  async function copy() {
    const heading = t("summaryHeading", { month: formatMonth(month, locale, "long") });
    const summaryText = buildSummaryText({
      rows,
      cards,
      summary,
      // Always MXN: it's what she transfers.
      money: (value) => formatMoney(value, "MXN", locale),
      day: (date) => formatDate(date, locale, "short"),
      words: {
        heading,
        installment: (no, count) => t("installmentOf", { no, count }),
        partOf: (share, amount) => t("partOf", { share, amount }),
        total: t("totalToTransfer"),
        transferred: t("transferred"),
        left: t("left"),
      },
    });
    try {
      await navigator.clipboard.writeText(summaryText);
      toast.success(t("summaryCopied"));
    } catch {
      setText(summaryText);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="pointer-coarse:min-h-11"
          disabled={summary.pending <= 0 || add.isPending}
          onClick={markTransferred}
          data-testid="mark-transferred"
        >
          <Check aria-hidden="true" />
          {t("markTransferred")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="pointer-coarse:min-h-11"
          onClick={onOtherAmount}
        >
          <Plus aria-hidden="true" />
          {t("otherAmount")}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="pointer-coarse:min-h-11"
          disabled={masked}
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" />
          {t("copySummary")}
        </Button>
      </div>
      {masked && <p className="text-xs text-muted-foreground">{t("copySummaryMasked")}</p>}

      {text !== null && (
        <Dialog open onOpenChange={(open) => !open && setText(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("copySummary")}</DialogTitle>
              <DialogDescription>{t("copyByHand")}</DialogDescription>
            </DialogHeader>
            <Textarea
              data-money
              readOnly
              aria-label={t("copySummary")}
              className="max-h-64 text-xs"
              value={text}
              autoFocus
              onFocus={(e) => e.target.select()}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
