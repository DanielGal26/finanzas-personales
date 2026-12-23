import { accountBalance } from '../domain/balances'
import { activeAllocations } from '../domain/goals'
import { formatMoney } from '../domain/money'
import { serializeBackup, type BackupData } from '../domain/backup'
import { monthOf } from '../domain/dates'
import { occurrenceId } from '../domain/schedule'
import { nextClosing, statementId } from '../domain/cards'
import { budgetId } from '../domain/budgets'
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
  isDebt,
  jobSchema,
  recurringOccurrenceSchema,
  recurringRuleSchema,
  shiftSchema,
  tagSchema,
  transactionSchema,
  type Account,
  type Allocation,
  type Budget,
  type Category,
  type CategoryRule,
  type FxRate,
  type Goal,
  type ImportBatch,
  type InstallmentPlan,
  type Job,
  type RecurringOccurrence,
  type RecurringRule,
  type Settings,
  type Shift,
  type Transaction,
} from '../domain/schema'
import { db, defaultCategories, defaultSettings } from './db'

/** Error cuyo mensaje se puede mostrar tal cual. */
export class UserError extends Error {}

// randomUUID solo existe en HTTPS o localhost; así también funciona al probar en la red local.
export const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

const nowIso = () => new Date().toISOString()

// ── Ajustes ─────────────────────────────────────────────────────────────

export const getSettings = async (): Promise<Settings> =>
  (await db.settings.get('app')) ?? defaultSettings()

export const updateSettings = async (changes: Partial<Omit<Settings, 'id'>>) => {
  await db.settings.put({ ...(await getSettings()), ...changes })
}

export const saveRate = async (rate: FxRate) => {
  await db.fxRates.put(fxRateSchema.parse(rate))
}

const rulesOf = (accountId: string) =>
  db.rules.where('accountId').equals(accountId).or('toAccountId').equals(accountId)

// ── Cuentas ─────────────────────────────────────────────────────────────

const usesAccount = (id: string) => db.transactions.where('accountId').equals(id).or('toAccountId').equals(id)

export async function saveAccount(account: Account) {
  const value = accountSchema.parse(account)
  await db.transaction('rw', db.tables, async () => {
    const previous = await db.accounts.get(value.id)
    if (previous && previous.currency !== value.currency) {
      const used = (await usesAccount(value.id).count()) + (await rulesOf(value.id).count())
      if (used) throw new UserError('No puedes cambiar la moneda de una cuenta con movimientos o recurrentes.')
    }
    if (
      (isDebt(value.type) || value.type === 'voucher' || value.currency !== 'MXN') &&
      (await db.allocations.where('accountId').equals(value.id).count())
    )
      throw new UserError('Esta cuenta tiene dinero apartado para metas. Libéralo antes de cambiarla.')
    if (previous?.card && !value.card) {
      if (await db.plans.where('cardId').equals(value.id).count())
        throw new UserError('Esta tarjeta tiene compras a meses: necesita límite, corte y fecha de pago.')
      await db.statements.where('cardId').equals(value.id).delete()
    }
    await db.accounts.put(value)
  })
}

export const setAccountArchived = (id: string, archived: boolean) =>
  db.accounts.update(id, { archivedAt: archived ? nowIso() : null })

export async function deleteAccount(id: string) {
  await db.transaction('rw', db.tables, async () => {
    if (await usesAccount(id).count())
      throw new UserError('Esta cuenta tiene movimientos. Archívala para conservar tu historial.')
    if ((await rulesOf(id).count()) || (await db.plans.where('cardId').equals(id).count()))
      throw new UserError('Esta cuenta tiene recurrentes o compras a meses. Elimínalos primero o archívala.')
    const kept = activeAllocations(
      await db.goals.toArray(),
      await db.allocations.where('accountId').equals(id).toArray(),
    )
    if (kept.reduce((sum, a) => sum + a.amountMinor, 0) !== 0)
      throw new UserError('Esta cuenta tiene dinero apartado para metas. Libéralo primero.')
    await db.allocations.where('accountId').equals(id).delete()
    await db.statements.where('cardId').equals(id).delete()
    await db.accounts.delete(id)
    if ((await getSettings()).lastAccountId === id) await updateSettings({ lastAccountId: null })
  })
}

