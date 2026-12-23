import { obligations, type Books } from './available'
import { liquidity } from './balances'
import { budgetStatuses } from './budgets'
import { addDays, monthOf, monthRange, shiftMonth } from './dates'
import { conservativeIncome, expectedAmount } from './income'
import { allocate, convert, mulDiv } from './money'
import { pendingOccurrences } from './schedule'
import { isLiquid, type RecurringRule } from './schema'

export interface ProjectionEvent {
  id: string
  date: string
  label: string
  amountMinor: number
  kind: 'income' | 'payment'
  /** Cómo se obtuvo el monto, cuando es una estimación. */
  note: 'shifts' | 'conservative' | null
}
export interface ProjectionPoint {
  date: string
  balanceMinor: number
  dailyMinor: number
  events: ProjectionEvent[]
}

const PER_YEAR: Record<RecurringRule['frequency'], number> = { weekly: 52, biweekly: 24, monthly: 12, yearly: 1 }

/** Entradas a efectivo o débito, en MXN. Lo vencido sin registrar se informa, no se suma. */
function incomeEvents(books: Books, until: string) {
  const { accounts, transactions, today, rateMicros } = books
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const receives = (id: string | null) => {
    const account = byId.get(id ?? '')
    return !!account && isLiquid(account.type) && !account.archivedAt && (account.currency === 'MXN' || !!rateMicros)
  }
  const mxn = (minor: number, accountId: string) =>
    convert(minor, byId.get(accountId)?.currency ?? 'MXN', 'MXN', rateMicros)
  const events: ProjectionEvent[] = []

  for (const tx of transactions) {
    if (tx.deletedAt || tx.date <= today || tx.date > until) continue
    const isTransfer = tx.kind === 'transfer'
    if (!isTransfer && tx.kind !== 'income' && tx.kind !== 'refund') continue
    const target = isTransfer ? tx.toAccountId : tx.accountId
    if (!receives(target) || (isTransfer && receives(tx.accountId))) continue
    events.push({
      id: tx.id,
      date: tx.date,
      label: tx.payee || (isTransfer ? 'Transferencia programada' : 'Ingreso programado'),
      amountMinor: mxn(isTransfer ? tx.toAmountMinor : tx.amountMinor, target),
      kind: 'income',
      note: null,
    })
  }

  const rules = books.rules.filter(
    (r) =>
      (r.kind === 'income' && receives(r.accountId)) ||
      (r.kind === 'transfer' && receives(r.toAccountId) && !receives(r.accountId)),
  )
  const earning = rules.filter((r) => r.kind === 'income' && (!r.endDate || r.endDate >= today))
  const conservative = conservativeIncome(books).monthlyMinor
  const yearly = earning.reduce((sum, r) => sum + mxn(r.amountMinor, r.accountId) * PER_YEAR[r.frequency], 0)
  const cap = conservative === null ? null : conservative * 12
  const pending = pendingOccurrences(rules, books.occurrences, transactions, until)
  for (const o of pending) {
    if (o.date < today) continue
    const { rule } = o
    const expected = rule.kind === 'income' ? expectedAmount(o, books) : { amountMinor: o.amountMinor, source: 'edited' }
    const amount = mxn(expected.amountMinor, rule.accountId)
    const reduced = expected.source === 'rule' && cap !== null && cap < yearly
    events.push({
      id: o.id,
      date: o.date,
      label: rule.name,
      amountMinor: reduced ? mulDiv(amount, cap, yearly) : amount,
      kind: 'income',
      note: expected.source === 'shifts' ? 'shifts' : reduced ? 'conservative' : null,
    })
  }

  if (earning.length === 0 && conservative) {
    const vouchers = new Set(accounts.filter((a) => a.type === 'voucher').map((a) => a.id))
    for (let month = monthOf(today); monthRange(month).to <= until; month = shiftMonth(month, 1)) {
      // Este mes solo falta lo que no se ha recibido ni está programado.
      const known = transactions
        .filter((tx) => tx.kind === 'income' && !tx.deletedAt && !vouchers.has(tx.accountId) && monthOf(tx.date) === month)
        .reduce((sum, tx) => sum + ('mxnMinor' in tx ? tx.mxnMinor : 0), 0)
      if (conservative > known)
        events.push({
          id: `conservador:${month}`,
          date: monthRange(month).to,
          label: 'Ingreso estimado',
          amountMinor: conservative - known,
          kind: 'income',
          note: 'conservative',
        })
    }
  }
  return { events, late: pending.filter((o) => o.date < today && o.rule.kind === 'income') }
}

