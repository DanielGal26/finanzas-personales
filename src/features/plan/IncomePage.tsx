import { Moon, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { formatDay, formatFullDate, formatMonth } from '../../domain/dates'
import { conservativeIncome, MONTHS_NEEDED, payPeriods, shiftPay, type PayPeriod } from '../../domain/income'
import { minorToText, parseMoney, type Currency } from '../../domain/money'
import type { Job, Shift } from '../../domain/schema'
import { updateSettings } from '../../db/repo'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { count } from '../labels'
import { JobDialog } from './JobDialog'
import { PlanTabs } from './PlanTabs'
import { ShiftDialog } from './ShiftDialog'

export function IncomePage() {
  const { books } = useFinance()
  const [panel, setPanel] = useState<{ job?: Job } | null>(null)
  return (
    <div className="space-y-6">
      <PlanTabs />
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        <Conservative />
        <section aria-labelledby="jobs" className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 id="jobs">Turnos</h2>
            <button type="button" className={books.jobs.length ? 'btn btn-quiet' : 'btn btn-primary'} onClick={() => setPanel({})}>
              <Plus size={16} aria-hidden /> Nuevo trabajo
            </button>
          </div>
          {books.jobs.length === 0 && (
            <p className="text-muted">
              Opcional. Registra tus turnos para estimar cada pago y comprobar que llegó completo.
            </p>
          )}
          {books.jobs.map((job) => (
            <JobSection key={job.id} job={job} onEdit={() => setPanel({ job })} />
          ))}
        </section>
      </div>
      {panel && <JobDialog {...panel} onClose={() => setPanel(null)} />}
    </div>
  )
}

function Conservative() {
  const { books, settings } = useFinance()
  const notify = useToast()
  const { source, monthlyMinor, months } = conservativeIncome(books)
  const [text, setText] = useState(settings.manualIncomeMinor ? minorToText(settings.manualIncomeMinor) : '')
  const [error, setError] = useState('')
  return (
    <section aria-labelledby="conservative" className="space-y-3">
      <h2 id="conservative">Ingreso conservador al mes</h2>
      {monthlyMinor !== null && (
        <p data-testid="conservative" className="text-3xl font-bold tracking-tight">
          <Money minor={monthlyMinor} />
        </p>
      )}
      {source === 'months' ? (
        <>
          <p className="text-muted">Promedio de tus 3 meses más bajos entre los últimos {months.length}.</p>
          <ul className="divide-line divide-y">
            {months.map((m) => (
              <li key={m.month} className="flex justify-between gap-3 py-2">
                <span className="first-letter:uppercase">
                  {formatMonth(m.month)}
                  {m.used && <span className="text-accent block text-sm font-semibold">Cuenta en el promedio</span>}
                </span>
                <Money minor={m.incomeMinor} className={m.used ? 'font-semibold' : 'text-muted'} />
              </li>
            ))}
          </ul>
          <p className="text-muted text-sm">No incluye vales, reembolsos ni transferencias.</p>
        </>
      ) : (
        <form
          noValidate
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            const manualIncomeMinor = parseMoney(text)
            if (!manualIncomeMinor) return setError('Escribe un monto mayor a cero.')
            void updateSettings({ manualIncomeMinor }).then(() => notify('Ingreso guardado'))
          }}
        >
          <p>
            {months.length === 0 ? 'Aún no hay meses completos' : `Hay ${count(months.length, 'mes completo', 'meses completos')}`} y
            hacen falta {MONTHS_NEEDED} para calcularlo. Mientras, escribe lo que ganas en un mes bajo.
          </p>
          <Field label="Ingreso mensual, neto y sin vales" error={error}>
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                autoComplete="off"
                className="control"
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setError('')
                }}
              />
            )}
          </Field>
          <button type="submit" className="btn btn-primary">
            Guardar ingreso
          </button>
        </form>
      )}
    </section>
  )
}

