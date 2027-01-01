# Implementation Plan: Abonos y mejoras de Por cobrar

**Branch**: `main` | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md) | **Tasks**: [tasks.md](tasks.md)

## Summary

Una tabla nueva, `receivable_payments`, guarda cada abono. `installments.collected_cents`, `collected_on` y `status` dejan de escribirse desde el cliente: un trigger los recalcula aplicando los abonos de la compra en orden. Así siguen funcionando sin cambios las alertas, el calendario de pagos y el reacomodo de fechas. Encima va una pantalla organizada por persona, más edición, borrado y préstamos sin tarjeta.

Sin dependencias nuevas. No toca APIs de Next.

## Decisiones

- **D1 — El abono pertenece a una compra, no a una mensualidad.** El reparto por mensualidad se deriva. Borrar un abono o editar la compra solo exige recalcular, y las mensualidades pueden regenerarse con ids nuevos sin perder historial. Se descarta una tabla abono↔mensualidad: más filas y más casos raros sin beneficio.
- **D2 — Abono a la deuda total = varias filas con el mismo `group_id`.** El cliente reparte por `dueOn` entre compras e inserta todas las filas en un solo `insert` (atómico). El historial agrupa por `group_id` y se borra por `group_id`.
- **D3 — Ya no se puede cobrar la mensualidad 3 dejando pendiente la 2.** Siempre se cubre lo más antiguo. El saldo no cambia; solo se mueve a qué mes se atribuye.
- **D4 — La regla vive en dos lugares, igual que `installmentStatusFor`**: función pura en el dominio (optimista, demo, memory-provider) y función SQL (verdad). Ambas ordenan los abonos por `paid_on, created_at, id`.
- **D5 — Préstamo = `card_account_id` nulo** en `receivables` y `card_due_on` nulo en sus mensualidades. Sin columna `kind`. La primera fecha de cobro no se guarda aparte: es el `due_on` de la mensualidad 1.
- **D6 — Un préstamo sin tarjeta NO suma al patrimonio neto.** Con tarjeta, lo que te deben se compensa con la deuda de la tarjeta. Con efectivo la app no sabe de qué cuenta salió, así que sumarlo inflaría el patrimonio por todo el préstamo. `computeNetWorth` debe ignorar las mensualidades de compras sin tarjeta.
- **D7 — "Vencida" se deriva** (`owed > 0 && dueOn < today`). No es un `InstallmentStatus` nuevo ni toca el enum de la base.
- **D8 — Ficha por persona dentro de la misma página**, con `<details>` nativo (ya se usa en `NetWorthChart.tsx`). Sin ruta nueva.

## Datos — `supabase/migrations/0017_receivable_payments.sql`

Seguir el estilo de `0014` (encabezado explicativo, RLS, privilegios).

1. **Tabla**
   ```sql
   create table public.receivable_payments (
     id            uuid primary key default gen_random_uuid(),
     user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
     receivable_id uuid not null,
     group_id      uuid not null default gen_random_uuid(),
     paid_on       date not null,
     amount_cents  bigint not null check (amount_cents > 0),
     note          text not null default '' check (char_length(note) <= 200),
     created_at    timestamptz not null default now(),
     foreign key (user_id, receivable_id) references public.receivables (user_id, id) on delete cascade
   );
   ```
   Índices `(user_id, receivable_id)` y `(user_id, group_id)`. RLS enable + force, política `_owner`, nada para `anon`. `authenticated`: solo `select, insert, delete`; revocar `update, truncate, references, trigger` (ver `0012`).
2. **Préstamos**: quitar `not null` a `receivables.card_account_id` y a `installments.card_due_on`.
3. **`apply_receivable_payments(p_receivable uuid)`**, plpgsql, security invoker, `set search_path = ''`:
   - `select total_cents … for update`. Si no existe, `return`: es lo que pasa en la cascada al borrar la compra o el usuario.
   - Si Σ abonos > total, `raise … errcode '23514'` (→ `VALIDATION`).
   - Recalcular con ventanas acumuladas. Mensualidad `[lo, hi)` por `seq`; abono `[lo, hi)` por `paid_on, created_at, id`:
     - `collected_cents = greatest(0, least(amount_cents, pagado − lo))`
     - `collected_on = max(paid_on)` de los abonos que traslapan la mensualidad; null si no hay
     - `status` según el CHECK existente
   - Actualizar solo las filas que cambian (`is distinct from`).
   - `grant execute` a `authenticated` (la usa el RPC de abajo, que es invoker); revocar a `public, anon`. Solo recalcula datos derivados bajo RLS.