/** Ajusta la cuenta a su saldo real y devuelve la diferencia. */
export async function reconcile(accountId: string, realMinor: number, today: string) {
  return db.transaction('rw', db.accounts, db.transactions, async () => {
    const account = await db.accounts.get(accountId)
    if (!account) throw new UserError('La cuenta ya no existe.')
    if (account.openingDate > today)
      throw new UserError('El saldo inicial tiene fecha futura. Corrígela antes de conciliar.')
    const difference = realMinor - accountBalance(account, await usesAccount(accountId).toArray(), today)
    if (difference !== 0) {
      const now = nowIso()
      await db.transactions.add(
        transactionSchema.parse({
          id: newId(),
          kind: 'adjustment',
          date: today,
          accountId,
          amountMinor: difference,
          payee: '',
          note: 'Conciliación con el saldo real',
          tagIds: [],
          importId: null,
          rateMicros: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        } satisfies Transaction),
      )
    }
    return difference
  })
}

// ── Movimientos ─────────────────────────────────────────────────────────

/** Busca o crea etiquetas por nombre. Debe llamarse dentro de una transacción. */
async function tagIdsFor(names: readonly string[]): Promise<string[]> {
  const key = (name: string) => name.trim().toLocaleLowerCase('es-MX')
  const byName = new Map((await db.tags.toArray()).map((t) => [key(t.name), t.id]))
  const ids = new Set<string>()
  for (const name of names) {
    if (!name.trim()) continue
    let id = byName.get(key(name))
    if (!id) {
      id = newId()
      await db.tags.add(tagSchema.parse({ id, name: name.trim().slice(0, 30) }))
      byName.set(key(name), id)
    }
    ids.add(id)
  }
  return [...ids]
}

interface SaveOptions {
  /** Meses sin intereses. 1 = de contado. */
  months?: number
  /** Ocurrencia recurrente que este movimiento confirma. */
  confirms?: { ruleId: string; scheduledDate: string }
}

export async function saveTransaction(
  tx: Transaction,
  tagNames: readonly string[],
  { months = 1, confirms }: SaveOptions = {},
) {
  await db.transaction('rw', db.tables, async () => {
    if (confirms) await confirmOccurrence(confirms, tx.id)
    const isNew = !(await db.transactions.get(tx.id))
    await db.transactions.put(
      transactionSchema.parse({ ...tx, tagIds: await tagIdsFor(tagNames) }),
    )
    await syncPlan(tx, months)
    if (!isNew) return
    if (tx.rateMicros) await saveRate({ date: tx.date, rateMicros: tx.rateMicros, isDemo: false })
    await updateSettings({ lastAccountId: tx.accountId })
  })
}

const planIdFor = (transactionId: string) => `msi-${transactionId}`

/** Crea, actualiza o quita el plan a meses de una compra. */
async function syncPlan(tx: Transaction, months: number) {
  const id = planIdFor(tx.id)
  const card = (await db.accounts.get(tx.accountId))?.card
  if (tx.kind !== 'expense' || !card || months <= 1) {
    await db.plans.delete(id)
    return
  }
  if (tx.amountMinor < months) throw new UserError('El monto no alcanza para tantos meses.')
  const previous = await db.plans.get(id)
  await db.plans.put(
    installmentPlanSchema.parse({
      id,
      cardId: tx.accountId,
      transactionId: tx.id,
      categoryId: null,
      description: tx.payee || 'Compra a meses',
      totalMinor: tx.amountMinor,
      months,
      firstMonth: monthOf(nextClosing(tx.date, card)),
      settledOn: previous?.settledOn ?? null,
      createdAt: previous?.createdAt ?? tx.createdAt,
    } satisfies InstallmentPlan),
  )
}

const markDeleted = (ids: string[], deletedAt: string | null) =>
  db.transactions.where('id').anyOf(ids).modify({ deletedAt })