/** Gasto cotidiano por día: presupuesto restante sin lo que ya está programado. */
function dailySpending(books: Books, until: string): Map<string, number> {
  const { today, categories } = books
  const days = new Map<string, number>()
  const parents = new Map(categories.map((c) => [c.id, c.parentId]))
  const vouchers = new Set(books.accounts.filter((a) => a.type === 'voucher').map((a) => a.id))
  const scheduled = pendingOccurrences(books.rules, books.occurrences, books.transactions, monthRange(monthOf(until)).to)
    .filter((o) => o.rule.kind === 'expense' && !vouchers.has(o.rule.accountId))
  const currency = new Map(books.accounts.map((a) => [a.id, a.currency]))
  for (let month = monthOf(today); month <= monthOf(until); month = shiftMonth(month, 1)) {
    const isCurrent = month === monthOf(today)
    const statuses = budgetStatuses(books, month).filter((s) => s.budget.scope === 'money')
    const budgeted = new Set(statuses.map((s) => s.budget.categoryId))
    let total = 0
    for (const { budget, spentMinor, availableMinor } of statuses) {
      // La categoría principal ya incluye a sus subcategorías.
      if (budgeted.has(parents.get(budget.categoryId ?? '') ?? '')) continue
      const fixed = scheduled
        .filter((o) => (o.date < today ? isCurrent : monthOf(o.date) === month))
        .filter((o) => {
          const { categoryId } = o.rule
          return categoryId && (categoryId === budget.categoryId || parents.get(categoryId) === budget.categoryId)
        })
        .reduce((sum, o) => {
          const from = currency.get(o.rule.accountId) ?? 'MXN'
          return sum + (from === 'USD' && !books.rateMicros ? 0 : convert(o.amountMinor, from, 'MXN', books.rateMicros))
        }, 0)
      // El sobrante solo se cuenta este mes; sumarlo después lo repetiría.
      total += Math.max(0, (isCurrent ? availableMinor : budget.amountMinor) - spentMinor - fixed)
    }
    const { from, to } = monthRange(month)
    const dates: string[] = []
    for (let d = isCurrent ? addDays(today, 1) : from; d <= to; d = addDays(d, 1)) dates.push(d)
    allocate(total, dates.map(() => 1)).forEach((amount, i) => {
      const date = dates[i]
      if (date && date <= until) days.set(date, amount)
    })
  }
  return days
}

/** Saldo diario de efectivo + débito. Inicial + ingresos − pagos − gasto cotidiano = final. */
export function project(books: Books, days: number, includeDaily: boolean) {
  const { today } = books
  const until = addDays(today, days)
  const liquid = liquidity(books.accounts, books.transactions, books.rateMicros, today)
  const income = incomeEvents(books, until)
  const pending = obligations(books, until)
  const payments: ProjectionEvent[] = pending.map((o) => ({
    id: o.id,
    // Lo vencido se paga cuanto antes.
    date: o.date < today ? today : o.date,
    label: o.label,
    amountMinor: -(o.amountMinor ?? 0),
    kind: 'payment',
    note: null,
  }))
  const byDate = Map.groupBy([...income.events, ...payments], (e) => e.date)
  const daily = dailySpending(books, until)
  const points: ProjectionPoint[] = []
  let balanceMinor = liquid.totalMinor
  for (let i = 0; i <= days; i++) {
    const date = addDays(today, i)
    const events = byDate.get(date) ?? []
    const dailyMinor = includeDaily ? (daily.get(date) ?? 0) : 0
    balanceMinor += events.reduce((sum, e) => sum + e.amountMinor, 0) - dailyMinor
    points.push({ date, balanceMinor, dailyMinor, events })
  }
  const total = (list: ProjectionEvent[]) => list.reduce((sum, e) => sum + e.amountMinor, 0)
  const lowest = points.reduce((min, p) => (p.balanceMinor < min.balanceMinor ? p : min))
  return {
    startMinor: liquid.totalMinor,
    incomeMinor: total(income.events),
    paymentsMinor: total(payments),
    dailyMinor: points.reduce((sum, p) => sum + p.dailyMinor, 0),
    endMinor: balanceMinor,
    points,
    lowest,
    firstNegative: points.find((p) => p.balanceMinor < 0) ?? null,
    lateIncome: income.late,
    /** Sin presupuestos no hay gasto cotidiano que estimar. */
    hasDaily: [...daily.values()].some((amount) => amount > 0),
    missingRate: liquid.missingRate || pending.some((o) => o.amountMinor === null),
  }
}
