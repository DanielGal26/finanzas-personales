import { describe, expect, it } from 'vitest'
import { obligations, spendable, type Books } from './available'
import { debtList, loanDues, payoff, type Debt } from './debts'
import { buildTransaction, emptyDraft, type Draft } from './draft'
import { goalStatus, monthsUntil } from './goals'
import { conservativeIncome, expectedAmount, payPeriod, payPeriods, shiftPay } from './income'
import { project } from './projection'
import { pendingOccurrences } from './schedule'
import type { Account, Allocation, Budget, Category, Goal, Job, RecurringRule, Shift, Transaction } from './schema'

const today = '2026-12-23'
const created = '2026-12-01T12:00:00.000Z'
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
  createdAt: created,
  card: null,
  debt: null,
  ...over,
})
const terms = { annualRateBp: 2_400, minPaymentMinor: 100_000, payDay: 5, since: '2026-12-01' }
const loan = account('prestamo', { type: 'loan', openingMinor: -1_000_000, debt: terms })
const accounts = [
  account('banco', { openingMinor: 1_000_000 }),
  account('vales', { type: 'voucher' }),
  account('ahorro', { type: 'savings', openingMinor: 500_000 }),
  loan,
]
const categories: Category[] = ['casa', 'comida'].map((id) => ({ id, name: id, parentId: null, kind: 'expense', archivedAt: null }))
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
const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: 'nomina',
  name: 'Nómina',
  kind: 'income',
  amountMinor: 500_000,
  accountId: 'banco',
  toAccountId: null,
  categoryId: null,
  frequency: 'weekly',
  startDate: '2026-12-25',
  secondDay: null,
  endDate: null,
  isPayday: true,
  createdAt: created,
  ...over,
})
const rent = rule({ id: 'renta', name: 'Renta', kind: 'expense', amountMinor: 450_000, categoryId: 'casa', frequency: 'monthly', startDate: '2026-12-28', isPayday: false })
const books = (over: Partial<Books> = {}): Books => ({
  accounts: accounts.slice(0, 3),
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
  today,
  ...over,
})

const job: Job = { id: 'job', name: 'Trabajo', ruleId: 'nomina', hourlyMinor: 12_000, night: null, deductionBp: 1_000, lagDays: 3, isDemo: false, createdAt: created }
const shift = (date: string, over: Partial<Shift> = {}): Shift => ({ id: `s${++seq}`, jobId: 'job', date, minutes: 540, hourlyMinor: 12_000, night: null, createdAt: created, ...over })

