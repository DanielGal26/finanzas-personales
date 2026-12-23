import { z } from 'zod'
import { isIsoDate } from './dates'

// Sin generar código en tiempo de ejecución: lo prohíbe la política de seguridad del sitio.
z.config({ jitless: true })

/** Forma de los datos guardados. Cambiarla exige una nueva versión y su migración. */
export const SCHEMA_VERSION = 2

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const dayOfMonth = z.number().int().min(1).max(31)
const id = z.string().min(1).max(64)
const minor = z.number().int().refine(Number.isSafeInteger)
const positive = minor.positive()
const date = z.string().refine(isIsoDate, 'Fecha inválida')
const instant = z.iso.datetime()
const rate = z.number().int().positive()

export const currencySchema = z.enum(['MXN', 'USD'])
export const accountTypeSchema = z.enum([
  'cash',
  'debit',
  'savings',
  'credit',
  'voucher',
  'investment',
  'loan',
])
export const colorSchema = z.enum(['azul', 'verde', 'magenta', 'ocre', 'morado', 'terracota', 'gris'])

export const cardTermsSchema = z.strictObject({
  limitMinor: positive,
  closingDay: dayOfMonth,
  due: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('after'), days: z.number().int().min(1).max(60) }),
    z.strictObject({ kind: z.literal('fixed'), day: dayOfMonth }),
  ]),
})

export const accountSchema = z.strictObject({
  id,
  name: z.string().trim().min(1).max(60),
  type: accountTypeSchema,
  currency: currencySchema,
  /** Negativo cuando es deuda. Ya incluye todo lo ocurrido antes de openingDate. */
  openingMinor: minor,
  openingDate: date,
  color: colorSchema,
  archivedAt: instant.nullable(),
  isDemo: z.boolean(),
  createdAt: instant,
  /** Solo en tarjetas de crédito; null mientras no se configuren. */
  card: cardTermsSchema.nullable(),
}).refine((a) => a.card === null || a.type === 'credit', 'Solo una tarjeta tiene corte')

export const categorySchema = z.strictObject({
  id,
  name: z.string().trim().min(1).max(40),
  parentId: id.nullable(),
  kind: z.enum(['expense', 'income']),
  archivedAt: instant.nullable(),
})

export const tagSchema = z.strictObject({ id, name: z.string().trim().min(1).max(30) })

export const fxRateSchema = z.strictObject({
  date,
  /** MXN por 1 USD × 1,000,000 */
  rateMicros: rate,
  isDemo: z.boolean(),
})

const splitSchema = z.strictObject({ categoryId: id.nullable(), amountMinor: positive })

const base = {
  id,
  date,
  accountId: id,
  payee: z.string().max(80),
  note: z.string().max(500),
  tagIds: z.array(id),
  /** Tipo de cambio de esta operación. Nunca se recalcula. */
  rateMicros: rate.nullable(),
  createdAt: instant,
  updatedAt: instant,
  deletedAt: instant.nullable(),
}

const categorized = {
  ...base,
  /** En la moneda de la cuenta. */
  amountMinor: positive,
  /** Equivalente en MXN al momento de la operación. */
  mxnMinor: minor.nonnegative(),
  /** Moneda y monto capturados, cuando difieren de los de la cuenta. */
  originalCurrency: currencySchema.nullable(),
  originalMinor: positive.nullable(),
  /** En la moneda capturada; suman exactamente el monto capturado. */
  splits: z.array(splitSchema).min(1),
}

export const transactionSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({ ...categorized, kind: z.literal('expense') }),
    z.strictObject({ ...categorized, kind: z.literal('income') }),
    z.strictObject({ ...categorized, kind: z.literal('refund'), refundOfId: id.nullable() }),
    z.strictObject({
      ...base,
      kind: z.literal('transfer'),
      amountMinor: positive,
      toAccountId: id,
      toAmountMinor: positive,
      mxnMinor: minor.nonnegative(),
    }),
    /** Diferencia con signo entre el saldo real y el calculado. */
    z.strictObject({ ...base, kind: z.literal('adjustment'), amountMinor: minor }),
  ])
  .superRefine((tx, ctx) => {
    if (tx.kind === 'transfer' && tx.accountId === tx.toAccountId)
      ctx.addIssue({ code: 'custom', message: 'La transferencia usa la misma cuenta' })
    if ('splits' in tx) {
      const sum = tx.splits.reduce((s, part) => s + part.amountMinor, 0)
      if (sum !== (tx.originalMinor ?? tx.amountMinor))
        ctx.addIssue({ code: 'custom', message: 'La división no suma el total' })
      if ((tx.originalMinor === null) !== (tx.originalCurrency === null))
        ctx.addIssue({ code: 'custom', message: 'Moneda original incompleta' })
    }
  })

