import { allocate } from './money'
import {
  isCategorized,
  type Account,
  type Category,
  type Tag,
  type Transaction,
  type TransactionKind,
} from './schema'

interface Flow {
  incomeMinor: number
  expenseMinor: number
}
export interface Summary {
  /** Todo menos vales, en MXN. Los reembolsos ya están restados del gasto. */
  money: Flow
  vouchers: Flow
  /** Gasto neto por categoría, sin vales, de mayor a menor. */
  byCategory: { categoryId: string | null; amountMinor: number }[]
}

/** Resumen en MXN. Si recibe categorías, agrupa las subcategorías en su categoría principal. */
export function summarize(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  categories: readonly Category[] = [],
): Summary {
  const voucherIds = new Set(accounts.filter((a) => a.type === 'voucher').map((a) => a.id))
  const parents = new Map(categories.map((c) => [c.id, c.parentId]))
  const money: Flow = { incomeMinor: 0, expenseMinor: 0 }
  const vouchers: Flow = { incomeMinor: 0, expenseMinor: 0 }
  const totals = new Map<string | null, number>()
  for (const tx of txs) {
    if (tx.deletedAt || !isCategorized(tx)) continue
    const isVoucher = voucherIds.has(tx.accountId)
    const flow = isVoucher ? vouchers : money
    if (tx.kind === 'income') {
      flow.incomeMinor += tx.mxnMinor
      continue
    }
    const sign = tx.kind === 'refund' ? -1 : 1
    flow.expenseMinor += sign * tx.mxnMinor
    if (isVoucher) continue
    const parts = allocate(tx.mxnMinor, tx.splits.map((s) => s.amountMinor))
    tx.splits.forEach((split, i) => {
      const key = split.categoryId && (parents.get(split.categoryId) ?? split.categoryId)
      totals.set(key, (totals.get(key) ?? 0) + sign * (parts[i] ?? 0))
    })
  }
  const byCategory = [...totals]
    .map(([categoryId, amountMinor]) => ({ categoryId, amountMinor }))
    .sort((a, b) => b.amountMinor - a.amountMinor)
  return { money, vouchers, byCategory }
}

export interface Filters {
  text?: string
  kind?: TransactionKind
  accountId?: string
  /** Una categoría incluye sus subcategorías. "none" busca los que no tienen categoría. */
  categoryId?: string
  tagId?: string
  from?: string
  to?: string
  /** Separa vales del resto del dinero. */
  scope?: 'money' | 'vouchers'
}
export interface Lookup {
  accounts: readonly Account[]
  categories: readonly Category[]
  tags: readonly Tag[]
}

const normalize = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-MX')

export function filterTransactions(
  txs: readonly Transaction[],
  filters: Filters,
  { accounts, categories, tags }: Lookup,
): Transaction[] {
  const names = new Map([...accounts, ...categories, ...tags].map((x) => [x.id, x.name]))
  const parents = new Map(categories.map((c) => [c.id, c.parentId]))
  const voucherIds = new Set(accounts.filter((a) => a.type === 'voucher').map((a) => a.id))
  const words = normalize(filters.text ?? '').split(/\s+/).filter(Boolean)
  return txs.filter((tx) => {
    const target = tx.kind === 'transfer' ? tx.toAccountId : null
    if (filters.kind && tx.kind !== filters.kind) return false
    if (filters.accountId && tx.accountId !== filters.accountId && target !== filters.accountId)
      return false
    if (filters.from && tx.date < filters.from) return false
    if (filters.to && tx.date > filters.to) return false
    if (filters.tagId && !tx.tagIds.includes(filters.tagId)) return false
    if (filters.scope && voucherIds.has(tx.accountId) !== (filters.scope === 'vouchers')) return false
    const categoryIds = isCategorized(tx) ? tx.splits.map((s) => s.categoryId) : []
    if (filters.categoryId) {
      const wanted = filters.categoryId === 'none' ? null : filters.categoryId
      const matches = categoryIds.some(
        (id) => id === wanted || (id && wanted && parents.get(id) === wanted),
      )
      if (!matches) return false
    }
    if (!words.length) return true
    const related = [tx.accountId, target, ...categoryIds, ...tx.tagIds]
    const haystack = normalize(
      [tx.payee, tx.note, ...related.map((id) => (id && names.get(id)) ?? '')].join(' '),
    )
    return words.every((word) => haystack.includes(word))
  })
}

/** Categorías activas ordenadas por uso en los movimientos dados. */
export function frequentCategories(
  txs: readonly Transaction[],
  categories: readonly Category[],
  kind: Category['kind'],
): Category[] {
  const uses = new Map<string, number>()
  for (const tx of txs) {
    if (!isCategorized(tx)) continue
    for (const { categoryId } of tx.splits)
      if (categoryId) uses.set(categoryId, (uses.get(categoryId) ?? 0) + 1)
  }
  return categories
    .filter((c) => c.kind === kind && !c.archivedAt && (uses.has(c.id) || !c.parentId))
    .sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0))
}

/** Más reciente primero; el mismo día, lo último capturado primero. */
export const byNewest = (a: Transaction, b: Transaction) =>
  b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
