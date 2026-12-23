# Finanzas personales

App web para saber cuánto dinero tienes, registrar gastos en segundos y ver en qué se va. Todo se guarda en tu dispositivo: no hay cuentas, servidor ni rastreo.

**Estado: Fase 2 de 4.** Incluye cuentas, movimientos, dólares, vales, tarjetas, meses sin intereses, recurrentes, presupuestos, "Disponible para gastar" y respaldo. Faltan ingreso variable, metas, deudas y proyecciones (Fase 3); CSV, reportes, cifrado y uso sin internet (Fase 4).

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
7. Si el saldo no coincide con tu banco, abre la cuenta y toca **Conciliar**.

¿Quieres verla antes con datos? En la pantalla inicial elige **Ver con datos de ejemplo**. Se borran desde el aviso superior.

### Cómo se calcula "Disponible para gastar"

Efectivo + débito − pagos pendientes hasta tu próximo ingreso. Sin día de pago usa 15 días. No incluye vales, ahorro ni crédito. Toca **De dónde sale** para ver cada parte.

Lo que cargas a la tarjeta se descuenta en la fecha límite de su pago, no antes. Por eso Inicio muestra también cuánto debes en tarjetas.

## Respaldar

Tus datos viven solo en el navegador donde los capturas. Si borras los datos del sitio, cambias de dispositivo o de dirección, solo un respaldo los recupera.

- **Ajustes → Descargar respaldo** genera un archivo JSON. Guárdalo fuera del dispositivo.
- **Ajustes → Restaurar** valida el archivo y compara antes de reemplazar.

El archivo todavía no está cifrado: cualquiera que lo abra puede leerlo. No lo subas a este repositorio, que es público.

## Publicar

`npm run build` genera una carpeta `dist/` que funciona en cualquier hospedaje estático con HTTPS. En Cloudflare Pages, conecta el repositorio con el comando `npm run build` y la carpeta de salida `dist`.

Elige una dirección definitiva antes de capturar datos reales. Las direcciones de vista previa guardan datos por separado.

## Verificar

```bash
npx playwright install chromium
npm run check
```