export const deleteTransactions = (ids: string[]) => markDeleted(ids, nowIso())
export const restoreTransactions = (ids: string[]) => markDeleted(ids, null)
export const emptyTrash = () =>
  db.transaction('rw', db.transactions, db.plans, db.occurrences, db.imports, async () => {
    const ids = await db.transactions.filter((tx) => tx.deletedAt !== null).primaryKeys()
    await db.plans.where('transactionId').anyOf(ids).delete()
    // Sin su movimiento, la ocurrencia vuelve a estar pendiente.
    await db.occurrences.where('transactionId').anyOf(ids).delete()
    await db.transactions.bulkDelete(ids)
    await dropEmptyImports()
  })

/** Cambia la categoría donde aplica (mismo tipo, sin dividir). Devuelve cuántos cambió. */
export async function setCategory(ids: string[], categoryId: string) {
  return db.transaction('rw', db.transactions, db.categories, async () => {
    const category = await db.categories.get(categoryId)
    if (!category) throw new UserError('La categoría ya no existe.')
    const matching = (await db.transactions.bulkGet(ids)).filter(
      (tx) =>
        tx !== undefined &&
        isCategorized(tx) &&
        tx.splits.length === 1 &&
        (tx.kind === 'income') === (category.kind === 'income'),
    )
    const updatedAt = nowIso()
    await db.transactions.bulkPut(
      matching.flatMap((tx) =>
        tx && isCategorized(tx)
          ? [{ ...tx, updatedAt, splits: tx.splits.map((s) => ({ ...s, categoryId })) }]
          : [],
      ),
    )
    return matching.length
  })
}

export async function addTag(ids: string[], name: string) {
  await db.transaction('rw', db.transactions, db.tags, async () => {
    const [tagId] = await tagIdsFor([name])
    if (!tagId) throw new UserError('Escribe el nombre de la etiqueta.')
    await db.transactions
      .where('id')
      .anyOf(ids)
      .modify((tx) => {
        if (!tx.tagIds.includes(tagId)) tx.tagIds.push(tagId)
        tx.updatedAt = nowIso()
      })
  })
}

// ── Tarjetas ────────────────────────────────────────────────────────────

/** Compra a meses que ya estaba en curso: su deuda ya está en el saldo inicial. */
export const savePlan = async (plan: InstallmentPlan) => {
  await db.plans.put(installmentPlanSchema.parse(plan))
}
export const settlePlan = (id: string, settledOn: string | null) => db.plans.update(id, { settledOn })
export const deletePlan = (id: string) => db.plans.delete(id)

/** Guarda la cifra del banco para un corte; null vuelve a la calculada. */
export async function saveStatement(cardId: string, closingDate: string, payMinor: number | null) {
  const id = statementId(cardId, closingDate)
  if (payMinor === null) await db.statements.delete(id)
  else await db.statements.put(cardStatementSchema.parse({ id, cardId, closingDate, payMinor }))
}

// ── Recurrentes ─────────────────────────────────────────────────────────

export const saveRule = async (rule: RecurringRule) => {
  await db.rules.put(recurringRuleSchema.parse(rule))
}

/** Los movimientos ya registrados se conservan. */
export const deleteRule = (id: string) =>
  db.transaction('rw', db.rules, db.occurrences, db.jobs, async () => {
    await db.occurrences.where('ruleId').equals(id).delete()
    await db.jobs.where('ruleId').equals(id).modify({ ruleId: null })
    await db.rules.delete(id)
  })

type OccurrenceKey = Pick<RecurringOccurrence, 'ruleId' | 'scheduledDate'>
const occurrenceKey = ({ ruleId, scheduledDate }: OccurrenceKey) => occurrenceId(ruleId, scheduledDate)

async function putOccurrence(key: OccurrenceKey, changes: Partial<RecurringOccurrence>) {
  const id = occurrenceKey(key)
  const previous = await db.occurrences.get(id)
  await db.occurrences.put(
    recurringOccurrenceSchema.parse({
      id,
      ruleId: key.ruleId,
      scheduledDate: key.scheduledDate,
      status: 'edited',
      date: previous?.date ?? null,
      amountMinor: previous?.amountMinor ?? null,
      transactionId: null,
      ...changes,
    }),
  )
}

