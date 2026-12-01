# Feature Specification: Verificador de quincenas (sección Trabajo)

**Feature Branch**: `main` (sin rama de feature)

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Sección privada Trabajo: registro cada quincena (horas trabajadas, monto depositado y total del CFDI) y la app calcula el pago esperado con mi tarifa vigente, detecta diferencias, marca pagos atrasados y lleva acumulados por mes y año, incluido un apoyo mensual congelado. Fase 1 de 4 (después: importar el XML del CFDI, recolectar evidencia desde Gmail y exportarla)."

> El repositorio es público: esta spec, el código, los seeds y las pruebas MUST NOT contener el nombre del empleador real, RFC, nombres de personas, UUID de CFDI ni montos reales del dueño. Los ejemplos usan números sintéticos con la misma forma que los casos reales.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registrar una quincena y ver si me pagaron bien (Priority: P1)

Como dueño, cobro por hora y me pagan dos veces al mes. Quiero registrar cada quincena (horas trabajadas en HH:MM, cuánto me depositaron, cuándo y el total del CFDI) y que la app me diga cuánto me debieron pagar y si hay diferencias, para reclamar a tiempo.

**Why this priority**: es el corazón del módulo; sin esto no hay nada que verificar.

**Independent Test**: con una tarifa de $60.00/h vigente, registrar una quincena con 90:00 horas, CFDI de $5,341.00 y depósito de $5,341.00; la app muestra esperado $5,400.00, diferencia −$59.00, 89:01 horas pagadas (59 minutos faltantes) y la marca "Revisar horas".

**Acceptance Scenarios**:

1. **Given** una fecha trabajada cualquiera, **When** el dueño crea una quincena a partir de ella, **Then** la app propone el tipo (Periodo 1 o Periodo 2), el rango trabajado y la fecha de pago esperada (ver FR-004 y FR-005), sin que el dueño los escriba.
2. **Given** 80:00 horas a $60.00, CFDI de $4,760.00 y depósito de $4,500.00, **When** guarda, **Then** ve esperado $4,800.00, −40 minutos (−$40.00) contra el CFDI y −$260.00 de depósito contra CFDI, con las marcas "Revisar horas" y "Revisar depósito".
3. **Given** 90:00 horas, CFDI y depósito de $5,341.00, **When** guarda, **Then** ve solo "Revisar horas" con −59 minutos.
4. **Given** 70:00 horas, depósito de $4,200.32 y sin CFDI, **When** guarda, **Then** ve +$0.32 (dentro de la tolerancia) y solo la marca "CFDI pendiente".
5. **Given** la lista de quincenas, **When** el dueño la abre, **Then** ve cada quincena con su rango, fecha de pago, depositado, esperado, diferencia y marcas, de la más reciente a la más antigua.
6. **Given** una quincena guardada, **When** el dueño la edita o la elimina, **Then** los cálculos y acumulados se actualizan al instante.

---

### User Story 2 - Configurar empleador, tarifas y conceptos (Priority: P1)

Como dueño, quiero capturar una vez los datos de mi trabajo (contratante, cliente, fecha de ingreso, pagadores, historial de tarifas con su vigencia y conceptos extra como un apoyo mensual), para que todos los cálculos usen la tarifa correcta de cada fecha.

**Why this priority**: sin tarifa no hay pago esperado.

**Independent Test**: capturar dos tarifas ($55.00 hasta el 11 de enero, $60.00 desde el 12 de enero) y una quincena del 8 al 22 de enero con 30:00 horas antes del cambio y 50:00 después; el esperado es $1,650.00 + $3,000.00 = $4,650.00.

**Acceptance Scenarios**:

1. **Given** Ajustes → Trabajo, **When** el dueño captura el empleador, **Then** guarda contratante, cliente o campaña, fecha de ingreso, notas, horas semanales contratadas, día de corte del Periodo 1 (por defecto 23), día de corte del Periodo 2 (por defecto 8) y tolerancia (por defecto $1.00).
2. **Given** la lista de pagadores, **When** el dueño agrega uno, **Then** guarda nombre, RFC opcional y rol (pagador según contrato o emisor del CFDI); puede haber varios.
3. **Given** el historial de tarifas, **When** el dueño agrega una tarifa, **Then** guarda puesto, tarifa por hora, vigencia desde (opcional = "por confirmar"), vigencia hasta (opcional), fuente (oferta de trabajo, portal o CFDI) y notas.
4. **Given** dos tarifas fechadas que se traslapan, **When** el dueño intenta guardar, **Then** la app lo impide y explica el traslape.
5. **Given** una quincena que cruza un cambio de tarifa, **When** el dueño la captura, **Then** la app le pide los minutos trabajados antes del cambio y calcula cada tramo con su tarifa.
6. **Given** un concepto extra (p. ej. apoyo de $300 al mes, se paga con el Periodo 2, congelado desde julio), **When** se calcula una quincena, **Then** el concepto suma al esperado solo si está vigente, no congelado y corresponde a ese tipo de periodo.

