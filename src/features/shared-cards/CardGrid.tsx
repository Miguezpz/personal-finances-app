"use client";

/** Spec 018 · One tile per card: filters the list; the gear says who uses the card. */
import { Settings2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { AccountMark } from "@/components/icons/AccountMark";
import { Money } from "@/components/money/Money";
import { Button } from "@/components/ui/button";
import { cutOffIn } from "@/domain/card-terms";
import { cents, sumCents } from "@/domain/money";
import { isSplittable, momShareOf } from "@/domain/shared-cards";
import type { SharedStatement } from "@/domain/shared-cards-types";
import type { Account, IsoDate, Uuid } from "@/domain/types";
import { formatDate } from "@/i18n/format";
import { cn } from "@/lib/utils";
import { selectLocale, usePreferences } from "@/store/preferences";
import { SplitBar } from "./SplitBar";
import { isPending, type ViewRow } from "./view";

interface Props {
  cards: readonly Account[];
  statements: readonly SharedStatement[];
  rows: readonly ViewRow[];
  month: IsoDate;
  today: IsoDate;
  selected: Uuid | null;
  onSelect: (id: Uuid | null) => void;
  onSettings: (card: Account) => void;
}

export function CardGrid(props: Props) {
  const { cards, statements, rows, month, today, selected, onSelect, onSettings } = props;
  const t = useTranslations("sharedCards");
  const locale = usePreferences(selectLocale);

  function status(card: Account): string {
    const statement = statements.find((s) => s.accountId === card.id && s.month === month);
    if (statement?.importedAt) return t("imported");
    if (card.cutOffDay === null) return "";
    const cutOff = cutOffIn(card.cutOffDay, month);
    return cutOff < today
      ? t("missingImport")
      : t("cutsOn", { date: formatDate(cutOff, locale, "short") });
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((card) => {
        const mine = rows.filter((m) => m.accountId === card.id && isSplittable(m));
        const total = sumCents(mine.map((m) => m.amount));
        const mom = sumCents(mine.map(momShareOf));
        const pending = sumCents(mine.filter(isPending).map((m) => m.amount));
        const pressed = selected === card.id;
        return (
          <li key={card.id} className="relative" data-testid="shared-card">
            <button
              type="button"
              aria-pressed={pressed}
              onClick={() => onSelect(pressed ? null : card.id)}
              className={cn(
                "flex w-full flex-col gap-2 rounded-xl border bg-card p-3 text-left text-sm transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                pressed && "border-primary ring-1 ring-primary",
              )}
            >
              <span className="flex items-center gap-2 pr-10 font-medium">
                <AccountMark account={card} />
                {card.name}
              </span>
              <Money cents={total} className="text-lg font-semibold" />
              <SplitBar mom={mom} mine={cents(total - mom - pending)} pending={pending} />
              <span className="text-xs text-muted-foreground">
                {t("momPart")} <Money cents={mom} /> · {status(card)}
              </span>
            </button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-2 right-2 pointer-coarse:size-11"
              aria-label={t("whoUses", { card: card.name })}
              onClick={() => onSettings(card)}
            >
              <Settings2 aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