4. **Trigger** `after insert or delete on receivable_payments for each row`, con función `security definer`, `search_path = ''` y execute revocado a todos. Mismo patrón que `trg_installments_sum_fn`: la cascada desde `auth.users` corre con un rol sin permisos sobre estas tablas.
5. **`create_receivable`**: `create or replace` para que `card_account_id` y `card_due_on` vacíos queden en null (`nullif(x, '')`). Validar que haya tarjeta ⇔ todas las mensualidades tengan `card_due_on`; si no, `23514`.
6. **`update_receivable(p_id uuid, p_receivable jsonb, p_installments jsonb) returns void`**, security invoker: bloquear la compra (`P0002` si no existe), actualizar el encabezado, borrar e insertar mensualidades, misma validación de tarjeta y `perform apply_receivable_payments(p_id)`. Los triggers de suma son diferidos, así que validan al final. Revocar a `public, anon`; otorgar a `authenticated`.
7. **Backfill**, después de crear el trigger: un abono por cada mensualidad con `collected_cents > 0`, con su `user_id`, `paid_on = coalesce(collected_on, due_on)` y el monto cobrado. El trigger recalcula.
   - La migración corre sin `auth.uid()`: `user_id` debe ir explícito.
   - Cerrar con un `do $$` que aborte si alguna compra cambió su suma cobrada respecto a antes (copiar las sumas a una tabla temporal al empezar).

La vista `ledger_entries` no se toca: la app no la usa.

## Contrato y dominio

```ts
// src/domain/types.ts
interface Receivable  { …; cardAccountId: Uuid | null }
interface Installment { …; cardDueOn: IsoDate | null }
interface ReceivablePayment extends Owned {
  receivableId: Uuid; groupId: Uuid; paidOn: IsoDate; amount: Cents; note: string;
  createdAt: string; // desempate del orden (D4)
}
interface FinanceSnapshot { …; receivablePayments: readonly ReceivablePayment[] }

// src/data/provider.ts · ReceivablesRepository
list(): Promise<{ receivables; installments; payments }>;
update(id, input: CreateReceivableInput): Promise<Receivable>;
addPayments(rows: ReadonlyArray<Omit<NewEntity<ReceivablePayment>, "createdAt">>): Promise<ReceivablePayment[]>;
removePaymentGroup(groupId: Uuid): Promise<void>;
// se elimina recordCollection y RecordCollectionInput
```

Funciones puras en `src/domain/installments.ts`:

| Función | Qué hace |
| --- | --- |
| `applyPayments(installments, payments)` | Recalcula `collected`, `collectedOn` y `status` de una compra (espejo del SQL) |
| `splitPayment(amount, installments, receivables, target)` | Reparte entre compras por `dueOn`, luego `purchaseDate`, `receivableId` y `seq`. Devuelve `{ receivableId, amount }[]`. Lanza `InvalidMoneyError` si excede |
| `buildLoanSchedule(total, count, firstDueOn)` | Mensual, mismo día con tope a fin de mes calculado desde el día **original** (31 ene → 28 feb → 31 mar). `cardDueOn: null` |
| `isOverdue(installment, today)` | D7 |
| `receivablesOverview(snapshot, today)` | Totales, próximo cobro y personas ordenadas con sus compras activas y liquidadas |

Consumidores a revisar al volver nulables los campos:

- `credit.ts`: `chargesOf` ya filtra por tarjeta, pero `billedBetween` compara `cardDueOn`; acotar el tipo sin `!`.
- `net-worth.ts`: D6.
- `ledger.ts`: un movimiento por fila de `receivablePayments`, con id del abono; agregar el campo al `Pick` y a sus llamadores.
- `csv.ts`: `receivable_payments.csv` nuevo; campos nulos vacíos.
- `card-terms.ts`, `account-kind.ts`, `settings/accounts/hooks.ts`: filtran por tarjeta; confirmar que un préstamo nunca entra.
- `seed.ts`: el historial de patrimonio también calcula `receivable`; aplicar D6 ahí.

## UI

