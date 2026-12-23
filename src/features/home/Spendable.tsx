import { CircleAlert, CircleCheck, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { spendable, type Obligation } from '../../domain/available'
import { cardDebt } from '../../domain/cards'
import { daysBetween, formatDay } from '../../domain/dates'
import { convert } from '../../domain/money'
import type { PendingOccurrence } from '../../domain/schedule'
import { Money } from '../../ui/Money'
import { useCapture } from '../capture'
import { useFinance } from '../data'
import { COLORS, count } from '../labels'
import { OccurrenceDialog } from '../plan/OccurrenceDialog'

export function Spendable() {
  const { books, accounts, transactions, today, accountById, rate } = useFinance()
  const [occurrence, setOccurrence] = useState<PendingOccurrence | null>(null)
  const result = spendable(books)
  const { totalMinor, liquidMinor, setAsideMinor, setAsideParts, pendingMinor, liquidParts, until, hasPayday } = result
  const days = daysBetween(today, until)
  const short = totalMinor < 0
  const cards = accounts.filter((a) => a.type === 'credit' && !a.archivedAt)
  const owed = cards.reduce((sum, card) => {
    const debt = Math.max(0, cardDebt(card, transactions, today))
    return card.currency === 'USD' && !rate ? sum : sum + convert(debt, card.currency, 'MXN', rate?.rateMicros ?? null)
  }, 0)
  const unconfigured = cards.filter((c) => !c.card && cardDebt(c, transactions, today) > 0)

  return (
    <section aria-labelledby="spendable">
      <h2 id="spendable" className="text-muted">
        Disponible para gastar
      </h2>
      <p
        data-testid="spendable"
        className={`text-5xl font-bold tracking-tight md:text-6xl ${short ? 'text-danger' : ''}`}
      >
        <Money minor={totalMinor} />
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2">
        <span className={`inline-flex items-center gap-1 font-semibold ${short ? 'text-danger' : 'text-positive'}`}>
          {short ? <CircleAlert size={18} aria-hidden /> : <CircleCheck size={18} aria-hidden />}
          {short ? 'No te alcanza' : 'Te alcanza'}
        </span>
        <span className="text-muted">
          hasta {hasPayday ? 'tu próximo ingreso' : 'el'}
          {hasPayday ? ', ' : ' '}
          {formatDay(until, today).toLowerCase()}
          {days > 1 && ` (${days} días)`}
        </span>
      </p>
      {!hasPayday && (
        <p className="mt-1 text-sm">
          <Link className="link" to="/plan">
            Indica tu día de pago
          </Link>{' '}
          para calcularlo hasta esa fecha.
        </p>
      )}

      <Stairs start={liquidMinor - setAsideMinor} hasGoals={setAsideMinor !== 0} list={result.obligations} onOpen={setOccurrence} />

      <details>
        <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">De dónde sale</summary>
        <ul className="divide-line divide-y">
          {liquidParts.map((p) => {
            const account = accountById.get(p.accountId)
            return (
              <li key={p.accountId}>
                <Link to={`/cuentas/${p.accountId}`} className="flex min-h-11 items-center gap-3 py-1">
                  <span aria-hidden className="size-3 rounded-full" style={{ background: COLORS[account?.color ?? 'gris'] }} />
                  <span className="flex-1">{account?.name}</span>
                  <Money minor={p.amountMinor} />
                  <ChevronRight size={16} aria-hidden className="text-muted" />
                </Link>
              </li>
            )
          })}
          <li className="flex min-h-11 items-center justify-between gap-3 font-semibold">
            Efectivo y débito hoy
            <span data-testid="liquid">
              <Money minor={liquidMinor} />
            </span>
          </li>
          {setAsideParts.map(({ goal, amountMinor }) => (
            <li key={goal.id}>
              <Link to="/plan/metas" className="flex min-h-11 items-center gap-3 py-1">
                <span className="flex-1">Apartado para {goal.name}</span>
                <Money minor={-amountMinor} />
                <ChevronRight size={16} aria-hidden className="text-muted" />
              </Link>
            </li>
          ))}
          <li className="flex min-h-11 items-center justify-between gap-3">
            {count(result.obligations.length, 'pago pendiente', 'pagos pendientes')}
            <Money minor={-pendingMinor} />
          </li>
          <li className="flex min-h-11 items-center justify-between gap-3 font-bold">
            Disponible
            <Money minor={totalMinor} />
          </li>
        </ul>
        <p className="text-muted pt-2 text-sm">
          No incluye vales, ahorro ni crédito.
          {rate &&
            liquidParts.some((p) => accountById.get(p.accountId)?.currency === 'USD') &&
            ` Dólares a ${rate.rateMicros / 1_000_000} pesos, tu tipo de cambio más reciente.`}
        </p>
      </details>

      {result.missingRate && (
        <p className="text-warn text-sm font-semibold">
          Hay montos en dólares sin sumar.{' '}
          <Link className="link" to="/ajustes">
            Escribe un tipo de cambio
          </Link>
        </p>
      )}
      {unconfigured.map((c) => (
        <p key={c.id} className="text-warn text-sm font-semibold">
          El pago de {c.name} no está descontado.{' '}
          <Link className="link" to={`/cuentas/${c.id}`}>
            Configura su corte
          </Link>
        </p>
      ))}
      {owed > 0 && (
        <Link to="/cuentas" className="border-line mt-2 flex min-h-11 items-center justify-between gap-3 border-t pt-2">
          <span>Ya debes en tarjetas</span>
          <Money minor={owed} className="font-semibold" />
        </Link>
      )}
      {occurrence && <OccurrenceDialog occurrence={occurrence} onClose={() => setOccurrence(null)} />}
    </section>
  )
}

/** Escalera: cada pago acorta lo que queda hasta el próximo ingreso. */
function Stairs({
  start,
  hasGoals,
  list,
  onOpen,
}: {
  start: number
  hasGoals: boolean
  list: Obligation[]
  onOpen: (o: PendingOccurrence) => void
}) {
  const { today, transactions } = useFinance()
  const openCapture = useCapture()
  if (list.length === 0) return <p className="text-muted mt-4">No hay pagos pendientes en ese periodo.</p>
  const width = (minor: number) => `${start > 0 ? Math.max(0, Math.min(100, (minor / start) * 100)) : 0}%`
  const rows = list.map((o, i) => {
    const after = start - list.slice(0, i + 1).reduce((sum, x) => sum + (x.amountMinor ?? 0), 0)
    return { o, after }
  })
  return (
    <ol className="mt-5" aria-label="Próximos pagos">
      <li className="pb-1">
        <span className="flex justify-between gap-3 text-sm">
          <span>{hasGoals ? 'Hoy tienes, sin lo apartado para metas' : 'Hoy tienes'}</span>
          <Money minor={start} />
        </span>
        <span aria-hidden className="bg-accent mt-1 block h-2.5 rounded-sm" />
      </li>
      {rows.map(({ o, after }) => {
        const amount = o.amountMinor ?? 0
        const content = (
          <>
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                <span className="font-semibold">{o.label}</span>{' '}
                <span className={`text-sm ${o.overdue ? 'text-danger font-semibold' : 'text-muted'}`}>
                  {o.overdue ? 'vencido, ' : ''}
                  {formatDay(o.date, today).toLowerCase()}
                </span>
              </span>
              {o.amountMinor === null ? (
                <span className="text-warn text-sm">sin tipo de cambio</span>
              ) : (
                <Money minor={-amount} className="font-semibold" />
              )}
            </span>
            <span aria-hidden className="mt-1 flex h-2.5 gap-0.5">
              <span className="bg-accent rounded-sm" style={{ width: width(after) }} />
              <span
                className="rounded-sm"
                style={{
                  width: `calc(${width(Math.min(amount, Math.max(0, after + amount)))} - 2px)`,
                  background:
                    'repeating-linear-gradient(135deg, var(--c-control) 0 2px, transparent 2px 6px)',
                }}
              />
            </span>
            <span className="sr-only">
              Después quedan <Money minor={after} />
            </span>
          </>
        )
        const className = 'block min-h-11 w-full py-1.5 text-left'
        return (
          <li key={o.id}>
            {o.kind === 'card' || o.kind === 'loan' ? (
              <Link to={`/cuentas/${o.kind === 'card' ? o.cardId : o.loanId}`} className={className}>
                {content}
              </Link>
            ) : (
              <button
                type="button"
                className={className}
                onClick={() => {
                  if (o.kind === 'recurring') return onOpen(o.occurrence)
                  const tx = transactions.find((t) => t.id === o.transactionId)
                  if (tx) openCapture({ edit: tx })
                }}
              >
                {content}
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}
