import { accountBalance } from './balances'
import { livePlans, remainingAfter, type CardBooks } from './cards'
import { dateInMonth, monthOf, shiftMonth } from './dates'
import { convert, mulDiv } from './money'
import type { Account, RecurringRule, Transaction } from './schema'

/** Mensualidades pendientes de un préstamo. Un pago cubre lo vencido y después solo la siguiente. */
export function loanDues(loan: Account, txs: readonly Transaction[], today: string, until: string) {
  const { debt } = loan
  if (!debt?.payDay) return []
  const dues: { date: string; leftMinor: number }[] = []
  for (let month = monthOf(debt.since); ; month = shiftMonth(month, 1)) {
    const date = dateInMonth(month, debt.payDay)
    // Una fecha extra: así un pago anticipado encuentra su mensualidad.
    if (date > debt.since) dues.push({ date, leftMinor: debt.minPaymentMinor })
    if (date > until) break
  }
  const payments = txs
    .filter(
      (tx) => tx.kind === 'transfer' && !tx.deletedAt && tx.toAccountId === loan.id && tx.date >= debt.since,
    )
    .sort((a, b) => a.date.localeCompare(b.date))
  let owed = Math.max(0, -accountBalance(loan, txs, today))
  for (const tx of payments) {
    if (tx.kind !== 'transfer') continue
    if (tx.date > today) owed -= tx.toAmountMinor
    let left = tx.toAmountMinor
    for (const due of dues) {
      const applied = Math.min(left, due.leftMinor)
      due.leftMinor -= applied
      left -= applied
      if (due.date >= tx.date) break
    }
  }
  return dues.flatMap((due) => {
    const leftMinor = Math.min(due.leftMinor, Math.max(0, owed))
    if (due.date > until || leftMinor === 0) return []
    owed -= leftMinor
    return [{ date: due.date, leftMinor }]
  })
}

/** Transferencia recurrente vigente hacia el préstamo: sustituye al pago mínimo. */
export const loanRule = (loanId: string, rules: readonly RecurringRule[], today: string) =>
  rules.find((r) => r.toAccountId === loanId && (!r.endDate || r.endDate >= today))

export interface Debt {
  id: string
  name: string
  balanceMinor: number
  annualRateBp: number
  minPaymentMinor: number
}

/** Deudas en MXN con tasa y pago mínimo. En tarjetas excluye el MSI que aún no se cobra. */
export function debtList(books: CardBooks & { accounts: readonly Account[]; rateMicros: number | null }) {
  const { accounts, transactions, plans, today, rateMicros } = books
  const debts: Debt[] = []
  /** Con saldo, pero sin condiciones o sin tipo de cambio. */
  const incomplete: Account[] = []
  let installmentsMinor = 0
  for (const account of accounts) {
    if (account.archivedAt || (account.type !== 'credit' && account.type !== 'loan')) continue
    const owed = -accountBalance(account, transactions, today)
    if (owed <= 0) continue
    if (!account.debt || (account.currency === 'USD' && !rateMicros)) {
      incomplete.push(account)
      continue
    }
    const { card } = account
    const deferred = card
      ? livePlans(plans, transactions)
          .filter((p) => p.cardId === account.id)
          .reduce((sum, p) => sum + remainingAfter(p, card, today), 0)
      : 0
    const mxn = (minor: number) => convert(minor, account.currency, 'MXN', rateMicros)
    installmentsMinor += mxn(Math.min(owed, deferred))
    if (owed <= deferred) continue
    debts.push({
      id: account.id,
      name: account.name,
      balanceMinor: mxn(owed - deferred),
      annualRateBp: account.debt.annualRateBp,
      minPaymentMinor: mxn(account.debt.minPaymentMinor),
    })
  }
  return { debts, incomplete, installmentsMinor }
}

export type Strategy = 'snowball' | 'avalanche'
export interface Payoff {
  /** null si a ese ritmo la deuda no termina. */
  months: number | null
  interestMinor: number
  /** En qué mes (1 = el próximo) termina cada una. */
  order: { id: string; name: string; month: number }[]
}

const MAX_MONTHS = 600

/** Mismo pago total cada mes: mínimos + extra. Lo que libera una deuda pasa a la siguiente. */
export function payoff(list: readonly Debt[], extraMinor: number, strategy: Strategy): Payoff {
  const debts = list.map((d) => ({ ...d }))
  const budget = debts.reduce((sum, d) => sum + d.minPaymentMinor, 0) + extraMinor
  const start = debts.reduce((sum, d) => sum + d.balanceMinor, 0)
  const order: Payoff['order'] = []
  let interestMinor = 0
  const first = (a: Debt, b: Debt) =>
    strategy === 'snowball'
      ? a.balanceMinor - b.balanceMinor || b.annualRateBp - a.annualRateBp
      : b.annualRateBp - a.annualRateBp || a.balanceMinor - b.balanceMinor
  for (let month = 1; month <= MAX_MONTHS; month++) {
    const open = debts.filter((d) => d.balanceMinor > 0)
    if (open.length === 0) return { months: month - 1, interestMinor, order }
    let left = budget
    const pay = (debt: Debt, wanted: number) => {
      const amount = Math.min(wanted, debt.balanceMinor, left)
      debt.balanceMinor -= amount
      left -= amount
    }
    for (const debt of open) {
      const interest = mulDiv(debt.balanceMinor, debt.annualRateBp, 120_000)
      interestMinor += interest
      debt.balanceMinor += interest
    }
    open.sort(first)
    for (const debt of open) pay(debt, debt.minPaymentMinor)
    for (const debt of open) pay(debt, left)
    for (const debt of open) if (debt.balanceMinor === 0) order.push({ id: debt.id, name: debt.name, month })
    // Crece sin control: no hay que seguir simulando.
    if (debts.reduce((sum, d) => sum + d.balanceMinor, 0) > start * 10) break
  }
  return { months: debts.every((d) => d.balanceMinor === 0) ? MAX_MONTHS : null, interestMinor, order }
}
