import { CircleAlert, CircleCheck } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { Link } from 'react-router'
import { formatDay } from '../../domain/dates'
import { project } from '../../domain/projection'
import { Money } from '../../ui/Money'
import { useFinance } from '../data'
import { PlanTabs } from './PlanTabs'

// La gráfica pesa más que el resto de la app: solo se descarga al abrir esta pantalla.
const ProjectionChart = lazy(() => import('./ProjectionChart'))

const NOTES = { shifts: 'Según tus turnos', conservative: 'Según tu ingreso conservador' }

export function ProjectionPage() {
  const { books, today } = useFinance()
  const [days, setDays] = useState(30)
  const [daily, setDaily] = useState(true)
  const p = project(books, days, daily)
  const negative = p.firstNegative
  const eventful = p.points.filter((point) => point.events.length > 0)
  const rows: [string, number][] = [
    ['Efectivo y débito hoy', p.startMinor],
    ['Ingresos esperados', p.incomeMinor],
    ['Pagos pendientes', p.paymentsMinor],
    ...(daily ? ([['Gasto cotidiano estimado', -p.dailyMinor]] as [string, number][]) : []),
  ]
  return (
    <div className="space-y-6">
      <PlanTabs />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div role="group" aria-label="Periodo" className="border-control flex overflow-hidden rounded-lg border">
          {[30, 60, 90].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={days === n}
              className={`min-h-11 px-4 text-sm font-semibold ${days === n ? 'bg-accent text-on-accent' : 'bg-surface'}`}
              onClick={() => setDays(n)}
            >
              {n} días
            </button>
          ))}
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="accent-accent size-5" checked={daily} onChange={(e) => setDaily(e.target.checked)} />
          Incluir gasto cotidiano estimado
        </label>
      </div>

      <section aria-labelledby="flow" className="space-y-2">
        <h2 id="flow">Saldo de efectivo y débito</h2>
        <p data-testid="projection-verdict" className={`flex items-start gap-2 text-lg font-semibold ${negative ? 'text-danger' : 'text-positive'}`}>
          {negative ? <CircleAlert size={22} aria-hidden className="mt-0.5 shrink-0" /> : <CircleCheck size={22} aria-hidden className="mt-0.5 shrink-0" />}
          <span>
            {negative ? (
              <>
                {negative.date === today ? 'Hoy' : `El ${formatDay(negative.date, today).toLowerCase()}`} quedarías en{' '}
                <Money minor={negative.balanceMinor} />
              </>
            ) : (
              `Tu saldo no queda negativo en ${days} días`
            )}
          </span>
        </p>
        <p className="text-muted">
          Punto más bajo: <Money minor={p.lowest.balanceMinor} />, {formatDay(p.lowest.date, today).toLowerCase()}.
        </p>
        <div className="h-65">
          <Suspense fallback={<p className="text-muted">Cargando gráfica…</p>}>
            <ProjectionChart points={p.points} lowest={p.lowest} today={today} />
          </Suspense>
        </div>
      </section>

      {daily && !p.hasDaily && (
        <p className="border-accent border-l-4 py-1 pl-3">
          Sin presupuestos no se puede estimar tu gasto diario, y el saldo se ve mejor de lo real.{' '}
          <Link className="link" to="/plan/presupuestos">
            Crear presupuesto
          </Link>
        </p>
      )}
      {p.lateIncome.length > 0 && (
        <p className="border-warn border-l-4 py-1 pl-3">
          No se suma lo que debió llegar y no has registrado: {[...new Set(p.lateIncome.map((o) => o.rule.name))].join(', ')}.{' '}
          <Link className="link" to="/plan">
            Revisar pagos
          </Link>
        </p>
      )}
      {p.incomeMinor === 0 && p.lateIncome.length === 0 && (
        <p className="border-warn border-l-4 py-1 pl-3">
          No hay ingresos esperados.{' '}
          <Link className="link" to="/plan/ingresos">
            Indica tu ingreso
          </Link>
        </p>
      )}
      {p.missingRate && <p className="text-warn text-sm font-semibold">Hay montos en dólares sin sumar: falta un tipo de cambio en Ajustes.</p>}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        <section aria-labelledby="source">
          <h2 id="source">De dónde sale</h2>
          <dl className="divide-line divide-y">
            {rows.map(([label, minor]) => (
              <div key={label} className="flex justify-between gap-3 py-2">
                <dt>{label}</dt>
                <dd>
                  <Money minor={minor} />
                </dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 py-2 font-bold">
              <dt>Saldo en {days} días</dt>
              <dd data-testid="projection-end">
                <Money minor={p.endMinor} />
              </dd>
            </div>
          </dl>
          <p className="text-muted text-sm">
            Incluye lo apartado para metas. El gasto cotidiano es lo que queda de tus presupuestos, repartido por día y sin
            tus recurrentes.
          </p>
        </section>
        <section aria-labelledby="days">
          <h2 id="days">Día por día</h2>
          {eventful.length === 0 && <p className="text-muted">No hay ingresos ni pagos en este periodo.</p>}
          <ul className="divide-line divide-y">
            {eventful.map((point) => (
              <li key={point.date} className="py-2">
                <p className="text-muted flex justify-between gap-3 text-sm">
                  <span className="first-letter:uppercase">{formatDay(point.date, today)}</span>
                  <span className={point.balanceMinor < 0 ? 'text-danger font-semibold' : ''}>
                    Saldo <Money minor={point.balanceMinor} />
                  </span>
                </p>
                {point.events.map((e) => (
                  <p key={e.id} className="flex justify-between gap-3">
                    <span>
                      {e.label}
                      {e.note && <span className="text-muted block text-sm">{NOTES[e.note]}</span>}
                    </span>
                    <Money minor={e.amountMinor} signed />
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}
