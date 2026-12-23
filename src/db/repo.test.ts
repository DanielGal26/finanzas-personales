import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { readFileSync } from 'node:fs'
import { beforeEach, expect, it } from 'vitest'
import { accountBalance } from '../domain/balances'
import { parseBackup, serializeBackup } from '../domain/backup'
import { guessMapping } from '../domain/csv'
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
  card: null,
  debt: null,
  ...over,
})

async function add(
  id: string,
  over: Partial<Draft> = {},
  tags: string[] = [],
  options: Parameters<typeof repo.saveTransaction>[2] = {},
) {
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
  await repo.saveTransaction(result.value, tags, options)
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
  await repo.saveBudget({ scope: 'money', categoryId: 'cat-ropa', fromMonth: '2026-12', amountMinor: 5, rollover: false })
  await removeDemo()
  expect(await Promise.all([db.rules.count(), db.plans.count(), db.budgets.count()])).toEqual([0, 0, 1])
  expect((await db.transactions.toArray()).map((t) => t.id)).toEqual(['real'])
  expect((await db.accounts.toArray()).map((a) => a.id)).toEqual(['banco'])
  expect(await db.fxRates.count()).toBe(0)
})

const card = newAccount('tarjeta', {
  type: 'credit',
  openingMinor: 0,
  card: { limitMinor: 1_000_000, closingDay: 20, due: { kind: 'after', days: 20 } },
})
const rent = {
  id: 'renta',
  name: 'Renta',
  kind: 'expense' as const,
  amountMinor: 10_000,
  accountId: 'banco',
  toAccountId: null,
  categoryId: null,
  frequency: 'monthly' as const,
  startDate: today,
  secondDay: null,
  endDate: null,
  isPayday: false,
  createdAt: '2026-12-01T12:00:00.000Z',
}

it('una compra a meses crea, actualiza y quita su plan', async () => {
  await repo.saveAccount(card)
  await add('a', { accountId: 'tarjeta' }, [], { months: 6 })
  expect(await db.plans.toArray()).toMatchObject([
    { transactionId: 'a', totalMinor: 10_000, months: 6, firstMonth: '2026-12' },
  ])
  await add('a', { accountId: 'tarjeta', amountText: '120', date: '2026-12-21' }, [], { months: 3 })
  expect(await db.plans.toArray()).toMatchObject([{ totalMinor: 12_000, months: 3, firstMonth: '2027-01' }])
  await expect(repo.saveAccount({ ...card, card: null })).rejects.toThrow('compras a meses')
  await expect(add('b', { accountId: 'tarjeta', amountText: '0.05' }, [], { months: 6 })).rejects.toThrow('meses')
  expect(await db.transactions.count()).toBe(1)
  await add('a', { accountId: 'banco' }, [], { months: 3 })
  expect(await db.plans.count()).toBe(0)
})

it('una ocurrencia no se puede registrar dos veces y se libera al borrarla', async () => {
  await repo.saveRule(rent)
  const confirms = { ruleId: 'renta', scheduledDate: today }
  await add('a', {}, [], { confirms })
  await add('a', {}, [], { confirms })
  await expect(add('b', {}, [], { confirms })).rejects.toThrow('ya estaba registrado')
  expect(await db.transactions.count()).toBe(1)
  await repo.deleteTransactions(['a'])
  await add('b', {}, [], { confirms })
  expect(await db.occurrences.toArray()).toMatchObject([{ status: 'confirmed', transactionId: 'b' }])
  await expect(repo.deleteAccount('banco')).rejects.toThrow()
})

it('vaciar la papelera no deja referencias rotas', async () => {
  await repo.saveAccount(card)
  await repo.saveRule(rent)
  await add('a', { accountId: 'tarjeta' }, [], { months: 3 })
  await add('b', {}, [], { confirms: { ruleId: 'renta', scheduledDate: today } })
  await repo.deleteTransactions(['a', 'b'])
  await repo.emptyTrash()
  const text = serializeBackup(await repo.readAll(), '2026-12-15T18:00:00.000Z')
  expect(parseBackup(text)).toMatchObject({ ok: true, data: { plans: [], occurrences: [] } })
})

it('respalda y restaura todo lo de la Fase 2', async () => {
  await repo.wipeAll()
  await loadDemo(today)
  await repo.saveStatement('demo-credito', '2026-12-03', 123_456)
  await repo.skipOccurrence({ ruleId: 'demo-renta', scheduledDate: '2026-12-17' })
  const before = await repo.readAll()
  const parsed = parseBackup(serializeBackup(before, '2026-12-15T18:00:00.000Z'))
  if (!parsed.ok) throw new Error(parsed.error)
  await repo.wipeAll()
  await repo.replaceAll(parsed.data)
  expect(await repo.readAll()).toEqual(before)
  expect(before.statements).toHaveLength(1)
})

