"use client";

/**
 * Spec 018 · How a total splits: mom, mine, to review. Decorative (the amounts go in text next to
 * it) and not drawn in privacy mode, because proportions reveal them.
 */
import { useShouldMask } from "@/components/money/Money";

export function SplitBar({ mom, mine, pending }: { mom: number; mine: number; pending: number }) {
  const masked = useShouldMask();
  const parts = [
    { key: "mom", value: Math.max(0, mom), color: "var(--series-2)" },
    { key: "mine", value: Math.max(0, mine), color: "var(--series-3)" },
    { key: "pending", value: Math.max(0, pending), color: "var(--muted-foreground)" },
  ];
  if (masked) return null;
  return (
    <span
      aria-hidden="true"
      data-testid="split-bar"
      className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      {parts.map((p) => (
        <span key={p.key} style={{ flexGrow: p.value, backgroundColor: p.color }} />
      ))}
    </span>
  );
}
