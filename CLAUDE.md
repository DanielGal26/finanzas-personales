# Finanzas personales

App web estática para un solo usuario en México. Interfaz en español (es-MX), código en inglés. Diseño aprobado: `docs/diseno.md`. Planes por fase: `docs/planes/`.

## Comandos

- `npm run dev` · desarrollo
- `npm test` · unitarias (`npx vitest run src/domain/money.test.ts` para un archivo)
- `npm run build && npm run e2e` · E2E sobre el build; hay que compilar antes
- `npm run check` · lint, tipos, unitarias, build y E2E. Obligatorio antes de cada commit

## Arquitectura

- `src/domain/`: cálculos puros. Sin React ni Dexie (lo impide ESLint). `schema.ts` define los datos con Zod.
- `src/db/`: Dexie (`db.ts`), escrituras (`repo.ts`), ejemplo (`demo.ts`). Los `UserError` se muestran tal cual.
- `src/features/`: pantallas. `data.tsx` carga todo en memoria; las pantallas leen con `useFinance()`.
- `src/ui/`: piezas compartidas.
- `service-worker.ts`: genera `dist/sw.js` al compilar con la lista de archivos. En desarrollo no hay service worker.

## Reglas financieras

- Dinero en enteros de centavos (`...Minor`); tipo de cambio en entero ×1,000,000 (`rateMicros`). Nunca operar con flotantes.
- Los saldos se calculan, no se guardan. Todo cálculo visible devuelve también sus partes.
- Transferencia y ajuste no son ingreso ni gasto. Un reembolso resta gasto. Pagar la tarjeta es transferencia.
- El saldo inicial incluye lo anterior a su fecha: esos movimientos cuentan en reportes, no en el saldo. Los futuros aún no afectan el saldo.
- El tipo de cambio queda en cada operación. El más reciente solo valúa saldos actuales.
- `obligations()` en `available.ts` es la única fuente de pagos pendientes. No sumar pagos en otro lugar: ahí se evita el doble descuento.
- Las mensualidades MSI y las fechas recurrentes se calculan; solo se guardan el plan, la regla y sus excepciones. El id `regla:fecha` impide duplicados.
- Un plan o una ocurrencia dependen de su movimiento: si se borra, dejan de contar.
- Presupuesto usa mensualidades; reportes usan la compra completa.
- Metas: apartar no es un movimiento. Solo lo apartado en efectivo o débito reduce el disponible; completar la meta lo libera.
- Un préstamo se descuenta por su transferencia recurrente o por su pago mínimo (`loanDues`), nunca ambos.
- El turno guarda su tarifa y extra. Los periodos de pago se calculan desde la regla ligada al trabajo.
- Ingreso conservador: 3 meses completos más bajos de los últimos 6; con menos de 3, monto manual.
- La proyección parte de `obligations()` y el gasto cotidiano excluye recurrentes ya presupuestados.
- CSV: un duplicado es mismo efecto en la cuenta y fecha a 3 días o menos; cada movimiento cubre una fila. Un abono a tarjeta nunca se adivina: la persona elige pago o reembolso.
- Deshacer una importación manda sus movimientos a la papelera. Editar uno conserva su `importId`.
- El patrimonio es solo el de hoy: no reconstruir el pasado con el tipo de cambio actual.
- Vales: siempre aparte del dinero disponible y de los totales de gasto.
- MSI: mensualidad hacia abajo, sobrante en la última; el crédito se reduce por la compra completa.
- Si el mes no tiene el día programado, usar el último. Ningún pago se descuenta dos veces.

## Al cambiar datos

Nunca editar una versión publicada de Dexie. Subir `SCHEMA_VERSION`, agregar otra `version()` con `upgrade`, migrar también respaldos viejos en `parseBackup` y probar con datos de la versión previa (`src/db/fixtures/`). Antes de cambiar el esquema, generar el respaldo de muestra con el código vigente.

## Otras reglas

- Sin red externa, telemetría ni backend. La política de seguridad del build lo bloquea y las E2E lo comprueban.
- Nunca pedir ni guardar números de tarjeta, NIP, CVV o contraseñas bancarias. El repositorio es público: no subir respaldos ni CSV.
- `maskCardNumbers` protege comercio, nota y nombre de archivo. Todo texto importado pasa por ahí.
- El cifrado del respaldo tiene versión (`cipher.ts`): cambiar sus parámetros exige seguir abriendo los anteriores.
- Sin botones falsos ni funciones simuladas.
- `@playwright/test` está fijo en 1.63.0 para coincidir con el Chromium del entorno.
