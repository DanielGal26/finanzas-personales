import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const go = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name }).click()
const register = (page: Page) => page.getByRole('button', { name: 'Registrar', exact: true }).click()
const save = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click()

async function createAccount(page: Page, name: string, type: string, balance: string, currency = 'MXN') {
  await go(page, 'Cuentas')
  await page.getByRole('button', { name: 'Nueva cuenta' }).click()
  await page.getByLabel('Nombre').fill(name)
  await page.getByLabel('Tipo').selectOption({ label: type })
  await page.getByLabel('Moneda').selectOption(currency)
  await page.getByLabel(type === 'Tarjeta de crédito' ? 'Cuánto debes' : 'Saldo inicial').fill(balance)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

const problems = new WeakMap<Page, string[]>()
test.beforeEach(async ({ page }) => {
  const list: string[] = []
  problems.set(page, list)
  page.on('pageerror', (e) => list.push(e.message))
  page.on('console', (m) => m.type() === 'error' && list.push(m.text()))
  page.on('request', (r) => {
    if (!/^(http:\/\/localhost:4173|data:|blob:)/.test(r.url())) list.push(`Red externa: ${r.url()}`)
  })
  await page.goto('/')
})
test.afterEach(({ page }) => expect(problems.get(page)).toEqual([]))

test('registrar un gasto con doble toque crea uno solo y baja el saldo', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '1,000')
  await createAccount(page, 'Omonel', 'Vales', '500')
  await go(page, 'Inicio')
  await expect(page.getByTestId('liquid')).toHaveText('$1,000.00')

  await register(page)
  await expect(page.getByLabel('Monto en MXN')).toBeFocused()
  await page.keyboard.type('85.50')
  await page.getByRole('button', { name: 'Comida', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).dblclick()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByTestId('liquid')).toHaveText('$914.50')

  await go(page, 'Movimientos')
  await expect(page.getByText('1 movimiento · Ingresos $0.00 · Gastos $85.50')).toBeVisible()
  await page.reload()
  await expect(page.getByText('1 movimiento ·')).toBeVisible()
})

test('transferir y pagar tarjeta no cuentan como gasto', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '1000')
  await createAccount(page, 'Tarjeta', 'Tarjeta de crédito', '400')
  await go(page, 'Inicio')
  await register(page)
  await page.getByRole('button', { name: 'Transferir' }).click()
  await page.getByLabel('Monto en MXN').fill('400')
  await page.getByLabel('De', { exact: true }).selectOption({ label: 'Banco' })
  await save(page)
  await expect(page.getByText('Elige la cuenta destino.')).toBeVisible()
  await page.getByLabel('A', { exact: true }).selectOption({ label: 'Tarjeta' })
  await save(page)
  await expect(page.getByTestId('liquid')).toHaveText('$600.00')
  await expect(page.getByText('Todavía no hay gastos este mes.')).toBeVisible()
  await go(page, 'Cuentas')
  await page.getByRole('link', { name: /Tarjeta/ }).click()
  await expect(page.getByTestId('balance')).toHaveText('$0.00')
})

test('dividir, editar, borrar y deshacer', async ({ page }) => {
  await createAccount(page, 'Cartera', 'Efectivo', '500')
  await register(page)
  await page.getByLabel('Monto en MXN').fill('100')
  await page.getByLabel('Comercio o concepto').fill('Súper')
  await page.getByText('Más opciones').click()
  await page.getByRole('button', { name: 'Dividir entre categorías' }).click()
  await page.getByLabel('Categoría de la parte 1').selectOption({ label: 'Despensa' })
  await page.getByLabel('Monto de la parte 1').fill('70')
  await page.getByLabel('Categoría de la parte 2').selectOption({ label: 'Salud' })
  await page.getByLabel('Monto de la parte 2').fill('20')
  await save(page)
  await expect(page.getByText('Faltan 10.00 por repartir.')).toBeVisible()
  await page.getByLabel('Monto de la parte 2').fill('30')
  await page.getByLabel('Etiquetas').fill('mensual')
  await save(page)

  await go(page, 'Movimientos')
  const row = page.getByRole('button', { name: /Súper/ })
  await expect(row).toContainText('Despensa + Salud')
  await expect(row).toContainText('#mensual')
  await row.click()
  await page.getByLabel('Comercio o concepto').fill('Mercado')
  await save(page)
  await page.getByRole('button', { name: /Mercado/ }).click()
  await page.getByRole('button', { name: 'Borrar movimiento' }).click()
  await expect(page.getByText('Aún no hay movimientos')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('button', { name: /Mercado/ })).toBeVisible()
})

