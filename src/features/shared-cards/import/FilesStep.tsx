"use client";

/** Spec 018 · Step 1: the files, and which card each one belongs to. */
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Account, Uuid } from "@/domain/types";
import type { ImportFile } from "./batch";
import { StatementFileInput } from "./StatementFileInput";

interface Props {
  files: readonly ImportFile[];
  cards: readonly Account[];
  onAdd: (files: File[]) => void;
  onCard: (key: string, cardId: Uuid | "") => void;
  onRemove: (file: ImportFile) => void;
}

export function FilesStep({ files, cards, onAdd, onCard, onRemove }: Props) {
  const t = useTranslations("sharedCards");

  function status(file: ImportFile): string {
    if (file.status === "reading") return t("reading", { progress: file.progress });
    if (file.error) return t(`fileError.${file.error}`);
    return file.pages ? t("textReady") : t("attachInChat");
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("stepFiles")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <StatementFileInput onFiles={onAdd} />
        {files.length > 0 && (
          <ul className="flex flex-col divide-y text-sm">
            {files.map((file) => {
              const needsCard = file.kind === "image" && file.status === "ready" && !file.cardId;
              return (
                <li
                  key={file.key}
                  data-testid="import-file"
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="font-medium break-all">{file.name}</p>
                    <p
                      aria-live="polite"
                      className={file.error ? "text-destructive" : "text-muted-foreground"}
                    >
                      {status(file)}
                    </p>
                    {needsCard && <p className="text-destructive">{t("imageNeedsCard")}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!file.error && (
                      <NativeSelect
                        aria-label={t("cardOf", { file: file.name })}
                        value={file.cardId}
                        onChange={(e) => onCard(file.key, e.target.value as Uuid | "")}
                      >
                        <NativeSelectOption value="">{t("chooseCard")}</NativeSelectOption>
                        {cards.map((c) => (
                          <NativeSelectOption key={c.id} value={c.id}>
                            {c.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="pointer-coarse:size-11"
                      aria-label={t("removeFile", { file: file.name })}
                      onClick={() => onRemove(file)}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
