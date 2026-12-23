import AxeBuilder from '@axe-core/playwright'
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { createAccount, go, guardPages, register, save } from './helpers'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-23T12:00:00-06:00')))
guardPages()

const closeToast = (page: Page) => page.getByRole('button', { name: 'Cerrar aviso' }).click()
async function openCsv(page: Page, account: string, content: string | Buffer, name = 'banco.csv') {
  await go(page, 'Ajustes')
  await page.getByRole('main').getByRole('link', { name: 'Importar CSV' }).click()
  await page.getByLabel('¿De qué cuenta es?').selectOption({ label: account })
  await page.getByLabel('Archivo CSV').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(content as string) })
}
async function addRule(page: Page, text: string, category: string) {
  await go(page, 'Ajustes')
  await page.getByRole('button', { name: 'Nueva regla' }).click()
  await page.getByLabel('Si el comercio contiene').fill(text)
  await page.getByLabel('Usar la categoría').selectOption({ label: category })
  await save(page)
  await expect(page.getByRole('dialog')).toBeHidden()
}

test('importar CSV: columnas, regla, duplicado, transferencia y deshacer', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '10000')
  await createAccount(page, 'Cartera', 'Efectivo', '0')
  await addRule(page, 'oxxo', 'Tienda')
  await register(page)
  await page.getByLabel('Monto en MXN').fill('200')
  await page.getByLabel('Pagué con').selectOption({ label: 'Banco' })
  await page.getByLabel('Comercio o concepto (opcional)').fill('Cine')
  await save(page)

  const latin1 = Buffer.from(
    'Banco Ejemplo\nFecha,Descripción,Cargo,Abono\n23/12/2026,OXXO REFORMA,85.50,\n23/12/2026,CINE CENTRO,200.00,\n' +
      '23/12/2026,RETIRO CAJERO,"1,000.00",\n23/12/2026,DEPÓSITO,,"2,500.00"\nTOTAL,,,\n',
    'latin1',
  )
  await openCsv(page, 'Banco', latin1)
  await expect(page.getByText('3 de 4')).toBeVisible()
  await expect(page.getByText(/Parece ya registrado: Cine/)).toBeVisible()
  await expect(page.getByText('1 fila omitida')).toBeVisible()
  await expect(page.getByLabel('Categoría de OXXO REFORMA')).toHaveValue('cat-tienda')
  await expect(page.getByLabel('Qué es DEPÓSITO')).toHaveValue('income')
  await page.getByLabel('Qué es RETIRO CAJERO').selectOption({ label: 'Transferencia a Cartera' })
  await page.getByRole('button', { name: 'Importar 3 movimientos' }).dblclick()
  await expect(page.getByText('3 movimientos importados')).toBeVisible()
  await go(page, 'Cuentas')
  // 10,000 − 200 − 85.50 − 1,000 + 2,500
  await expect(page.getByRole('main').getByRole('link', { name: /^Banco/ })).toContainText('$11,214.50')
  await expect(page.getByRole('main').getByRole('link', { name: /^Cartera/ })).toContainText('$1,000.00')

  // El mismo archivo otra vez: todo aparece como registrado.
  await openCsv(page, 'Banco', latin1)
  await expect(page.getByText('0 de 4')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Importar 0 movimientos' })).toBeDisabled()

  await go(page, 'Ajustes')
  await page.getByRole('main').getByRole('link', { name: 'Importar CSV' }).click()
  await page.getByRole('button', { name: /Deshacer importación de banco.csv/ }).click()
  await expect(page.getByText('3 movimientos enviados a la papelera')).toBeVisible()
  await go(page, 'Cuentas')
  await expect(page.getByRole('main').getByRole('link', { name: /^Banco/ })).toContainText('$9,800.00')
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('main').getByRole('link', { name: /^Banco/ })).toContainText('$11,214.50')
})

test('CSV de tarjeta: obliga a decidir qué es un abono y oculta números de tarjeta', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '5000')
  await createAccount(page, 'Tarjeta', 'Tarjeta de crédito', '300')
  await openCsv(page, 'Tarjeta', 'hola')
  await expect(page.getByRole('alert')).toContainText('No encontré movimientos')
  // Número de prueba público.
  await openCsv(page, 'Tarjeta', 'Fecha,Concepto,Importe\n23/12/2026,Ropa 4111111111111111,400\n23/12/2026,Cena,150\n23/12/2026,PAGO,-300\n')
  await expect(page.getByLabel('Signo del monto')).toHaveValue('positive')
  await expect(page.getByText('Ropa •••• 1111', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Importar 3 movimientos' }).click()
  await expect(page.getByRole('alert')).toContainText('Indica qué es el abono marcado')
  await page.getByLabel('Qué es PAGO').selectOption({ label: 'Pago desde Banco' })
  await page.getByRole('button', { name: 'Importar 3 movimientos' }).click()
  await go(page, 'Inicio')
  await expect(page.getByTestId('liquid')).toHaveText('$4,700.00')
  await go(page, 'Cuentas')
  await expect(page.getByRole('main').getByRole('link', { name: /^Tarjeta/ })).toContainText('$550.00')
})