---

### User Story 3 - Acumulados por mes y año (Priority: P2)

Como dueño, quiero ver por mes y por año cuánto cobré, cuánto debí cobrar, cuánto me falta y cuánto se me debe de conceptos congelados, para tener el panorama completo.

**Why this priority**: convierte quincenas sueltas en un reclamo concreto.

**Independent Test**: con las tres quincenas de la US1 en el mismo año y un apoyo de $300 congelado desde julio, el resumen anual muestra el total cobrado, el esperado, el faltante acumulado y "apoyo no pagado" de $300 por cada mes desde julio cuya fecha de pago del Periodo 2 ya pasó.

**Acceptance Scenarios**:

1. **Given** quincenas en varios meses, **When** el dueño abre el resumen, **Then** ve una fila por mes (agrupado por mes de la fecha de pago esperada) y un total por año.
2. **Given** un concepto congelado, **When** ya pasó la fecha de pago del periodo con que se pagaba, **Then** se suma un mes al contador de "no pagado" de ese concepto, aunque esa quincena no esté registrada.
3. **Given** una quincena sin depósito, **When** se calculan los acumulados, **Then** cuenta en el esperado pero no en lo cobrado ni en el faltante.

---

### User Story 4 - Días especiales y pagos atrasados (Priority: P2)

Como dueño, quiero marcar en cada quincena los días que no trabajé (día económico, enfermedad, vacaciones, feriado), si se pagaron y cuántas horas acreditaron, y que la app marque los pagos que llegaron tarde.

**Why this priority**: explica diferencias legítimas y documenta retrasos.

**Independent Test**: marcar un día de vacaciones pagado con 8:00 horas acreditadas en una quincena de 72:00 horas a $60.00; el esperado es $4,800.00. Registrar como fecha real de pago un día después de la esperada muestra "Pago atrasado".

**Acceptance Scenarios**:

1. **Given** una quincena, **When** el dueño agrega un día especial, **Then** elige fecha (dentro del rango trabajado), tipo, si fue pagado y los minutos acreditados (0 si no fue pagado).
2. **Given** un día especial pagado, **When** se calcula el esperado, **Then** suma los minutos acreditados por la tarifa vigente ese día.
3. **Given** un día económico no pagado, **When** se calcula, **Then** no cambia el esperado y queda registrado como informativo.
4. **Given** el año en curso, **When** el dueño ve la configuración, **Then** ve cuántos días de cada tipo lleva contra su cupo anual configurable (por defecto: 3 económicos, 5 de enfermedad, 12 de vacaciones).
5. **Given** una fecha real de pago posterior a la esperada, o una quincena sin depósito con la fecha esperada ya pasada, **When** se muestra, **Then** lleva la marca "Pago atrasado".
6. **Given** una quincena sin depósito cuya fecha esperada aún no llega, **When** se muestra, **Then** lleva el estado informativo "Por cobrar" (no es un problema).

---

### Edge Cases

- **Fecha en el día de corte**: el día 23 pertenece al Periodo 1 del mes siguiente; el día 8 al Periodo 2 del mismo mes; el día 7 al Periodo 1 del mes en curso; el día 22 al Periodo 2.
- **Cambio de año**: una fecha del 23 al 31 de diciembre pertenece al Periodo 1 de enero del año siguiente.
- **Febrero**: el Periodo 1 de marzo va del 23 de febrero al 7 de marzo (6 o 7 días de febrero + 7 de marzo = 13 o 14 días).
- **Fin de semana**: si el día 15 o el último día del mes cae en sábado o domingo, el pago esperado es el viernes anterior.
- **Sin tarifa fechada para el periodo**, o tarifa "por confirmar", o cruce de tarifas sin minutos antes del cambio: la quincena no calcula esperado y lleva la marca "Tarifa por confirmar".
- **Quincena duplicada**: no puede haber dos quincenas con el mismo inicio para el mismo empleador.
- **Horas inválidas**: HH:MM con minutos ≥ 60, negativos o vacíos se rechazan; se aceptan más de 99 horas.
- **Día especial fuera del rango** de la quincena: se rechaza.
- **CFDI sin depósito**: la diferencia de horas se calcula contra el CFDI; la diferencia de depósito queda vacía.
- **Modo Privacidad**: todo monto y diferencia se enmascara.
- **Demo**: la sección no aparece en la navegación y su ruta muestra que no está disponible; no hay datos ficticios de este módulo.
- **Sin empleador configurado**: la sección muestra un estado vacío que lleva a Ajustes → Trabajo.

