# Implementation Plan: Verificador de quincenas (sección Trabajo)

**Branch**: `main` (sin rama de feature) | **Date**: 2026-11-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/016-work-pay-verifier/spec.md`

## Summary

Sección privada `/work`: el dueño configura empleador, pagadores, tarifas con vigencia y conceptos extra, y registra cada quincena (horas HH:MM, depositado, fecha real, total del CFDI, días especiales). El cliente calcula el periodo, la fecha de pago esperada, el esperado al centavo, las diferencias, las marcas y los acumulados. Es la fase 1 de 4; las fases 2–4 (XML del CFDI, evidencia desde Gmail, exportación) tienen su propia spec.

**Enfoque**:
- **Dominio puro**: `work-time.ts` (HH:MM ↔ minutos), `work-periods.ts` (fecha → periodo, fecha de pago esperada), `payroll.ts` (tarifa vigente, esperado, marcas, acumulados). Todo con enteros: centavos y minutos.
- **Datos**: migración `0015_work_payroll.sql` con 5 tablas con RLS por dueño y un RPC atómico para guardar una quincena con sus días especiales. Las tarifas fechadas no se traslapan (restricción de exclusión).
- **Proveedor**: `WorkRepository` con su propia query (`["work"]`), fuera de `FinanceSnapshot`, así que Safe-to-Spend, Bitácora y el CSV general no cambian. Capability nueva `work` (live `true`, mock `false`).
- **UI**: `src/features/work/*`, ruta `/work` y `/settings/work`. La navegación y Ajustes filtran por `capabilities.work`.

## Technical Context

**Language/Version**: TypeScript 5 (`strict`).

**Primary Dependencies**: Next.js 16.4, React 19.3, next-intl 4, TanStack Query 5, react-hook-form + zod, shadcn/ui, Lucide. **Sin dependencias nuevas.**

**Storage**: Supabase Postgres, migración 0015. Extensión `btree_gist` (incluida en Supabase) para la exclusión de traslapes de tarifas. **La migración se aplica a la nube antes del push del código que la lee.**

**Testing**:
- Vitest: dominio (pruebas que fallan primero, tabla de escenarios de la spec), fast-check (SC-002, SC-003), esquemas zod, nav filtrada, paridad i18n.
- Contrato: `WorkRepository` en mock (vacío y solo lectura) y en Supabase local.
- pgTAP `supabase/tests/work-payroll.test.sql`: RLS por dueño, sin privilegios para anon, exclusión de tarifas, RPC atómico, borrado de cuenta en cascada.
- Playwright: `us20-work-pay-verifier.spec.ts` `@live` (EN/ES) y `@demo` (la sección no aparece); el prefijo us16 ya lo usa pay-calendar.

**Target Platform**: web en Vercel (personal y demo).

**Constraints**: costo cero; cálculo en el cliente; el repo es público, así que no hay datos reales del dueño en código, seeds ni pruebas; Modo Privacidad en todo monto.

**Scale/Scope**: 1 usuario, unas 24 quincenas por año. Unos 20 archivos nuevos y 12 tocados.

## Constitution Check

| Principio | Cumplimiento |
| --------- | ------------ |
| I. Zero-cost | Solo tablas relacionales; sin archivos, cron ni servicios. Exportar: CSV de quincenas desde la sección (FR del Principio I). ✅ |
| II. TS estricto y stack | `Cents` y minutos enteros; redondeo explícito mitad hacia arriba; react-hook-form + zod; shadcn. ✅ |
| III. Supabase con RLS | 5 tablas con ENABLE + FORCE RLS y política `<tabla>_owner`; revoke a anon; RPC `security invoker`. ✅ |
| IV. Demo aislado | **Desviación justificada**: el módulo es privado (datos laborales y fiscales) y no tiene datos ficticios. El mock implementa `WorkRepository` (lectura vacía, escritura bloqueada) y `capabilities.work = false` oculta la sección. La UI no conoce el proveedor: solo lee la capability. |
| V. Privacidad / cliente | Todo monto con `<Money>`; los cálculos se derivan en el cliente; nada sale a terceros. ✅ |
| VI. i18n y multi-divisa | Namespace `work` en EN/ES con paridad; montos solo en MXN. ✅ |

**Re-check post-diseño**: sin violaciones adicionales.

## Decisiones

- **D1 — Query propia, no snapshot**: `provider.work.load()` devuelve `WorkData` (empleador, pagadores, tarifas, conceptos, quincenas con días especiales). Se carga solo en `/work` y `/settings/work`. Mutaciones con `useMutation` + `setQueryData` del resultado (sin refetch completo).
- **D2 — Capability**: `ProviderCapabilities.work`. `NavItem.requires?: "work"`; `navGroupsFor(capabilities)` y `secondaryNavGroupsFor(capabilities)` construyen la barra lateral y "Más" (la barra inferior del móvil no incluye Trabajo, así que no filtra). `SettingsSection.requires?: "work"` hace lo mismo. `env.isDemo` sigue restringido por lint.
- **D3 — Redondeo**: `roundDiv(n, d) = floor((2n + d) / (2d))` para n ≥ 0 (mitad hacia arriba). Esperado del tramo = `roundDiv(minutos × tarifaCentavos, 60)`. Horas pagadas = `roundDiv(pagado × 60, tarifa)` minutos.
- **D4 — Tarifa vigente**: solo tarifas con `validFrom`; vigente en D si `validFrom ≤ D ≤ (validTo ?? ∞)`. Una quincena cruza un cambio si la tarifa de `workStart` ≠ la de `workEnd`: tramo 1 = minutos antes del cambio a la tarifa de inicio, tramo 2 = el resto a la tarifa de fin. Más de un cambio dentro de un periodo, o sin tarifa en un extremo → "Tarifa por confirmar".
- **D5 — RPC `save_work_period(p_id uuid, p_period jsonb, p_special_days jsonb)`**: inserta o actualiza la quincena y reemplaza sus días especiales en una transacción. Valida que los días caigan en el rango (check en el RPC; los rangos de periodo los calcula el cliente con el dominio).
- **D6 — Integridad en BD**: `unique (user_id, employer_id, work_start)`; `work_end ≥ work_start`; minutos y centavos ≥ 0; `minutes_before_rate_change ≤ recorded_minutes`; exclusión `gist` de tarifas fechadas por empleador; claves compuestas `(user_id, id)` como el resto del esquema.
- **D7 — Fecha de pago esperada**: `toPrevFridayIfWeekend` de `pay-calendar.ts` sobre el día 15 o el último día del mes.
- **D8 — Resumen**: agrupado por mes de la fecha de pago esperada (`YYYY-MM`). Contador de conceptos congelados por calendario (FR-018), no por quincenas registradas.
- **D9 — Demo**: `/work` con `capabilities.work = false` muestra un `EmptyState` "No disponible en el demo"; `/settings/work` igual.

## Project Structure

### Documentation (this feature)

```text
specs/016-work-pay-verifier/
├── spec.md · plan.md · tasks.md
└── checklists/requirements.md
```

### Source Code (repository root)

```text
supabase/migrations/0015_work_payroll.sql      # tablas, RLS, exclusión, RPC
supabase/tests/work-payroll.test.sql           # pgTAP

src/domain/work-types.ts                       # tipos del módulo
src/domain/work-time.ts                        # parseHhMm / formatHhMm
src/domain/work-periods.ts                     # periodForDate, expectedPayDate, cfdiLabel
src/domain/payroll.ts                          # rateOn, evaluatePeriod, summarize, validateRates

src/data/provider.ts                           # WorkRepository, WorkData, capabilities.work
src/data/supabase/repos/work.ts                # load + CRUD + RPC
src/data/supabase/mappers.ts                   # toWork*
src/data/supabase/provider.ts · src/data/mock/provider.ts
src/data/supabase/database.types.ts            # pnpm db:types

src/features/work/
├── hooks.ts                    # useWork, useSaveWorkPeriod, …
├── schemas.ts                  # zod de quincena, empleador, tarifa, concepto, pagador
├── WorkPage.tsx                # resumen anual/mensual + lista de quincenas + exportar CSV
├── PeriodCard.tsx              # una quincena con marcas
├── PeriodDialog.tsx            # alta/edición con días especiales
├── WorkSettings.tsx            # empleador, pagadores, tarifas, conceptos, cupos
├── WorkSettingsDialogs.tsx      # tarifa, pagador, concepto
└── (FlagBadges vive en PeriodCard.tsx)
src/app/(app)/work/page.tsx · src/app/(app)/settings/work/page.tsx

src/components/layout/nav-items.ts · AppShell.tsx · MobileNav.tsx   # requires: "work"
src/features/settings/settings-sections.ts · SettingsIndex.tsx
src/proxy.ts                                   # /work protegido
src/i18n/messages/{en,es}.json                 # nav.work, settings.work*, work.*

tests/unit/domain/{work-time,work-periods,payroll}.test.ts
tests/unit/features/work-schemas.test.ts
tests/unit/components/nav-items.test.ts
tests/contract/data-provider.contract.ts
tests/e2e/us20-work-pay-verifier.spec.ts · tests/e2e/axe-audit.ts (sin `/work` en app-routes.ts)
```

**Structure Decision**: mismo patrón de capas que el resto de la app (dominio puro → proveedor → hooks → UI).

## Complexity Tracking

| Violación | Por qué se necesita | Alternativa más simple descartada |
| --------- | ------------------- | --------------------------------- |
| Demo sin datos del módulo (IV) | Es un módulo privado de datos laborales y fiscales; no aporta al portafolio y mostrarlo con datos ficticios invita a confundirlo con un producto | Datos ficticios en el seed: más trabajo y más superficie sin beneficio para el dueño |
| Extensión `btree_gist` | Garantiza en la BD que dos tarifas no se traslapan | Solo validación en el cliente: un error de UI podría corromper los cálculos históricos |
