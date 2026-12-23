import { z } from 'zod'
import {
  accountSchema,
  categorySchema,
  fxRateSchema,
  isCategorized,
  SCHEMA_VERSION,
  settingsSchema,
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
  const parsed = backupDataSchema.safeParse(envelope.data.data)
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
  if (
    accounts.size !== data.accounts.length ||
    categories.size !== data.categories.length ||
    tags.size !== data.tags.length ||
    transactions.size !== data.transactions.length ||
    new Set(data.fxRates.map((r) => r.date)).size !== data.fxRates.length
  )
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
  }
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
