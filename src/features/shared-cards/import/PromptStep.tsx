"use client";

/**
 * Spec 018 · Step 2: what gets copied. The owner sees it and copies it to the AI of their choice;
 * the app sends nothing. Built before the click: Safari only copies inside the user gesture.
 */
import { Copy, Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useShouldMask } from "@/components/money/Money";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { downloadBlob } from "@/lib/download";

/** Installs `estados` once: prompt from the clipboard → Claude CLI → answer to the clipboard. */
export const TERMINAL_SETUP = `echo 'estados() { pbpaste | claude -p --tools "" --safe-mode --no-session-persistence | pbcopy && echo "Listo: vuelve a la app y pega la respuesta."; }' >> ~/.zshrc && source ~/.zshrc`;
const TERMINAL_COMMAND = "estados";

interface Props {
  prompt: string;
  attachments: readonly string[];
  words: string;
  onWords: (words: string) => void;
}

export function PromptStep({ prompt, attachments, words, onWords }: Props) {
  const t = useTranslations("sharedCards");
  const masked = useShouldMask();

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(done);
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("stepPrompt")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        <Field>
          <FieldLabel htmlFor="hidden-words">{t("hiddenWords")}</FieldLabel>
          <Textarea
            id="hidden-words"
            autoComplete="off"
            value={words}
            maxLength={500}
            onChange={(e) => onWords(e.target.value)}
          />
          <FieldDescription>{t("hiddenWordsHint")}</FieldDescription>
        </Field>

        <p className="text-muted-foreground">{t("privacyReminder")}</p>

        {attachments.length > 0 && (
          <div className="rounded-lg border p-3" data-testid="attachments">
            <p className="font-medium">{t("attachTheseFiles")}</p>
            <ul className="list-inside list-disc break-all">
              {attachments.map((name, i) => (
                <li key={`${name}-${i}`}>{name}</li>
              ))}
            </ul>
            <p className="mt-1 text-muted-foreground">{t("imagesNotMasked")}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            variant="cta"
            onClick={() => void copy(prompt, t("promptCopied"))}
            data-testid="copy-prompt"
          >
            <Copy aria-hidden="true" />
            {t("copyPrompt")}
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              downloadBlob(
                "prompt-estados.txt",
                new Blob([prompt], { type: "text/plain;charset=utf-8" }),
              )
            }
          >
            <Download aria-hidden="true" />
            {t("downloadTxt")}
          </Button>
        </div>

        <details>
          <summary className="cursor-pointer font-medium pointer-coarse:min-h-11">
            {t("seeText")}
          </summary>
          {masked ? (
            <p className="mt-2 text-muted-foreground">{t("textHidden")}</p>
          ) : (
            <pre
              data-testid="prompt-preview"
              tabIndex={0}
              className="mt-2 max-h-96 overflow-auto rounded-lg border p-3 text-xs break-words whitespace-pre-wrap"
            >
              {prompt}
            </pre>
          )}
        </details>

        <details>
          <summary className="cursor-pointer font-medium pointer-coarse:min-h-11">
            {t("terminalTitle")}
          </summary>
          <div className="mt-2 flex flex-col items-start gap-2">
            <p>{t("terminalSetup")}</p>
            <pre className="w-full overflow-x-auto rounded-lg border p-3 text-xs">
              {TERMINAL_SETUP}
            </pre>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void copy(TERMINAL_SETUP, t("commandCopied"))}
            >
              <Copy aria-hidden="true" />
              {t("copyCommand")}
            </Button>
            <p>{t("terminalEachMonth", { command: TERMINAL_COMMAND })}</p>
            {attachments.length > 0 && (
              <p className="text-muted-foreground">{t("terminalNotForFiles")}</p>
            )}
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
