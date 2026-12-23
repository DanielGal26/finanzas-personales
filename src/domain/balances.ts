import { convert } from './money'
import { isLiquid, type Account, type FxRate, type Transaction } from './schema'

export interface BalancePart {
  key: 'opening' | 'income' | 'expense' | 'refund' | 'transferIn' | 'transferOut' | 'adjustment'
  amountMinor: number
  count: number
}

/** ¿El movimiento cambia hoy el saldo de esta cuenta? */
export function affectsBalance(tx: Transaction, account: Account, today: string): boolean {
  return tx.deletedAt === null && tx.date >= account.openingDate && tx.date <= today
}

/** Saldo de una cuenta con las partes que lo forman. Las partes siempre suman el total. */
export function explainBalance(account: Account, txs: readonly Transaction[], today: string) {
  const parts = new Map<BalancePart['key'], BalancePart>()
  const add = (key: BalancePart['key'], amountMinor: number) => {
    const part = parts.get(key) ?? { key, amountMinor: 0, count: 0 }
    part.amountMinor += amountMinor
    part.count += 1
    parts.set(key, part)
  }
  add('opening', account.openingMinor)
  for (const tx of txs) {
    if (!affectsBalance(tx, account, today)) continue
    if (tx.accountId === account.id) {
      if (tx.kind === 'expense') add('expense', -tx.amountMinor)
      else if (tx.kind === 'transfer') add('transferOut', -tx.amountMinor)
      else add(tx.kind, tx.amountMinor)
    } else if (tx.kind === 'transfer' && tx.toAccountId === account.id) {
      add('transferIn', tx.toAmountMinor)
    }
  }
  const list = [...parts.values()]
  return { totalMinor: list.reduce((sum, part) => sum + part.amountMinor, 0), parts: list }
}

export const accountBalance = (account: Account, txs: readonly Transaction[], today: string) =>
  explainBalance(account, txs, today).totalMinor

/** Efectivo + débito activos, en MXN. */
export function liquidity(
  accounts: readonly Account[],
  txs: readonly Transaction[],
  rateMicros: number | null,
  today: string,
) {
  let missingRate = false
  const parts: { accountId: string; amountMinor: number }[] = []
  for (const account of accounts) {
    if (!isLiquid(account.type) || account.archivedAt) continue
    const balance = accountBalance(account, txs, today)
    if (account.currency === 'USD' && !rateMicros) {
      missingRate ||= balance !== 0
      continue
    }
    parts.push({
      accountId: account.id,
      amountMinor: convert(balance, account.currency, 'MXN', rateMicros),
    })
  }
  return { totalMinor: parts.reduce((sum, p) => sum + p.amountMinor, 0), parts, missingRate }
}

export function latestRate(rates: readonly FxRate[]): FxRate | null {
  return rates.reduce<FxRate | null>((last, r) => (!last || r.date > last.date ? r : last), null)
}
