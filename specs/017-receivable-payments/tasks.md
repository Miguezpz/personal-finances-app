# Tasks: Abonos y mejoras de Por cobrar

**Input**: [spec.md](spec.md) y [plan.md](plan.md). Las decisiones D1–D8 ya están tomadas.

- Las pruebas de dominio se escriben primero y deben fallar.
- Sin Docker ni Supabase local. pgTAP, contrato live y e2e `@live` se escriben aquí, pero **los corre el CI**.
- Montos y nombres sintéticos en todo el repo.
- Marcar cada tarea `[X]` al terminarla.

## Fase 1 — Dominio

- [X] T001 Línea base: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` en verde.
- [X] T002 Pruebas en `tests/unit/domain/installments.test.ts`:
  - `applyPayments`: $500 + $700 + $3,000 sobre 6 × $2,000 ⇒ collected, collected, partial $200; `collectedOn` es la fecha del último abono que toca cada mensualidad; sin abonos ⇒ todo pending; el orden de entrada no importa.
  - `splitPayment`: una compra; dos compras intercaladas por `dueOn`; destino concreto; monto igual a la deuda; monto mayor ⇒ error; Σ = monto.
  - `buildLoanSchedule`: 1 pago; 31 ene ⇒ 28 feb ⇒ 31 mar; residuo en el último.
  - `isOverdue`: ayer sí, hoy no, cubierta no.
  - `receivablesOverview`: orden, totales y separación de liquidadas.
- [X] T003 Tipos y funciones del plan en `src/domain/types.ts` e `installments.ts`.
- [X] T004 Consumidores (`credit`, `net-worth`, `ledger`, `csv`), cada uno con su prueba. En `net-worth`, un préstamo no mueve el patrimonio ni al crearse ni al abonarse. Ampliar `third-party-isolation.test.ts` con abonos y préstamos.

## Fase 2 — Datos

- [X] T005 `supabase/migrations/0017_receivable_payments.sql` según el plan. **No aplicarla todavía.**
- [X] T006 pgTAP: `supabase/tests/receivable-payments.test.sql` (reparto, exceso ⇒ 23514, borrado, `update_receivable` conserva abonos, total menor a lo abonado ⇒ 23514, préstamo, tarjeta sin `card_due_on` ⇒ 23514, privilegios, aislamiento entre usuarios). Agregar la tabla a `rls.test.sql` y a `account-deletion.test.sql`.
- [X] T007 `database.types.ts` a mano, mappers y `repos/receivables.ts`; agregar los abonos a `getSnapshot` en `supabase/provider.ts`.
- [X] T008 `provider.ts`, mock (`denyWrite` en lo nuevo), `tests/utils/memory-provider.ts`, `tests/utils/fixtures.ts` y `tests/contract/schemas.ts`.
- [X] T009 `tests/contract/data-provider.contract.ts`: cambiar `recordCollection` por `addPayments` (incluido el setup de C1–C6 y la lista de escrituras bloqueadas). Casos nuevos: dos abonos, grupo entre dos compras, borrar grupo, exceso, editar, préstamo.
- [X] T010 Seed de la demo: los cobros salen de abonos pasados por `applyPayments`; agregar una mensualidad pagada en dos abonos, un préstamo y una compra liquidada. Ajustar el historial de patrimonio (D6) y `mock-seed-consistency.test.ts`.

**Checkpoint**: typecheck y unit tests en verde.

## Fase 3 — US1: abonos (MVP)

- [X] T011 `hooks.ts`: `useAddPayments` optimista con `created`; quitar `useRecordCollection`.
- [X] T012 `schemas.ts`: `paymentFormSchema` (monto > 0, fecha válida, nota ≤ 200), con pruebas. El máximo se valida en el diálogo y muestra el monto con `<Money>`.
- [X] T013 `PaymentDialog` + versión lazy, `CreateDialog` y `DialogHost`. Borrar `CollectionDialog`.
- [X] T014 Borrado de abonos en `use-deferred-delete.ts`, con prueba en `deferred-delete.test.tsx`.
- [X] T015 Prueba de componente del diálogo: atajos, vista previa, exceso y reintento con borrador.

## Fase 4 — US2: pantalla por persona

- [X] T016 Resumen y lista por persona sobre `receivablesOverview`. Separar `ReceivablesPage.tsx` en resumen, persona y compra.
- [X] T017 Calendario plegado con estado "Vencida", historial agrupado por `groupId` y sección "Liquidadas".
- [X] T018 i18n EN/ES y limpieza de llaves sin uso.

## Fase 5 — US3, US4 y US5

- [X] T019 Editar: `useUpdateReceivable` y modo edición en `AddReceivableDialog`. Error claro si el total es menor a lo abonado.
- [X] T020 Borrar compra con deshacer; el aviso dice cuántos abonos se van.
- [X] T021 Préstamo: selector, campos, vista previa con `buildLoanSchedule` y esquema. Ajustar la descripción de la página, que hoy solo habla de MSI.
- [X] T022 US5: reutilizar persona existente y borrador con `debtorId`, con pruebas.

## Fase 6 — Verificación

- [X] T023 E2E. Reescribir `us5-receivables.spec.ts` (`@live`): dos abonos, liquidar, borrar, editar, préstamo, y el disponible no cambia. Actualizar `us9-demo.spec.ts`, `flows.spec.ts` y `us14-card-statement-dates.spec.ts`, que dependen del diálogo viejo o de las mensualidades visibles.
- [ ] T024 Verificación local completa:
  - `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`
  - `E2E_MODES=demo pnpm test:e2e` con `us9-demo`, `us9-privacy`, `flows`, `mobile`, `a11y` y `navigation`
  - `NEXT_PUBLIC_DEMO_MODE=true pnpm build && pnpm check:demo-bundle`
  - Revisión visual de `/receivables` en la demo, EN y ES, móvil y escritorio
- [X] T025 Actualizar `README.md` si describe Por cobrar. Preparar el commit.

## Fase 7 — Producción (⛔ pedir permiso al dueño antes de T027)

- [ ] T026 Solo lectura: contar mensualidades cobradas fuera de orden y comprobar que la nube está en `0016`. Reportar conteos, nunca montos ni nombres.
- [ ] T027 Con permiso para migrar **y** hacer push: aplicar `0017` con el MCP de Supabase, verificar tabla, RLS, privilegios, funciones y triggers con SQL de solo lectura, y regenerar `database.types.ts`.
- [ ] T028 Repetir typecheck si cambiaron los tipos, commit y push enseguida. Revisar el CI y el deploy por SHA completo.
- [ ] T029 Tras el deploy, contar compras donde Σ `collected_cents` ≠ Σ abonos. Debe dar 0.
