# Tasks: Verificador de quincenas (sección Trabajo)

**Input**: `specs/016-work-pay-verifier/` (spec, plan)

**Formato**: `- [ ] T### [P] [USn] descripción con ruta`.
- Las pruebas de dominio y de esquema se escriben primero y deben fallar.
- **Hay migración (0015)**: se aplica a la nube antes del push del código que la lee.
- **Sin Docker** (CLAUDE.md): la migración se aplica directo a Supabase cloud con el MCP y los tipos se generan desde ahí. pgTAP, el contrato `@live` y la e2e `@live` se escriben aquí y los corre CI (que levanta su propio Supabase); nunca contra prod, porque crean usuarios falsos.
- Repo público: los números de prueba son sintéticos (tarifa $60.00/h); nunca datos reales del dueño.

## Phase 1: Fundacional (bloquea todo)

- [X] T001 Línea base: `pnpm typecheck && pnpm lint && pnpm test` en limpio.
- [X] T002 `src/domain/work-types.ts`: `PeriodKind` ("pp1" | "pp2"), `WorkFlag`, `SpecialDayKind`, `HoursSource`, `PayerRole`, `RateSource`, entidades `WorkEmployer`, `WorkPayer`, `WorkRate`, `WorkAllowance`, `WorkPayPeriod` (con `specialDays`), `WorkSpecialDay`, `WorkData`, y derivados `WorkPeriodRange`, `PeriodEvaluation`, `WorkSummary`.
- [X] T003 [P] `tests/unit/domain/work-time.test.ts` (falla primero) y `src/domain/work-time.ts`: `parseHhMm("73:19") = 4399`, rechaza minutos ≥ 60, negativos, vacíos y texto; acepta más de 99 horas; `formatHhMm(4399) = "73:19"`, `formatHhMm(-40) = "-0:40"`; `roundDiv(n, d)` mitad hacia arriba.
- [X] T004 [P] `tests/unit/domain/work-periods.test.ts` (falla primero) y `src/domain/work-periods.ts`:
  - `periodForDate(D, cuts)`: días 7, 8, 22, 23 y 31 de diciembre (cambio de año); febrero bisiesto y no bisiesto (13 y 14 días).
  - `expectedPayDate(range)`: día 15 / último del mes con `toPrevFridayIfWeekend` (31/10/2026 → 30/10, 15/11/2026 → 13/11, 30/11/2026 → 30/11).
  - `cfdiLabel(range)`: Periodo 1 → 01–15, Periodo 2 → 16–último.
  - fast-check: para fechas 2020–2035, D ∈ su periodo, duración 13–16 días, el siguiente periodo empieza al día siguiente (SC-002).
- [X] T005 `tests/unit/domain/payroll.test.ts` (falla primero) y `src/domain/payroll.ts`:
  - `validateRates`: traslape de tarifas fechadas ⇒ error; sin `validFrom` se ignora.
  - `rateOn(rates, D)`.
  - `evaluatePeriod(period, data, today)`: los 3 escenarios de la US1 (flags exactos), cruce de tarifas (US2: $4,650.00), día especial pagado (US4: $4,800.00), día económico no pagado, concepto activo vs congelado, "Tarifa por confirmar" (sin tarifa, tarifa sin fecha, cruce sin minutos), "Pago atrasado" y "Por cobrar".
  - `summarize(periods, data, today)`: agrupado por mes de pago esperado y por año; contador de conceptos congelados por calendario (FR-018); quincena sin depósito no cuenta en cobrado ni faltante.
  - `specialDayUsage(periods, year)`.
  - fast-check: esperado = Σ tramos y coincide con el cálculo con enteros (SC-003).

## Phase 2: Datos

