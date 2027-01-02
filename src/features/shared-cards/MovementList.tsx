"use client";

/** Spec 018 · The month's purchases, grouped by card or by date. */
import { useTranslations } from "next-intl";
import { AccountMark } from "@/components/icons/AccountMark";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { MovementPatch } from "@/data/provider";
import type { Account, IsoDate, Uuid } from "@/domain/types";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { MovementRow } from "./MovementRow";
import type { MovementSort, RowGroup, ViewRow } from "./view";

interface Props {
  groups: readonly RowGroup[];
  sort: MovementSort;
  cards: readonly Account[];
  onChange: (id: Uuid, patch: MovementPatch) => void;
  onEdit: (movement: ViewRow) => void;
}

export function MovementList({ groups, sort, cards, onChange, onEdit }: Props) {
  const t = useTranslations("sharedCards");
  const locale = usePreferences(selectLocale);
  const byId = new Map(cards.map((c) => [c.id, c]));

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => {
        const card = sort === "card" ? byId.get(group.key as Uuid) : undefined;
        return (
          <Card key={group.key}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                {card && <AccountMark account={card} />}
                {sort === "card"
                  ? (card?.name ?? t("unknownCard"))
                  : formatDate(group.key as IsoDate, locale, "medium")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col divide-y">
                {group.rows.map((m) => (
                  <MovementRow
                    key={m.id}
                    movement={m}
                    {...(sort === "date" ? { cardName: byId.get(m.accountId)?.name ?? "" } : {})}
                    onChange={(patch) => onChange(m.id, patch)}
                    onEdit={() => onEdit(m)}
                  />
                ))}
              </ul>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