test('reglas: sugieren al escribir y respetan lo elegido a mano', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '1000')
  await register(page)
  await page.getByLabel('Monto en MXN').fill('30')
  await page.getByLabel('Comercio o concepto (opcional)').fill('Oxxo Centro')
  await save(page)
  await closeToast(page)
  await addRule(page, 'OXXO', 'Tienda')
  await page.getByRole('button', { name: 'Aplicar a 1 movimiento sin categoría' }).click()
  await expect(page.getByText('Categoría asignada a 1 movimiento')).toBeVisible()

  await register(page)
  const category = page.getByLabel('Todas las categorías')
  await page.getByLabel('Comercio o concepto (opcional)').fill('oxxo norte')
  await expect(category).toHaveValue('cat-tienda')
  await page.getByLabel('Comercio o concepto (opcional)').fill('otro')
  await expect(category).toHaveValue('')
  await category.selectOption({ label: 'Comida' })
  await page.getByLabel('Comercio o concepto (opcional)').fill('oxxo')
  await expect(category).toHaveValue('cat-comida')
})

test('reportes: ahorro, patrimonio y CSV exportado', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '1000')
  await openCsv(page, 'Banco', 'Fecha,Concepto,Monto\n23/12/2026,Pago,4000\n23/12/2026,Súper,-1000\n')
  await page.getByRole('button', { name: 'Importar 2 movimientos' }).click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar CSV' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('finanzas-movimientos-2026-12-23.csv')
  const text = await readFile(await download.path(), 'utf8')
  expect(text).toContain('2026-12-23,Gasto,Banco,Súper,,-1000.00,MXN,-1000.00')

  await go(page, 'Inicio')
  await page.getByRole('link', { name: 'Ver reportes' }).click()
  await expect(page.getByTestId('savings-rate')).toHaveText(/^75\s?%$/)
  await expect(page.getByTestId('net-worth')).toHaveText('$4,000.00')
  await page.getByRole('link', { name: '-$1,000.00' }).click()
  await expect(page.getByRole('button', { name: /Súper/ })).toBeVisible()
})

test('respaldo cifrado: respaldar, borrar todo y restaurar', async ({ page }) => {
  await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click()
  const liquid = (await page.getByTestId('liquid').textContent()) ?? 'x'
  await go(page, 'Ajustes')
  await page.getByLabel('Cifrar con contraseña').check()
  await page.getByLabel('Contraseña del respaldo').fill('una frase larga')
  await page.getByLabel('Repite la contraseña').fill('otra')
  await page.getByRole('button', { name: 'Descargar respaldo' }).click()
  await expect(page.getByText('Las contraseñas no coinciden.')).toBeVisible()
  await page.getByLabel('Repite la contraseña').fill('una frase larga')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar respaldo' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('finanzas-respaldo-cifrado-2026-12-23.json')
  const path = await download.path()
  expect(await readFile(path, 'utf8')).not.toContain('Ejemplo')

  await closeToast(page)
  await page.getByRole('button', { name: 'Borrar todos mis datos' }).click()
  await page.getByLabel('Escribe BORRAR para confirmar').fill('BORRAR')
  await page.getByRole('button', { name: 'Borrar todo', exact: true }).click()
  await expect(page.getByText('Se borraron todos los datos')).toBeVisible()

  await page.getByLabel('Archivo de respaldo').setInputFiles(path)
  await page.getByLabel('Contraseña con la que lo cifraste').fill('incorrecta')
  await page.getByRole('button', { name: 'Abrir respaldo' }).click()
  await expect(page.getByText(/La contraseña no es correcta/)).toBeVisible()
  await page.getByLabel('Contraseña con la que lo cifraste').fill('una frase larga')
  await page.getByRole('button', { name: 'Abrir respaldo' }).click()
  await expect(page.getByRole('dialog')).toContainText(liquid)
  await page.getByRole('button', { name: 'Reemplazar mis datos' }).click()
  await go(page, 'Inicio')
  await expect(page.getByTestId('liquid')).toHaveText(liquid)
})

test('abre, registra y conserva datos sin internet', async ({ page, context }) => {
  await createAccount(page, 'Banco', 'Débito', '1000')
  await go(page, 'Ajustes')
  await expect(page.getByText('Lista para abrir sin internet.')).toBeVisible()
  await context.setOffline(true)
  await page.close()
  const offline = await context.newPage()
  await offline.goto('/')
  await register(offline)
  await offline.getByLabel('Monto en MXN').fill('100')
  await save(offline)
  await expect(offline.getByText('Gasto guardado: $100.00')).toBeVisible()
  await offline.reload()
  await expect(offline.getByTestId('liquid')).toHaveText('$900.00')
  // La gráfica está en un archivo aparte que nunca se había abierto.
  await offline.getByRole('link', { name: 'Ver reportes' }).click()
  await expect(offline.getByRole('application')).toBeVisible()
})

for (const theme of ['light', 'dark'] as const) {
  test(`accesibilidad y ancho de la Fase 4 en modo ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme })
    await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click()
    await expect(page.getByTestId('spendable')).toBeVisible()
    const check = async (name: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.map((v) => `${name}: ${v.id} ${v.nodes[0]?.html}`)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0)
    }
    await page.getByRole('link', { name: 'Ver reportes' }).click()
    await expect(page.getByRole('application')).toBeVisible()
    await check('Reportes')
    await go(page, 'Ajustes')
    await page.getByLabel('Cifrar con contraseña').check()
    await check('Ajustes')
    await openCsv(page, 'Tarjeta Ejemplo', 'Fecha,Concepto,Importe\n23/12/2026,Ropa,400\n22/12/2026,Cena,150\n23/12/2026,PAGO,-300\nTotal,,1\n')
    await expect(page.getByRole('heading', { name: 'Vista previa' })).toBeVisible()
    await check('Importar')
  })
}
