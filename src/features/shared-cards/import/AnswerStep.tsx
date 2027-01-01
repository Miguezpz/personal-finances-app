"use client";

/**
 * Spec 018 · Step 3: paste the AI's answer (as many times as needed), review each statement and
 * save. It also works after a reload: the answer carries everything needed.
 */
import { ClipboardPaste, Copy } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { SharedCardsData } from "@/domain/shared-cards-types";
import { parseAnswer } from "@/domain/statement-answer";
import { buildPrompt } from "@/domain/statement-prompt";
import type { Account } from "@/domain/types";
import { suggestCard, type BatchStatement } from "./batch";
import { ReviewStatement } from "./ReviewStatement";
import { canSave, checkOf, mergeDraft, slotOf, type Collections, type Draft } from "./review";
import { useSaveStatements } from "./use-save-statements";

export const MAX_ANSWER_LENGTH = 2_000_000;

interface Props {
  batch: string;
  /** The statements of the prompt of this visit; empty after a reload. */
  expected: readonly BatchStatement[];
  cards: readonly Account[];
  data: SharedCardsData;
  collections: Collections;
}

type Edits = Record<string, Partial<Pick<Draft, "cardId" | "cutOffOn" | "dueOn">>>;

export function AnswerStep({ batch, expected, cards, data, collections }: Props) {
  const t = useTranslations("sharedCards");
  const [text, setText] = useState("");
  const [edits, setEdits] = useState<Edits>({});
  const [anyBatch, setAnyBatch] = useState(false);
  const { save, saving, saved } = useSaveStatements(collections);

  const answer = useMemo(() => parseAnswer(text), [text]);
  const foreign =
    !anyBatch &&
    expected.length > 0 &&
    answer.statements.length > 0 &&
    !answer.statements.some((s) => s.id.startsWith(`${batch}-`));

  const drafts: Draft[] = foreign
    ? []
    : answer.statements.map((statement) => {
        const mine = expected.find((e) => e.id === statement.id);
        return {
          answer: statement,
          cardId: mine?.cardId || suggestCard(statement.bank, null, cards),
          cutOffOn: statement.cutOffOn ?? "",
          dueOn: statement.dueOn ?? "",
          fileName: mine?.names.join(", ") ?? "",
          ...edits[statement.id],
        };
      });
  const pending = drafts.filter((d) => !saved.has(d.answer.id));
  const matching = pending.filter((d) => canSave(d, drafts) && checkOf(d).result === "match");
  const missing =
    answer.statements.length === 0 || foreign || anyBatch
      ? []
      : expected.filter((e) => !answer.statements.find((s) => s.id === e.id)?.complete);

  async function paste() {
    try {
      const pasted = await navigator.clipboard.readText();
      setText((now) => [now, pasted].filter(Boolean).join("\n").slice(0, MAX_ANSWER_LENGTH));
    } catch {
      toast.error(t("pasteFailed"));
    }
  }

  async function copyMissing() {
    try {
      await navigator.clipboard.writeText(buildPrompt(missing));
      toast.success(t("promptCopied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("stepAnswer")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <Textarea
            data-money
            aria-label={t("answer")}
            placeholder={t("answerPlaceholder")}
            autoComplete="off"
            spellCheck={false}
            maxLength={MAX_ANSWER_LENGTH}
            className="max-h-64 font-mono text-xs"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <Button variant="outline" className="self-start" onClick={() => void paste()}>
            <ClipboardPaste aria-hidden="true" />
            {t("paste")}
          </Button>

          {text.trim() !== "" && answer.statements.length === 0 && (
            <Alert variant="destructive">
              <AlertDescription>{t("noMovementsFound")}</AlertDescription>
            </Alert>
          )}
          {foreign && (
            <Alert>
              <AlertDescription className="flex flex-col items-start gap-2">
                {t("otherImport")}
                <Button variant="outline" size="sm" onClick={() => setAnyBatch(true)}>
                  {t("continueWithoutFiles")}
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {answer.statements.length > 0 && answer.broken > 0 && (
            <p className="text-destructive">{t("brokenLines", { count: answer.broken })}</p>
          )}
          {missing.length > 0 && (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-col items-start gap-2">
                {t("missingStatements", { ids: missing.map((m) => m.id).join(", ") })}
                <Button variant="outline" size="sm" onClick={() => void copyMissing()}>
                  <Copy aria-hidden="true" />
                  {t("copyMissing")}
                </Button>
                {missing.some((m) => !m.pages) && (
                  <span>
                    {t("attachTheseFiles")}{" "}
                    {missing.flatMap((m) => (m.pages ? [] : m.names)).join(", ")}
                  </span>
                )}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {matching.length > 0 && (
        <Button
          variant="outline"
          className="self-start"
          disabled={saving}
          onClick={() => save(matching)}
          data-testid="save-matching"
        >
          {t("saveMatching", { count: matching.length })}
        </Button>
      )}

      {pending.map((draft) => {
        const slot = slotOf(draft);
        return (
          <ReviewStatement
            key={draft.answer.id}
            draft={draft}
            cards={cards}
            merged={mergeDraft(draft, data, collections)}
            duplicated={slot !== null && drafts.filter((d) => slotOf(d) === slot).length > 1}
            canSave={canSave(draft, drafts)}
            saving={saving}
            onChange={(patch) =>
              setEdits((all) => ({
                ...all,
                [draft.answer.id]: { ...all[draft.answer.id], ...patch },
              }))
            }
            onSave={() => save([draft])}
          />
        );
      })}

      {saved.size > 0 && (
        <p className="text-sm" data-testid="saved-summary">
          {t("savedStatements", { count: saved.size })}{" "}
          <Link href="/shared-cards" className="font-medium underline underline-offset-4">
            {t("goToSharedCards")}
          </Link>
        </p>
      )}
    </>
  );
}
