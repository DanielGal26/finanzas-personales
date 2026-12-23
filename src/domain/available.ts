import { liquidity } from './balances'
import { upcomingStatements, type CardBooks } from './cards'
import { addDays } from './dates'
import { loanDues, loanRule } from './debts'
import { setAside } from './goals'
import { convert, type Currency } from './money'
import { pendingOccurrences, type PendingOccurrence } from './schedule'
import {
  isLiquid,
  type Account,
  type Allocation,
  type Budget,
  type Category,
  type Goal,
  type Job,
  type Shift,
} from './schema'

export interface Books extends CardBooks {
  accounts: readonly Account[]
  categories: readonly Category[]
  budgets: readonly Budget[]
  jobs: readonly Job[]
  shifts: readonly Shift[]
  goals: readonly Goal[]
  allocations: readonly Allocation[]
  manualIncomeMinor: number | null
  rateMicros: number | null
}

/** Sin fecha de próximo ingreso se cubren estos días. */
export const DEFAULT_HORIZON_DAYS = 15

interface ObligationBase {
  id: string
  date: string
  label: string
  /** En MXN. null si está en dólares y no hay tipo de cambio. */
  amountMinor: number | null
  overdue: boolean
}
export type Obligation = ObligationBase &
  (
    | { kind: 'recurring'; occurrence: PendingOccurrence }
    | { kind: 'card'; cardId: string; isOpen: boolean }
    | { kind: 'loan'; loanId: string }
    | { kind: 'scheduled'; transactionId: string }
  )

/**
 * Única fuente de los pagos que saldrán de efectivo o débito hasta `until`.
 * Cada pago aparece una sola vez:
 * - Lo cobrado a una tarjeta entra en el pago de esa tarjeta, no por separado.
 * - Una transferencia recurrente a una tarjeta con corte no se suma a su estado de cuenta.
 * - Un préstamo usa su transferencia recurrente o su pago mínimo, nunca ambos.
 * - Mover dinero entre efectivo y débito no es un pago. Los vales nunca cuentan.
 */
export function obligations(books: Books, until: string): Obligation[] {
  const { accounts, transactions, today, rateMicros } = books
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const spends = (id: string) => {
    const account = byId.get(id)
    return !!account && isLiquid(account.type) && !account.archivedAt
  }
  const toMxn = (minor: number, currency: Currency) =>
    currency === 'USD' && !rateMicros ? null : convert(minor, currency, 'MXN', rateMicros)
  const list: Obligation[] = []

  for (const o of pendingOccurrences(books.rules, books.occurrences, transactions, until)) {
    const { rule } = o
    if (rule.kind === 'income' || !spends(rule.accountId)) continue
    if (rule.toAccountId && (spends(rule.toAccountId) || byId.get(rule.toAccountId)?.card)) continue
    list.push({
      kind: 'recurring',
      id: o.id,
      date: o.date,
      label: rule.name,
      amountMinor: toMxn(o.amountMinor, byId.get(rule.accountId)?.currency ?? 'MXN'),
      overdue: o.date < today,
      occurrence: o,
    })
  }

  for (const tx of transactions) {
    if (tx.deletedAt || tx.date <= today || tx.date > until || !spends(tx.accountId)) continue
    if (tx.kind !== 'expense' && !(tx.kind === 'transfer' && !spends(tx.toAccountId))) continue
    list.push({
      kind: 'scheduled',
      id: tx.id,
      date: tx.date,
      label: tx.payee || (tx.kind === 'transfer' ? 'Transferencia programada' : 'Gasto programado'),
      amountMinor: toMxn(tx.amountMinor, byId.get(tx.accountId)?.currency ?? 'MXN'),
      overdue: false,
      transactionId: tx.id,
    })
  }

  for (const loan of accounts) {
    if (loan.type !== 'loan' || loan.archivedAt || loanRule(loan.id, books.rules, today)) continue
    for (const due of loanDues(loan, transactions, today, until))
      list.push({
        kind: 'loan',
        id: `${loan.id}:${due.date}`,
        date: due.date,
        label: loan.name,
        amountMinor: toMxn(due.leftMinor, loan.currency),
        overdue: due.date < today,
        loanId: loan.id,
      })
  }

  for (const card of accounts) {
    if (!card.card) continue
    for (let count = 1; ; count++) {
      const statement = upcomingStatements(card, books, count).at(-1)
      if (!statement || statement.due > until) break
      if (statement.payableMinor === 0) continue
      list.push({
        kind: 'card',
        id: `${card.id}:${statement.closing}`,
        date: statement.due,
        label: card.name,
        amountMinor: toMxn(statement.payableMinor, card.currency),
        overdue: statement.due < today,
        cardId: card.id,
        isOpen: statement.isOpen,
      })
    }
  }
  return list.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
}

/** Próximo día de pago pendiente, de hoy en adelante. */
export function nextPayday(books: Books): string | null {
  const rules = books.rules.filter((r) => r.kind === 'income' && r.isPayday)
  const pending = pendingOccurrences(
    rules,
    books.occurrences,
    books.transactions,
    addDays(books.today, 366),
  )
  return pending.find((o) => o.date >= books.today)?.date ?? null
}

/** Efectivo + débito − apartado para metas − pagos pendientes hasta el próximo ingreso. */
export function spendable(books: Books) {
  const payday = nextPayday(books)
  const until = payday ?? addDays(books.today, DEFAULT_HORIZON_DAYS)
  const liquid = liquidity(books.accounts, books.transactions, books.rateMicros, books.today)
  const pending = obligations(books, until)
  const pendingMinor = pending.reduce((sum, o) => sum + (o.amountMinor ?? 0), 0)
  const goals = setAside(books.accounts, books.goals, books.allocations)
  return {
    totalMinor: liquid.totalMinor - goals.totalMinor - pendingMinor,
    liquidMinor: liquid.totalMinor,
    liquidParts: liquid.parts,
    setAsideMinor: goals.totalMinor,
    setAsideParts: goals.parts,
    pendingMinor,
    obligations: pending,
    until,
    hasPayday: payday !== null,
    missingRate: liquid.missingRate || pending.some((o) => o.amountMinor === null),
  }
}
