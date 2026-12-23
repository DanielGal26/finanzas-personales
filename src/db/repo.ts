import { accountBalance } from '../domain/balances'
import { serializeBackup, type BackupData } from '../domain/backup'
import {
  accountSchema,
  categorySchema,
  fxRateSchema,
  isCategorized,
  tagSchema,
  transactionSchema,
  type Account,
  type Category,
  type FxRate,
  type Settings,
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

// ── Cuentas ─────────────────────────────────────────────────────────────

const usesAccount = (id: string) => db.transactions.where('accountId').equals(id).or('toAccountId').equals(id)

export async function saveAccount(account: Account) {
  const value = accountSchema.parse(account)
  await db.transaction('rw', db.accounts, db.transactions, async () => {
    const previous = await db.accounts.get(value.id)
    if (previous && previous.currency !== value.currency && (await usesAccount(value.id).count()))
      throw new UserError('No puedes cambiar la moneda de una cuenta con movimientos.')
    await db.accounts.put(value)
  })
}

export const setAccountArchived = (id: string, archived: boolean) =>
  db.accounts.update(id, { archivedAt: archived ? nowIso() : null })

export async function deleteAccount(id: string) {
  await db.transaction('rw', db.accounts, db.transactions, db.settings, async () => {
    if (await usesAccount(id).count())
      throw new UserError('Esta cuenta tiene movimientos. Archívala para conservar tu historial.')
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

export async function saveTransaction(tx: Transaction, tagNames: readonly string[]) {
  await db.transaction('rw', db.transactions, db.tags, db.fxRates, db.settings, async () => {
    const isNew = !(await db.transactions.get(tx.id))
    await db.transactions.put(
      transactionSchema.parse({ ...tx, tagIds: await tagIdsFor(tagNames) }),
    )
    if (!isNew) return
    if (tx.rateMicros) await saveRate({ date: tx.date, rateMicros: tx.rateMicros, isDemo: false })
    await updateSettings({ lastAccountId: tx.accountId })
  })
}

const markDeleted = (ids: string[], deletedAt: string | null) =>
  db.transactions.where('id').anyOf(ids).modify({ deletedAt })

export const deleteTransactions = (ids: string[]) => markDeleted(ids, nowIso())
export const restoreTransactions = (ids: string[]) => markDeleted(ids, null)
export const emptyTrash = () => db.transactions.filter((tx) => tx.deletedAt !== null).delete()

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

// ── Categorías ──────────────────────────────────────────────────────────

export const saveCategory = async (category: Category) => {
  await db.categories.put(categorySchema.parse(category))
}

/** Archiva o recupera una categoría junto con sus subcategorías. */
export async function setCategoryArchived(id: string, archived: boolean) {
  const archivedAt = archived ? nowIso() : null
  await db.categories.filter((c) => c.id === id || c.parentId === id).modify({ archivedAt })
}

// ── Respaldo ────────────────────────────────────────────────────────────

export async function readAll(): Promise<BackupData> {
  return db.transaction('r', db.tables, async () => ({
    accounts: await db.accounts.toArray(),
    categories: await db.categories.toArray(),
    tags: await db.tags.toArray(),
    fxRates: await db.fxRates.toArray(),
    transactions: await db.transactions.toArray(),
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
    settings: defaultSettings(),
  })
