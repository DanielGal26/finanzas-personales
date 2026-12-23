import { accountBalance } from './balances'
import { dateInMonth, dayOf, monthOf, monthRange, shiftMonth } from './dates'
import { convert, mulDiv } from './money'
import { summarize } from './reports'
import { isDebt, type Account, type Category, type Transaction } from './schema'

export interface MonthFlow {
  month: string
  incomeMinor: number
  expenseMinor: number
  savedMinor: number
  /** Puntos base del ingreso; null si no hubo ingreso. */
  rateBp: number | null
}

const inRange = (txs: readonly Transaction[], from: string, to: string) =>
  txs.filter((tx) => tx.date >= from && tx.date <= to)

/** Un mes hasta hoy, sin vales ni transferencias. */
export function monthFlow(txs: readonly Transaction[], accounts: readonly Account[], month: string, today: string): MonthFlow {
  const { from, to } = monthRange(month)
  const { money } = summarize(inRange(txs, from, to < today ? to : today), accounts)
  const savedMinor = money.incomeMinor - money.expenseMinor
  return {
    month,
    ...money,
    savedMinor,
    rateBp: money.incomeMinor > 0 ? mulDiv(savedMinor, 10_000, money.incomeMinor) : null,
  }
}

/** Meses desde el primero con movimientos, hasta el actual; máximo `limit`. */
export function monthsWithData(txs: readonly Transaction[], today: string, limit: number): string[] {
  const current = monthOf(today)
  const first = txs.reduce((min, tx) => (tx.date < min ? tx.date : min), today).slice(0, 7)
  const months: string[] = []
  for (let m = current; m >= first && months.length < limit; m = shiftMonth(m, -1)) months.unshift(m)
  return months
}

/** Periodos que se comparan. El mes en curso, contra los mismos días del anterior. */
export function comparedRanges(month: string, today: string) {
  const previous = monthRange(shiftMonth(month, -1))
  const isCurrent = month === monthOf(today)
  return {
    current: { from: monthRange(month).from, to: isCurrent ? today : monthRange(month).to },
    previous: { from: previous.from, to: isCurrent ? dateInMonth(shiftMonth(month, -1), dayOf(today)) : previous.to },
  }
}

export interface CategoryChange {
  categoryId: string | null
  amountMinor: number
  previousMinor: number
}

/** Gasto por categoría principal en dos periodos, sin vales. */
export function categoryChanges(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  categories: readonly Category[],
  { current, previous }: ReturnType<typeof comparedRanges>,
): CategoryChange[] {
  const totals = (range: { from: string; to: string }) =>
    new Map(
      summarize(inRange(txs, range.from, range.to), accounts, categories).byCategory.map((c) => [c.categoryId, c.amountMinor]),
    )
  const now = totals(current)
  const before = totals(previous)
  return [...new Set([...now.keys(), ...before.keys()])]
    .map((categoryId) => ({
      categoryId,
      amountMinor: now.get(categoryId) ?? 0,
      previousMinor: before.get(categoryId) ?? 0,
    }))
    .filter((c) => c.amountMinor !== 0 || c.previousMinor !== 0)
    .sort((a, b) => b.amountMinor - a.amountMinor || b.previousMinor - a.previousMinor)
}

export interface WorthPart {
  account: Account
  /** En MXN. */
  amountMinor: number
}

/** Todas las cuentas menos deudas, en MXN y con el último tipo de cambio. Las partes suman el total. */
export function netWorth(accounts: readonly Account[], txs: readonly Transaction[], rateMicros: number | null, today: string) {
  const owned: WorthPart[] = []
  const vouchers: WorthPart[] = []
  const debts: WorthPart[] = []
  let missingRate = false
  for (const account of accounts) {
    const balance = accountBalance(account, txs, today)
    if (account.archivedAt && balance === 0) continue
    if (account.currency === 'USD' && !rateMicros) {
      missingRate ||= balance !== 0
      continue
    }
    const part = { account, amountMinor: convert(balance, account.currency, 'MXN', rateMicros) }
    ;(isDebt(account.type) ? debts : account.type === 'voucher' ? vouchers : owned).push(part)
  }
  const sum = (parts: WorthPart[]) => parts.reduce((total, p) => total + p.amountMinor, 0)
  return { totalMinor: sum(owned) + sum(vouchers) + sum(debts), owned, vouchers, debts, missingRate }
}
