# Plan · Fase 4

Diseño: [`../diseno.md`](../diseno.md). Entrega: CSV, reglas, reportes, cifrado, instalación, uso sin internet y README final.

1. **Esquema v4** (`categoryRules`, `imports`, `importId` en cada movimiento) con migración de Dexie y de respaldos v1 a v3.
2. **Dominio**: `csv.ts` (leer, mapear, duplicados, exportar), `rules.ts`, `overview.ts` (meses, categorías, patrimonio), `cipher.ts`, `text.ts`.
3. **Interfaz**: Ajustes → Importar CSV y Reglas; Reportes; respaldo con contraseña; instalar y actualizar.
4. **Sin internet**: `sw.js` generado al compilar con la lista exacta de archivos.
5. **E2E**: importar y deshacer, reglas, reportes, respaldo cifrado, abrir sin internet.

## Decisiones de esta fase

- **Sin `vite-plugin-pwa`**: su dependencia `workbox-build` tenía avisos de seguridad abiertos. El service worker propio son unas 40 líneas.
- **Duplicados**: mismo efecto en la cuenta (monto con signo) y fecha a 3 días o menos. Cada movimiento guardado empareja una sola fila, primero por fecha exacta. Se muestran sin marcar y la persona decide.
- **Pagos de tarjeta y transferencias en un CSV**: cada fila puede registrarse como transferencia con otra cuenta. Un abono a tarjeta obliga a elegir entre pago y reembolso: adivinar falsearía el gasto.
- **Deshacer una importación** manda sus movimientos a la papelera; así también se puede deshacer el deshacer.
- **Reglas**: gana el texto más largo. Se aplican al importar y al escribir el comercio, sin cambiar una categoría elegida a mano.
- **Números de tarjeta**: los bancos los incluyen en la descripción. Se guardan solo los últimos 4 dígitos, también al capturar a mano.
- **Reportes**: el mes en curso se compara contra los mismos días del anterior. El patrimonio es el de hoy; no se reconstruye el pasado, porque faltaría el tipo de cambio de entonces.
- **Cifrado**: sin contraseña no hay recuperación. Contraseña incorrecta y archivo alterado dan el mismo mensaje, porque AES-GCM no permite distinguirlos.

## Casos fáciles de pasar por alto (cada uno con prueba)

1. Archivo en Windows-1252, con renglones de título antes de los encabezados.
2. Dos compras idénticas el mismo día: ambas se importan; si una ya existía, solo una se marca.
3. Pago de tarjeta ya registrado como transferencia: se detecta desde el CSV de cualquiera de las dos cuentas.
4. Editar un movimiento importado conserva su lote.
5. Texto que empieza con `=`, `+`, `-` o `@` no se vuelve fórmula al abrir el CSV en Excel.
