# Personal Finances

App de finanzas personales organizada por quincenas mexicanas. Es a la vez la herramienta diaria del dueño, con su dinero real, y un proyecto de portafolio con demo pública. El repo es público: usa datos sintéticos en código, specs, tests y commits; nunca montos, empleador, RFC ni CFDI reales.

La arquitectura está en `README.md` y los principios obligatorios en `.specify/memory/constitution.md`; léelos cuando la tarea toque diseño, datos o dependencias. Cada funcionalidad tiene su carpeta en `specs/` (las terminadas, en `specs/_archive/`).

## Reglas que el código no deja ver

- **Costo cero:** solo planes gratuitos de Vercel y Supabase. Sin cron, colas, subida de archivos, analítica ni telemetría, aunque un plugin lo sugiera (por ejemplo, `metric()` de Vercel).
- **Dinero:** centavos enteros (`Cents`) y porcentajes en puntos base. Se guarda solo en MXN; USD y EUR son solo visualización. Todo monto se muestra con `<Money>`, que aplica divisa y modo privacidad.
- **Capas:** la lógica de negocio va en `src/domain/`, pura, sin I/O ni reloj. La UI llega a los datos por `DataProvider` y no sabe si detrás está Supabase o el mock, así que un cambio en el contrato se hace en ambos.
- **Textos:** todo texto visible sale de `src/i18n/messages`, en inglés y español.

## Base de datos

No levantes Docker ni Supabase local (`pnpm db:*`, `pnpm test:*:local`): el dueño no lo quiere en su máquina. Las migraciones se versionan en `supabase/migrations/` y se aplican directo al proyecto en la nube con el MCP de Supabase; de ahí se generan también los tipos. Aplica la migración antes del push: Vercel despliega solo cada push a `main`.

Ese proyecto es producción y tiene datos reales. Verifica el esquema con SQL de solo lectura y no corras contra él pgTAP, contract ni e2e live, porque crean usuarios y datos falsos; de eso se encarga el CI.

## Verificar

- Si cambia código: `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test`.
- Si cambia la UI: `E2E_MODES=demo pnpm test:e2e` con los specs afectados, y revisa inglés y español.
- Si cambia la capa de datos o la demo: `NEXT_PUBLIC_DEMO_MODE=true pnpm build && pnpm check:demo-bundle`.

Al terminar, di qué comprobaste y qué queda pendiente del CI.

## Next.js

Lee los docs de `node_modules/next/dist/docs/` solo cuando la tarea toque APIs de Next; no para trabajo de datos, SQL, estilos o docs. Esta regla prevalece sobre la de `AGENTS.md`, que `next dev` regenera.
