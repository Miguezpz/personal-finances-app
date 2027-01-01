"use client";

/** The payment dialog in its own chunk (spec 017), like the new-receivable one. */
import { lazy, Suspense, type ComponentProps } from "react";

const PaymentDialog = lazy(() =>
  import("./PaymentDialog").then((m) => ({ default: m.PaymentDialog })),
);

export function LazyPaymentDialog(props: ComponentProps<typeof PaymentDialog>) {
  return (
    <Suspense fallback={null}>
      <PaymentDialog {...props} />
    </Suspense>
  );
}