- [X] T006 `supabase/migrations/0015_work_payroll.sql`: `btree_gist`; tablas `work_employers`, `work_payers`, `work_rates` (exclusión gist), `work_allowances`, `work_pay_periods`, `work_special_days` con FK compuestas `(user_id, …)`, checks y `on delete cascade` desde `auth.users`; RLS (enable + force, `<tabla>_owner`, revoke anon/public, revoke truncate/references/trigger); RPC `save_work_period` `security invoker` con `grant execute` a `authenticated`.
- [X] T007 `supabase/tests/work-payroll.test.sql` (pgTAP): RLS entre dos usuarios, anon sin acceso, exclusión de tarifas, días especiales fuera de rango rechazados, RPC atómico, cascada al borrar el usuario. Agregar las tablas nuevas a `account-deletion.test.sql` si las enumera.
- [X] T008 Aplicar 0015 a la nube con el MCP (versión = prefijo del archivo), verificar políticas y grants con SQL de solo lectura y regenerar `src/data/supabase/database.types.ts` desde la nube.
- [X] T009 `src/data/provider.ts`: `WorkRepository` (`load`, `saveEmployer`, `savePayer`/`removePayer`, `saveRate`/`removeRate`, `saveAllowance`/`removeAllowance`, `savePeriod`/`removePeriod`), `capabilities.work`. Mappers en `src/data/supabase/mappers.ts`; `src/data/supabase/repos/work.ts`; cablear en `src/data/supabase/provider.ts` (`work: true`) y `src/data/mock/provider.ts` (`work: false`, `load` vacío, escrituras `denyWrite`).
- [X] T010 `tests/contract/data-provider.contract.ts`: mock (vacío, solo lectura) y Supabase local (guardar empleador, tarifa, quincena con días especiales, editar, borrar; traslape ⇒ `VALIDATION`).

## Phase 3: US1 + US2 — Quincenas y configuración (P1) 🎯 MVP

- [X] T011 [P] `tests/unit/features/work-schemas.test.ts` (falla primero) y `src/features/work/schemas.ts`: quincena (HH:MM, montos con `parseMoneyInput`, fecha real opcional, minutos antes del cambio requeridos solo si cruza), empleador (días de corte 2–28, corte P2 < corte P1), tarifa, concepto, pagador, día especial (dentro del rango).
- [X] T012 `src/features/work/hooks.ts`: `useWork()` (query `["work"]`, `enabled` por `capabilities.work`) y mutaciones que actualizan la cache con el resultado.
- [X] T013 `src/features/work/WorkSettings.tsx` + `src/app/(app)/settings/work/page.tsx`: empleador, pagadores, tarifas (con "por confirmar" y error de traslape), conceptos. `settings-sections.ts` con `requires: "work"` y `SettingsIndex.tsx` filtrando por capability.
- [X] T014 `src/features/work/PeriodDialog.tsx`: crear a partir de una fecha (propone tipo, rango, fecha esperada y etiqueta del CFDI), captura y edición; pide minutos antes del cambio solo si cruza; "Reintentar" conserva lo capturado.
- [X] T015 `src/features/work/WorkPage.tsx`, `PeriodCard.tsx` (incluye `FlagBadges`) + `src/app/(app)/work/page.tsx`: lista (más reciente primero) con rango, pago esperado/real, depositado, esperado, diferencia, horas pagadas y marcas; estado vacío sin empleador → Ajustes; "No disponible en el demo" sin capability; eliminar con confirmación.
- [X] T016 Navegación: `nav-items.ts` (`requires?: "work"`, `navGroupsFor`/`secondaryNavGroupsFor`), `AppShell.tsx` filtra (la barra inferior del móvil no incluye Trabajo); `src/proxy.ts` protege `/work`; `tests/unit/components/nav-items.test.ts` y `tests/e2e/app-routes.ts`.
- [X] T017 i18n `src/i18n/messages/en.json` y `es.json`: `nav.work`, `settings.work*`, namespace `work`. Paridad.

## Phase 4: US3 + US4 — Acumulados, días especiales y atrasos (P2)

- [X] T018 Resumen por año y mes en `WorkPage.tsx` (cobrado, esperado, faltante, conceptos congelados no pagados) y uso de días especiales contra cupo en `WorkSettings.tsx`.
- [X] T019 Días especiales en `PeriodDialog.tsx` (agregar/quitar, tipo, pagado, minutos acreditados en HH:MM).
- [X] T020 Exportar CSV de quincenas (con valores calculados) desde `WorkPage.tsx` con `toCsv` y `downloadBlob` (Principio I).

## Phase 5: Cierre

