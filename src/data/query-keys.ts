/**
 * TanStack Query keys (T027). `snapshot` is the ONLY key for domain data (research.md R17):
 * every aggregate hook is a selector over it and every mutation updates it.
 */
export const queryKeys = {
  snapshot: ["snapshot"] as const,
  fx: ["fx"] as const,
  session: ["session"] as const,
  /**
   * Spec 016 (plan D1): the documented exception to R17. The private Work section loads on its own
   * (only /work and /settings/work need it), so it stays out of the snapshot, Safe-to-Spend and
   * the ledger. Cleared on sign-out like the snapshot.
   */
  work: ["work"] as const,
  /** Spec 018: same exception as `work`, for the private shared cards section. */
  sharedCards: ["shared-cards"] as const,
} as const;
