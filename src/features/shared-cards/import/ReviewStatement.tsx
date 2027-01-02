"use client";

/** Spec 018 · One statement of the answer, to check before saving. The text is untrusted. */
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Money } from "@/components/money/Money";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Account, IsoDate, Uuid } from "@/domain/types";
import { formatDate } from "@/i18n/format";
import { selectLocale, usePreferences } from "@/store/preferences";
import { checkOf, type Draft } from "./review";

interface Props {
  draft: Draft;
  cards: readonly Account[];
  /** null = card or date still missing. */
  merged: { replaces: boolean; lost: number } | null;
  duplicated: boolean;
  canSave: boolean;
  saving: boolean;
  onChange: (patch: Partial<Pick<Draft, "cardId" | "cutOffOn" | "dueOn">>) => void;
  onSave: () => void;
}

export function ReviewStatement(props: Props) {
  const { draft, cards, merged, duplicated, canSave, saving, onChange, onSave } = props;
  const t = useTranslations("sharedCards");
  const locale = usePreferences(selectLocale);
  const id = useId();
  const { answer, cardId, cutOffOn, dueOn } = draft;
  const { result, toSplit } = checkOf(draft);

  return (
    <Card data-testid="review-statement">
      <CardHeader>
        <CardTitle className="text-base">
          {[answer.bank || t("unknownCard"), answer.id].join(" · ")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field data-invalid={!cardId}>
            <FieldLabel htmlFor={`${id}-card`}>{t("card")}</FieldLabel>
            <NativeSelect
              id={`${id}-card`}
              value={cardId}
              aria-invalid={!cardId}
              onChange={(e) => onChange({ cardId: e.target.value as Uuid | "" })}
            >
              <NativeSelectOption value="">{t("chooseCard")}</NativeSelectOption>
              {cards.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>
                  {c.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            {!cardId && <FieldError>{t("cardRequired")}</FieldError>}
          </Field>
          <Field data-invalid={!cutOffOn}>
            <FieldLabel htmlFor={`${id}-cut`}>{t("cutOffDate")}</FieldLabel>
            <Input
              id={`${id}-cut`}
              type="date"
              value={cutOffOn}
              aria-invalid={!cutOffOn}
              onChange={(e) => onChange({ cutOffOn: e.target.value as IsoDate | "" })}
            />
            {!cutOffOn && <FieldError>{t("invalidDate")}</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-due`}>{t("dueDate")}</FieldLabel>
            <Input
              id={`${id}-due`}
              type="date"
              value={dueOn}
              onChange={(e) => onChange({ dueOn: e.target.value as IsoDate | "" })}
            />
          </Field>
        </div>

        {!answer.complete && (
          <Alert variant="destructive">
            <AlertDescription>{t("incomplete")}</AlertDescription>
          </Alert>
        )}
        {duplicated && (
          <Alert variant="destructive">
            <AlertDescription>{t("duplicatedStatement")}</AlertDescription>
          </Alert>
        )}
        {answer.skipped > 0 && (
          <p className="text-destructive">{t("skippedLines", { count: answer.skipped })}</p>
        )}

        <div data-testid="statement-check">
          <p className={result === "mismatch" ? "text-destructive" : "text-muted-foreground"}>
            {t(`check.${result}`)}
          </p>
          {result === "mismatch" && (
            <dl className="mt-1 grid grid-cols-2 gap-2 sm:max-w-sm">
              <div>
                <dt className="text-xs text-muted-foreground">{t("sumOfPurchases")}</dt>
                <dd className="font-semibold">
                  <Money cents={toSplit} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t("statementTotal")}</dt>
                <dd className="font-semibold">
                  <Money cents={(answer.balance ?? answer.charges)!} />
                </dd>
              </div>
            </dl>
          )}
        </div>

        {merged?.replaces && <p>{t("replaces")}</p>}
        {merged && merged.lost > 0 && (
          <p className="text-destructive">{t("lostMarks", { count: merged.lost })}</p>
        )}

        <details>
          <summary className="cursor-pointer font-medium pointer-coarse:min-h-11">
            {t("movements", { count: answer.movements.length })}
          </summary>
          <ul className="mt-2 flex flex-col divide-y">
            {answer.movements.map((m, i) => (
              <li key={i} className="flex justify-between gap-3 py-1.5">
                <span className="min-w-0 break-words">
                  {formatDate(m.occurredOn, locale, "short")} · {m.description}{" "}
                  {m.installmentNo !== null && m.installmentCount !== null && (
                    <Badge variant="outline">
                      {t("installmentOf", { no: m.installmentNo, count: m.installmentCount })}
                    </Badge>
                  )}
                  {(m.kind === "fee" || m.kind === "refund" || m.kind === "payment") && (
                    <Badge variant="outline">{t(`kind.${m.kind}`)}</Badge>
                  )}
                </span>
                <Money cents={m.amount} />
              </li>
            ))}
          </ul>
        </details>

        <Button
          variant="outline"
          className="self-start"
          disabled={!canSave || saving}
          onClick={onSave}
        >
          {t("saveStatement")}
        </Button>
      </CardContent>
    </Card>
  );
}
