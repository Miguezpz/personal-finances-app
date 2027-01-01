"use client";

/**
 * Spec 018 · Shared cards: one month at a time, mom's total, the cards and every purchase.
 * Hidden in the demo through capabilities.sharedCards.
 */
import { ChevronLeft, ChevronRight, FileUp, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { PageLoadError } from "@/components/data/PageQueryState";
import { navIcon } from "@/components/layout/nav-items";
import { PageHeader } from "@/components/layout/PageHeader";
import { Money } from "@/components/money/Money";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useDataProvider } from "@/data/context";
import { useFinanceSnapshot } from "@/data/useFinanceSnapshot";
import { addMonthsToMonthStart, monthStart } from "@/domain/dates";
import { monthSummary } from "@/domain/shared-cards";
import type { SharedCardsData, SharedStatement } from "@/domain/shared-cards-types";
import type { FinanceSnapshot, IsoDate, Uuid, Account } from "@/domain/types";
import { formatDate, formatMonth } from "@/i18n/format";
import { useToday } from "@/lib/use-today";
import { selectLocale, usePreferences } from "@/store/preferences";
import { CardGrid } from "./CardGrid";
import { CardUseDialog } from "./CardUseDialog";
import { DeleteStatementDialog } from "./DeleteStatementDialog";
import { useImportQueue } from "./import/import-queue";
import { useSharedCards, useUpdateMovements } from "./hooks";
import { MonthActions } from "./MonthActions";
import { MonthSummaryCard } from "./MonthSummaryCard";
import { PaymentDialog } from "./PaymentDialog";
import { PaymentList } from "./PaymentList";
import { MovementDialog } from "./MovementDialog";
import { MovementFilters } from "./MovementFilters";
import { MovementList } from "./MovementList";
import {
  countFor,
  filterRows,
  groupRows,
  isPending,
  monthRows,
  pendingMonths,
  type MovementFilter,
  type MovementSort,
  type ViewRow,
} from "./view";

const selectBasics = (s: FinanceSnapshot) => ({
  cards: s.accounts.filter((a) => a.kind === "credit_card"),
  receivables: s.receivables,
});

export function SharedCardsPage() {
  const t = useTranslations("sharedCards");
  const available = useDataProvider().capabilities.sharedCards;
  const query = useSharedCards();
  const basics = useFinanceSnapshot(selectBasics);

  const header = (actions?: React.ReactNode) => (
    <PageHeader
      icon={navIcon("/shared-cards")}
      title={t("title")}
      description={t("description")}
      actions={actions}
    />
  );
  const shell = (children: React.ReactNode) => (
    <section className="flex flex-col gap-6">
      {header()}
      {children}
    </section>
  );

  if (!available) {
    return shell(
      <EmptyState icon={navIcon("/shared-cards")} data-testid="shared-not-available">
        {t("notAvailable")}
      </EmptyState>,
    );
  }
  if (query.isError || basics.isError) {
    return shell(
      <PageLoadError
        onRetry={() => {
          void query.refetch();
          void basics.refetch();
        }}
      />,
    );
  }
  if (!query.data || !basics.data) {
    return shell(
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>,
    );
  }
  if (basics.data.cards.length === 0) {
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
  }
  return <MonthView data={query.data} {...basics.data} header={header} />;
}

type Dialog =
  | { kind: "movement"; movement: ViewRow | null }
  | { kind: "use"; card: Account }
  | { kind: "delete"; statement: SharedStatement }
  | { kind: "payment" }
  | null;