function JobSection({ job, onEdit }: { job: Job; onEdit: () => void }) {
  const { rules, books, accountById } = useFinance()
  const [editing, setEditing] = useState<Shift | 'new' | null>(null)
  const rule = rules.find((r) => r.id === job.ruleId)
  const currency = accountById.get(rule?.accountId ?? '')?.currency ?? 'MXN'
  const loose = books.shifts.filter((s) => s.jobId === job.id).sort((a, b) => b.date.localeCompare(a.date))
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{job.name}</h3>
        <div className="flex gap-2">
          <button type="button" className="btn btn-quiet" onClick={onEdit}>
            Editar<span className="sr-only"> {job.name}</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            <Plus size={16} aria-hidden /> Turno
          </button>
        </div>
      </div>
      {rule ? (
        payPeriods(job, rule, books).map((p, i) => (
          <Period key={p.payDate} period={p} currency={currency} open={i === 0} onOpen={setEditing} />
        ))
      ) : (
        <>
          <p className="text-warn text-sm font-semibold">
            Liga este trabajo a un ingreso recurrente para estimar cada pago.{' '}
            <Link className="link" to="/plan">
              Ver recurrentes
            </Link>
          </p>
          <ShiftList shifts={loose} currency={currency} onOpen={setEditing} />
        </>
      )}
      {editing && (
        <ShiftDialog job={job} {...(editing === 'new' ? {} : { shift: editing })} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

function Period({ period: p, currency, open, onOpen }: { period: PayPeriod; currency: Currency; open: boolean; onOpen: (s: Shift) => void }) {
  const { today } = useFinance()
  const difference = p.receivedMinor === null ? null : p.receivedMinor - p.netMinor
  const rows: [string, number][] = [
    ['Horas', p.baseMinor],
    ['Extra por noche', p.nightMinor],
    ['Descuentos estimados', -p.deductionMinor],
  ]
  return (
    <details open={open} className="bg-surface border-line rounded-lg border px-3">
      <summary className="min-h-14 py-2">
        <span className="font-semibold">Pago del {formatDay(p.payDate, today).toLowerCase()}</span>
        <span className="mt-1 flex justify-between gap-3">
          <span className="text-muted text-sm">{p.shifts.length ? 'Estimado neto' : 'Sin turnos'}</span>
          <Money minor={p.netMinor} currency={currency} className="font-semibold" />
        </span>
        {p.receivedMinor !== null && (
          <span className="flex justify-between gap-3">
            <span className="text-muted text-sm">Recibido</span>
            <Money minor={p.receivedMinor} currency={currency} className="font-semibold" />
          </span>
        )}
        {difference !== null && p.shifts.length > 0 && (
          <span className={`flex justify-between gap-3 text-sm font-semibold ${difference < 0 ? 'text-danger' : 'text-positive'}`}>
            <span>{difference < 0 ? 'Llegó menos' : difference === 0 ? 'Llegó completo' : 'Llegó más'}</span>
            <Money minor={Math.abs(difference)} currency={currency} />
          </span>
        )}
      </summary>
      <p className="text-muted text-sm">
        Turnos del {formatFullDate(p.from)} al {formatFullDate(p.to)}.
      </p>
      <ShiftList shifts={p.shifts} currency={currency} onOpen={onOpen} />
      {p.shifts.length > 0 && (
        <dl className="border-line border-t py-2 text-sm">
          {rows.map(([label, minor]) => (
            <div key={label} className="flex justify-between gap-3 py-1">
              <dt>{label}</dt>
              <dd>
                <Money minor={minor} currency={currency} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  )
}

function ShiftList({ shifts, currency, onOpen }: { shifts: Shift[]; currency: Currency; onOpen: (s: Shift) => void }) {
  const { today } = useFinance()
  return (
    <ul className="divide-line divide-y">
      {shifts.map((s) => {
        const { baseMinor, nightMinor } = shiftPay(s)
        return (
          <li key={s.id}>
            <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left" onClick={() => onOpen(s)}>
              <span className="flex items-center gap-2">
                <span className="first-letter:uppercase">{formatDay(s.date, today)}</span>
                <span className="text-muted text-sm">
                  {(s.minutes / 60).toLocaleString('es-MX', { maximumFractionDigits: 2 })} h
                </span>
                {s.night && (
                  <span className="text-muted flex items-center gap-1 text-sm">
                    <Moon size={14} aria-hidden /> Noche
                  </span>
                )}
              </span>
              <Money minor={baseMinor + nightMinor} currency={currency} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