describe('turnos', () => {
  it('calcula los tres tipos de extra nocturno', () => {
    const night = (kind: 'shift' | 'hour' | 'percent', value: number) =>
      shiftPay(shift(today, { night: { kind, value, minutes: 480 } }))
    expect(shiftPay(shift(today))).toEqual({ baseMinor: 108_000, nightMinor: 0 })
    expect(night('shift', 15_000).nightMinor).toBe(15_000)
    expect(night('hour', 1_800).nightMinor).toBe(14_400)
    expect(night('percent', 2_500).nightMinor).toBe(24_000)
  })
  it('redondea a centavos sin flotantes', () => {
    expect(shiftPay(shift(today, { hourlyMinor: 10_001, minutes: 100 })).baseMinor).toBe(16_668)
  })
  it('agrupa por periodo de pago con días de desfase y descuentos', () => {
    const shifts = ['2026-12-15', '2026-12-16', '2026-12-22', '2026-12-23'].map((d) => shift(d))
    const period = payPeriod(job, rule(), { shifts, occurrences: [], transactions: [] }, '2026-12-25')
    expect(period).toMatchObject({ from: '2026-12-16', to: '2026-12-22', baseMinor: 216_000, deductionMinor: 21_600, netMinor: 194_400, receivedMinor: null })
    expect(payPeriods(job, rule(), { ...books({ shifts }) }).map((p) => p.payDate)).toEqual(['2027-01-01', '2026-12-25', '2026-12-18'])
  })
  it('respeta quincena y fin de mes', () => {
    const none = { shifts: [], occurrences: [], transactions: [] }
    const flat = { ...job, lagDays: 0 }
    const biweekly = rule({ frequency: 'biweekly', startDate: '2026-12-15', secondDay: 31 })
    expect(payPeriod(flat, biweekly, none, '2027-02-28')).toMatchObject({ from: '2027-02-16', to: '2027-02-28' })
    expect(payPeriod(flat, biweekly, none, '2027-03-15')).toMatchObject({ from: '2027-03-01', to: '2027-03-15' })
    const monthly = rule({ frequency: 'monthly', startDate: '2026-12-31' })
    expect(payPeriod(flat, monthly, none, '2027-03-31').from).toBe('2027-03-01')
  })
  it('compara con lo recibido y prefiere el monto editado', () => {
    const paid = tx('2026-12-25', '1900', { kind: 'income' })
    const occurrence = { id: 'nomina:2026-12-25', ruleId: 'nomina', scheduledDate: '2026-12-25', status: 'confirmed' as const, date: null, amountMinor: null, transactionId: paid.id }
    const shifts = [shift('2026-12-20')]
    expect(payPeriod(job, rule(), { shifts, occurrences: [occurrence], transactions: [paid] }, '2026-12-25').receivedMinor).toBe(190_000)
    const [pending] = pendingOccurrences([rule()], [], [], '2026-12-25')
    if (!pending) throw new Error('falta la ocurrencia')
    const own = books({ jobs: [job], shifts })
    expect(expectedAmount(pending, own)).toEqual({ amountMinor: 97_200, source: 'shifts' })
    expect(expectedAmount(pending, books({ jobs: [job] })).source).toBe('rule')
    expect(expectedAmount({ ...pending, amountMinor: 1 }, own)).toEqual({ amountMinor: 1, source: 'edited' })
  })
})

describe('ingreso conservador', () => {
  const income = (month: string, amount: string, over: Partial<Draft> = {}) => tx(`${month}-10`, amount, { kind: 'income', ...over })
  const since = (openingDate: string) => [account('banco', { openingDate }), account('vales', { type: 'voucher', openingDate })]
  const six = [['2026-06', '10000'], ['2026-07', '12000'], ['2026-08', '8000'], ['2026-09', '9000'], ['2026-10', '15000'], ['2026-11', '7000']].map(([m = '', a = '']) => income(m, a))
  it('promedia los 3 meses más bajos de los últimos 6', () => {
    const result = conservativeIncome(books({
      accounts: since('2026-05-01'),
      transactions: [...six, income('2026-05', '1'), income('2026-12', '1'), income('2026-11', '900', { accountId: 'vales' }), income('2026-11', '50', { kind: 'refund' })],
    }))
    expect(result).toMatchObject({ source: 'months', monthlyMinor: 800_000 })
    expect(result.months.filter((m) => m.used).map((m) => m.month)).toEqual(['2026-08', '2026-09', '2026-11'])
  })
  it('cuenta como cero un mes en uso sin ingresos', () => {
    const transactions = [income('2026-09', '9000'), tx('2026-10-10', '5'), income('2026-11', '6000')]
    expect(conservativeIncome(books({ accounts: since('2026-09-01'), transactions })).monthlyMinor).toBe(500_000)
  })
  it('con menos de 3 meses completos pide un monto manual', () => {
    const transactions = six.slice(3)
    const own = { accounts: since('2026-09-10'), transactions }
    expect(conservativeIncome(books(own))).toMatchObject({ source: 'missing', monthlyMinor: null })
    expect(conservativeIncome(books({ ...own, manualIncomeMinor: 600_000 }))).toMatchObject({ source: 'manual', monthlyMinor: 600_000 })
  })
})

