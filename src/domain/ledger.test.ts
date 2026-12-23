import { describe, expect, it } from 'vitest'
import { accountBalance, explainBalance, liquidity } from './balances'
import { backupIsDue } from './backup'
import { buildTransaction, emptyDraft, type Draft, type DraftContext } from './draft'
import { filterTransactions, frequentCategories, summarize } from './reports'
import type { Account, Category, Transaction } from './schema'

const account = (id: string, over: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type: 'debit',
  currency: 'MXN',
  openingMinor: 0,
  openingDate: '2026-12-01',
  color: 'azul',
  archivedAt: null,
  isDemo: false,
  createdAt: '2026-12-01T12:00:00.000Z',
  card: null,
  debt: null,
  ...over,
})
const category = (id: string, over: Partial<Category> = {}): Category => ({
  id,
  name: id,
  parentId: null,
  kind: 'expense',
  archivedAt: null,
  ...over,
})

const accounts = [
  account('banco', { openingMinor: 100_000 }),
  account('efectivo', { type: 'cash', openingMinor: 20_000 }),
  account('vales', { type: 'voucher', openingMinor: 50_000 }),
  account('ahorro', { type: 'savings', openingMinor: 900_000 }),
  account('tarjeta', { type: 'credit', openingMinor: -30_000 }),
  account('dolares', { currency: 'USD', openingMinor: 10_000 }),
]
const categories = [
  category('comida'),
  category('tacos', { parentId: 'comida' }),
  category('casa'),
  category('sueldo', { kind: 'income' }),
]
const ctx: DraftContext = { accounts, categories, now: '2026-12-10T18:00:00.000Z' }
let seq = 0
const draft = (over: Partial<Draft>): Draft => ({
  ...emptyDraft('2026-12-10', 'banco'),
  ...over,
})
const make = (over: Partial<Draft>, tagIds: string[] = []): Transaction => {
  const result = buildTransaction(draft(over), ctx, { id: `t${++seq}`, tagIds })
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}
const errorsOf = (over: Partial<Draft>) => {
  const result = buildTransaction(draft(over), ctx, { id: 'x', tagIds: [] })
  return result.ok ? {} : result.errors
}
const today = '2026-12-15'
const bal = (id: string, txs: Transaction[]) => {
  const found = accounts.find((a) => a.id === id)
  if (!found) throw new Error(id)
  return accountBalance(found, txs, today)
}

describe('saldos', () => {
  it('aplica gasto, ingreso y reembolso', () => {
    const txs = [
      make({ amountText: '150.25' }),
      make({ kind: 'income', amountText: '1000' }),
      make({ kind: 'refund', amountText: '50.25' }),
    ]
    expect(bal('banco', txs)).toBe(100_000 - 15_025 + 100_000 + 5_025)
  })

  it('una transferencia mueve dinero y no es ingreso ni gasto', () => {
    const txs = [make({ kind: 'transfer', toAccountId: 'efectivo', amountText: '300' })]
    expect(bal('banco', txs)).toBe(70_000)
    expect(bal('efectivo', txs)).toBe(50_000)
    const summary = summarize(txs, accounts)
    expect(summary.money.incomeMinor).toBe(0)
    expect(summary.money.expenseMinor).toBe(0)
  })

  it('compra con tarjeta es gasto y pagarla es transferencia', () => {
    const txs = [
      make({ accountId: 'tarjeta', amountText: '100' }),
      make({ kind: 'transfer', toAccountId: 'tarjeta', amountText: '400' }),
    ]
    expect(bal('tarjeta', txs)).toBe(0)
    expect(summarize(txs, accounts).money.expenseMinor).toBe(10_000)
  })

  it('ignora lo anterior al saldo inicial, lo futuro y lo borrado', () => {
    const txs = [
      make({ date: '2026-11-30', amountText: '10' }),
      make({ date: '2026-12-16', amountText: '20' }),
      { ...make({ amountText: '30' }), deletedAt: '2026-12-11T00:00:00.000Z' },
      make({ date: '2026-12-01', amountText: '40' }),
    ]
    expect(bal('banco', txs)).toBe(96_000)
  })

  it('el desglose suma exactamente el saldo', () => {
    const txs = [
      make({ amountText: '10' }),
      make({ kind: 'income', amountText: '99.99' }),
      make({ kind: 'transfer', accountId: 'efectivo', toAccountId: 'banco', amountText: '7' }),
    ]
    const explained = explainBalance(accounts[0] as Account, txs, today)
    expect(explained.parts.reduce((s, p) => s + p.amountMinor, 0)).toBe(explained.totalMinor)
    expect(explained.totalMinor).toBe(bal('banco', txs))
  })
})

describe('saldo líquido', () => {
  it('solo incluye efectivo y débito, con USD al último tipo de cambio', () => {
    const result = liquidity(accounts, [], 17_000_000, today)
    expect(result.totalMinor).toBe(100_000 + 20_000 + 170_000)
    expect(result.parts.map((p) => p.accountId)).toEqual(['banco', 'efectivo', 'dolares'])
    expect(result.missingRate).toBe(false)
  })

  it('avisa y excluye USD si no hay tipo de cambio', () => {
    const result = liquidity(accounts, [], null, today)
    expect(result.totalMinor).toBe(120_000)
    expect(result.missingRate).toBe(true)
  })

  it('una cuenta archivada con saldo deja de contar', () => {
    const list = accounts.map((a) => (a.id === 'banco' ? { ...a, archivedAt: ctx.now } : a))
    expect(liquidity(list, [], null, today).totalMinor).toBe(20_000)
  })
})