- [X] T021 E2E `tests/e2e/us20-work-pay-verifier.spec.ts` (el prefijo us16 ya lo usa pay-calendar) + prueba de componente `tests/unit/features/work-page.test.tsx`: `@live` EN y ES (configurar empleador y tarifa, registrar el escenario (a) y ver ambas marcas; Modo Privacidad oculta montos); `@demo` (sin "Trabajo" en la navegación; `/work` muestra no disponible).
- [X] T022 Gates locales: `pnpm typecheck && pnpm lint && pnpm test && pnpm check:no-uploads && pnpm check:demo-bundle` y e2e `@demo`. pgTAP, contrato y e2e `@live` en CI.
- [ ] T023 Push (la migración ya está en la nube desde T008) y revisar CI.
- [X] T024 Manual del dueño en la app personal: capturar empleador, tarifas y las 3 quincenas reales; confirmar las marcas esperadas.

## Phase 6: Mejoras tras la revisión (2026-11-30)

- [X] T025 Migración `0016_work_period_length.sql` (aplicada en la nube como `0016`): el periodo acepta 1–31 días, para que funcionen los días de corte configurables (con 28/2 había periodos de 2–26 días que 0015 rechazaba). fast-check con cortes aleatorios y pgTAP 28/2.
- [X] T026 Errores: `23P01` (traslape de tarifas) se mapea a `CONFLICT`; `RateDialog` valida en el cliente con `findRateOverlap`; `PeriodDialog` ya no muestra "día fuera de rango" para cualquier `VALIDATION`.
- [X] T027 Borrados: quitar tarifa, pagador o concepto pide confirmación; borrar una quincena tiene "Deshacer" de 6 s (`useDeferredPeriodDelete`).
- [X] T028 Caché: `queryKeys.work` es la excepción documentada a R17; la query necesita sesión y se borra al cerrar sesión.
- [X] T029 UI: `Switch` en "Pagado", `Textarea` compartido, uso vs. cupo reactivo y enlace a tarifas cuando hay "Tarifa por confirmar".
- [X] T030 Respaldo ZIP de Ajustes con `work-*.csv` (`workToCsvBundle`), cargado bajo demanda solo con `capabilities.work`.
- [X] T031 e2e `@live`: axe en `/work` y `/settings/work` (helper compartido `tests/e2e/axe-audit.ts`), móvil 375 px sin overflow, Deshacer y confirmación de borrado.
- [X] T032 Revisión visual en producción con la sesión del dueño (escritorio y móvil, EN y ES): sin errores; la tarjeta del formulario pasa a "Datos del trabajo" / "Job details" para no repetir el título.
- [X] T033 Faltante: se calcula con lo recibido (depósito, o CFDI mientras no hay depósito) contra el esperado, por quincena; así incluye los descuentos que el CFDI no documenta (hallado al capturar los datos reales en T024).

## Phase 7: Revisión de código (2026-12-01)

- [X] T034 Fechas con año: las tarjetas y la etiqueta del CFDI llevan el año al final del rango, y las vigencias de tarifas usan fecha completa.
- [X] T035 Etiquetas: "Diferencia vs CFDI" o "vs depósito" según lo capturado, y una nota bajo los acumulados que explica el faltante.
- [X] T036 CSV: columna `shortfall_mxn` con el mismo cálculo que el resumen (`shortfallOf` en `payroll.ts`).
- [X] T037 Al editar, una fecha dentro del rango guardado conserva ese rango; la siguiente quincena empieza el día después de la última guardada; la etiqueta del CFDI sale del tipo y del mes de pago (`cfdiRangeForPeriod`), no de los cortes actuales.
- [X] T038 Límites del formulario iguales a los de la BD: 384:00 h por quincena, 0:01–168:00 semanales y tolerancia de hasta $1,000.00.
- [X] T039 Respaldo: `buildBackupFiles` (`src/features/ledger/backup.ts`); si Trabajo no carga, el ZIP sale igual y se avisa.
- [X] T040 Pruebas: Deshacer y borrado al terminar el tiempo, traslape de tarifas en el formulario, archivos del respaldo con y sin Trabajo.
- [X] T041 Detalles: orden total en tarifas y quincenas, vista previa sin `useMemo` inútil, fecha legible en "Quitar el día", comentario de cortes 2–28 y documentos de esta spec al día.
