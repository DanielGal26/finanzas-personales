import { expect, test, type Page } from '@playwright/test'

export async function go(page: Page, name: string) {
  const nav = page.getByRole('navigation', { name: 'Principal' })
  // En celular, Ajustes se abre desde Inicio.
  if (name === 'Ajustes' && !(await nav.getByRole('link', { name }).isVisible())) {
    await nav.getByRole('link', { name: 'Inicio' }).click()
    await page.getByRole('main').getByRole('link', { name: /Ajustes/ }).click()
  } else await nav.getByRole('link', { name }).click()
}
export const register = (page: Page) => page.getByRole('button', { name: 'Registrar', exact: true }).click()
export const save = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Guardar' }).click()

export async function createAccount(page: Page, name: string, type: string, balance: string, currency = 'MXN') {
  await go(page, 'Cuentas')
  await page.getByRole('button', { name: 'Nueva cuenta' }).click()
  await page.getByLabel('Nombre').fill(name)
  await page.getByLabel('Tipo').selectOption({ label: type })
  await page.getByLabel('Moneda').selectOption(currency)
  await page.getByLabel(type === 'Tarjeta de crédito' ? 'Cuánto debes' : 'Saldo inicial').fill(balance)
  await page.getByRole('button', { name: 'Crear cuenta' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
}

/** Abre la app y falla si hay errores de consola o tráfico a otros servidores. */
export function guardPages() {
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
}