function MonthView({
  data,
  cards: allCards,
  receivables,
  header,
}: {
  data: SharedCardsData;
  cards: readonly Account[];
  receivables: FinanceSnapshot["receivables"];
  header: (actions: React.ReactNode) => React.ReactNode;
}) {
  const t = useTranslations("sharedCards");
  const tc = useTranslations("common");
  const locale = usePreferences(selectLocale);
  const today = useToday();
  const update = useUpdateMovements();
  const router = useRouter();

  // Opens on the newest month with statements, or the current one.
  const latest = data.statements
    .map((s) => s.month)
    .sort()
    .at(-1);
  const [chosen, setChosen] = useState<IsoDate | null>(null);
  const month = chosen ?? latest ?? monthStart(today);

  const [cardId, setCardId] = useState<Uuid | null>(null);
  const [filter, setFilter] = useState<MovementFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<MovementSort>("card");
  const [dialog, setDialog] = useState<Dialog>(null);

  const statements = data.statements.filter((s) => s.month === month);
  // Archived cards only show in the months they have a statement.
  const cards = allCards.filter((c) => !c.archived || statements.some((s) => s.accountId === c.id));
  const rows = monthRows(data.statements, data.movements, month);
  const payments = data.payments.filter((p) => p.month === month);
  const summary = monthSummary(rows, payments);
  const owing = pendingMonths(data, month);
  const visible = filterRows(rows, { filter, query: search, cardId });
  const counts = {
    all: countFor(rows, "all", cardId),
    toReview: countFor(rows, "toReview", cardId),
    mom: countFor(rows, "mom", cardId),
    me: countFor(rows, "me", cardId),
    shared: countFor(rows, "shared", cardId),
  };
  const cardName = (id: Uuid) => allCards.find((c) => c.id === id)?.name ?? t("unknownCard");
  const cardPayments = rows.filter((m) => m.kind === "payment");

  const pending = visible.filter(isPending);
  const suggested = pending.filter((m) => m.suggested);

  /** Applies to the pending rows in view at once, with one Undo. */
  function bulk(targets: readonly ViewRow[], owner: "mom" | "me" | null) {
    // Rows with the same marks go back together.
    const before = new Map<string, ViewRow[]>();
    for (const m of targets) {
      const key = JSON.stringify([m.owner, m.suggested, m.momShare]);
      before.set(key, [...(before.get(key) ?? []), m]);
    }
    update.mutate({
      ids: targets.map((m) => m.id),
      patch: owner ? { owner, suggested: false, momShare: null } : { suggested: false },
    });
    toast(t("bulkDone", { count: targets.length }), {
      action: {
        label: tc("undo"),
        onClick: () => {
          for (const group of before.values()) {
            const [first] = group as [ViewRow, ...ViewRow[]];
            const { owner: was, suggested: wasSuggested, momShare } = first;
            update.mutate({
              ids: group.map((m) => m.id),
              patch: { owner: was, suggested: wasSuggested, momShare },
            });
          }
        },
      },
    });
  }

  const addButton = (
    <Button
      variant="outline"
      onClick={() => setDialog({ kind: "movement", movement: null })}
      data-testid="add-movement"
    >
      <Plus aria-hidden="true" />
      {t("addPurchase")}
    </Button>
  );

  const importLink = (variant: "cta" | "outline") => (
    <Button asChild variant={variant}>
      <Link href="/shared-cards/import">
        <FileUp aria-hidden="true" />
        {t("import")}
      </Link>
    </Button>
  );

  return (
    <section
      className="flex flex-col gap-6"
      data-testid="shared-month"
      // Dropping statements here takes them to the import.
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer.files.length === 0) return;
        e.preventDefault();
        useImportQueue.getState().push(Array.from(e.dataTransfer.files));
        router.push("/shared-cards/import");
      }}
    >
      {header(
        <>
          {addButton}
          {importLink("cta")}
        </>,
      )}

      <div className="flex items-center justify-between gap-2 sm:justify-start">
        <Button
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-11"
          aria-label={t("previousMonth")}
          onClick={() => setChosen(addMonthsToMonthStart(month, -1))}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <h2 className="min-w-40 text-center font-medium first-letter:uppercase" aria-live="polite">
          {formatMonth(month, locale, "long")}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          className="pointer-coarse:size-11"
          aria-label={t("nextMonth")}
          onClick={() => setChosen(addMonthsToMonthStart(month, 1))}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>

      <MonthSummaryCard
        summary={summary}
        actions={
          <MonthActions
            month={month}
            today={today}
            summary={summary}
            rows={rows}
            cards={cards}
            onOtherAmount={() => setDialog({ kind: "payment" })}
          />
        }
      />

      {owing.length > 0 && (
        <Alert data-testid="earlier-months">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            {t("earlierMonths")}
            {owing.map((m) => (
              <Button
                key={m}
                variant="outline"
                size="sm"
                className="pointer-coarse:min-h-11"
                onClick={() => setChosen(m)}
              >
                {formatMonth(m, locale, "long")}
              </Button>
            ))}
          </AlertDescription>
        </Alert>
      )}

      <CardGrid
        cards={cards}
        statements={data.statements}
        rows={rows}
        month={month}
        today={today}
        selected={cardId}
        onSelect={setCardId}
        onSettings={(card) => setDialog({ kind: "use", card })}
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={navIcon("/shared-cards")}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {importLink("outline")}
              {addButton}
            </div>
          }
        >
          {t("emptyMonth")}
        </EmptyState>
      ) : (
        <>
          <MovementFilters
            filter={filter}
            counts={counts}
            query={search}
            sort={sort}
            onFilter={setFilter}
            onQuery={setSearch}
            onSort={setSort}
          />

          {pending.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {suggested.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => bulk(suggested, null)}>
                  {t("confirmSuggestions", { count: suggested.length })}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => bulk(pending, "mom")}>
                {t("allMom")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => bulk(pending, "me")}>
                {t("allMine")}
              </Button>
            </div>
          )}

          {visible.length === 0 ? (
            <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground">
              <p>{t("noMatches")}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                  setCardId(null);
                }}
              >
                {t("clearFilters")}
              </Button>
            </div>
          ) : (
            <MovementList
              groups={groupRows(
                visible,
                sort,
                cards.map((c) => c.id),
              )}
              sort={sort}
              cards={allCards}
              onChange={(id, patch) => update.mutate({ ids: [id], patch })}
              onEdit={(movement) => setDialog({ kind: "movement", movement })}
            />
          )}
        </>
      )}

      {cardPayments.length > 0 && (
        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium pointer-coarse:min-h-11">
            {t("cardPayments", { count: cardPayments.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {cardPayments.map((m) => (
              <li key={m.id} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {formatDate(m.occurredOn, locale, "short")} · {cardName(m.accountId)} ·{" "}
                  {m.description}
                </span>
                <Money cents={m.amount} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {payments.length > 0 && <PaymentList payments={payments} />}

      {statements.length > 0 && (
        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium pointer-coarse:min-h-11">
            {t("statements", { count: statements.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-2">
            {statements.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  {cardName(s.accountId)} ·{" "}
                  {s.cutOffOn
                    ? t("cutOffOn", { date: formatDate(s.cutOffOn, locale, "short") })
                    : t("byHandOnly")}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="pointer-coarse:min-h-11"
                  aria-label={t("deleteStatementTitle", { card: cardName(s.accountId) })}
                  onClick={() => setDialog({ kind: "delete", statement: s })}
                >
                  {t("delete")}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {dialog?.kind === "movement" && (
        <MovementDialog
          movement={dialog.movement}
          month={month}
          today={today}
          cards={cards.filter((c) => !c.archived)}
          receivables={receivables}
          defaultCardId={cardId ?? cards.find((c) => !c.archived)?.id ?? ""}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "payment" && (
        <PaymentDialog
          month={month}
          today={today}
          pending={summary.pending}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "use" && (
        <CardUseDialog
          card={dialog.card}
          usedBy={data.uses.find((u) => u.accountId === dialog.card.id)?.usedBy ?? "both"}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "delete" && (
        <DeleteStatementDialog
          statement={dialog.statement}
          cardName={cardName(dialog.statement.accountId)}
          movements={data.movements}
          onClose={() => setDialog(null)}
        />
      )}
    </section>
  );
}