describe('metas', () => {
  const goal: Goal = { id: 'viaje', name: 'Viaje', targetMinor: 1_000_000, targetDate: '2027-03-23', completedAt: null, isDemo: false, createdAt: created }
  const put = (accountId: string, amountMinor: number): Allocation => ({ id: `a${++seq}`, goalId: 'viaje', accountId, date: today, amountMinor, createdAt: created })
  const allocations = [put('banco', 80_000), put('ahorro', 40_000), put('banco', -20_000)]
  it('sugiere una aportación mensual hacia arriba', () => {
    expect(goalStatus(goal, allocations, today)).toMatchObject({ savedMinor: 100_000, remainingMinor: 900_000, monthsLeft: 3, monthlyMinor: 300_000, percent: 10 })
    expect(goalStatus({ ...goal, targetMinor: 100_001 }, allocations, today).monthlyMinor).toBe(1)
    expect(goalStatus({ ...goal, targetDate: '2026-12-01' }, allocations, today)).toMatchObject({ isLate: true, monthlyMinor: null })
    expect([monthsUntil(today, '2027-03-24'), monthsUntil(today, '2026-12-24')]).toEqual([4, 1])
  })
  it('solo descuenta lo apartado en efectivo o débito, hasta completar la meta', () => {
    expect(spendable(books({ goals: [goal], allocations }))).toMatchObject({ setAsideMinor: 60_000, totalMinor: 940_000 })
    expect(spendable(books({ goals: [{ ...goal, completedAt: created }], allocations })).totalMinor).toBe(1_000_000)
  })
})

describe('préstamos', () => {
  const pay = (date: string, amount: string) => tx(date, amount, { kind: 'transfer', toAccountId: 'prestamo' })
  const dues = (txs: Transaction[], until = '2027-02-05') => loanDues(loan, txs, today, until).map((d) => [d.date, d.leftMinor])
  it('conserva lo vencido y un pago tardío lo cubre primero', () => {
    expect(dues([])).toEqual([['2026-12-05', 100_000], ['2027-01-05', 100_000], ['2027-02-05', 100_000]])
    expect(dues([pay('2026-12-10', '1500')])).toEqual([['2027-01-05', 50_000], ['2027-02-05', 100_000]])
  })
  it('un pago grande no adelanta más de una mensualidad', () => {
    expect(dues([pay('2026-12-04', '5000')])).toEqual([['2027-01-05', 100_000], ['2027-02-05', 100_000]])
    expect(dues([pay('2026-12-20', '5000')])).toEqual([['2027-02-05', 100_000]])
  })
  it('cuenta un pago hecho el mismo día en que se capturan las condiciones', () => {
    const fresh = { ...loan, debt: { ...terms, since: today } }
    expect(loanDues(fresh, [pay(today, '1000')], today, '2027-02-05').map((d) => d.date)).toEqual(['2027-02-05'])
  })
  it('nunca pide más de lo que se debe', () => {
    expect(dues([pay('2026-12-04', '9500')])).toEqual([['2027-01-05', 50_000]])
  })
  it('no se suma con su transferencia recurrente ni con un pago programado', () => {
    const until = '2027-01-10'
    const total = (over: Partial<Books>) => obligations(books({ accounts, ...over }), until).map((o) => [o.kind, o.amountMinor])
    const linked = rule({ id: 'abono', kind: 'transfer', toAccountId: 'prestamo', amountMinor: 120_000, frequency: 'monthly', startDate: '2027-01-05', isPayday: false })
    expect(total({ rules: [linked] })).toEqual([['recurring', 120_000]])
    expect(total({ transactions: [pay('2026-12-04', '1000'), pay('2027-01-03', '1000')] })).toEqual([['scheduled', 100_000]])
  })
})