async function confirmOccurrence(key: OccurrenceKey, transactionId: string) {
  const previous = await db.occurrences.get(occurrenceKey(key))
  if (previous?.status === 'confirmed' && previous.transactionId && previous.transactionId !== transactionId) {
    const registered = await db.transactions.get(previous.transactionId)
    if (registered && !registered.deletedAt) throw new UserError('Este pago ya estaba registrado.')
  }
  await putOccurrence(key, { status: 'confirmed', transactionId })
}

export const skipOccurrence = (key: OccurrenceKey) => putOccurrence(key, { status: 'skipped' })
export const restoreOccurrence = (key: OccurrenceKey) => putOccurrence(key, { status: 'edited' })
/** Cambia fecha o monto de una sola ocurrencia. */
export const editOccurrence = (key: OccurrenceKey, changes: { date: string; amountMinor: number }) =>
  putOccurrence(key, { status: 'edited', ...changes })

// ── Presupuestos ────────────────────────────────────────────────────────

/** Aplica desde ese mes; los anteriores conservan su monto. Monto 0 lo quita. */
export const saveBudget = async (budget: Omit<Budget, 'id' | 'isDemo'>) => {
  const id = budgetId(budget.scope, budget.categoryId, budget.fromMonth)
  await db.budgets.put(budgetSchema.parse({ ...budget, id, isDemo: false }))
}

// ── Trabajos y turnos ───────────────────────────────────────────────────

export const saveJob = async (job: Job) => {
  await db.jobs.put(jobSchema.parse(job))
}
export const deleteJob = (id: string) =>
  db.transaction('rw', db.jobs, db.shifts, async () => {
    await db.shifts.where('jobId').equals(id).delete()
    await db.jobs.delete(id)
  })
export const saveShift = async (shift: Shift) => {
  await db.shifts.put(shiftSchema.parse(shift))
}
export const deleteShift = (id: string) => db.shifts.delete(id)

// ── Metas ───────────────────────────────────────────────────────────────

export const saveGoal = async (goal: Goal) => {
  await db.goals.put(goalSchema.parse(goal))
}
/** Completar libera lo apartado; null la reabre. */
export const setGoalCompleted = (id: string, completed: boolean) =>
  db.goals.update(id, { completedAt: completed ? nowIso() : null })
export const deleteGoal = (id: string) =>
  db.transaction('rw', db.goals, db.allocations, async () => {
    await db.allocations.where('goalId').equals(id).delete()
    await db.goals.delete(id)
  })

/** Aparta o libera dinero. No mueve saldo: solo cambia para qué está destinado. */
export async function saveAllocation(allocation: Allocation, today: string) {
  const value = allocationSchema.parse(allocation)
  await db.transaction('rw', db.accounts, db.transactions, db.goals, db.allocations, async () => {
    const account = await db.accounts.get(value.accountId)
    if (!account || isDebt(account.type) || account.type === 'voucher' || account.currency !== 'MXN')
      throw new UserError('Solo puedes apartar en efectivo, débito, ahorro o inversión en pesos.')
    const others = (await db.allocations.where('accountId').equals(account.id).toArray()).filter(
      (a) => a.id !== value.id,
    )
    const total = (list: Allocation[]) => list.reduce((sum, a) => sum + a.amountMinor, 0)
    if (value.amountMinor < 0) {
      const saved = total(others.filter((a) => a.goalId === value.goalId))
      if (saved + value.amountMinor < 0)
        throw new UserError(`En ${account.name} solo hay ${formatMoney(saved)} apartados para esta meta.`)
    } else {
      const free =
        accountBalance(account, await usesAccount(account.id).toArray(), today) -
        total(activeAllocations(await db.goals.toArray(), others))
      if (value.amountMinor > free)
        throw new UserError(`En ${account.name} solo hay ${formatMoney(Math.max(0, free))} sin apartar.`)
    }
    await db.allocations.put(value)
  })
}

// ── Categorías ──────────────────────────────────────────────────────────

