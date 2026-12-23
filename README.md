# Finanzas personales

App web para saber cuánto dinero tienes, registrar gastos en segundos y ver en qué se va. Todo se guarda en tu dispositivo: no hay cuentas, servidor ni rastreo.

Funciona sin internet después de abrirla una vez y se puede instalar en el celular.

## Instalar

Necesitas [Node.js](https://nodejs.org) 22 o posterior.

```bash
git clone https://github.com/DanielGal26/finanzas-personales.git
cd finanzas-personales
npm install
npm run dev
```

Abre la dirección que aparece en la terminal. Para probar en tu celular conectado al mismo wifi, usa `npm run dev -- --host` y abre la dirección "Network". Los datos que captures ahí pertenecen a esa dirección.

## Usar

1. En **Cuentas**, crea cada una con su saldo de hoy. Los vales son una cuenta aparte y nunca suman al dinero disponible.
2. Toca **＋**, escribe el monto, elige categoría y guarda. "Más opciones" tiene dólares, división, etiquetas y nota.
3. En **Plan → Pagos**, agrega tu día de pago, renta, servicios y suscripciones. Con eso Inicio calcula cuánto puedes gastar hasta tu próximo ingreso.
4. En cada tarjeta captura límite, día de corte y fecha límite. Al comprar con ella puedes elegir meses sin intereses.
5. Para pagar una tarjeta, ábrela y toca **Registrar pago**. No cuenta como gasto: la compra ya contó.
6. En **Plan → Presupuestos**, pon un monto por categoría. Avisa al 80 % y al 100 %.
7. En **Plan → Ingresos**, escribe lo que ganas en un mes bajo. Con 3 meses completos la app lo calcula. Si trabajas por turnos, agrega tu trabajo y regístralos para comparar lo estimado con lo recibido.
8. En **Plan → Metas**, aparta dinero. No cambia de cuenta, pero deja de contar como disponible.
9. En **Plan → Deudas**, compara bola de nieve contra avalancha. Antes captura la tasa y el pago mínimo en cada tarjeta o préstamo.
10. **Plan → Proyección** muestra tu saldo a 30, 60 y 90 días y avisa si quedará negativo.
11. En **Reportes** (en celular, desde Inicio) compara meses, categorías, tasa de ahorro y patrimonio neto. Toca una cifra para ver sus movimientos.
12. En **Ajustes → Reglas de categoría**, escribe por ejemplo "OXXO" → Tienda. Se aplica al registrar y al importar.
13. Si el saldo no coincide con tu banco, abre la cuenta y toca **Conciliar**.

¿Quieres verla antes con datos? En la pantalla inicial elige **Ver con datos de ejemplo**. Se borran desde el aviso superior.

### Importar y exportar CSV

1. Descarga los movimientos de tu banco en CSV. Si es un archivo de Excel, guárdalo primero como CSV.
2. En **Ajustes → Importar CSV**, elige la cuenta y el archivo.
3. Revisa las columnas y la vista previa. Lo que parece ya registrado viene sin marcar.
4. Los pagos de tarjeta, retiros y traspasos cámbialos de "Gasto" a **Transferencia**, para no contarlos doble.
5. Importa. Si algo salió mal, usa **Deshacer** en el aviso o en la misma pantalla.

Para exportar, filtra lo que quieras en **Movimientos** y toca **Exportar CSV**. Ese archivo no sustituye al respaldo: no incluye cuentas, metas ni presupuestos.

### Cómo se calcula "Disponible para gastar"

Efectivo + débito − apartado para metas en esas cuentas − pagos pendientes hasta tu próximo ingreso. Sin día de pago usa 15 días. No incluye vales, ahorro ni crédito. Toca **De dónde sale** para ver cada parte.

Lo que cargas a la tarjeta se descuenta en la fecha límite de su pago, no antes. Por eso Inicio muestra también cuánto debes en tarjetas.

## Respaldar

Tus datos viven solo en el navegador donde los capturas. Si borras los datos del sitio, cambias de dispositivo o de dirección, solo un respaldo los recupera. La app te lo recuerda cada 14 días.

- **Ajustes → Descargar respaldo** genera un archivo JSON. Guárdalo fuera del dispositivo.
- **Cifrar con contraseña** lo protege con AES-256. Si olvidas la contraseña, nadie puede recuperar ese archivo.
- **Ajustes → Restaurar** valida el archivo y compara antes de reemplazar.

Nunca subas un respaldo ni un CSV a este repositorio: es público.

## Publicar

`npm run build` genera una carpeta `dist/` que funciona en cualquier hospedaje estático con HTTPS. Sin HTTPS no hay instalación, cifrado ni uso sin internet.

En [Cloudflare Pages](https://pages.cloudflare.com):

1. Crea un proyecto y conecta este repositorio.
2. Comando de compilación: `npm run build`. Carpeta de salida: `dist`.
3. Publica y abre la dirección `https://….pages.dev` en tu celular.

Elige una dirección definitiva antes de capturar datos reales: cada dirección guarda los suyos por separado, incluidas las de vista previa. Cualquiera puede abrir la página, pero solo verá una app vacía.

### Instalar en el celular

- **Android (Chrome):** Ajustes → **Instalar app**, o el menú del navegador.
- **iPhone (Safari):** Compartir → **Agregar a inicio**. La app instalada guarda sus datos aparte de Safari: instálala antes de capturar, o pásalos con un respaldo.

Cuando publiques una versión nueva, la app avisa y te deja actualizar. Tus datos se conservan.

## Verificar

```bash
npx playwright install chromium
npm run check
```
