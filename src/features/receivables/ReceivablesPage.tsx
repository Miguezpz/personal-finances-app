"use client";

/**
 * Receivables (T100, US5; spec 017): a summary of who to collect from, one card per person with
 * their purchases, loans and payments, and what's already settled folded at the end. Nothing here
 * affects the personal budget (FR-020).
 */
import { ChevronRight, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo } from "react";
import { PageLoadError } from "@/components/data/PageQueryState";
import { navIcon } from "@/components/layout/nav-items";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { useSnapshotStatus } from "@/data/useFinanceSnapshot";
import { receivablesOverview, type PersonView } from "@/domain/installments";
import { useToday } from "@/lib/use-today";
import { openCreate } from "@/store/ui";
import { useReceivables } from "./hooks";
import { PaymentHistory, PersonCard } from "./PersonCard";
import { PurchaseItem } from "./PurchaseItem";
import { ReceivablesSummary } from "./ReceivablesSummary";

export function ReceivablesPage() {
  const t = useTranslations("receivables");
  const snapshotStatus = useSnapshotStatus();
  const today = useToday();
  const { data } = useReceivables();
  const overview = useMemo(() => (data ? receivablesOverview(data, today) : null), [data, today]);
  const cards = data?.cards ?? [];
  // Settled purchases of people who still owe, then people who owe nothing.
  const settled = overview
    ? [...overview.people.filter((p) => p.settled.length > 0), ...overview.settled]
    : [];
  const settledCount = settled.reduce((s, p) => s + p.settled.length, 0);

  const paymentCount = (person: PersonView, receivableId: string) =>
    person.payments.filter((g) => g.rows.some((row) => row.receivableId === receivableId)).length;

  return (
    <section className="flex flex-col gap-6">
      <PageHeader
        icon={navIcon("/receivables")}
        title={t("title")}
        description={t("description")}
        actions={
          <Button
            variant="outline"
            className="shrink-0"
            onClick={() => openCreate({ kind: "receivable" })}
            data-testid="add-receivable"
          >
            <Plus aria-hidden="true" />
            {t("addTitle")}
          </Button>
        }
      />

      {snapshotStatus.isError ? (
        <PageLoadError onRetry={snapshotStatus.refetch} />
      ) : !overview ? (
        <div className="flex flex-col gap-4" aria-busy="true">
          <Skeleton className="h-20" />
          <Skeleton className="h-64" />
        </div>
      ) : overview.people.length === 0 && settled.length === 0 ? (
        <EmptyState icon={navIcon("/receivables")}>{t("empty")}</EmptyState>
      ) : (
        <>
          <ReceivablesSummary overview={overview} />
          <ul className="flex flex-col gap-4">
            {overview.people.map((person, i) => (
              <li key={person.debtor.id}>
                <PersonCard person={person} cards={cards} defaultOpen={i === 0} />
              </li>
            ))}
          </ul>

          {settledCount > 0 && (
            <details className="group/settled" data-testid="settled">
              <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 transition-transform group-open/settled:rotate-90"
                />
                {t("settled", { count: settledCount })}
              </summary>
              <ul className="mt-3 flex flex-col gap-4">
                {settled.map((person) => (
                  <li key={person.debtor.id}>
                    <Card>
                      <CardContent className="flex flex-col gap-3">
                        <h2 className="font-semibold">{person.debtor.name}</h2>
                        {person.settled.map((p) => (
                          <PurchaseItem
                            key={p.receivable.id}
                            purchase={p}
                            cardName={
                              cards.find((c) => c.id === p.receivable.cardAccountId)?.name ?? ""
                            }
                            paymentCount={paymentCount(person, p.receivable.id)}
                          />
                        ))}
                        {/* Someone who still owes shows their history in their own card. */}
                        {person.owed <= 0 && <PaymentHistory payments={person.payments} />}
                      </CardContent>
                    </Card>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
