"use client";

/** Spec 018 · Deleting a statement loses its purchases and marks, so it asks first. */
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SharedMovement, SharedStatement } from "@/domain/shared-cards-types";
import { useRemoveStatement } from "./hooks";

export function DeleteStatementDialog({
  statement,
  cardName,
  movements,
  onClose,
}: {
  statement: SharedStatement;
  cardName: string;
  movements: readonly SharedMovement[];
  onClose: () => void;
}) {
  const t = useTranslations("sharedCards");
  const tc = useTranslations("common");
  const remove = useRemoveStatement();
  const mine = movements.filter((m) => m.statementId === statement.id && !m.hidden);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("deleteStatementTitle", { card: cardName })}</DialogTitle>
          <DialogDescription>
            {t("deleteStatementBody", {
              purchases: mine.length,
              marks: mine.filter((m) => m.owner !== null).length,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button
            variant="destructive"
            data-testid="confirm-remove"
            onClick={() => {
              remove.mutate(statement.id);
              onClose();
            }}
          >
            {t("delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
