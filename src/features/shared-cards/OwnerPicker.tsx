"use client";

/**
 * Spec 018 · Mine, Mom or Shared. Tapping the confirmed one clears it; tapping a suggestion
 * confirms it. Shared shows what mom pays (empty = half).
 */
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import type { MovementPatch } from "@/data/provider";
import { halfOf } from "@/domain/shared-cards";
import type { MovementOwner, SharedMovement } from "@/domain/shared-cards-types";
import { formatCentsAsInput } from "@/domain/parse";
import { cents } from "@/domain/money";
import { parseMomShare } from "./schemas";

const OWNERS: readonly MovementOwner[] = ["me", "mom", "shared"];

export function OwnerPicker({
  movement,
  onChange,
}: {
  movement: SharedMovement;
  onChange: (patch: MovementPatch) => void;
}) {
  const t = useTranslations("sharedCards");
  const id = useId();
  const stored =
    movement.momShare === null ? "" : formatCentsAsInput(cents(Math.abs(movement.momShare)));
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<"invalidAmount" | "shareTooHigh" | null>(null);

  function pick(owner: MovementOwner) {
    const clear = movement.owner === owner && !movement.suggested;
    setTyped(null);
    setError(null);
    onChange({ owner: clear ? null : owner, suggested: false, momShare: null });
  }

  function commit() {
    if (typed === null) return;
    const result = parseMomShare(typed, movement.amount);
    if ("error" in result) return setError(result.error);
    setError(null);
    setTyped(null);
    if (result.share !== movement.momShare) onChange({ momShare: result.share, suggested: false });
  }

  return (
    <div className="flex flex-col gap-1 sm:items-end">
      <div
        role="group"
        aria-label={t("ownerOf", { description: movement.description })}
        className="flex gap-1.5"
      >
        {OWNERS.map((owner) => (
          <Chip key={owner} pressed={movement.owner === owner} onClick={() => pick(owner)}>
            {t(`owner.${owner}`)}
          </Chip>
        ))}
      </div>
      {movement.owner === "shared" && (
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="text-xs text-muted-foreground">
            {t("momPays")}
          </label>
          <Input
            id={id}
            data-money
            inputMode="decimal"
            autoComplete="off"
            className="h-8 w-28 tabular-nums pointer-coarse:min-h-11"
            value={typed ?? stored}
            placeholder={formatCentsAsInput(cents(Math.abs(halfOf(movement.amount))))}
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === "Enter" && commit()}
          />
        </div>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {t(error)}
        </p>
      )}
    </div>
  );
}
