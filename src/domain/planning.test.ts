import { describe, expect, it } from 'vitest'
import { spendable, obligations, type Books } from './available'
import { budgetStatuses } from './budgets'
import {
  creditAvailable,
  currentStatement,
  dueDate,
  installments,
  nextClosing,
  previousClosing,
  upcomingStatements,
} from './cards'
import { buildTransaction, emptyDraft, type Draft } from './draft'
import { occurrenceId, pendingOccurrences, scheduledDates } from './schedule'
import type { Account, Budget, Category, InstallmentPlan, RecurringRule, Transaction } from './schema'

const created = '2026-12-01T12:00:00.000Z'
const account = (id: string, over: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type: 'debit',
  currency: 'MXN',
  openingMinor: 0,
  openingDate: '2026-11-01',
  color: 'azul',
  archivedAt: null,
  isDemo: false,
  createdAt: created,
  card: null,
  debt: null,
  ...over,
})
const cardTerms = { limitMinor: 1_000_000, closingDay: 15, due: { kind: 'after' as const, days: 20 } }
const card = account('tarjeta', { type: 'credit', card: cardTerms })
const accounts = [
  account('banco', { openingMinor: 1_240_000 }),
  account('efectivo', { type: 'cash', openingMinor: 85_000 }),
  account('vales', { type: 'voucher', openingMinor: 100_000 }),
  account('ahorro', { type: 'savings' }),
  card,
]
const categories: Category[] = ['comida', 'casa'].map((id) => ({
  id,
  name: id,
  parentId: null,
  kind: 'expense',
  archivedAt: null,
}))
categories.push({ ...(categories[0] as Category), id: 'tacos', name: 'tacos', parentId: 'comida' })

let seq = 0
const tx = (date: string, amountText: string, over: Partial<Draft> = {}): Transaction => {
  const result = buildTransaction(
    { ...emptyDraft(date, 'banco'), amountText, ...over },
    { accounts, categories, now: created },
    { id: `t${++seq}`, tagIds: [] },
  )
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}
const onCard = { accountId: 'tarjeta' }
const payCard = (date: string, amount: string) =>
  tx(date, amount, { kind: 'transfer', toAccountId: 'tarjeta' })
const plan = (over: Partial<InstallmentPlan>): InstallmentPlan => ({
  id: `p${++seq}`,
  cardId: 'tarjeta',
  transactionId: null,
  categoryId: null,
  description: 'Compra',
  totalMinor: 100_000,
  months: 3,
  firstMonth: '2026-12',
  settledOn: null,
  createdAt: created,
  ...over,
})
const rule = (over: Partial<RecurringRule>): RecurringRule => ({
  id: 'r',
  name: 'Renta',
  kind: 'expense',
  amountMinor: 450_000,
  accountId: 'banco',
  toAccountId: null,
  categoryId: null,
  frequency: 'monthly',
  startDate: '2026-12-28',
  secondDay: null,
  endDate: null,
  isPayday: false,
  createdAt: created,
  ...over,
})
const books = (over: Partial<Books> = {}): Books => ({
  accounts,
  categories,
  transactions: [],
  plans: [],
  statements: [],
  rules: [],
  occurrences: [],
  budgets: [],
  jobs: [],
  shifts: [],
  goals: [],
  allocations: [],
  manualIncomeMinor: null,
  rateMicros: null,
  today: '2026-12-23',
  ...over,
})

