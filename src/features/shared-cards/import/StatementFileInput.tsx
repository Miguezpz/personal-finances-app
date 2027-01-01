"use client";

/**
 * Spec 018 · The only file input of the project (scripts/check-no-uploads.mjs). Files are read in
 * the browser; nothing is uploaded.
 */
import { FileUp } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function StatementFileInput({ onFiles }: { onFiles: (files: File[]) => void }) {
  const t = useTranslations("sharedCards");
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      data-testid="statement-drop"
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        "flex flex-col items-center gap-3 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground",
        over && "border-primary bg-muted",
      )}
    >
      <FileUp aria-hidden="true" className="size-8 text-muted-foreground/60" />
      <p>{t("dropHint")}</p>
      <Button type="button" variant="outline" onClick={() => input.current?.click()}>
        {t("chooseFiles")}
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.csv,.txt"
        className="hidden"
        data-testid="statement-files"
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          // Choosing the same file again must fire once more.
          e.target.value = "";
        }}
      />
    </div>
  );
}