export const saveCategory = async (category: Category) => {
  await db.categories.put(categorySchema.parse(category))
}

/** Archiva o recupera una categoría junto con sus subcategorías. */
export async function setCategoryArchived(id: string, archived: boolean) {
  const archivedAt = archived ? nowIso() : null
  await db.categories.filter((c) => c.id === id || c.parentId === id).modify({ archivedAt })
}

// ── Reglas e importaciones ──────────────────────────────────────────────

export const saveCategoryRule = async (rule: CategoryRule) => {
  await db.categoryRules.put(categoryRuleSchema.parse(rule))
}
export const deleteCategoryRule = (id: string) => db.categoryRules.delete(id)

/** Guarda un archivo completo o nada. */
export const saveImport = (batch: ImportBatch, txs: Transaction[]) =>
  db.transaction('rw', db.transactions, db.imports, async () => {
    await db.imports.add(importBatchSchema.parse(batch))
    await db.transactions.bulkAdd(txs.map((tx) => transactionSchema.parse({ ...tx, importId: batch.id })))
  })

/** Manda sus movimientos a la papelera. Devuelve los ids para poder recuperarlos. */
export async function undoImport(id: string) {
  const ids = await db.transactions.filter((tx) => tx.importId === id && !tx.deletedAt).primaryKeys()
  await deleteTransactions(ids)
  return ids
}

/** Quita las importaciones cuyos movimientos ya no existen. */
export async function dropEmptyImports() {
  const used = new Set((await db.transactions.toArray()).map((tx) => tx.importId))
  await db.imports.filter((batch) => !used.has(batch.id)).delete()
}

// ── Respaldo ────────────────────────────────────────────────────────────

export async function readAll(): Promise<BackupData> {
  return db.transaction('r', db.tables, async () => ({
    accounts: await db.accounts.toArray(),
    categories: await db.categories.toArray(),
    tags: await db.tags.toArray(),
    fxRates: await db.fxRates.toArray(),
    transactions: await db.transactions.toArray(),
    plans: await db.plans.toArray(),
    statements: await db.statements.toArray(),
    rules: await db.rules.toArray(),
    occurrences: await db.occurrences.toArray(),
    budgets: await db.budgets.toArray(),
    jobs: await db.jobs.toArray(),
    shifts: await db.shifts.toArray(),
    goals: await db.goals.toArray(),
    allocations: await db.allocations.toArray(),
    categoryRules: await db.categoryRules.toArray(),
    imports: await db.imports.toArray(),
    settings: await getSettings(),
  }))
}

export async function exportBackup() {
  const exportedAt = nowIso()
  const data = await readAll()
  data.settings.lastBackupAt = exportedAt
  return { exportedAt, text: serializeBackup(data, exportedAt) }
}

/** Reemplaza todo en una sola transacción: si algo falla, no cambia nada. */
export async function replaceAll(data: BackupData) {
  await db.transaction('rw', db.tables, async () => {
    await Promise.all(db.tables.map((table) => table.clear()))
    await db.accounts.bulkAdd(data.accounts)
    await db.categories.bulkAdd(data.categories)
    await db.tags.bulkAdd(data.tags)
    await db.fxRates.bulkAdd(data.fxRates)
    await db.transactions.bulkAdd(data.transactions)
    await db.plans.bulkAdd(data.plans)
    await db.statements.bulkAdd(data.statements)
    await db.rules.bulkAdd(data.rules)
    await db.occurrences.bulkAdd(data.occurrences)
    await db.budgets.bulkAdd(data.budgets)
    await db.jobs.bulkAdd(data.jobs)
    await db.shifts.bulkAdd(data.shifts)
    await db.goals.bulkAdd(data.goals)
    await db.allocations.bulkAdd(data.allocations)
    await db.categoryRules.bulkAdd(data.categoryRules)
    await db.imports.bulkAdd(data.imports)
    await db.settings.add(data.settings)
  })
}

export const wipeAll = () =>
  replaceAll({
    accounts: [],
    categories: defaultCategories(),
    tags: [],
    fxRates: [],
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
    categoryRules: [],
    imports: [],
    settings: defaultSettings(),
  })