describe('fechas recurrentes', () => {
  const dates = (over: Partial<RecurringRule>, until: string) => scheduledDates(rule(over), until)
  it('usa el último día y regresa al original', () => {
    expect(dates({ startDate: '2027-01-31' }, '2027-05-01')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ])
    expect(dates({ startDate: '2028-02-29', frequency: 'yearly' }, '2032-12-31')).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ])
  })
  it('semanal y quincenal', () => {
    expect(dates({ startDate: '2026-12-25', frequency: 'weekly' }, '2027-01-08')).toEqual([
      '2026-12-25',
      '2027-01-01',
      '2027-01-08',
    ])
    expect(
      dates({ startDate: '2027-02-15', frequency: 'biweekly', secondDay: 31 }, '2027-03-31'),
    ).toEqual(['2027-02-15', '2027-02-28', '2027-03-15', '2027-03-31'])
  })
  it('respeta la fecha final', () => {
    expect(dates({ endDate: '2027-01-28' }, '2027-06-01')).toHaveLength(2)
  })

  it('confirmar, omitir o mover una ocurrencia no afecta a las demás', () => {
    const paid = tx('2026-12-28', '4500')
    const occurrence = (date: string, over: object) => ({
      id: occurrenceId('r', date),
      ruleId: 'r',
      scheduledDate: date,
      status: 'confirmed' as const,
      date: null,
      amountMinor: null,
      transactionId: null,
      ...over,
    })
    const occurrences = [
      occurrence('2026-12-28', { transactionId: paid.id }),
      occurrence('2027-01-28', { status: 'skipped' }),
      occurrence('2027-02-28', { status: 'edited', date: '2027-02-20', amountMinor: 460_000 }),
    ]
    const pending = (txs: Transaction[]) =>
      pendingOccurrences([rule({})], occurrences, txs, '2027-03-28').map((o) => [o.date, o.amountMinor])
    expect(pending([paid])).toEqual([
      ['2027-02-20', 460_000],
      ['2027-03-28', 450_000],
    ])
    // Si se borra el movimiento, el pago vuelve a estar pendiente.
    expect(pending([{ ...paid, deletedAt: created }])[0]).toEqual(['2026-12-28', 450_000])
    // Una ocurrencia adelantada aparece aunque su fecha original quede fuera del rango.
    expect(
      pendingOccurrences([rule({})], occurrences, [paid], '2027-02-21').map((o) => o.date),
    ).toEqual(['2027-02-20'])
  })
})

describe('cortes', () => {
  it('ajusta el día al fin de mes', () => {
    const end = { ...cardTerms, closingDay: 31 }
    expect(nextClosing('2027-02-10', end)).toBe('2027-02-28')
    expect(nextClosing('2027-02-28', end)).toBe('2027-02-28')
    expect(previousClosing('2027-02-28', end)).toBe('2027-01-31')
    expect(nextClosing('2026-12-16', cardTerms)).toBe('2027-01-15')
  })
  it('calcula la fecha límite por días o por día fijo', () => {
    expect(dueDate('2026-12-15', cardTerms)).toBe('2027-01-04')
    expect(dueDate('2026-12-15', { ...cardTerms, due: { kind: 'fixed', day: 5 } })).toBe('2027-01-05')
    expect(dueDate('2026-12-15', { ...cardTerms, due: { kind: 'fixed', day: 28 } })).toBe('2026-12-28')
    expect(dueDate('2027-01-31', { ...cardTerms, due: { kind: 'fixed', day: 31 } })).toBe('2027-02-28')
  })
})