it('aparta dinero sin pasarse del saldo y lo libera al completar la meta', async () => {
  const goal = {
    id: 'viaje',
    name: 'Viaje',
    targetMinor: 50_000,
    targetDate: null,
    completedAt: null,
    isDemo: false,
    createdAt: '2026-12-01T12:00:00.000Z',
  }
  const balance = accountBalance(
    (await db.accounts.get('banco')) ?? newAccount('banco'),
    await db.transactions.toArray(),
    today,
  )
  const put = (id: string, amountMinor: number, accountId = 'banco') =>
    repo.saveAllocation({ id, goalId: 'viaje', accountId, date: today, amountMinor, createdAt: goal.createdAt }, today)
  await repo.saveGoal(goal)
  await put('1', balance)
  await put('1', balance)
  expect(await db.allocations.count()).toBe(1)
  await expect(put('2', 1)).rejects.toThrow('sin apartar')
  await expect(put('3', -balance - 1)).rejects.toThrow('apartados para esta meta')
  await expect(repo.deleteAccount('banco')).rejects.toThrow()
  await repo.setGoalCompleted('viaje', true)
  await repo.saveGoal({ ...goal, id: 'otra' })
  await repo.saveAllocation(
    { id: '4', goalId: 'otra', accountId: 'banco', date: today, amountMinor: balance, createdAt: goal.createdAt },
    today,
  )
  await repo.deleteGoal('otra')
  expect(await db.allocations.count()).toBe(1)
})

it('eliminar un recurrente conserva el trabajo y sus turnos', async () => {
  await repo.saveRule({ ...rent, kind: 'income' })
  await repo.saveJob({
    id: 'job',
    name: 'Trabajo',
    ruleId: 'renta',
    hourlyMinor: 5_000,
    night: null,
    deductionBp: 0,
    lagDays: 0,
    isDemo: false,
    createdAt: '2026-12-01T12:00:00.000Z',
  })
  await repo.saveShift({
    id: 's',
    jobId: 'job',
    date: today,
    minutes: 480,
    hourlyMinor: 5_000,
    night: null,
    createdAt: '2026-12-01T12:00:00.000Z',
  })
  await repo.deleteRule('renta')
  expect(await db.jobs.toArray()).toMatchObject([{ ruleId: null }])
  expect(parseBackup(serializeBackup(await repo.readAll(), '2026-12-15T18:00:00.000Z')).ok).toBe(true)
  await repo.deleteJob('job')
  expect(await db.shifts.count()).toBe(0)
})

it('borrar el ejemplo no deja nada de la Fase 3', async () => {
  await repo.wipeAll()
  await loadDemo(today)
  await removeDemo()
  const data = await repo.readAll()
  for (const key of ['accounts', 'transactions', 'rules', 'plans', 'budgets', 'jobs', 'shifts', 'goals', 'allocations'] as const)
    expect(data[key], key).toEqual([])
})

const v1 = readFileSync(new URL('./fixtures/respaldo-v1.json', import.meta.url), 'utf8')

it('restaura un respaldo real de la Fase 1 sin perder datos', async () => {
  const parsed = parseBackup(v1)
  if (!parsed.ok) throw new Error(parsed.error)
  const old = JSON.parse(v1).data
  expect(parsed.data.transactions).toEqual(old.transactions.map((tx: object) => ({ ...tx, importId: null })))
  expect(parsed.data.accounts).toEqual(old.accounts.map((a: object) => ({ ...a, card: null, debt: null })))
  await repo.replaceAll(parsed.data)
  expect(await db.transactions.count()).toBe(old.transactions.length)
})

it('actualiza una base de datos de la Fase 1 sin perder datos', async () => {
  const old = JSON.parse(v1).data
  db.close()
  await Dexie.delete('finanzas-personales')
  const legacy = new Dexie('finanzas-personales')
  legacy.version(1).stores({
    accounts: 'id',
    categories: 'id',
    tags: 'id',
    fxRates: 'date',
    transactions: 'id, date, accountId, toAccountId',
    settings: 'id',
  })
  for (const name of ['accounts', 'categories', 'tags', 'fxRates', 'transactions'])
    await legacy.table(name).bulkAdd(old[name])
  await legacy.table('settings').add(old.settings)
  legacy.close()
  await db.open()
  const now = await repo.readAll()
  expect(now.transactions).toHaveLength(old.transactions.length)
  expect(now.accounts.every((a) => a.card === null)).toBe(true)
  expect(parseBackup(serializeBackup(now, '2026-12-15T18:00:00.000Z')).ok).toBe(true)
})

const v2 = readFileSync(new URL('./fixtures/respaldo-v2.json', import.meta.url), 'utf8')

it('restaura un respaldo real de la Fase 2 sin perder datos', async () => {
  const parsed = parseBackup(v2)
  if (!parsed.ok) throw new Error(parsed.error)
  const old = JSON.parse(v2).data
  expect(parsed.data).toEqual({
    ...old,
    accounts: old.accounts.map((a: object) => ({ ...a, debt: null })),
    settings: { ...old.settings, manualIncomeMinor: null, extraDebtMinor: 0 },
    transactions: old.transactions.map((tx: object) => ({ ...tx, importId: null })),
    jobs: [],
    shifts: [],
    goals: [],
    allocations: [],
    categoryRules: [],
    imports: [],
  })
})