/** Compra a meses sin intereses. Sus mensualidades se calculan, no se guardan. */
export const installmentPlanSchema = z
  .strictObject({
    id,
    cardId: id,
    /** null si la compra ya estaba en curso al empezar a usar la app. */
    transactionId: id.nullable(),
    /** Solo para compras en curso; las demás usan la categoría del movimiento. */
    categoryId: id.nullable(),
    description: z.string().max(80),
    totalMinor: positive,
    months: z.number().int().min(2).max(60),
    /** Mes del corte que cobra la primera mensualidad. */
    firstMonth: month,
    /** Desde esta fecha, lo que falta pasa al siguiente corte. */
    settledOn: date.nullable(),
    createdAt: instant,
  })
  .refine((p) => p.totalMinor >= p.months, 'El monto no alcanza para tantos meses')

/** Cifra real del estado de cuenta; tiene prioridad sobre la calculada. */
export const cardStatementSchema = z.strictObject({
  id,
  cardId: id,
  closingDate: date,
  payMinor: minor.nonnegative(),
})

export const recurringRuleSchema = z
  .strictObject({
    id,
    name: z.string().trim().min(1).max(80),
    kind: z.enum(['expense', 'income', 'transfer']),
    /** En la moneda de la cuenta. */
    amountMinor: positive,
    accountId: id,
    toAccountId: id.nullable(),
    categoryId: id.nullable(),
    frequency: z.enum(['weekly', 'biweekly', 'monthly', 'yearly']),
    startDate: date,
    /** Quincenal: el otro día del mes. */
    secondDay: dayOfMonth.nullable(),
    endDate: date.nullable(),
    /** Ingreso cuya fecha marca el "próximo ingreso". */
    isPayday: z.boolean(),
    createdAt: instant,
  })
  .refine((r) => (r.kind === 'transfer') === (r.toAccountId !== null), 'Destino inválido')
  .refine((r) => r.toAccountId !== r.accountId, 'La transferencia usa la misma cuenta')
  .refine((r) => (r.frequency === 'biweekly') === (r.secondDay !== null), 'Quincena inválida')

/** Excepción o resultado de una fecha. El id "regla:fecha" impide duplicados. */
export const recurringOccurrenceSchema = z
  .strictObject({
    id: z.string().max(80),
    ruleId: id,
    scheduledDate: date,
    status: z.enum(['confirmed', 'skipped', 'edited']),
    date: date.nullable(),
    amountMinor: positive.nullable(),
    transactionId: id.nullable(),
  })
  .refine((o) => o.id === `${o.ruleId}:${o.scheduledDate}`, 'Ocurrencia inválida')

export const budgetSchema = z
  .strictObject({
    id,
    scope: z.enum(['money', 'vouchers']),
    /** null = todo el gasto con vales. */
    categoryId: id.nullable(),
    /** Aplica desde este mes hasta que otro lo sustituya. Monto 0 = sin presupuesto. */
    fromMonth: month,
    amountMinor: minor.nonnegative(),
    rollover: z.boolean(),
    isDemo: z.boolean(),
  })
  .refine((b) => b.categoryId !== null || b.scope === 'vouchers', 'Falta la categoría')

export const settingsSchema = z.strictObject({
  id: z.literal('app'),
  theme: z.enum(['system', 'light', 'dark']),
  lastAccountId: id.nullable(),
  lastBackupAt: instant.nullable(),
})

export type Account = z.infer<typeof accountSchema>
export type AccountType = z.infer<typeof accountTypeSchema>
export type AccountColor = z.infer<typeof colorSchema>
export type Category = z.infer<typeof categorySchema>
export type Tag = z.infer<typeof tagSchema>
export type FxRate = z.infer<typeof fxRateSchema>
export type Transaction = z.infer<typeof transactionSchema>
export type TransactionKind = Transaction['kind']
export type CategorizedTransaction = Extract<Transaction, { splits: unknown }>
export type CardTerms = z.infer<typeof cardTermsSchema>
export type InstallmentPlan = z.infer<typeof installmentPlanSchema>
export type CardStatement = z.infer<typeof cardStatementSchema>
export type RecurringRule = z.infer<typeof recurringRuleSchema>
export type RecurringOccurrence = z.infer<typeof recurringOccurrenceSchema>
export type Budget = z.infer<typeof budgetSchema>
export type Settings = z.infer<typeof settingsSchema>

export const isCategorized = (tx: Transaction): tx is CategorizedTransaction => 'splits' in tx
export const isDebt = (type: AccountType) => type === 'credit' || type === 'loan'
export const isLiquid = (type: AccountType) => type === 'cash' || type === 'debit'