describe('MSI y pago de tarjeta', () => {
  const msi = tx('2026-12-05', '1000', onCard)
  const base = [
    tx('2026-12-10', '1000', onCard),
    tx('2026-12-15', '200', onCard),
    tx('2026-12-16', '300', onCard),
    msi,
  ]
  const plans = [plan({ transactionId: msi.id })]

  it('los centavos sobrantes van en la última mensualidad', () => {
    expect(installments(plan({}), cardTerms).map((i) => [i.closing, i.amountMinor])).toEqual([
      ['2026-12-15', 33_333],
      ['2027-01-15', 33_333],
      ['2027-02-15', 33_334],
    ])
  })

  it('el pago solo incluye la mensualidad y el crédito baja por la compra completa', () => {
    const b = books({ transactions: [...base, payCard('2026-12-20', '500')], plans })
    expect(currentStatement(card, b)).toMatchObject({
      closing: '2026-12-15',
      due: '2027-01-04',
      debtMinor: 220_000,
      unbilledMinor: 66_667,
      creditsMinor: 50_000,
      payableMinor: 103_333,
    })
    expect(creditAvailable(card, b)).toBe(1_000_000 - 200_000)
    expect(upcomingStatements(card, b, 3).map((s) => s.payableMinor)).toEqual([103_333, 63_333, 33_334])
  })

  it('pagarla completa la deja en cero y la cifra del banco manda', () => {
    const b = books({ transactions: [...base, payCard('2026-12-20', '1533.33')], plans })
    expect(currentStatement(card, b)?.payableMinor).toBe(0)
    expect(obligations(b, '2027-01-30').filter((o) => o.date === '2027-01-04')).toEqual([])
    const statements = [
      { id: 'tarjeta:2026-12-15', cardId: 'tarjeta', closingDate: '2026-12-15', payMinor: 160_000 },
    ]
    expect(currentStatement(card, { ...b, statements })?.payableMinor).toBe(6_667)
  })

  it('borrar la compra elimina sus mensualidades y liquidar las pasa al corte abierto', () => {
    const deleted = base.map((t) => (t === msi ? { ...t, deletedAt: created } : t))
    expect(currentStatement(card, books({ transactions: deleted, plans }))?.payableMinor).toBe(120_000)
    const settled = [plan({ transactionId: msi.id, settledOn: '2026-12-22' })]
    const next = upcomingStatements(card, books({ transactions: base, plans: settled }), 3)
    expect(next.map((s) => s.payableMinor)).toEqual([153_333, 30_000 + 66_667, 0])
  })

  it('un MSI en curso reduce lo exigible de la deuda inicial', () => {
    const late = { ...card, openingMinor: -500_000, openingDate: '2026-12-23' }
    const b = books({
      accounts: [late],
      plans: [plan({ totalMinor: 600_000, months: 6, firstMonth: '2026-11' })],
    })
    expect(currentStatement(late, b)).toMatchObject({ payableMinor: 100_000, isEstimate: true })
  })
})

describe('disponible para gastar', () => {
  const payday = rule({ id: 'pago', kind: 'income', amountMinor: 500_000, startDate: '2027-01-05', isPayday: true })

  it('resta lo pendiente hasta el próximo ingreso, una sola vez', () => {
    const b = books({
      transactions: [tx('2026-12-10', '2000', onCard), tx('2026-12-30', '100')],
      rules: [
        payday,
        rule({}),
        rule({ id: 'video', name: 'Video', amountMinor: 20_000, startDate: '2026-12-26', accountId: 'tarjeta' }),
        rule({ id: 'pagotdc', kind: 'transfer', toAccountId: 'tarjeta', amountMinor: 200_000, startDate: '2027-01-04' }),
        rule({ id: 'ahorro', kind: 'transfer', toAccountId: 'ahorro', amountMinor: 50_000, startDate: '2027-01-02' }),
        rule({ id: 'retiro', kind: 'transfer', toAccountId: 'efectivo', amountMinor: 70_000, startDate: '2027-01-02' }),
        rule({ id: 'super', amountMinor: 30_000, startDate: '2026-12-27', accountId: 'vales' }),
        rule({ id: 'lejos', amountMinor: 99_000, startDate: '2027-01-06' }),
      ],
    })
    const result = spendable(b)
    expect(result.until).toBe('2027-01-05')
    expect(result.hasPayday).toBe(true)
    expect(result.obligations.map((o) => [o.date, o.kind, o.amountMinor])).toEqual([
      ['2026-12-28', 'recurring', 450_000],
      ['2026-12-30', 'scheduled', 10_000],
      ['2027-01-02', 'recurring', 50_000],
      ['2027-01-04', 'card', 200_000],
    ])
    expect(result.liquidMinor).toBe(1_325_000)
    expect(result.totalMinor).toBe(1_325_000 - 710_000)
  })

  it('sin día de pago usa 15 días e incluye lo vencido', () => {
    const b = books({ rules: [rule({ startDate: '2026-12-20', endDate: '2026-12-31' })] })
    const result = spendable(b)
    expect(result).toMatchObject({ until: '2027-01-07', hasPayday: false, totalMinor: 875_000 })
    expect(result.obligations[0]).toMatchObject({ overdue: true })
  })

  it('puede ser negativo', () => {
    const b = books({ rules: [rule({ amountMinor: 2_000_000 })] })
    expect(spendable(b).totalMinor).toBe(-675_000)
  })

  it('un pago de tarjeta programado no se resta dos veces', () => {
    const b = books({ transactions: [tx('2026-12-10', '2000', onCard), payCard('2027-01-03', '2000')] })
    expect(spendable(b).obligations.map((o) => [o.kind, o.amountMinor])).toEqual([['scheduled', 200_000]])
  })

  it('convierte dólares y avisa si falta el tipo de cambio', () => {
    const usd = account('dolares', { currency: 'USD' })
    const b = books({ accounts: [...accounts, usd], rules: [rule({ accountId: 'dolares', amountMinor: 1_000 })] })
    expect(spendable(b)).toMatchObject({ totalMinor: 1_325_000, missingRate: true })
    expect(spendable({ ...b, rateMicros: 17_000_000 }).totalMinor).toBe(1_325_000 - 17_000)
  })
})

