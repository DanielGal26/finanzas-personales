import { ChevronRight, Plus, TriangleAlert } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { obligations } from '../../domain/available'
import { expectedAmount } from '../../domain/income'
import { addDays, formatDay } from '../../domain/dates'
import { pendingOccurrences, type PendingOccurrence } from '../../domain/schedule'
import type { RecurringRule } from '../../domain/schema'
import { Money } from '../../ui/Money'
import { useFinance } from '../data'
import { FREQUENCIES } from '../labels'
import { OccurrenceDialog } from './OccurrenceDialog'
import { PlanTabs } from './PlanTabs'
import { RuleDialog } from './RuleDialog'

const AGENDA_DAYS = 45

export function PaymentsPage() {
  const { rules, books, today, transactions, accountById } = useFinance()
  const [occurrence, setOccurrence] = useState<PendingOccurrence | null>(null)
  const [editing, setEditing] = useState<RecurringRule | 'new' | 'payday' | null>(null)
  const until = addDays(today, AGENDA_DAYS)
  const hasPayday = rules.some((r) => r.isPayday)

  const agenda: { id: string; date: string; node: ReactNode }[] = [
    ...pendingOccurrences(rules, books.occurrences, transactions, until).map((o) => {
      const account = accountById.get(o.rule.accountId)
      const target = o.rule.toAccountId ? accountById.get(o.rule.toAccountId) : undefined
      const note =
        account?.type === 'credit'
          ? `Se cobra a ${account.name}`
          : target?.card
            ? `Incluido en el pago de ${target.name}`
            : target
              ? `${account?.name} → ${target.name}`
              : account?.name
      const expected = o.rule.kind === 'income' ? expectedAmount(o, books) : o
      return {
        id: o.id,
        date: o.date,
        node: (
          <button type="button" className={ROW} onClick={() => setOccurrence(o)}>
            <RowText title={o.rule.name} note={'source' in expected && expected.source === 'shifts' ? `${note} · según tus turnos` : note} overdue={o.date < today} />
            <Money
              minor={o.rule.kind === 'income' ? expected.amountMinor : -o.amountMinor}
              currency={account?.currency ?? 'MXN'}
              signed
              className="font-semibold"
            />
            <ChevronRight size={16} aria-hidden className="text-muted" />
          </button>
        ),
      }
    }),
    ...obligations(books, until).flatMap((o) => {
      if (o.kind === 'recurring') return []
      const amount =
        o.amountMinor === null ? (
          <span className="text-warn text-sm">Falta tipo de cambio</span>
        ) : (
          <Money minor={-o.amountMinor} className="font-semibold" />
        )
      return [
        {
          id: o.id,
          date: o.date,
          node:
            o.kind !== 'scheduled' ? (
              <Link to={`/cuentas/${o.kind === 'card' ? o.cardId : o.loanId}`} className={ROW}>
                <RowText
                  title={o.label}
                  note={
                    o.kind === 'loan'
                      ? 'Pago mínimo del préstamo'
                      : o.isOpen
                        ? 'Pago de tarjeta · corte abierto'
                        : 'Pago de tarjeta'
                  }
                  overdue={o.overdue}
                />
                {amount}
                <ChevronRight size={16} aria-hidden className="text-muted" />
              </Link>
            ) : (
              <div className={ROW}>
                <RowText title={o.label} note="Ya registrado con fecha futura" overdue={false} />
                {amount}
              </div>
            ),
        },
      ]
    }),
  ].sort((a, b) => a.date.localeCompare(b.date))
  const dates = [...new Set(agenda.map((a) => a.date))]

  return (
    <div className="space-y-6">
      <PlanTabs />
      {!hasPayday && (
        <p className="border-accent border-l-4 py-1 pl-3">
          Aún no indicas tu día de pago, así que lo disponible se calcula a 15 días.{' '}
          <button type="button" className="link" onClick={() => setEditing('payday')}>
            Agregar mi ingreso
          </button>
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        <section aria-labelledby="agenda" className="space-y-4">
          <h2 id="agenda">Próximos {AGENDA_DAYS} días</h2>
          {agenda.length === 0 && (
            <p className="text-muted">No hay pagos pendientes. Agrega tu renta, servicios y suscripciones.</p>
          )}
          {dates.map((date) => (
            <div key={date}>
              <h3 className="text-muted mb-1 text-sm font-semibold first-letter:uppercase">
                {formatDay(date, today)}
              </h3>
              <ul className="bg-surface border-line divide-line divide-y rounded-lg border">
                {agenda
                  .filter((a) => a.date === date)
                  .map((a) => (
                    <li key={a.id}>{a.node}</li>
                  ))}
              </ul>
            </div>
          ))}
        </section>
        <section aria-labelledby="rules" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="rules">Recurrentes</h2>
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              <Plus size={16} aria-hidden /> Nuevo recurrente
            </button>
          </div>
          {rules.length === 0 ? (
            <p className="text-muted">Lo que se repite se captura una vez y la app te avisa cada fecha.</p>
          ) : (
            <ul className="divide-line divide-y">
              {rules.map((r) => (
                <li key={r.id}>
                  <button type="button" className={ROW} onClick={() => setEditing(r)}>
                    <RowText
                      title={r.name}
                      note={`${FREQUENCIES[r.frequency]} · ${accountById.get(r.accountId)?.name}${r.endDate && r.endDate < today ? ' · Terminado' : ''}`}
                      overdue={false}
                    />
                    <Money
                      minor={r.kind === 'income' ? r.amountMinor : -r.amountMinor}
                      currency={accountById.get(r.accountId)?.currency ?? 'MXN'}
                      signed
                    />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {occurrence && (
        <OccurrenceDialog
          occurrence={occurrence}
          onClose={() => setOccurrence(null)}
          onEditRule={() => {
            setEditing(occurrence.rule)
            setOccurrence(null)
          }}
        />
      )}
      {editing && (
        <RuleDialog
          {...(typeof editing === 'object' ? { rule: editing } : {})}
          kind={editing === 'payday' ? 'income' : 'expense'}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

const ROW = 'flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left'

function RowText({ title, note, overdue }: { title: string; note: string | undefined; overdue: boolean }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-semibold">{title}</span>
      <span className="text-muted block truncate text-sm">{note}</span>
      {overdue && (
        <span className="text-danger flex items-center gap-1 text-sm font-semibold">
          <TriangleAlert size={14} aria-hidden /> Vencido
        </span>
      )}
    </span>
  )
}
