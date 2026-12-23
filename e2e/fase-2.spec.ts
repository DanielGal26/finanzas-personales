import { expect, test, type Page } from '@playwright/test'
import { createAccount, go, guardPages, register, save } from './helpers'

test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-23T12:00:00-06:00')))
guardPages()

async function createCard(page: Page, debt: string) {
  await go(page, 'Cuentas')
  await page.getByRole('button', { name: 'Nueva cuenta' }).click()
  await page.getByLabel('Nombre').fill('Tarjeta')
  await page.getByLabel('Tipo').selectOption({ label: 'Tarjeta de crédito' })
  await page.getByLabel('Cuánto debes').fill(debt)
  await page.getByLabel('A la fecha').fill('2026-12-01')
  await page.getByLabel('Límite de crédito').fill('20000')
  await page.getByLabel('Día de corte').fill('15')
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}
const openCard = async (page: Page) => {
  await go(page, 'Cuentas')
  await page.getByRole('main').getByRole('link', { name: /^Tarjeta/ }).click()
}

test('comprar a MSI y pagar la tarjeta', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '10000')
  await createCard(page, '1500')
  await go(page, 'Inicio')
  await expect(page.getByTestId('spendable')).toHaveText('$8,500.00')

  await register(page)
  await page.getByLabel('Monto en MXN').fill('10000')
  await page.getByLabel('Pagué con').selectOption({ label: 'Tarjeta' })
  await page.getByLabel('Fecha').fill('2026-12-10')
  await page.getByLabel('Meses sin intereses').selectOption('12')
  await page.getByLabel('Comercio o concepto').fill('Laptop')
  await save(page)
  await expect(page.getByTestId('spendable')).toHaveText('$7,666.67')

  await openCard(page)
  await expect(page.getByTestId('payable')).toHaveText('$2,333.33')
  await expect(page.getByTestId('credit')).toHaveText('$8,500.00')
  await expect(page.getByRole('button', { name: /Laptop.*Sigue la 2 de 12/ })).toContainText('$9,166.67')

  await page.getByRole('button', { name: 'Registrar pago' }).click()
  await expect(page.getByLabel('Monto en MXN')).toHaveValue('2333.33')
  await save(page)
  await expect(page.getByTestId('payable')).toHaveText('$0.00')
  await expect(page.getByTestId('credit')).toHaveText('$10,833.33')
  await go(page, 'Inicio')
  // Pagar no cambia lo disponible: ya estaba descontado.
  await expect(page.getByTestId('spendable')).toHaveText('$7,666.67')
})

test('la cifra del banco sustituye a la calculada', async ({ page }) => {
  await createCard(page, '1500')
  await openCard(page)
  await page.getByRole('button', { name: 'Capturar cifra del banco' }).click()
  await page.getByRole('textbox', { name: 'Pago para no generar intereses' }).fill('1480.50')
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByTestId('payable')).toHaveText('$1,480.50')
  await expect(page.getByText(/La app calculaba/)).toBeVisible()
})

test('recurrentes: día de pago, registrar, omitir y deshacer', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '10000')
  await go(page, 'Plan')
  await page.getByRole('button', { name: 'Agregar mi ingreso' }).click()
  await page.getByLabel('Monto en MXN').fill('5000')
  await page.getByLabel('Nombre').fill('Nómina')
  await page.getByLabel('Se repite').selectOption({ label: 'Cada semana' })
  await page.getByLabel('Próxima fecha').fill('2026-12-31')
  await save(page)
  for (const [name, amount, date] of [
    ['Renta', '4500', '2026-12-28'],
    ['Gimnasio', '600', '2027-01-02'],
  ] as const) {
    await page.getByRole('button', { name: 'Nuevo recurrente' }).click()
    await page.getByLabel('Monto en MXN').fill(amount)
    await page.getByLabel('Nombre').fill(name)
    await page.getByLabel('Próxima fecha').fill(date)
    await save(page)
    await expect(page.getByRole('dialog')).toBeHidden()
  }
  await go(page, 'Inicio')
  await expect(page.getByText('hasta tu próximo ingreso, jue 31 de dic (8 días)')).toBeVisible()
  await expect(page.getByTestId('spendable')).toHaveText('$5,500.00')

  const rent = page.getByRole('list', { name: 'Próximos pagos' }).getByRole('button', { name: /Renta/ })
  await rent.click()
  await page.getByRole('button', { name: 'Omitir esta vez' }).click()
  await expect(page.getByTestId('spendable')).toHaveText('$10,000.00')
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByTestId('spendable')).toHaveText('$5,500.00')

  await rent.click()
  await page.getByRole('button', { name: 'Registrar pago' }).click()
  await page.getByLabel('Monto en MXN').fill('4600')
  await page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).dblclick()
  await expect(page.getByTestId('spendable')).toHaveText('$5,400.00')
  await expect(rent).toHaveCount(0)
  await go(page, 'Movimientos')
  await expect(page.getByText('1 movimiento ·')).toBeVisible()

  // Al borrar el pago, la fecha vuelve a estar pendiente.
  await page.getByRole('button', { name: /Renta/ }).click()
  await page.getByRole('button', { name: 'Borrar movimiento' }).click()
  await go(page, 'Inicio')
  await expect(rent).toBeVisible()
  await expect(page.getByTestId('spendable')).toHaveText('$5,500.00')
})

test('presupuesto: avisa al 80 % y al 100 %', async ({ page }) => {
  await createAccount(page, 'Banco', 'Débito', '10000')
  await go(page, 'Plan')
  await page.getByRole('link', { name: 'Presupuestos' }).click()
  await page.getByRole('button', { name: 'Nuevo presupuesto' }).click()
  await page.getByLabel('Categoría').selectOption({ label: 'Comida' })
  await page.getByLabel('Monto mensual').fill('1000')
  await save(page)
  const spend = async (amount: string) => {
    await register(page)
    await page.getByLabel('Monto en MXN').fill(amount)
    await page.getByRole('button', { name: 'Comida', exact: true }).click()
    await save(page)
  }
  await spend('799')
  await expect(page.getByText(/^79 % ·/)).toBeVisible()
  await spend('1')
  await expect(page.getByText('Comida va al 80 % de su presupuesto.')).toBeVisible()
  await spend('250')
  await expect(page.getByText('Comida va al 105 % de su presupuesto.')).toBeVisible()
  await expect(page.getByText('Te pasaste por $50.00')).toBeVisible()
  await go(page, 'Inicio')
  await expect(page.getByText('Te pasaste por $50.00')).toBeVisible()
})