```text
┌ Te deben $X ─ Vencido $Y ─ Próximo cobro: Ana · $Z · 15 ene ┐
▾ Ana           Vencido $500     Debe $10,800   [Registrar abono]
    Laptop · Tarjeta X · 6 meses            ▓▓▓░░░  $7,200 / $18,000   ⋯ Editar / Borrar
      ▸ Ver calendario
    Abonos:  3 ene  $700  "efectivo"  🗑
▸ Carlos        Próximo 20 ene   Debe $1,500    [Registrar abono]
▸ Liquidadas (2)
```

- **Abierto por defecto**: la primera persona. Los botones van fuera de `<summary>`: un control interactivo anidado falla en axe.
- **`PaymentDialog`** (reemplaza a `CollectionDialog`): monto, fecha (hoy), nota y "Aplicar a": toda la deuda (por defecto) o una compra. Atajos "Lo vencido", "Próxima mensualidad" y "Liquidar todo", que llenan el monto; ocultar los que valgan 0. Vista previa con `splitPayment` + `applyPayments`: qué cubre y cuánto queda.
- **Aviso de destino**: con tarjeta, el texto actual "destinado al pago de {card}". Con préstamo, solo que no suma al disponible. Con ambos, una versión que cubra los dos.
- **Diálogo global**: agregar a `CreateDialog` (`src/store/ui.ts`) `{ kind: "payment"; debtorId; receivableId?; draft? }` y `receivable?` en `"receivable"`, y montarlos en `DialogHost` con `key`. Es lo que permite "Reintentar" con `notifySaveFailed`.
- **Borrado**: agregar `"receivable"` y `"receivablePayment"` (id = `groupId`) a `SPECS` de `use-deferred-delete.ts`. Al quitar abonos, `apply` debe volver a correr `applyPayments`.
- **`AddReceivableDialog`**: selector tarjeta/préstamo, modo edición y US5. El borrador que va a `notifySaveFailed` lleva el `debtorId` ya creado.
- Se conservan las mensualidades como tarjetas en móvil y tabla desde `md`, y los objetivos táctiles de 44 px.
- Los textos salen de `messages/{en,es}.json`. En español: "abono", "Registrar abono", "Vencida". En inglés: "payment", "Record payment", "Overdue". Borrar las llaves que queden sin uso.

## Despliegue

El código nuevo necesita la tabla y el viejo sigue funcionando con ella, así que la migración va primero. Entre ambos pasos, un cobro hecho con la app vieja escribiría `collected_cents` sin crear un abono y se perdería en el siguiente recálculo. Por eso:

1. Todo verde en local y commit listo **antes** de migrar.
2. Con permiso del dueño: migrar, verificar con SQL de solo lectura, hacer push enseguida. Pedirle que no registre cobros durante ese rato y que recargue la app después.
3. Tras el deploy, repetir la consulta de descuadres (T029).

`database.types.ts` se edita a mano durante el desarrollo y se regenera desde la nube después de migrar.

## Constitution Check

| Principio | Cumplimiento |
| --- | --- |
| I. Zero-cost | Una tabla pequeña; sin servicios. ✅ |
| II. TS estricto | Centavos enteros y funciones puras con pruebas primero. ✅ |
| III. RLS | Enable + force, política de dueño, FK compuesta, sin `update`. ✅ |
| IV. Demo | Mismo contrato; el mock bloquea las escrituras nuevas. ✅ |
| V. Privacidad | Todo monto con `<Money>`; los derivados se calculan en el cliente. El SQL repite solo el reparto a mensualidades, para garantizar la integridad (D4). ✅ |
| VI. i18n | EN/ES con paridad; solo MXN. ✅ |

## Riesgos

- **Datos reales en la migración**: el backfill aborta si cambia algún saldo. El dueño puede exportar un CSV antes.
- **Mensualidades cobradas fuera de orden**: se reacomodan (D3). T026 las cuenta antes de migrar.
- **`created_at` en el optimista**: usar la hora actual para que el orden coincida con el del servidor.

## Notas de implementación (2027-01-01)

- Editar sin cambiar total, meses, tarjeta ni fecha conserva el calendario guardado: renombrar una compra no mueve fechas.
- "Próxima mensualidad" es la primera sin cubrir en el orden de reparto (la más antigua).
- `openInstallments` se exporta del dominio para que los atajos usen el mismo orden que `splitPayment`.
- El typecheck de la Fase 2 solo quedó verde al reemplazar la pantalla vieja (el contrato cambia con ella).
- El dueño pidió no usar la demo para verificar: la revisión visual de T024 no se hizo.
- La migración se probó en un Postgres en memoria (PGlite) con datos sintéticos antes de producción.

