# Feature Specification: Abonos y mejoras de Por cobrar

**Feature Branch**: `main` (sin rama de feature)

**Created**: 2027-01-01

**Status**: Draft

**Input**: "Cuando un familiar o amigo me da dinero para pagarme la deuda, no me la paga completa sino un abono. La app no me deja registrar cada cantidad. Quiero registrar múltiples pagos hasta que se pague en su totalidad." Además, las mejoras detectadas al revisar `/receivables`.

## Problema actual

Cada mensualidad guarda un solo monto cobrado **acumulado** y una sola fecha. Un segundo abono obliga a sumar a mano y reemplaza al primero: se pierde el historial. Tampoco se puede registrar un pago que cubra varias mensualidades.

## User Stories

### US1 — Registrar abonos hasta liquidar (P1) 🎯 MVP

El dueño registra cada cantidad que le dan, con su fecha y una nota opcional, las veces que haga falta.

1. **Given** Ana debe $12,000 a 6 meses de $2,000, **When** abona $500 y otro día $700, **Then** hay dos abonos en el historial, debe $10,800 y la mensualidad 1 queda parcial con $1,200.
2. **Given** lo anterior, **When** abona $3,000, **Then** se completan la 1 y la 2 y la 3 queda parcial con $200: siempre se cubre primero lo más antiguo.
3. **Given** una persona con dos compras, **When** registra un abono a la deuda total, **Then** se reparte por fecha de cobro entre ambas y el historial lo muestra como un solo abono.
4. **Given** el mismo caso, **When** elige una compra concreta, **Then** el abono solo baja esa compra.
5. **Given** un monto mayor a lo que debe, **When** guarda, **Then** ve un error con el máximo y no se guarda nada.
6. **Given** un abono equivocado, **When** lo borra, **Then** el saldo y las mensualidades se recalculan, con opción de deshacer.
7. **Given** cualquier abono, **Then** el disponible para gastar no cambia.

### US2 — Saber a quién cobrar (P1)

1. Arriba se ve cuánto le deben en total, cuánto está vencido y el próximo cobro (persona, monto, fecha).
2. Las personas se ordenan: primero con vencidos, luego por próximo cobro.
3. Una mensualidad no cubierta cuya fecha de cobro ya pasó dice "Vencida", no "Pendiente".
4. Cada persona se expande y muestra sus compras (con avance) y su historial de abonos.
5. El calendario de mensualidades empieza plegado. Las compras liquidadas y las personas en $0 van en una sección plegada "Liquidadas".

### US3 — Corregir y borrar compras (P2)

1. Se pueden editar persona, descripción, total, meses, tarjeta y fecha. Los abonos se conservan y se vuelven a aplicar al calendario nuevo.
2. Un total menor a lo ya abonado se rechaza con un mensaje claro.
3. Borrar una compra borra también sus abonos, con opción de deshacer. El aviso dice cuántos abonos se van.

### US4 — Préstamos sin tarjeta (P2)

1. Al registrar se elige "Con mi tarjeta" o "Dinero prestado". El préstamo pide fecha del préstamo, primera fecha de cobro y número de pagos (1 por defecto).
2. Un préstamo no aparece en la deuda de ninguna tarjeta, ni suma al patrimonio (ver plan D6), ni cambia el disponible.
3. Abonos, alertas, calendario de pagos, bitácora y CSV funcionan igual que con tarjeta.

### US5 — Reintentar sin chocar (P3)

1. Si se crea la persona y falla la compra, "Reintentar" usa a la persona ya creada.
2. Escribir como nueva a una persona que ya existe (sin distinguir mayúsculas ni espacios de los extremos) usa la existente.

## Requirements

- **FR-001**: Un cobro MUST guardarse como movimiento propio (fecha, monto, nota); el monto cobrado de cada mensualidad MUST derivarse de ellos.
- **FR-002**: Los abonos de una compra MUST cubrir sus mensualidades en orden. Σ abonos ≤ total MUST validarse también en la base de datos.
- **FR-003**: La migración MUST convertir lo ya cobrado en abonos sin cambiar el saldo de ninguna compra.
- **FR-004**: La bitácora MUST mostrar un movimiento por abono y compra, con la fecha real del abono, como "terceros".
- **FR-005**: El export CSV MUST incluir los abonos.
- **FR-006**: Nada de esto MUST tocar Necesidades, Gustos ni el Safe-to-Spend (FR-020 y FR-026a de la spec 001).
- **FR-007**: La demo MUST mostrar abonos múltiples, un préstamo y una compra liquidada, y bloquear toda escritura.

**Reemplaza**: FR-026 de la spec 001. El estado ya no se marca a mano: se deriva de los abonos.

## Fuera de alcance

Intereses, recordatorios enviados a la persona, recibos, saldo a favor, editar un abono (se borra y se registra de nuevo) y renombrar o borrar personas.