describe('estrategias de deuda', () => {
  const debt = (id: string, balanceMinor: number, annualRateBp: number, minPaymentMinor: number): Debt => ({ id, name: id, balanceMinor, annualRateBp, minPaymentMinor })
  it('calcula intereses y meses', () => {
    expect(payoff([debt('a', 100_000, 1_200, 50_000)], 0, 'snowball')).toEqual({ months: 3, interestMinor: 1_525, order: [{ id: 'a', name: 'a', month: 3 }] })
    expect(payoff([], 0, 'snowball').months).toBe(0)
  })
  it('bola de nieve empieza por la menor; avalancha paga menos intereses', () => {
    const list = [debt('cara', 1_000_000, 6_000, 60_000), debt('chica', 500_000, 1_000, 30_000)]
    const snowball = payoff(list, 100_000, 'snowball')
    const avalanche = payoff(list, 100_000, 'avalanche')
    expect(snowball.order[0]?.id).toBe('chica')
    expect(avalanche.order[0]?.id).toBe('cara')
    expect(avalanche.interestMinor).toBeLessThan(snowball.interestMinor)
  })
  it('avisa cuando el pago no cubre los intereses', () => {
    expect(payoff([debt('a', 1_000_000, 6_000, 10_000)], 0, 'avalanche').months).toBeNull()
    expect(payoff([debt('a', 1_000_000, 6_000, 50_000)], 0, 'avalanche').months).toBeNull()
  })
  it('separa el MSI por cobrar', () => {
    const card = account('tarjeta', { type: 'credit', openingMinor: -500_000, card: { limitMinor: 2_000_000, closingDay: 15, due: { kind: 'after', days: 20 } }, debt: { ...terms, payDay: null } })
    const plan = { id: 'p', cardId: 'tarjeta', transactionId: null, categoryId: null, description: 'x', totalMinor: 300_000, months: 3, firstMonth: '2027-01', settledOn: null, createdAt: created }
    const result = debtList(books({ accounts: [card, account('otra', { type: 'credit', openingMinor: -1 })], plans: [plan] }))
    expect(result).toMatchObject({ debts: [{ balanceMinor: 200_000 }], installmentsMinor: 300_000, incomplete: [{ id: 'otra' }] })
  })
})

describe('proyección', () => {
  const budget = (categoryId: string, amountMinor: number): Budget => ({ id: categoryId, scope: 'money', categoryId, fromMonth: '2026-12', amountMinor, rollover: false, isDemo: false })
  it('no resta dos veces un recurrente que ya está en el presupuesto', () => {
    const own = books({ rules: [rent], budgets: [budget('casa', 500_000)] })
    const result = project(own, 8, true)
    expect(result).toMatchObject({ startMinor: 1_000_000, incomeMinor: 0, paymentsMinor: -450_000, dailyMinor: 50_000, endMinor: 500_000, firstNegative: null })
    expect(result.points).toHaveLength(9)
    expect(project(own, 8, false).endMinor).toBe(550_000)
  })
  it('encuentra el primer día negativo y el punto más bajo', () => {
    const result = project(books({ accounts: [account('banco', { openingMinor: 100_000 })], rules: [rent, rule({ startDate: '2026-12-30' })] }), 30, false)
    expect(result.firstNegative).toMatchObject({ date: '2026-12-28', balanceMinor: -350_000 })
    expect(result.lowest.date).toBe('2026-12-28')
    expect(result.startMinor + result.incomeMinor + result.paymentsMinor).toBe(result.endMinor)
  })
  it('usa turnos y limita lo demás al ingreso conservador', () => {
    const own = books({ rules: [rule()], jobs: [job], shifts: [shift('2026-12-20')], manualIncomeMinor: 800_000 })
    const events = project(own, 9, false).points.flatMap((p) => p.events)
    expect(events.map((e) => [e.date, e.amountMinor, e.note])).toEqual([['2026-12-25', 97_200, 'shifts'], ['2027-01-01', 184_615, 'conservative']])
  })
  it('sin recurrentes de ingreso usa el conservador al cierre de mes', () => {
    const own = books({ manualIncomeMinor: 800_000, transactions: [tx('2026-12-10', '3000', { kind: 'income' })] })
    const result = project(own, 60, false)
    expect(result.points.flatMap((p) => p.events).map((e) => [e.date, e.amountMinor])).toEqual([['2026-12-31', 500_000], ['2027-01-31', 800_000]])
  })
  it('no supone recibido un ingreso vencido', () => {
    const result = project(books({ rules: [rule({ startDate: '2026-12-22' })] }), 5, false)
    expect(result.incomeMinor).toBe(0)
    expect(result.lateIncome).toHaveLength(1)
  })
})
