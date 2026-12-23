# Plan · Fase 1

Diseño: [`../diseno.md`](../diseno.md). Entrega: cuentas, movimientos, USD, captura rápida, panel básico, respaldo JSON y datos de ejemplo.

1. **Dominio** (`src/domain`): dinero, fechas, esquemas Zod, saldos, borrador → movimiento, filtros, resumen mensual. Pruebas unitarias primero.
2. **Datos** (`src/db`): Dexie v1, repositorio, respaldo, ejemplo. Pruebas con fake-indexeddb.
3. **Interfaz** (`src/ui`, `src/features`): Inicio, Movimientos, Cuentas, Ajustes, captura.
4. **E2E**: gasto, transferencia, respaldar/borrar/restaurar, deshacer, accesibilidad.

## Decisiones de esta fase

- El saldo inicial ya incluye lo ocurrido antes de su fecha: un movimiento anterior aparece en reportes, pero no altera el saldo. Uno con fecha futura aún no afecta el saldo.
- La moneda de una cuenta se bloquea cuando tiene movimientos.
- Una división se expresa en la moneda capturada; su parte en MXN se reparte sin perder centavos.
- La barra inferior no muestra "Plan" hasta que exista (Fase 2).
- La navegación usa `#/ruta` para funcionar en cualquier hospedaje estático.

## Casos fáciles de pasar por alto (cada uno con prueba)

1. "1,234" son miles; "12,50" son decimales.
2. Doble toque en Guardar crea un solo movimiento.
3. Un respaldo dañado, ajeno o de una versión futura no toca los datos actuales.
4. "Hoy" es la fecha local, no la UTC.
5. Un movimiento con referencias inexistentes invalida el respaldo.
