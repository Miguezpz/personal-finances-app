"use client";

/**
 * Spec 018 · Import statements (D26: a page, not a dialog). Everything happens in the browser and
 * lives only in memory: reloading starts over.
 */
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PageLoadError } from "@/components/data/PageQueryState";
import { navIcon } from "@/components/layout/nav-items";
import { PageHeader } from "@/components/layout/PageHeader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useDataProvider } from "@/data/context";
import { useFinanceSnapshot } from "@/data/useFinanceSnapshot";
import { buildPrompt } from "@/domain/statement-prompt";
import type { Account, FinanceSnapshot } from "@/domain/types";
import { buildStatements, MAX_STATEMENTS } from "./batch";
import { FilesStep } from "./FilesStep";
import { loadHiddenWords, saveHiddenWords, splitHiddenWords } from "./hidden-words";
import { useImportQueue } from "./import-queue";
import { PasswordDialog } from "./PasswordDialog";
import { PromptStep } from "./PromptStep";
import { useImportBatch } from "./use-import-batch";

const selectCards = (s: FinanceSnapshot) => s.accounts.filter((a) => a.kind === "credit_card");

export function ImportPage() {
  const t = useTranslations("sharedCards");
  const available = useDataProvider().capabilities.sharedCards;
  const cards = useFinanceSnapshot(selectCards);
  const active = useMemo(() => cards.data?.filter((c) => !c.archived), [cards.data]);

  const shell = (children: ReactNode) => (
    <section className="flex flex-col gap-6">
      <PageHeader
        icon={navIcon("/shared-cards")}
        title={t("importTitle")}
        description={t("importDescription")}
        back={{ href: "/shared-cards", label: t("title") }}
      />
      {children}
    </section>
  );

  if (!available)
    return shell(
      <EmptyState icon={navIcon("/shared-cards")} data-testid="shared-not-available">
        {t("notAvailable")}
      </EmptyState>,
    );
  if (cards.isError) return shell(<PageLoadError onRetry={() => void cards.refetch()} />);
  if (!active)
    return shell(
      <div aria-busy="true">
        <Skeleton className="h-48" />
      </div>,
    );
  if (active.length === 0)
    return shell(
      <EmptyState
        icon={navIcon("/shared-cards")}
        action={
          <Button asChild variant="outline">
            <Link href="/settings/accounts">{t("goToAccounts")}</Link>
          </Button>
        }
      >
        {t("noCards")}
      </EmptyState>,
    );
  return shell(<Import cards={active} />);
}

function Import({ cards }: { cards: readonly Account[] }) {
  const t = useTranslations("sharedCards");
  const { batch, files, add, remove, setCard, password, submitPassword, cancelPassword } =
    useImportBatch(cards);
  const [words, setWords] = useState(loadHiddenWords);

  // Files dropped on the main page.
  useEffect(() => {
    const queued = useImportQueue.getState().take();
    if (queued.length > 0) add(queued);
  }, [add]);

  const statements = useMemo(
    () => buildStatements(files, cards, splitHiddenWords(words), batch),
    [files, cards, words, batch],
  );
  const prompt = useMemo(() => buildPrompt(statements), [statements]);
  const reading = files.some((f) => f.status === "reading");

  return (
    <>
      <FilesStep files={files} cards={cards} onAdd={add} onCard={setCard} onRemove={remove} />

      {statements.length > MAX_STATEMENTS ? (
        <Alert variant="destructive">
          <AlertDescription>{t("tooManyStatements", { max: MAX_STATEMENTS })}</AlertDescription>
        </Alert>
      ) : (
        statements.length > 0 &&
        !reading && (
          <PromptStep
            prompt={prompt}
            attachments={statements.flatMap((s) => (s.pages ? [] : s.names))}
            words={words}
            onWords={(next) => {
              setWords(next);
              saveHiddenWords(next);
            }}
          />
        )
      )}

      {password && (
        <PasswordDialog request={password} onSubmit={submitPassword} onCancel={cancelPassword} />
      )}
    </>
  );
}
