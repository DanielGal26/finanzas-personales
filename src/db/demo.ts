import { addDays } from '../domain/dates'
import { buildTransaction, emptyDraft, type Draft } from '../domain/draft'
import { accountSchema, type Account, type Transaction } from '../domain/schema'
import { db } from './db'
import { getSettings, updateSettings, UserError } from './repo'

const account = (
  id: string,
  name: string,
  type: Account['type'],
  openingMinor: number,
  color: Account['color'],
  openingDate: string,
  currency: Account['currency'] = 'MXN',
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
  [18, 'debito', '1000', '', '', { kind: 'transfer', toAccountId: 'demo-ahorro', note: 'Apartado del mes' }],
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

/** Carga datos ficticios. Solo sin cuentas, para no mezclarlos con los reales. */
export async function loadDemo(today: string) {
  const start = addDays(today, -60)
  const accounts = [
    account('debito', 'Banco Ejemplo', 'debit', 850_000, 'azul', start),
    account('efectivo', 'Cartera', 'cash', 62_000, 'verde', start),
    account('vales', 'Omonel (ejemplo)', 'voucher', 43_050, 'ocre', start),
    account('ahorro', 'Ahorro', 'savings', 1_200_000, 'morado', start),
    account('credito', 'Tarjeta Ejemplo', 'credit', -124_000, 'magenta', start),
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
    await db.accounts.bulkAdd(accounts)
    await db.transactions.bulkAdd(transactions)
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
    await db.accounts.bulkDelete([...ids])
    await db.fxRates.filter((r) => r.isDemo).delete()
    const { lastAccountId } = await getSettings()
    if (lastAccountId && ids.has(lastAccountId)) await updateSettings({ lastAccountId: null })
  })
}
