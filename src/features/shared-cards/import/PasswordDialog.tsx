"use client";

/**
 * Spec 018 · Password of a protected PDF. It goes straight to pdf.js: never stored or sent. The
 * dialog stays open between attempts.
 */
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { PasswordRequest } from "./use-import-batch";

export function PasswordDialog({
  request,
  onSubmit,
  onCancel,
}: {
  request: PasswordRequest;
  onSubmit: (attempt: number, password: string) => void;
  onCancel: (attempt: number) => void;
}) {
  const t = useTranslations("sharedCards");
  const tc = useTranslations("common");
  const input = useRef<HTMLInputElement>(null);

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel(request.attempt)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("passwordTitle")}</DialogTitle>
          <DialogDescription className="break-all">
            {t("passwordHint", { file: request.fileName })}
          </DialogDescription>
        </DialogHeader>
        <form
          id="pdf-password"
          onSubmit={(e) => {
            e.preventDefault();
            const value = input.current?.value ?? "";
            if (value && !request.busy) onSubmit(request.attempt, value);
          }}
        >
          <Field data-invalid={request.wrong}>
            <FieldLabel htmlFor="pdf-password-input">{t("password")}</FieldLabel>
            {/* The key clears the field on every new attempt. */}
            <Input
              key={request.attempt}
              ref={input}
              id="pdf-password-input"
              type="password"
              autoComplete="off"
              autoFocus
              aria-invalid={request.wrong}
            />
            {request.wrong && <FieldError>{t("wrongPassword")}</FieldError>}
          </Field>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onCancel(request.attempt)}>
            {tc("cancel")}
          </Button>
          <Button type="submit" form="pdf-password" disabled={request.busy}>
            {t("openFile")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
