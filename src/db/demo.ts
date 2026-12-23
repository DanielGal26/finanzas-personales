import { budgetId } from '../domain/budgets'
import { addDays, dayOf, monthOf, shiftMonth } from '../domain/dates'
import { buildTransaction, emptyDraft, type Draft } from '../domain/draft'
import {
  accountSchema,
  allocationSchema,
  budgetSchema,
  goalSchema,
  installmentPlanSchema,
  jobSchema,
  recurringRuleSchema,
  shiftSchema,
  type Account,
  type Budget,
  type RecurringRule,
  type Transaction,
} from '../domain/schema'
import { db } from './db'
import { dropEmptyImports, getSettings, updateSettings, UserError } from './repo'

const account = (
  id: string,
  name: string,
  type: Account['type'],
  openingMinor: number,
  color: Account['color'],
  openingDate: string,
  currency: Account['currency'] = 'MXN',
  card: Account['card'] = null,
  debt: Account['debt'] = null,
): Account =>
  accountSchema.parse({
    id: `demo-${id}`,
    name,
    type,
    currency,
    openingMinor,
    openingDate,
    color,
    archivedAt: null,
    isDemo: true,
    createdAt: new Date().toISOString(),
    card,
    debt,
  })

/** [días atrás, cuenta, monto, categoría, comercio, cambios] */
type Row = [number, string, string, string, string, Partial<Draft>?]

const ROWS: Row[] = [
  [58, 'debito', '4500', 'renta', 'Renta'],
  [56, 'debito', '6180.40', 'sueldo', 'Nómina', { kind: 'income' }],
  [54, 'debito', '1326.70', 'despensa', 'Súper'],
  [49, 'debito', '4975', 'sueldo', 'Nómina', { kind: 'income' }],
  [45, 'credito', '899', 'ropa', 'Tienda de ropa'],
  [42, 'debito', '5530.80', 'sueldo', 'Nómina', { kind: 'income' }],
  [38, 'debito', '612', 'servicios', 'Recibo de luz'],
  [35, 'debito', '899', '', 'Pago de tarjeta', { kind: 'transfer', toAccountId: 'demo-credito' }],
  [28, 'debito', '4500', 'renta', 'Renta'],
  [27, 'debito', '5890.25', 'sueldo', 'Nómina', { kind: 'income' }],
  [26, 'vales', '1200', 'vales', 'Depósito de vales', { kind: 'income' }],
  [24, 'vales', '486.90', 'despensa', 'Súper'],
  [21, 'dolares', '64.20', 'streaming', 'Pago de streaming', { kind: 'income', currency: 'USD', rateText: '17.32' }],
  [20, 'debito', '4710', 'sueldo', 'Nómina', { kind: 'income' }],
  [18, 'debito', '1000', '', '', { kind: 'transfer', toAccountId: 'demo-ahorro', note: 'Ahorro del mes' }],
  [16, 'credito', '219', 'suscripciones', 'Suscripción de video'],
  [14, 'debito', '1500', '', '', { kind: 'transfer', toAccountId: 'demo-efectivo', note: 'Retiro en cajero' }],
  [13, 'debito', '6025.50', 'sueldo', 'Nómina', { kind: 'income' }],
  [12, 'efectivo', '95', 'restaurantes', 'Tacos'],
  [11, 'debito', '540', 'gasolina', 'Gasolinera'],
  [9, 'credito', '748.50', 'restaurantes', 'Cena'],
  [8, 'debito', '350', 'ventas', 'Venta en línea', { kind: 'income' }],
  [7, 'efectivo', '62', 'cafe', 'Cafetería'],
  [
    6,
    'debito',
    '812.40',
    '',
    'Súper',
    {
      splits: [
        { categoryId: 'cat-despensa', amountText: '640.40' },
        { categoryId: 'cat-salud', amountText: '172' },
      ],
    },
  ],
  [5, 'debito', '5240', 'sueldo', 'Nómina', { kind: 'income' }],
  [4, 'debito', '134.80', 'apps', 'Viaje por app'],
  [3, 'vales', '318.60', 'despensa', 'Súper'],
  [2, 'credito', '148.50', 'restaurantes', 'Cena', { kind: 'refund', note: 'Cobro duplicado' }],
  [1, 'efectivo', '48', 'tienda', 'Tienda de la esquina'],
  [0, 'efectivo', '85', 'cafe', 'Desayuno'],
]