describe('presupuestos', () => {
  const budget = (over: Partial<Budget>): Budget => ({
    id: `b${++seq}`,
    scope: 'money',
    categoryId: 'comida',
    fromMonth: '2026-11',
    amountMinor: 100_000,
    rollover: false,
    isDemo: false,
    ...over,
  })
  const spent = (date: string, amount: string, categoryId: string, over: Partial<Draft> = {}) =>
    tx(date, amount, { splits: [{ categoryId, amountText: '' }], ...over })
  const status = (b: Books, month = '2026-12') => budgetStatuses(b, month)[0]

  it('suma subcategorías, resta reembolsos y avisa al 80 y 100 %', () => {
    const list = [spent('2026-12-02', '700', 'tacos'), spent('2026-12-03', '99.99', 'comida')]
    const at = (transactions: Transaction[]) => status(books({ transactions, budgets: [budget({})] }))
    expect(at(list)).toMatchObject({ spentMinor: 79_999, level: 'ok' })
    list.push(spent('2026-12-04', '0.01', 'comida'))
    expect(at(list)?.level).toBe('near')
    list.push(spent('2026-12-05', '200', 'comida'))
    expect(at(list)?.level).toBe('over')
    list.push(spent('2026-12-06', '500', 'comida', { kind: 'refund' }))
    expect(at(list)).toMatchObject({ spentMinor: 50_000, level: 'ok' })
    expect(at(list)?.items.reduce((s, i) => s + i.amountMinor, 0)).toBe(50_000)
  })

  it('pasa solo el sobrante', () => {
    const transactions = [spent('2026-11-10', '300', 'comida'), spent('2026-12-10', '1900', 'comida')]
    const b = books({ transactions, budgets: [budget({ rollover: true })] })
    expect(status(b)).toMatchObject({ carriedMinor: 70_000, availableMinor: 170_000, level: 'over' })
    expect(status(b, '2027-01')).toMatchObject({ carriedMinor: 0, availableMinor: 100_000 })
  })

  it('cambiar el monto no altera meses anteriores y cero lo quita', () => {
    const budgets = [budget({}), budget({ fromMonth: '2026-12', amountMinor: 50_000 }), budget({ fromMonth: '2027-01', amountMinor: 0 })]
    const b = books({ budgets })
    expect(status(b, '2026-11')?.availableMinor).toBe(100_000)
    expect(status(b)?.availableMinor).toBe(50_000)
    expect(budgetStatuses(b, '2027-01')).toEqual([])
  })

  it('un MSI consume su mensualidad en el mes del corte', () => {
    const buy = spent('2026-12-20', '1000', 'casa', onCard)
    const b = books({
      transactions: [buy],
      plans: [plan({ transactionId: buy.id, firstMonth: '2027-01' })],
      budgets: [budget({ categoryId: 'casa' })],
    })
    expect(status(b)?.spentMinor).toBe(0)
    expect(status(b, '2027-01')?.spentMinor).toBe(33_333)
    expect(status(b, '2027-03')?.spentMinor).toBe(33_334)
  })

  it('los vales tienen su propio presupuesto', () => {
    const transactions = [spent('2026-12-02', '100', 'comida', { accountId: 'vales' }), spent('2026-12-02', '40', 'comida')]
    const b = books({ transactions, budgets: [budget({ scope: 'vouchers', categoryId: null }), budget({})] })
    expect(budgetStatuses(b, '2026-12').map((s) => [s.budget.scope, s.spentMinor])).toEqual([
      ['money', 4_000],
      ['vouchers', 10_000],
    ])
  })
})
