import { z } from 'zod'
import {
  accountSchema,
  allocationSchema,
  budgetSchema,
  cardStatementSchema,
  categoryRuleSchema,
  categorySchema,
  fxRateSchema,
  goalSchema,
  importBatchSchema,
  installmentPlanSchema,
  isCategorized,
  jobSchema,
  recurringOccurrenceSchema,
  recurringRuleSchema,
  SCHEMA_VERSION,
  settingsSchema,
  shiftSchema,
  tagSchema,
  transactionSchema,
} from './schema'

export const BACKUP_FORMAT = 'finanzas-personales'
export const BACKUP_REMINDER_DAYS = 14

export const backupDataSchema = z.strictObject({
  accounts: z.array(accountSchema),
  categories: z.array(categorySchema),
  tags: z.array(tagSchema),
  fxRates: z.array(fxRateSchema),
  transactions: z.array(transactionSchema),
  plans: z.array(installmentPlanSchema),
  statements: z.array(cardStatementSchema),
  rules: z.array(recurringRuleSchema),
  occurrences: z.array(recurringOccurrenceSchema),
  budgets: z.array(budgetSchema),
  jobs: z.array(jobSchema),
  shifts: z.array(shiftSchema),
  goals: z.array(goalSchema),
  allocations: z.array(allocationSchema),
  categoryRules: z.array(categoryRuleSchema),
  imports: z.array(importBatchSchema),
  settings: settingsSchema,
})
export type BackupData = z.infer<typeof backupDataSchema>

const envelopeSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.iso.datetime(),
  data: z.unknown(),
})

export type ParsedBackup =
  | { ok: true; exportedAt: string; data: BackupData }
  | { ok: false; error: string }

export function serializeBackup(data: BackupData, exportedAt: string): string {
  return JSON.stringify(
    { format: BACKUP_FORMAT, schemaVersion: SCHEMA_VERSION, exportedAt, data },
    null,
    2,
  )
}

/** Lleva los datos de una versión anterior a la actual, un paso por versión. */
function migrate(raw: unknown, version: number): unknown {
  let data = raw
  if (version < 2 && typeof data === 'object' && data !== null) {
    const accounts = 'accounts' in data && Array.isArray(data.accounts) ? data.accounts : []
    data = {
      ...data,
      accounts: accounts.map((a: object) => ({ ...a, card: null })),
      plans: [],
      statements: [],
      rules: [],
      occurrences: [],
      budgets: [],
    }
  }
  if (version < 3 && typeof data === 'object' && data !== null) {
    const accounts = 'accounts' in data && Array.isArray(data.accounts) ? data.accounts : []
    const settings = 'settings' in data && typeof data.settings === 'object' ? data.settings : {}
    data = {
      ...data,
      accounts: accounts.map((a: object) => ({ ...a, debt: null })),
      jobs: [],
      shifts: [],
      goals: [],
      allocations: [],
      settings: { ...settings, manualIncomeMinor: null, extraDebtMinor: 0 },
    }
  }
  if (version < 4 && typeof data === 'object' && data !== null) {
    const transactions = 'transactions' in data && Array.isArray(data.transactions) ? data.transactions : []
    data = {
      ...data,
      transactions: transactions.map((tx: object) => ({ ...tx, importId: null })),
      categoryRules: [],
      imports: [],
    }
  }
  return data
}

/** Valida un respaldo por completo antes de que algo toque la base de datos. */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'El archivo no es un JSON válido o está incompleto.' }
  }
  const envelope = envelopeSchema.safeParse(raw)
  if (!envelope.success)
    return { ok: false, error: 'Este archivo no es un respaldo de esta app.' }
  if (envelope.data.schemaVersion > SCHEMA_VERSION)
    return {
      ok: false,
      error: 'El respaldo viene de una versión más nueva. Actualiza la app e inténtalo otra vez.',
    }
  const parsed = backupDataSchema.safeParse(
    migrate(envelope.data.data, envelope.data.schemaVersion),
  )
  if (!parsed.success) {
    const where = parsed.error.issues[0]?.path.join(' › ') || 'contenido'
    return { ok: false, error: `El respaldo tiene datos dañados (${where}).` }
  }
  const problem = findBrokenReference(parsed.data)
  return problem
    ? { ok: false, error: problem }
    : { ok: true, exportedAt: envelope.data.exportedAt, data: parsed.data }
}