test('gasto en dólares, conciliación y edición múltiple', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '1000')
  await register(page)
  await page.getByLabel('Monto en MXN').fill('10')
  await page.getByText('Más opciones').click()
  await page.getByLabel('Moneda del monto').selectOption('USD')
  await save(page)
  await expect(page.getByText('Escribe cuántos pesos vale 1 dólar')).toBeVisible()
  await page.getByLabel('Pesos por 1 dólar').fill('17.25')
  await save(page)
  await expect(page.getByRole('dialog')).toBeHidden()

  await page.getByRole('link', { name: /Banco/ }).click()
  await expect(page.getByTestId('balance')).toHaveText('$827.50')
  await page.getByRole('button', { name: 'Conciliar' }).click()
  await page.getByLabel('Saldo real de hoy').fill('800')
  await page.getByRole('dialog').getByRole('button', { name: 'Conciliar' }).click()
  await expect(page.getByTestId('balance')).toHaveText('$800.00')

  await go(page, 'Movimientos')
  await page.getByRole('button', { name: 'Seleccionar' }).click()
  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  await page.getByRole('button', { name: 'Categoría', exact: true }).click()
  await page.getByLabel('Nueva categoría').selectOption({ label: 'Suscripciones' })
  await page.getByRole('button', { name: 'Aplicar a 2 movimientos' }).click()
  await expect(page.getByText(/Categoría cambiada en 1 movimiento; 1 sin cambio/)).toBeVisible()
  await expect(page.getByRole('button', { name: /Suscripciones/ })).toBeVisible()
})

test('respaldar, borrar todo y restaurar', async ({ page }) => {
  await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click()
  const liquid = await page.getByTestId('liquid').textContent()
  await go(page, 'Ajustes')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar respaldo' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toMatch(/^finanzas-respaldo-\d{4}-\d{2}-\d{2}\.json$/)
  const text = await readFile(await download.path(), 'utf8')

  await page.getByRole('button', { name: 'Borrar todos mis datos' }).click()
  const wipe = page.getByRole('button', { name: 'Borrar todo', exact: true })
  await expect(wipe).toBeDisabled()
  await page.getByLabel('Escribe BORRAR para confirmar').fill('borrar')
  await wipe.click()
  await go(page, 'Inicio')
  await expect(page.getByText('Empieza con el dinero que tienes hoy')).toBeVisible()

  await go(page, 'Ajustes')
  const file = page.getByLabel('Archivo de respaldo')
  const upload = (content: string) =>
    file.setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer: Buffer.from(content) })
  await upload(text.slice(0, 500))
  await expect(page.getByRole('alert')).toContainText('Tus datos actuales no cambiaron')
  await upload(text)
  await expect(page.getByRole('dialog')).toContainText(liquid ?? 'x')
  await page.getByRole('button', { name: 'Reemplazar mis datos' }).click()
  await go(page, 'Inicio')
  await expect(page.getByTestId('liquid')).toHaveText(liquid ?? 'x')

  await page.getByRole('button', { name: 'Borrar ejemplo' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar ejemplo' }).click()
  await expect(page.getByText('Empieza con el dinero que tienes hoy')).toBeVisible()
})

for (const colorScheme of ['light', 'dark'] as const)
  test(`accesibilidad y ancho en modo ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme })
    await page.getByRole('button', { name: 'Ver con datos de ejemplo' }).click()
    const check = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.map((v) => `${where}: ${v.id} ${v.nodes[0]?.html}`)).toEqual([])
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, `${where} se desborda`).toBeLessThanOrEqual(0)
    }
    await expect(page.getByTestId('liquid')).toBeVisible()
    await check('Inicio')
    for (const name of ['Movimientos', 'Cuentas', 'Ajustes']) {
      await go(page, name)
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
      await check(name)
    }
    await register(page)
    await page.getByText('Más opciones').click()
    await check('Registrar')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  })