it('actualiza una base de datos de la Fase 2 sin perder datos', async () => {
  const old = JSON.parse(v2).data
  db.close()
  await Dexie.delete('finanzas-personales')
  const legacy = new Dexie('finanzas-personales')
  legacy.version(2).stores({
    accounts: 'id',
    categories: 'id',
    tags: 'id',
    fxRates: 'date',
    transactions: 'id, date, accountId, toAccountId',
    settings: 'id',
    plans: 'id, cardId, transactionId',
    statements: 'id, cardId',
    rules: 'id, accountId, toAccountId',
    occurrences: 'id, ruleId, transactionId',
    budgets: 'id',
  })
  const { settings, ...tables } = old
  for (const [name, rows] of Object.entries(tables)) await legacy.table(name).bulkAdd(rows as object[])
  await legacy.table('settings').add(settings)
  legacy.close()
  await db.open()
  const now = await repo.readAll()
  for (const name of ['transactions', 'plans', 'statements', 'rules', 'occurrences', 'budgets'] as const)
    expect(now[name], name).toHaveLength(old[name].length)
  expect(now.settings).toMatchObject({ manualIncomeMinor: null, extraDebtMinor: 0 })
  expect(parseBackup(serializeBackup(now, '2026-12-15T18:00:00.000Z')).ok).toBe(true)
})

const v3 = readFileSync(new URL('./fixtures/respaldo-v3.json', import.meta.url), 'utf8')
const fromV3 = (old: { transactions: object[] }) => ({
  ...old,
  transactions: old.transactions.map((tx) => ({ ...tx, importId: null })),
  categoryRules: [],
  imports: [],
})

it('restaura un respaldo real de la Fase 3 sin perder datos', async () => {
  const parsed = parseBackup(v3)
  if (!parsed.ok) throw new Error(parsed.error)
  expect(parsed.data).toEqual(fromV3(JSON.parse(v3).data))
  await repo.replaceAll(parsed.data)
  expect(parseBackup((await repo.exportBackup()).text).ok).toBe(true)
})

it('actualiza una base de la Fase 3 en su lugar', async () => {
  const old = JSON.parse(v3).data
  db.close()
  await Dexie.delete('finanzas-personales')
  const legacy = new Dexie('finanzas-personales')
  const keys = Object.keys(old).filter((k) => k !== 'settings')
  legacy.version(3).stores({
    settings: 'id',
    ...Object.fromEntries(keys.map((k) => [k, k === 'fxRates' ? 'date' : 'id'])),
    transactions: 'id, date, accountId, toAccountId',
    plans: 'id, cardId, transactionId',
    statements: 'id, cardId',
    rules: 'id, accountId, toAccountId',
    occurrences: 'id, ruleId, transactionId',
    jobs: 'id, ruleId',
    shifts: 'id, jobId',
    allocations: 'id, goalId, accountId',
  })
  for (const key of keys) await legacy.table(key).bulkAdd(old[key])
  await legacy.table('settings').add(old.settings)
  legacy.close()
  await db.open()
  const now = await repo.readAll()
  const sorted = (list: object[]) => [...list].map((x) => JSON.stringify(x, Object.keys(x).sort())).sort()
  expect(now.transactions).toHaveLength(old.transactions.length)
  expect(now.transactions.every((tx) => tx.importId === null)).toBe(true)
  expect(sorted(now.accounts)).toEqual(sorted(old.accounts))
  expect(now.settings).toEqual(old.settings)
})

const batch = (id: string) => ({
  id,
  fileName: 'banco.csv',
  accountId: 'banco',
  mapping: guessMapping({ headers: ['Fecha', 'Concepto', 'Monto'], rows: [] }, false),
  createdAt: '2026-12-15T18:00:00.000Z',
})
const built = (id: string, amountText: string) => {
  const result = buildTransaction(
    { ...emptyDraft(today, 'banco'), amountText },
    { accounts: [newAccount('banco')], categories: [], now: '2026-12-15T18:00:00.000Z' },
    { id, tagIds: [] },
  )
  if (!result.ok) throw new Error('inválido')
  return result.value
}

it('importa todo o nada, se deshace y se recupera', async () => {
  await repo.saveImport(batch('lote'), [built('a', '100'), built('b', '50')])
  expect(await balance('banco')).toBe(85_000)
  await expect(repo.saveImport(batch('otro'), [built('c', '10'), built('a', '10')])).rejects.toThrow()
  expect(await balance('banco')).toBe(85_000)
  expect(await db.imports.count()).toBe(1)

  const ids = await repo.undoImport('lote')
  expect(await balance('banco')).toBe(100_000)
  await repo.restoreTransactions(ids)
  expect(await balance('banco')).toBe(85_000)
  expect(parseBackup((await repo.exportBackup()).text).ok).toBe(true)

  await repo.undoImport('lote')
  await repo.emptyTrash()
  expect(await db.imports.count()).toBe(0)
})