describe('captura', () => {
  it('explica cada error', () => {
    expect(errorsOf({ amountText: '' })).toHaveProperty('amountText')
    expect(errorsOf({ amountText: '0' })).toHaveProperty('amountText')
    expect(errorsOf({ amountText: '5', accountId: '' })).toHaveProperty('accountId')
    expect(errorsOf({ amountText: '5', date: '2026-02-30' })).toHaveProperty('date')
    expect(
      errorsOf({ kind: 'transfer', amountText: '5', toAccountId: 'banco' }),
    ).toHaveProperty('toAccountId')
    expect(errorsOf({ amountText: '5', currency: 'USD' })).toHaveProperty('rateText')
  })

  it('las divisiones deben sumar el total', () => {
    const splits = [
      { categoryId: 'comida', amountText: '60' },
      { categoryId: 'casa', amountText: '30' },
    ]
    expect(errorsOf({ amountText: '100', splits })).toHaveProperty('splits')
    expect(errorsOf({ amountText: '90', splits })).toEqual({})
  })

  it('guarda el tipo de cambio de un gasto en USD pagado en pesos', () => {
    const tx = make({
      currency: 'USD',
      amountText: '10',
      rateText: '17.2534',
      splits: [
        { categoryId: 'comida', amountText: '6' },
        { categoryId: 'casa', amountText: '4' },
      ],
    })
    expect(tx).toMatchObject({
      amountMinor: 17253,
      mxnMinor: 17253,
      originalMinor: 1000,
      originalCurrency: 'USD',
      rateMicros: 17_253_400,
    })
    const summary = summarize([tx], accounts)
    expect(summary.byCategory).toEqual([
      { categoryId: 'comida', amountMinor: 10351 },
      { categoryId: 'casa', amountMinor: 6902 },
    ])
  })

  it('una transferencia entre monedas deduce y guarda el tipo de cambio', () => {
    const tx = make({
      kind: 'transfer',
      accountId: 'dolares',
      toAccountId: 'banco',
      currency: 'USD',
      amountText: '100',
      toAmountText: '1,725.00',
    })
    expect(tx).toMatchObject({
      amountMinor: 10_000,
      toAmountMinor: 172_500,
      rateMicros: 17_250_000,
      mxnMinor: 172_500,
    })
    expect(bal('dolares', [tx])).toBe(0)
    expect(bal('banco', [tx])).toBe(272_500)
  })
})

describe('reportes', () => {
  it('separa vales y resta reembolsos de su categoría', () => {
    const one = (categoryId: string) => [{ categoryId, amountText: '' }]
    const txs = [
      make({ amountText: '100', splits: one('tacos') }),
      make({ amountText: '40', splits: one('comida') }),
      make({ kind: 'refund', amountText: '30', splits: one('tacos') }),
      make({ accountId: 'vales', amountText: '200', splits: one('comida') }),
      make({ kind: 'income', amountText: '500', splits: one('sueldo') }),
    ]
    const summary = summarize(txs, accounts, categories)
    expect(summary.money).toEqual({ incomeMinor: 50_000, expenseMinor: 11_000 })
    expect(summary.vouchers).toEqual({ incomeMinor: 0, expenseMinor: 20_000 })
    expect(summary.byCategory).toEqual([{ categoryId: 'comida', amountMinor: 11_000 }])
  })

  it('busca sin acentos, incluye subcategorías y combina filtros', () => {
    const txs = [
      make({ amountText: '10', payee: 'Cafetería Río', splits: [{ categoryId: 'tacos', amountText: '' }] }),
      make({ amountText: '20', note: 'cafe', date: '2026-12-02' }),
      make({ kind: 'income', amountText: '30' }, ['extra']),
    ]
    const lookup = { accounts, categories, tags: [{ id: 'extra', name: 'Extra' }] }
    const ids = (f: Parameters<typeof filterTransactions>[1]) =>
      filterTransactions(txs, f, lookup).map((t) => t.amountMinor)
    expect(ids({ text: 'CAFÉ' })).toEqual([1000, 2000])
    expect(ids({ text: 'rio' })).toEqual([1000])
    expect(ids({ categoryId: 'comida' })).toEqual([1000])
    expect(ids({ tagId: 'extra' })).toEqual([3000])
    expect(ids({ text: 'cafe', from: '2026-12-05' })).toEqual([1000])
    expect(ids({ kind: 'income', accountId: 'banco' })).toEqual([3000])
  })

  it('ordena categorías por frecuencia y omite archivadas', () => {
    const use = (categoryId: string) => make({ amountText: '1', splits: [{ categoryId, amountText: '' }] })
    const txs = [use('casa'), use('tacos'), use('casa')]
    expect(frequentCategories(txs, categories, 'expense').map((c) => c.id)).toEqual([
      'casa',
      'tacos',
      'comida',
    ])
    const archived = categories.map((c) => (c.id === 'casa' ? { ...c, archivedAt: ctx.now } : c))
    expect(frequentCategories(txs, archived, 'expense').map((c) => c.id)).not.toContain('casa')
  })
})

it('recuerda respaldar a los 14 días', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 11, day))
  expect(backupIsDue(null, at(1).toISOString(), at(14))).toBe(false)
  expect(backupIsDue(null, at(1).toISOString(), at(15))).toBe(true)
  expect(backupIsDue(at(10).toISOString(), at(1).toISOString(), at(20))).toBe(false)
  expect(backupIsDue(null, null, at(20))).toBe(false)
})
