import { installments, livePlans } from './cards'
import { monthOf, shiftMonth } from './dates'
import { allocate, convert } from './money'
import type { Books } from './available'
import { isCategorized, type Budget } from './schema'

export interface BudgetItem {
  id: string
  date: string
  label: string
  amountMinor: number
  transactionId: string | null
}
interface Charge extends BudgetItem {
  month: string
  scope: Budget['scope']
  categoryId: string | null
}

export type BudgetLevel = 'ok' | 'near' | 'over'
export interface BudgetStatus {
  budget: Budget
  spentMinor: number
  carriedMinor: number
  /** Monto del mes más lo que sobró del anterior. */
  availableMinor: number
  percent: number
  level: BudgetLevel
  /** Suman exactamente lo gastado. */
  items: BudgetItem[]
}

type ChargeBooks = Pick<Books, 'accounts' | 'transactions' | 'plans' | 'rateMicros'>

/** Lo que consume presupuesto, en MXN. Una compra a MSI se sustituye por sus mensualidades. */
function charges({ accounts, transactions, plans, rateMicros }: ChargeBooks): Charge[] {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const live = livePlans(plans, transactions)
  const planOf = new Map(live.flatMap((p) => (p.transactionId ? [[p.transactionId, p] as const] : [])))
  const list: Charge[] = []
  for (const tx of transactions) {
    if (tx.deletedAt || !isCategorized(tx) || tx.kind === 'income') continue
    const account = byId.get(tx.accountId)
    const plan = planOf.get(tx.id)
    const weights = tx.splits.map((s) => s.amountMinor)
    const add = (id: string, date: string, label: string, total: number) =>
      allocate(total, weights).forEach((amountMinor, i) =>
        list.push({
          id: `${id}:${i}`,
          date,
          month: monthOf(date),
          label,
          amountMinor: tx.kind === 'refund' ? -amountMinor : amountMinor,
          transactionId: tx.id,
          scope: account?.type === 'voucher' ? 'vouchers' : 'money',
          categoryId: tx.splits[i]?.categoryId ?? null,
        }),
      )
    const label = tx.payee || (tx.kind === 'refund' ? 'Reembolso' : 'Gasto')
    if (!plan || !account?.card) {
      add(tx.id, tx.date, label, tx.mxnMinor)
      continue
    }
    const schedule = installments(plan, account.card)
    const parts = allocate(tx.mxnMinor, schedule.map((i) => i.amountMinor))
    schedule.forEach((i, index) =>
      add(`${tx.id}:${i.number}`, i.closing, `${label} · ${i.number} de ${plan.months}`, parts[index] ?? 0),
    )
  }
  for (const plan of live) {
    const card = byId.get(plan.cardId)
    if (plan.transactionId || !card?.card || (card.currency === 'USD' && !rateMicros)) continue
    for (const i of installments(plan, card.card))
      list.push({
        id: `${plan.id}:${i.number}`,
        date: i.closing,
        month: monthOf(i.closing),
        label: `${plan.description} · ${i.number} de ${plan.months}`,
        amountMinor: convert(i.amountMinor, card.currency, 'MXN', rateMicros),
        transactionId: null,
        scope: 'money',
        categoryId: plan.categoryId,
      })
  }
  return list
}

const target = (b: Budget) => `${b.scope}:${b.categoryId ?? ''}`
export const budgetId = (scope: Budget['scope'], categoryId: string | null, fromMonth: string) =>
  `${scope}:${categoryId ?? 'todo'}:${fromMonth}`

/** Presupuestos vigentes en un mes, primero los de dinero. */
export function budgetStatuses(books: Books, month: string): BudgetStatus[] {
  const all = charges(books)
  const parents = new Map(books.categories.map((c) => [c.id, c.parentId]))
  const names = new Map(books.categories.map((c) => [c.id, c.name]))
  const groups = Map.groupBy(books.budgets, target)

  return [...groups.values()]
    .flatMap((versions) => {
      const sorted = [...versions].sort((a, b) => a.fromMonth.localeCompare(b.fromMonth))
      const first = sorted[0]
      if (!first || first.fromMonth > month) return []
      const own = all.filter(
        (c) =>
          c.scope === first.scope &&
          (first.categoryId === null ||
            c.categoryId === first.categoryId ||
            (c.categoryId !== null && parents.get(c.categoryId) === first.categoryId)),
      )
      let carriedMinor = 0
      for (let m = first.fromMonth; ; m = shiftMonth(m, 1)) {
        const current = m
        const budget = sorted.filter((v) => v.fromMonth <= current).at(-1) ?? first
        const items = own.filter((c) => c.month === current)
        const spentMinor = items.reduce((sum, c) => sum + c.amountMinor, 0)
        const availableMinor = budget.amountMinor + carriedMinor
        if (m === month) {
          if (budget.amountMinor === 0) return []
          const percent = Math.floor((spentMinor * 100) / availableMinor)
          const level: BudgetLevel = percent >= 100 ? 'over' : percent >= 80 ? 'near' : 'ok'
          return [{ budget, spentMinor, carriedMinor, availableMinor, percent, level, items }]
        }
        carriedMinor =
          budget.rollover && budget.amountMinor > 0 ? Math.max(0, availableMinor - spentMinor) : 0
      }
    })
    .sort(
      (a, b) =>
        a.budget.scope.localeCompare(b.budget.scope) ||
        (names.get(a.budget.categoryId ?? '') ?? '').localeCompare(
          names.get(b.budget.categoryId ?? '') ?? '',
          'es-MX',
        ),
    )
}