function findBrokenReference(data: BackupData): string | null {
  const ids = (list: { id: string }[]) => new Set(list.map((x) => x.id))
  const accounts = ids(data.accounts)
  const categories = ids(data.categories)
  const tags = ids(data.tags)
  const transactions = ids(data.transactions)
  const rules = ids(data.rules)
  const imports = ids(data.imports)
  const lists: { id: string }[][] = [
    data.accounts,
    data.categories,
    data.tags,
    data.transactions,
    data.plans,
    data.statements,
    data.rules,
    data.occurrences,
    data.budgets,
    data.jobs,
    data.shifts,
    data.goals,
    data.allocations,
    data.categoryRules,
    data.imports,
    data.fxRates.map((r) => ({ id: r.date })),
  ]
  if (lists.some((list) => ids(list).size !== list.length))
    return 'El respaldo tiene elementos repetidos.'
  if (data.categories.some((c) => c.parentId && !categories.has(c.parentId)))
    return 'El respaldo tiene una subcategoría sin categoría principal.'
  for (const tx of data.transactions) {
    const accountIds = tx.kind === 'transfer' ? [tx.accountId, tx.toAccountId] : [tx.accountId]
    if (accountIds.some((id) => !accounts.has(id)))
      return `El movimiento del ${tx.date} usa una cuenta que no existe en el respaldo.`
    if (isCategorized(tx) && tx.splits.some((s) => s.categoryId && !categories.has(s.categoryId)))
      return `El movimiento del ${tx.date} usa una categoría que no existe en el respaldo.`
    if (tx.tagIds.some((id) => !tags.has(id)))
      return `El movimiento del ${tx.date} usa una etiqueta que no existe en el respaldo.`
    if (tx.importId && !imports.has(tx.importId))
      return `El movimiento del ${tx.date} viene de una importación que no existe en el respaldo.`
  }
  if (data.categoryRules.some((r) => !categories.has(r.categoryId)))
    return 'El respaldo tiene una regla de una categoría que no existe.'
  const cards = new Set(data.accounts.filter((a) => a.card).map((a) => a.id))
  if (
    data.plans.some(
      (p) =>
        !cards.has(p.cardId) ||
        (p.transactionId && !transactions.has(p.transactionId)) ||
        (p.categoryId && !categories.has(p.categoryId)),
    ) ||
    data.statements.some((s) => !cards.has(s.cardId))
  )
    return 'El respaldo tiene pagos a meses o cortes sin su tarjeta o su compra.'
  if (
    data.rules.some(
      (r) =>
        !accounts.has(r.accountId) ||
        (r.toAccountId && !accounts.has(r.toAccountId)) ||
        (r.categoryId && !categories.has(r.categoryId)),
    ) ||
    data.occurrences.some(
      (o) => !rules.has(o.ruleId) || (o.transactionId && !transactions.has(o.transactionId)),
    )
  )
    return 'El respaldo tiene un recurrente con datos que no existen.'
  if (data.budgets.some((b) => b.categoryId && !categories.has(b.categoryId)))
    return 'El respaldo tiene un presupuesto de una categoría que no existe.'
  const jobs = ids(data.jobs)
  if (
    data.jobs.some((j) => j.ruleId && !rules.has(j.ruleId)) ||
    data.shifts.some((s) => !jobs.has(s.jobId))
  )
    return 'El respaldo tiene un trabajo o un turno con datos que no existen.'
  const goals = ids(data.goals)
  if (data.allocations.some((a) => !goals.has(a.goalId) || !accounts.has(a.accountId)))
    return 'El respaldo tiene dinero apartado sin su meta o su cuenta.'
  return null
}

/** Sin respaldo previo, cuenta desde que se empezó a usar la app. */
export function backupIsDue(
  lastBackupAt: string | null,
  firstUseAt: string | null,
  now: Date,
): boolean {
  const since = lastBackupAt ?? firstUseAt
  return since !== null && now.getTime() - Date.parse(since) >= BACKUP_REMINDER_DAYS * 86_400_000
}