## Requirements *(mandatory)*

### Functional Requirements

**Configuración**

- **FR-001**: El dueño MUST poder configurar un empleador: contratante, cliente o campaña, fecha de ingreso, notas, horas semanales contratadas, día de corte del Periodo 1 (2–28, por defecto 23), día de corte del Periodo 2 (2–28, por defecto 8, menor que el del Periodo 1), tolerancia (por defecto $1.00) y cupos anuales de días económicos, de enfermedad y de vacaciones.
- **FR-002**: El dueño MUST poder registrar varios pagadores con nombre, RFC opcional y rol (pagador según contrato o emisor del CFDI).
- **FR-003**: El dueño MUST poder registrar un historial de tarifas: puesto, tarifa por hora, vigencia desde (opcional), vigencia hasta (opcional), fuente y notas. Dos tarifas con vigencia fechada MUST NOT traslaparse. Una tarifa sin "desde" se guarda como "por confirmar" y MUST NOT usarse en cálculos.

**Periodos**

- **FR-004**: Dada una fecha trabajada D y los días de corte C1 = 23 y C2 = 8: si C2 ≤ día(D) < C1 → Periodo 2 del mes de D, del día C2 al día C1−1; si día(D) ≥ C1 → Periodo 1 del mes siguiente, del día C1 del mes de D al día C2−1 del mes siguiente; si día(D) < C2 → Periodo 1 del mes de D, del día C1 del mes anterior al día C2−1. Toda fecha MUST caer en exactamente un periodo.
- **FR-005**: La fecha de pago esperada MUST ser el día 15 del mes del periodo (Periodo 1) o el último día de ese mes (Periodo 2), movida al viernes anterior si cae en sábado o domingo.
- **FR-006**: Cada periodo MUST indicar a qué etiqueta de CFDI corresponde: Periodo 1 → "01 al 15" de su mes; Periodo 2 → "16 al último día" de su mes (para vincular el CFDI en la fase 2).

**Captura**

- **FR-007**: Por quincena, el dueño MUST poder capturar: horas en HH:MM, fuente de horas (rastreador de tiempo o portal de nómina), depositado (opcional), fecha real de pago (opcional), total del CFDI (opcional, manual en esta fase), minutos trabajados antes de un cambio de tarifa (solo si el periodo cruza uno) y notas.
- **FR-008**: Por quincena, el dueño MUST poder agregar días especiales: fecha dentro del rango, tipo (económico, enfermedad, vacaciones, feriado), pagado (sí/no) y minutos acreditados.
- **FR-009**: El dueño MUST poder editar y eliminar quincenas, días especiales, pagadores, tarifas y conceptos.

**Cálculos** (en el dispositivo, con centavos y minutos enteros)

- **FR-010**: Esperado = Σ por tramo de tarifa de redondear(minutos del tramo × tarifa / 60) + Σ por día especial pagado de redondear(minutos acreditados × tarifa del día / 60) + Σ conceptos que aplican (FR-012). Redondeo al centavo, mitades hacia arriba.
- **FR-011**: Pagado documentado = total del CFDI si existe; si no, el depositado. Diferencia = pagado documentado − esperado. Horas pagadas = pagado documentado ÷ tarifa, en HH:MM. Minutos faltantes = horas registradas − horas pagadas. Con un tramo de tarifa por cruce, las horas pagadas se calculan con la tarifa del último tramo y se marcan como aproximadas.
- **FR-012**: Un concepto extra aplica a una quincena si es del mismo tipo de periodo, su vigencia cubre la fecha de pago esperada y no está congelado en esa fecha.
- **FR-013**: Diferencia de depósito = depositado − total del CFDI, solo si ambos existen.
- **FR-014**: Cada quincena MUST mostrar un conjunto de marcas: "Revisar horas" (|diferencia| > tolerancia), "Revisar depósito" (diferencia de depósito ≠ 0, descuento no documentado), "CFDI pendiente" (hay depósito y no hay CFDI), "Pago atrasado" (FR-016), "Tarifa por confirmar" (edge cases). Sin marcas, el estado es "OK". El estado informativo "Por cobrar" aplica cuando no hay depósito y la fecha esperada no ha pasado.
- **FR-015**: "Revisar horas" y "Revisar depósito" MUST NOT calcularse si falta el dato que comparan.
- **FR-016**: "Pago atrasado" aplica si la fecha real de pago es posterior a la esperada, o si no hay depósito ni fecha real y hoy es posterior a la esperada.

