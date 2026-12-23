# Plan · Fase 3

Diseño: [`../diseno.md`](../diseno.md). Entrega: ingreso variable, metas, deudas y proyección.

1. **Esquema v3** con migración de Dexie y de respaldos v1 y v2 (probada con respaldos generados por cada versión).
2. **Dominio**: `income.ts` (turnos e ingreso conservador), `goals.ts`, `debts.ts`, `projection.ts`.
3. **Interfaz**: Plan → Ingresos, Metas, Deudas y Proyección; apartado para metas y alerta de saldo en Inicio.
4. **E2E**: turno contra pago recibido, apartar para una meta, comparar estrategias, proyección negativa.

## Decisiones de esta fase

- `incomeSources` e `incomePeriods` del diseño se simplifican. Un **trabajo** se liga a un recurrente de ingreso; el periodo se calcula con sus fechas y los días entre el cierre y el pago. Streaming y ventas son ingresos normales con su categoría y ya cuentan en el ingreso conservador.
- El turno guarda su tarifa y su extra: cambiar los del trabajo no altera los anteriores.
- **Mes completo** para el ingreso conservador: entre los 6 anteriores al actual, posterior al inicio de uso y con movimientos. Un mes en uso sin ingresos cuenta como cero.
- **Ingreso proyectado**, en orden: monto editado de esa fecha, turnos registrados, monto del recurrente. Este último se reduce si la suma de recurrentes supera el ingreso conservador. Sin recurrentes de ingreso, se usa el conservador al cierre de cada mes. Los ingresos vencidos sin registrar no se suman y se avisa.
- **Gasto cotidiano** estimado: presupuesto restante de dinero, menos recurrentes de esa categoría, repartido entre los días. Se supone pagado al momento.
- Metas en MXN y con cuentas en MXN. Lo apartado se descuenta aunque el saldo baje después.
- El **préstamo** genera un pago mínimo mensual desde que se capturan sus condiciones, salvo que ya exista una transferencia recurrente hacia él.
- **Estrategias**: mismo pago total cada mes (mínimos + extra), interés mensual = tasa anual ÷ 12. En tarjetas excluye el MSI por cobrar.

## Casos fáciles de pasar por alto (cada uno con prueba)

1. Un pago tardío de préstamo cubre primero lo vencido; el excedente no adelanta dos meses.
2. Préstamo con transferencia recurrente: un solo pago pendiente.
3. Meta apartada en ahorro: no se descuenta del disponible.
4. Pago que no cubre intereses: "nunca", sin ciclo infinito.
5. Recurrente con presupuesto: no se resta dos veces en la proyección.
