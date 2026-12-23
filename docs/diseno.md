# Diseño: app de finanzas personales

Estado: **aprobado el 23 de diciembre de 2026**

## 1. Objetivo y límites

Al abrir la app, en menos de 10 segundos: cuánto hay disponible, qué pagos vienen y si alcanza, y en qué se va el dinero. Registrar un gasto en el celular: menos de 10 segundos.

Un solo usuario, un dispositivo principal (el celular), sin backend ni telemetría. Quedan fuera bancos, sincronización, varios usuarios, asesoría de inversión e IA.

## 2. Enfoques considerados

| Decisión | Opciones | Elegida y razón |
|---|---|---|
| Saldos | (a) guardarlos y actualizarlos; (b) calcularlos desde los movimientos | **(b)**. No pueden desfasarse y cada cifra puede explicar su origen. El volumen de una persona lo permite. |
| Calendario MSI y recurrentes | (a) crear por adelantado cada registro; (b) guardar la regla y solo las excepciones | **(b)**. Editar una regla no deja registros viejos y evita duplicados. |
| MSI en presupuesto | (a) mensualidad; (b) compra completa | **(a)**. Los reportes sí registran la compra completa el día de compra. |

## 3. Modelo de datos

Convenciones: dinero en enteros de centavos (`...Minor`); fechas locales `YYYY-MM-DD`; tipo de cambio en entero ×1,000,000; tasas en puntos base (45.5 % = 4550). Ids UUID.

| Tabla | Contenido principal |
|---|---|
| `accounts` | nombre, tipo, moneda, saldo y fecha inicial, color, archivada. Crédito: límite, día de corte, regla de vencimiento (día fijo o N días tras el corte), tasa, pago mínimo. Préstamo: tasa, pago mínimo, día de pago |
| `transactions` | tipo, fecha, cuenta, monto en moneda de la cuenta, cuenta y monto destino, moneda y monto originales, tipo de cambio guardado, equivalente en MXN guardado, comercio, nota, etiquetas, divisiones, reembolso de, lote de importación, borrado |
| `categories` | nombre, categoría padre, ingreso o gasto, color, ícono, archivada |
| `tags` | nombre |
| `installmentPlans` | tarjeta, compra (vacía si ya estaba en curso), total, meses, primer corte, mensualidades pagadas al iniciar, liquidación anticipada |
| `cardStatements` | tarjeta, fecha de corte, cifras reales del banco (opcionales) |
| `recurringRules` | plantilla del movimiento, frecuencia, fecha base, fin |
| `recurringOccurrences` | regla + fecha programada (**par único**), estado, cambios, movimiento creado |
| `incomeSources` | trabajo, streaming, ventas u otro; periodo y día de pago; porcentaje de descuentos |
| `shifts` | fuente, fecha, horas, tarifa, extra nocturno (por turno, por hora o porcentaje) |
| `incomePeriods` | fuente, periodo, fecha esperada, movimientos recibidos |
| `budgets` | categoría, ámbito (dinero o vales), mes desde el que aplica, monto, pasa sobrante |
| `goals`, `goalAllocations` | meta, monto, fecha; apartados por cuenta |
| `categoryRules` | texto a buscar, categoría, prioridad |
| `importBatches` | archivo, fecha, mapeo; permite deshacer la importación |
| `fxRates` | fecha y tipo de cambio capturado |
| `settings` | tema, última cuenta, último respaldo, ingreso manual, pago extra a deudas |

Las divisiones deben sumar exactamente el total. Borrar marca el movimiento como borrado para poder deshacer. Cada cambio de esquema tiene versión, migración y prueba con datos de la versión previa.

## 4. Reglas de cálculo

**Saldo.** Inicial + ingresos + reembolsos − gastos ± transferencias ± ajustes.

**Reembolso.** Reduce el gasto de su categoría; no es ingreso.

**Disponible para gastar.** Efectivo + débito − pendientes hasta el próximo ingreso − apartado para metas en esas cuentas.
- Horizonte: siguiente fecha de pago esperada, incluida; sin fecha, 15 días.
- Los pagos vencidos sin confirmar siguen contando.
- Cuentas en USD: último tipo de cambio capturado. Si no existe, se excluyen con aviso.
- Puede ser negativo y se muestra así.

**Pendientes sin doble descuento.** Una sola función genera las obligaciones:
1. Recurrente en efectivo o débito: cuenta en su fecha.
2. Recurrente cobrado a tarjeta: no cuenta aparte; entra en el pago de la tarjeta.
3. Pago de tarjeta: uno por tarjeta y corte. Si además existe una transferencia recurrente a esa tarjeta, no se suma.
4. Préstamo: pago mínimo o recurrente ligado, nunca ambos.
5. Pagado con vales: nunca cuenta.

**Tarjeta.** Una compra en el día de corte entra en ese corte.
- Crédito disponible = límite − deuda total, incluido el MSI completo.
- Pago para no generar intereses = deuda al corte − MSI aún no facturado − pagos y abonos posteriores al corte; mínimo cero.
- Si capturas la cifra real del banco, se usa esa y se muestra la diferencia.
- Los intereses y comisiones se registran como gasto.

**MSI.** Mensualidad = total ÷ meses, redondeada hacia abajo; el sobrante va en la última. La primera entra en el primer corte igual o posterior a la compra. Para presupuesto cuenta en el mes de ese corte.

**Fechas.** Si el mes no tiene el día, se usa el último; el mes siguiente vuelve al día original (31 ene → 28 feb → 31 mar). Quincenal: dos días del mes configurables, por defecto 15 y último.

**Ingreso conservador.** Promedio de los 3 meses completos más bajos entre los últimos 6 con datos; menos de 3 meses, monto manual. No cuentan vales, reembolsos ni transferencias.