**Acumulados**

- **FR-017**: El resumen MUST agrupar por mes de la fecha de pago esperada y por año: cobrado (Σ depositado), esperado (Σ esperado de quincenas con tarifa), faltante (Σ por quincena de las diferencias negativas entre lo recibido —el depósito, o el total del CFDI mientras no haya depósito— y el esperado; así incluye los descuentos que el CFDI no documenta) y, por concepto congelado, el número de meses y el monto no pagado.
- **FR-018**: El contador de un concepto congelado MUST contar cada mes, desde su fecha de congelamiento hasta hoy, cuya fecha de pago esperada del periodo correspondiente ya pasó y esté dentro de su vigencia, aunque la quincena no esté registrada.
- **FR-019**: La configuración MUST mostrar, por año calendario, los días especiales usados de cada tipo contra su cupo.

**Privacidad, idioma, demo**

- **FR-020**: La sección MUST verse solo con sesión iniciada y sus datos MUST ser visibles solo para su dueño.
- **FR-021**: Todo monto MUST respetar el Modo Privacidad. Todo texto MUST estar en inglés y español con paridad, y fechas y montos MUST seguir el idioma elegido.
- **FR-022**: En el demo la sección MUST NOT aparecer en la navegación, y su ruta MUST mostrar un aviso de "no disponible en el demo" sin datos (desviación justificada del Principio IV: el módulo es privado y no tiene datos ficticios).
- **FR-023**: Los montos se capturan y guardan en MXN.
- **FR-024**: Al guardar, una falla de red MUST conservar lo capturado y ofrecer reintentar.

### Key Entities

- **Empleador**: contratante, cliente, fecha de ingreso, notas, horas semanales, días de corte, tolerancia, cupos anuales. Uno por dueño en esta fase.
- **Pagador**: nombre, RFC opcional, rol. Varios por empleador.
- **Tarifa**: puesto, tarifa por hora, vigencia desde/hasta, fuente, notas.
- **Concepto extra**: nombre, monto mensual, tipo de periodo con que se paga, vigencia desde/hasta, congelado desde.
- **Quincena**: tipo, rango trabajado, fecha de pago esperada y real, minutos registrados, fuente de horas, minutos antes de cambio de tarifa, depositado, total del CFDI manual, notas.
- **Día especial**: quincena, fecha, tipo, pagado, minutos acreditados.
- **Derivados** (no se guardan): tarifa vigente, esperado, diferencia, horas pagadas, minutos faltantes, diferencia de depósito, marcas, acumulados.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Los tres escenarios de la US1 producen exactamente las marcas esperadas en el 100% de las ejecuciones de prueba.
- **SC-002**: Para cualquier fecha entre 2020 y 2035, la fecha cae en exactamente un periodo de 13 a 16 días y el periodo siguiente empieza el día después de que termina el anterior.
- **SC-003**: El esperado coincide al centavo con el cálculo manual para cualquier combinación de horas y tarifa (sin errores de redondeo por decimales).
- **SC-004**: El dueño registra una quincena nueva en menos de 1 minuto y 6 campos o menos.
- **SC-005**: El resumen anual se actualiza en menos de 1 segundo tras guardar una quincena.
- **SC-006**: En el demo, ninguna pantalla muestra la sección ni hace llamadas para ella.

## Assumptions

- Las horas registradas (rastreador o portal) **no** incluyen los minutos acreditados por días especiales; por eso se suman aparte. Si resultara que sí los incluyen, el dueño captura 0 minutos acreditados.
- Si los días de enfermedad, vacaciones o feriados se pagan, y cuántas horas acreditan, lo decide el dueño en cada día especial; no hay regla automática.
- El cupo anual se mide por año calendario (no por aniversario).
- La fecha de pago esperada no considera feriados bancarios, solo fines de semana (igual que el calendario de pagos de la spec 006).
- La tolerancia de $1.00 cubre el redondeo de minutos del pagador.
- Un solo empleador activo; el modelo admite más, pero la UI no los gestiona en esta fase.
- No hay bonos ni deducciones en el pago; el CFDI se captura como total.
- Fuera de alcance (fases siguientes): importar el XML del CFDI, vincular CFDI automáticamente, marcar emisor desconocido, recolectar evidencia desde Gmail, exportar evidencia, referencia de prestaciones de ley.