const rule = (
  slug: string,
  name: string,
  amountMinor: number,
  startDate: string,
  over: Partial<RecurringRule> = {},
): RecurringRule =>
  recurringRuleSchema.parse({
    id: `demo-${slug}`,
    name,
    kind: 'expense',
    amountMinor,
    accountId: 'demo-debito',
    toAccountId: null,
    categoryId: null,
    frequency: 'monthly',
    startDate,
    secondDay: null,
    endDate: null,
    isPayday: false,
    createdAt: new Date().toISOString(),
    ...over,
  })

/** Carga datos ficticios. Solo sin cuentas, para no mezclarlos con los reales. */
export async function loadDemo(today: string) {
  const start = addDays(today, -60)
  const accounts = [
    account('debito', 'Banco Ejemplo', 'debit', 120_000, 'azul', start),
    account('efectivo', 'Cartera', 'cash', 62_000, 'verde', start),
    account('vales', 'Omonel (ejemplo)', 'voucher', 43_050, 'ocre', start),
    account('ahorro', 'Ahorro', 'savings', 1_200_000, 'morado', start),
    account('credito', 'Tarjeta Ejemplo', 'credit', -724_000, 'magenta', start, 'MXN', {
      limitMinor: 2_500_000,
      closingDay: dayOf(addDays(today, -12)),
      due: { kind: 'after', days: 20 },
    }, { annualRateBp: 5_490, minPaymentMinor: 60_000, payDay: null, since: today }),
    account('prestamo', 'Préstamo Ejemplo', 'loan', -300_000, 'gris', start, 'MXN', null, {
      annualRateBp: 2_800,
      minPaymentMinor: 40_000,
      payDay: dayOf(addDays(today, 6)),
      since: today,
    }),
    account('dolares', 'Cuenta en dólares', 'debit', 12_000, 'terracota', start, 'USD'),
  ]
  await db.transaction('rw', db.tables, async () => {
    if (await db.accounts.count())
      throw new UserError('Los datos de ejemplo solo se cargan cuando no hay cuentas.')
    const categories = await db.categories.toArray()
    const known = new Set(categories.map((c) => c.id))
    const transactions = ROWS.map(([ago, slug, amountText, category, payee, over], i): Transaction => {
      const date = addDays(today, -ago)
      const categoryId = known.has(`cat-${category}`) ? `cat-${category}` : ''
      const draft: Draft = {
        ...emptyDraft(date, `demo-${slug}`),
        amountText,
        payee,
        splits: [{ categoryId, amountText: '' }],
        ...over,
      }
      draft.splits = draft.splits.map((s) => (known.has(s.categoryId) ? s : { ...s, categoryId: '' }))
      const now = `${date}T18:00:00.000Z`
      const result = buildTransaction(draft, { accounts, categories, now }, { id: `demo-${i}`, tagIds: [] })
      if (!result.ok) throw new Error(`Ejemplo inválido: ${JSON.stringify(result.errors)}`)
      return result.value
    })
    const category = (slug: string) => (known.has(`cat-${slug}`) ? `cat-${slug}` : null)
    await db.accounts.bulkAdd(accounts)
    await db.rules.bulkAdd([
      rule('renta', 'Renta', 450_000, addDays(today, 2), { categoryId: category('renta') }),
      rule('luz', 'Recibo de luz', 61_200, addDays(today, 4), { categoryId: category('servicios') }),
      rule('video', 'Suscripción de video', 21_900, addDays(today, 14), {
        accountId: 'demo-credito',
        categoryId: category('suscripciones'),
      }),
      rule('nomina', 'Nómina', 520_000, addDays(today, 9), {
        kind: 'income',
        frequency: 'weekly',
        categoryId: category('sueldo'),
        isPayday: true,
      }),
    ])
    await db.plans.add(
      installmentPlanSchema.parse({
        id: 'demo-celular',
        cardId: 'demo-credito',
        transactionId: null,
        categoryId: null,
        description: 'Celular',
        totalMinor: 900_000,
        months: 12,
        firstMonth: shiftMonth(monthOf(addDays(today, -12)), -5),
        settledOn: null,
        createdAt: new Date().toISOString(),
      }),
    )
    const month = shiftMonth(monthOf(today), -1)
    const budgets: [Budget['scope'], string | null, number][] = [
      ['money', category('comida'), 100_000],
      ['money', category('transporte'), 150_000],
      ['vouchers', null, 120_000],
    ]
    for (const [scope, categoryId, amountMinor] of budgets) {
      if (scope === 'money' && !categoryId) continue
      const id = budgetId(scope, categoryId, month)
      if (await db.budgets.get(id)) continue
      await db.budgets.add(
        budgetSchema.parse({ id, scope, categoryId, fromMonth: month, amountMinor, rollover: false, isDemo: true }),
      )
    }
    await db.transactions.bulkAdd(transactions)
    const createdAt = new Date().toISOString()
    const night = { kind: 'hour' as const, value: 1_800 }
    await db.jobs.add(
      jobSchema.parse({
        id: 'demo-trabajo',
        name: 'Trabajo Ejemplo',
        ruleId: 'demo-nomina',
        hourlyMinor: 12_000,
        night,
        deductionBp: 900,
        lagDays: 3,
        isDemo: true,
        createdAt,
      }),
    )
    await db.shifts.bulkAdd(
      [-1, 0, 1, 2, 4].map((offset, i) =>
        shiftSchema.parse({
          id: `demo-turno-${i}`,
          jobId: 'demo-trabajo',
          date: addDays(today, offset),
          minutes: 540,
          hourlyMinor: 12_000,
          night: i > 2 ? { ...night, minutes: 480 } : null,
          createdAt,
        }),
      ),
    )
    await db.goals.add(
      goalSchema.parse({
        id: 'demo-meta',
        name: 'Vacaciones',
        targetMinor: 1_500_000,
        targetDate: addDays(today, 200),
        completedAt: null,
        isDemo: true,
        createdAt,
      }),
    )
    await db.allocations.bulkAdd(
      [
        { accountId: 'demo-ahorro', amountMinor: 300_000 },
        { accountId: 'demo-debito', amountMinor: 150_000 },
      ].map((a, i) =>
        allocationSchema.parse({ id: `demo-apartado-${i}`, goalId: 'demo-meta', date: today, createdAt, ...a }),
      ),
    )
    await db.fxRates.put({ date: addDays(today, -21), rateMicros: 17_320_000, isDemo: true })
  })
}

