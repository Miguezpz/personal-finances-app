"use client";

/** Spec 018 · Who uses a card. It applies to the next imports; marks already made don't change. */
import { useTranslations } from "next-intl";
import { Chip } from "@/components/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CardUse } from "@/domain/shared-cards-types";
import type { Account } from "@/domain/types";
import { useSaveCardUse } from "./hooks";

const USES: readonly CardUse[] = ["both", "mom", "me"];

export function CardUseDialog({
  card,
  usedBy,
  onClose,
}: {
  card: Account;
  usedBy: CardUse;
  onClose: () => void;
}) {
  const t = useTranslations("sharedCards");
  const save = useSaveCardUse();
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("whoUses", { card: card.name })}</DialogTitle>
          <DialogDescription>{t("whoUsesHint")}</DialogDescription>
        </DialogHeader>
        <div
          role="group"
          aria-label={t("whoUses", { card: card.name })}
          className="flex flex-wrap gap-2"
        >
          {USES.map((use) => (
            <Chip
              key={use}
              pressed={usedBy === use}
              onClick={() => {
                save.mutate({ accountId: card.id, usedBy: use });
                onClose();
              }}
            >
              {t(`use.${use}`)}
            </Chip>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
