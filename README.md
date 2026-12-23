# Finanzas personales

App web para saber cuánto dinero tienes, registrar gastos en segundos y ver en qué se va. Todo se guarda en tu dispositivo: no hay cuentas, servidor ni rastreo.

**Estado: Fase 1 de 4.** Incluye cuentas, movimientos, dólares, vales, panel básico y respaldo. Faltan tarjetas y MSI, recurrentes y presupuestos (Fase 2); ingreso variable, metas, deudas y proyecciones (Fase 3); CSV, reportes, cifrado y uso sin internet (Fase 4).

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
3. Para pagar una tarjeta usa **Transferir**: la compra ya contó como gasto.
4. Si el saldo no coincide con tu banco, abre la cuenta y toca **Conciliar**.

¿Quieres verla antes con datos? En la pantalla inicial elige **Ver con datos de ejemplo**. Se borran desde el aviso superior.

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