/** Borra las cuentas de ejemplo y todo movimiento que las use. */
export async function removeDemo() {
  await db.transaction('rw', db.tables, async () => {
    const ids = new Set((await db.accounts.filter((a) => a.isDemo).toArray()).map((a) => a.id))
    await db.transactions
      .filter((tx) => ids.has(tx.accountId) || (tx.kind === 'transfer' && ids.has(tx.toAccountId)))
      .delete()
    await dropEmptyImports()
    const rules = db.rules.filter(
      (r) => ids.has(r.accountId) || (r.toAccountId !== null && ids.has(r.toAccountId)),
    )
    const ruleIds = await rules.primaryKeys()
    await db.occurrences.where('ruleId').anyOf(ruleIds).delete()
    const jobIds = await db.jobs.filter((j) => j.isDemo).primaryKeys()
    await db.shifts.where('jobId').anyOf(jobIds).delete()
    await db.jobs.bulkDelete(jobIds)
    await db.jobs.where('ruleId').anyOf(ruleIds).modify({ ruleId: null })
    const goalIds = await db.goals.filter((g) => g.isDemo).primaryKeys()
    await db.allocations.filter((a) => ids.has(a.accountId) || goalIds.includes(a.goalId)).delete()
    await db.goals.bulkDelete(goalIds)
    await rules.delete()
    await db.plans.where('cardId').anyOf([...ids]).delete()
    await db.statements.where('cardId').anyOf([...ids]).delete()
    await db.budgets.filter((b) => b.isDemo).delete()
    await db.accounts.bulkDelete([...ids])
    await db.fxRates.filter((r) => r.isDemo).delete()
    const { lastAccountId } = await getSettings()
    if (lastAccountId && ids.has(lastAccountId)) await updateSettings({ lastAccountId: null })
  })
}
