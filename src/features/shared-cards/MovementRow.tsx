"use client";

/** Spec 018 · One purchase: tap the merchant to edit it; pick whose it is on the right. */
import { useTranslations } from "next-intl";
import { Money } from "@/components/money/Money";
import { Badge } from "@/components/ui/badge";
import type { MovementPatch } from "@/data/provider";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { OwnerPicker } from "./OwnerPicker";
import type { ViewRow } from "./view";

interface Props {
  movement: ViewRow;
  /** Shown when the list isn't grouped by card. */
  cardName?: string;
  onChange: (patch: MovementPatch) => void;
  onEdit: () => void;
}

export function MovementRow({ movement: m, cardName, onChange, onEdit }: Props) {
  const t = useTranslations("sharedCards");
  const locale = usePreferences(selectLocale);
  const linked = m.receivableId !== null;

  return (
    <li
      data-testid="shared-movement"
      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
    >
      <div className="flex min-w-0 flex-1 items-start justify-between gap-3 sm:items-center">
        <div className="flex min-w-0 flex-col items-start gap-1">
          <button
            type="button"
            onClick={onEdit}
            className="max-w-full rounded-sm text-left font-medium break-words underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11"
          >
            {m.description}
          </button>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>{formatDate(m.occurredOn, locale, "short")}</span>
            {cardName && <span>· {cardName}</span>}
            {m.note && <span>· {m.note}</span>}
            {m.installmentNo !== null && m.installmentCount !== null && (
              <Badge variant="outline">
                {t("installmentOf", { no: m.installmentNo, count: m.installmentCount })}
              </Badge>
            )}
            {m.kind === "fee" && <Badge variant="outline">{t("kind.fee")}</Badge>}
            {m.kind === "refund" && <Badge variant="outline">{t("kind.refund")}</Badge>}
            {m.suggested && <Badge variant="secondary">{t("suggested")}</Badge>}
            {linked && <Badge variant="secondary">{t("inReceivables")}</Badge>}
          </div>
        </div>
        <Money cents={m.amount} className="shrink-0 font-semibold" />
      </div>
      {!linked && <OwnerPicker movement={m} onChange={onChange} />}
    </li>
  );
}
