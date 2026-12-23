# Plan · Fase 2

Diseño: [`../diseno.md`](../diseno.md). Entrega: tarjetas, MSI, recurrentes, presupuestos y "Disponible para gastar".

1. **Esquema v2** con migración de Dexie y de respaldos v1 (probada con un respaldo real de la Fase 1).
2. **Dominio**: `schedule.ts` (recurrentes), `cards.ts` (cortes y MSI), `available.ts` (obligaciones y disponible), `budgets.ts`.
3. **Interfaz**: Inicio con escalera, Plan (Pagos y Presupuestos), detalle de tarjeta, MSI en la captura.
4. **E2E**: pagar tarjeta, MSI, confirmar recurrente sin duplicar, presupuesto al 80 %.

## Decisiones de esta fase

- Un corte se considera cerrado al día siguiente de su fecha: las compras de ese día todavía entran.
- Si la tarjeta se dio de alta después del último corte, toda su deuda sin MSI se toma como exigible hasta capturar la cifra del banco.
- El próximo ingreso es la fecha pendiente más cercana de un recurrente de ingreso marcado como día de pago. Sin él, 15 días.
- Los movimientos con fecha futura que salen de efectivo o débito cuentan como pendientes.
- Confirmar un recurrente abre la captura ya llena. Borrar ese movimiento devuelve la ocurrencia a pendiente.
- Cambiar un presupuesto aplica desde el mes actual; los meses anteriores conservan el suyo.
- Liquidar un MSI pasa lo que falta al corte abierto.
- La tasa y el pago mínimo de deudas y préstamos llegan en la Fase 3. Mientras tanto, un préstamo se programa como transferencia recurrente.

## Casos fáciles de pasar por alto (cada uno con prueba)

1. Pago parcial de tarjeta: queda pendiente solo la diferencia.
2. Recurrente cobrado a tarjeta: no aparece además como pago propio.
3. Recurrente del día 31 en febrero y su regreso al 31 en marzo.
4. Borrar una compra a MSI elimina también sus mensualidades pendientes.
5. Una ocurrencia confirmada dos veces (doble toque) crea un solo movimiento.