**Presupuesto.** Avisos al 80 % y 100 %. Solo pasa el sobrante, no el exceso gastado.

**Deudas.** Simulación mensual con el mismo pago total en ambas estrategias. El MSI se trata aparte, al 0 %. Si el pago no cubre los intereses, se avisa que la deuda no termina.

**Proyección.** Saldo actual + ingreso esperado − obligaciones − gasto cotidiano estimado con el presupuesto restante, sin repetir recurrentes. Usa turnos registrados o, si no hay, el ingreso conservador. El gasto cotidiano se puede apagar y se identifica como estimación.

**Patrimonio neto.** Todas las cuentas menos deudas; los vales aparecen por separado dentro del desglose.

**Explicación.** Cada cálculo devuelve el resultado y sus partes. La pantalla de detalle usa esas mismas partes, por lo que no puede contradecir la cifra.

## 5. Pantallas

Celular: barra inferior **Inicio · Movimientos · ＋ · Plan · Cuentas**. Reportes y Ajustes se abren desde Inicio. Escritorio: menú lateral con todo, y lista junto a detalle.

> Fase 1: mientras "Plan" no exista, la barra es Inicio · Movimientos · ＋ · Cuentas · Ajustes.

```
┌─────────────────────────────┐
│ Disponible para gastar    ⓘ │
│ $4,300.00                   │
│ hasta el vie 15 · 6 días    │
│                             │
│ $11,750 ━━┓ Renta           │
│           ┗━┓ Luz           │
│             ┗━━┓ Tarjeta    │
│ hoy            ┗━━● $4,300  │
│ ✓ Te alcanza                │
│ Ya debes en tarjetas $5,120 │
├─────────────────────────────┤
│ Próximos pagos              │
│ lun 11  Renta     $4,500.00 │
│ mié 13  Luz         $640.00 │
│ jue 14  Tarjeta   $2,310.00 │
├─────────────────────────────┤
│ En qué se va · diciembre    │
│ Comida      ███████░  82 % !│
│ Transporte  ███░░░░░  41 %  │
│ Vales Omonel       $1,180.00│
└─────────────────────────────┘
```

Ejemplo: $12,400 débito + $850 efectivo − $7,450 pendientes − $1,500 metas = $4,300. La escalera parte de $11,750, ya sin lo apartado para metas.

**Captura rápida (＋):** teclado numérico abierto → categoría frecuente → Guardar. Cuenta, fecha y tipo ya vienen puestos; división, etiquetas, MSI y USD quedan en "Más opciones".

| Pantalla | Incluye |
|---|---|
| Movimientos | búsqueda, filtros, edición múltiple, deshacer |
| Plan | presupuestos, recurrentes, ingresos y turnos, metas, deudas, proyección |
| Cuentas | saldos por tipo, conciliar, detalle de tarjeta con corte, pago y MSI |
| Reportes | comparación mensual, categorías, tasa de ahorro, patrimonio |
| Ajustes | respaldo, restaurar, importar, reglas, categorías, tema, tipo de cambio, datos de ejemplo |

**Dirección visual.** La escalera de Inicio es el elemento distintivo: responde "cuánto" y "si alcanza" en un solo vistazo. Superficies sobrias, pocas tarjetas y sombras, cifras tabulares grandes, un color de acento, y rojo o ámbar solo en alertas, siempre con ícono y texto.

## 6. Arquitectura

```
src/domain/    cálculos puros: dinero, fechas, saldos, tarjetas, MSI…
src/db/        Dexie, esquemas Zod, migraciones, repositorios, respaldo
src/features/  una carpeta por área de pantalla
src/ui/        componentes compartidos
e2e/           Playwright
```

`domain` no puede importar React ni Dexie; lo verifica ESLint. Bibliotecas adicionales: React Router, dexie-react-hooks, Papa Parse, vite-plugin-pwa, fake-indexeddb y axe para accesibilidad.

**Respaldo.** JSON con versión de formato y esquema. Restaurar: validar → migrar → vista previa de conteos y saldos → confirmar → reemplazo en una sola transacción. Si algo falla, los datos actuales quedan intactos. Cifrado opcional: AES-GCM de 256 bits, PBKDF2-SHA-256 con 600,000 iteraciones, sal e IV aleatorios. Una contraseña olvidada no se puede recuperar.

**Publicación.** Cloudflare Pages desde el repositorio de GitHub (público: contiene código, nunca datos). Los datos pertenecen a la dirección exacta: cambiarla equivale a otro dispositivo y exige respaldar y restaurar.

## 7. Plan

| Fase | Entrega | Pruebas clave |
|---|---|---|
| 1 | proyecto, `CLAUDE.md`, cuentas, movimientos, USD, captura rápida, panel básico, respaldo JSON, datos de ejemplo | saldos, divisiones, migración; E2E de gasto, transferencia y restaurar |
| 2 | tarjetas, MSI, recurrentes, presupuestos; disponible y escalera completos | cortes, fin de mes, centavos de MSI, sin duplicados; E2E de pagar tarjeta |
| 3 | turnos, ingreso conservador, metas, deudas, proyección | promedio de 3 bajos, estrategias, saldo negativo |
| 4 | CSV, reglas, reportes, cifrado, instalación y uso sin internet, accesibilidad, README final | duplicados, deshacer importación, contraseña incorrecta; E2E de CSV, sin internet y ciclo respaldar/borrar/restaurar |

En la Fase 1 el panel mostrará efectivo + débito como **"Saldo líquido"**, no como "Disponible para gastar", porque aún no existen pagos pendientes ni metas. En la Fase 2 cambia a "Disponible para gastar"; las metas se suman en la Fase 3.

Cada fase termina con lint, tipos, pruebas y build ejecutados, un commit, instrucciones para probar y espera del visto bueno.
