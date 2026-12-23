import { isCategorized, type Transaction } from '../../domain/schema'
import { formatMoney } from '../../domain/money'
import { Money } from '../../ui/Money'
import { useFinance } from '../data'
import { COLORS, KINDS, NO_CATEGORY } from '../labels'

/** Contenido de un movimiento en cualquier lista. */
export function TransactionRow({ tx, showDate }: { tx: Transaction; showDate?: string }) {
  const { accountById, categoryById, tags, today } = useFinance()
  const account = accountById.get(tx.accountId)
  const target = tx.kind === 'transfer' ? accountById.get(tx.toAccountId) : undefined
  const category = isCategorized(tx)
    ? tx.splits
        .map((s) => (s.categoryId && categoryById.get(s.categoryId)?.name) || NO_CATEGORY)
        .join(' + ')
    : KINDS[tx.kind]
  const where = target ? `${account?.name} → ${target.name}` : account?.name
  const labels = tx.tagIds.map((id) => tags.find((t) => t.id === id)?.name).filter(Boolean)
  const details = [
    showDate,
    tx.payee ? category : null,
    tx.kind === 'refund' ? KINDS.refund : null,
    where,
    ...labels.map((l) => `#${l}`),
  ]
  const status =
    tx.date > today
      ? 'Programado'
      : account && tx.date < account.openingDate
        ? 'Anterior al saldo inicial'
        : null
  const signed = tx.kind === 'expense' ? -tx.amountMinor : tx.amountMinor
  return (
    <span className="flex w-full items-center gap-3 text-left">
      <span
        aria-hidden
        className="h-9 w-1 shrink-0 rounded-full"
        style={{ background: COLORS[account?.color ?? 'gris'] }}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{tx.payee || category}</span>
        <span className="text-muted block truncate text-sm">{details.filter(Boolean).join(' · ')}</span>
        {status && <span className="text-warn block text-sm font-semibold">{status}</span>}
      </span>
      <span className="text-right">
        <Money
          minor={signed}
          currency={account?.currency ?? 'MXN'}
          signed={tx.kind !== 'transfer'}
          className="block font-semibold"
        />
        {isCategorized(tx) && tx.originalMinor && tx.originalCurrency && (
          <span className="text-muted block text-sm">
            {formatMoney(tx.originalMinor, tx.originalCurrency)}
          </span>
        )}
      </span>
    </span>
  )
}
