import 'fake-indexeddb/auto'
import { beforeEach, expect, it } from 'vitest'
import { accountBalance } from '../domain/balances'
import { parseBackup, serializeBackup } from '../domain/backup'
import { buildTransaction, emptyDraft, type Draft } from '../domain/draft'
import type { Account } from '../domain/schema'
import { db } from './db'
import { loadDemo, removeDemo } from './demo'
import * as repo from './repo'

const today = '2026-12-15'
const newAccount = (id: string, over: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type: 'debit',
  currency: 'MXN',
  openingMinor: 100_000,
  openingDate: '2026-12-01',
  color: 'azul',
  archivedAt: null,
  isDemo: false,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...over,
})

async function add(id: string, over: Partial<Draft> = {}, tags: string[] = []) {
  const result = buildTransaction(
    { ...emptyDraft(today, 'banco'), amountText: '100', ...over },
    {
      accounts: await db.accounts.toArray(),
      categories: await db.categories.toArray(),
      now: '2026-12-15T18:00:00.000Z',
    },
    { id, tagIds: [] },
  )
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  await repo.saveTransaction(result.value, tags)
}
const balance = async (id: string) => {
  const account = await db.accounts.get(id)
  if (!account) throw new Error(id)
  return accountBalance(account, await db.transactions.toArray(), today)
}

beforeEach(async () => {
  await repo.wipeAll()
  await repo.saveAccount(newAccount('banco'))
  await repo.saveAccount(newAccount('dolares', { currency: 'USD' }))
})

it('inicia con categorías y guardar dos veces el mismo movimiento no lo duplica', async () => {
  expect(await db.categories.count()).toBeGreaterThan(10)
  await add('a')
  await add('a')
  expect(await db.transactions.count()).toBe(1)
  expect(await balance('banco')).toBe(90_000)
  expect((await repo.getSettings()).lastAccountId).toBe('banco')
})

it('reutiliza etiquetas sin distinguir mayúsculas', async () => {
  await add('a', {}, ['Viaje'])
  await add('b', {}, ['viaje', 'Trabajo'])
  expect(await db.tags.count()).toBe(2)
})

it('borrar se puede deshacer', async () => {
  await add('a')
  await repo.deleteTransactions(['a'])
  expect(await balance('banco')).toBe(100_000)
  await repo.restoreTransactions(['a'])
  expect(await balance('banco')).toBe(90_000)
})

it('conciliar crea un ajuste por la diferencia exacta', async () => {
  await add('a')
  expect(await repo.reconcile('banco', 88_555, today)).toBe(-1_445)
  expect(await balance('banco')).toBe(88_555)
  expect(await repo.reconcile('banco', 88_555, today)).toBe(0)
  expect(await db.transactions.count()).toBe(2)
})

it('la edición múltiple omite lo que no corresponde', async () => {
  await add('gasto')
  await add('ingreso', { kind: 'income' })
  const changed = await repo.setCategory(['gasto', 'ingreso'], 'cat-comida')
  expect(changed).toBe(1)
  expect(await db.transactions.get('gasto')).toMatchObject({
    splits: [{ categoryId: 'cat-comida', amountMinor: 10_000 }],
  })
})

it('no cambia la moneda ni borra una cuenta con movimientos', async () => {
  await add('a')
  await expect(repo.saveAccount(newAccount('banco', { currency: 'USD' }))).rejects.toThrow('moneda')
  await expect(repo.deleteAccount('banco')).rejects.toThrow('movimientos')
  await repo.deleteAccount('dolares')
  expect(await db.accounts.count()).toBe(1)
})

it('guardar en USD recuerda el tipo de cambio sin tocar operaciones previas', async () => {
  await add('a', { accountId: 'dolares', currency: 'USD', rateText: '17' })
  await add('b', { accountId: 'dolares', currency: 'USD', rateText: '18', date: '2026-12-16' })
  expect(await db.transactions.get('a')).toMatchObject({ rateMicros: 17_000_000, mxnMinor: 170_000 })
  expect(await db.fxRates.count()).toBe(2)
})

it('respaldar, borrar todo y restaurar deja los datos idénticos', async () => {
  await add('a', {}, ['Viaje'])
  await add('b', { accountId: 'dolares', currency: 'USD', rateText: '17.25' })
  await add('c')
  await repo.deleteTransactions(['c'])
  const before = await repo.readAll()
  const text = serializeBackup(before, '2026-12-15T18:00:00.000Z')
  await repo.wipeAll()
  expect(await db.accounts.count()).toBe(0)
  const parsed = parseBackup(text)
  if (!parsed.ok) throw new Error(parsed.error)
  await repo.replaceAll(parsed.data)
  expect(await repo.readAll()).toEqual(before)
})

it('rechaza respaldos dañados, ajenos, futuros o con referencias rotas', async () => {
  await add('a')
  const data = await repo.readAll()
  const text = serializeBackup(data, '2026-12-15T18:00:00.000Z')
  const change = (edit: (raw: ReturnType<typeof JSON.parse>) => void) => {
    const raw = JSON.parse(text)
    edit(raw)
    const result = parseBackup(JSON.stringify(raw))
    return result.ok ? '' : result.error
  }
  expect(parseBackup(text.slice(0, 200)).ok).toBe(false)
  expect(parseBackup('{"hola":1}')).toMatchObject({ error: expect.stringContaining('no es un respaldo') })
  expect(change((r) => (r.schemaVersion = 99))).toContain('versión más nueva')
  expect(change((r) => (r.data.transactions[0].amountMinor = 10.5))).toContain('dañados')
  expect(change((r) => (r.data.accounts = []))).toContain('cuenta que no existe')
  expect(change((r) => r.data.transactions.push(r.data.transactions[0]))).toContain('repetidos')
})

it('si el reemplazo falla, los datos actuales quedan intactos', async () => {
  await add('a')
  const before = await repo.readAll()
  const twice = [...before.accounts, ...before.accounts]
  await expect(repo.replaceAll({ ...before, accounts: twice })).rejects.toThrow()
  expect(await repo.readAll()).toEqual(before)
})

it('los datos de ejemplo se borran sin tocar los reales', async () => {
  await expect(loadDemo(today)).rejects.toThrow('cuentas')
  await repo.wipeAll()
  await loadDemo(today)
  const demo = await repo.readAll()
  expect(parseBackup(serializeBackup(demo, '2026-12-15T18:00:00.000Z')).ok).toBe(true)
  expect(demo.transactions.length).toBeGreaterThan(20)
  await repo.saveAccount(newAccount('banco'))
  await add('real')
  await removeDemo()
  expect((await db.transactions.toArray()).map((t) => t.id)).toEqual(['real'])
  expect((await db.accounts.toArray()).map((a) => a.id)).toEqual(['banco'])
  expect(await db.fxRates.count()).toBe(0)
})
