import { lazy, Suspense } from 'react'
import { Link, useSearchParams } from 'react-router'
import { formatDay, formatMonth, monthOf } from '../../domain/dates'
import { formatMoney } from '../../domain/money'
import { categoryChanges, comparedRanges, monthFlow, monthsWithData, netWorth, type CategoryChange, type WorthPart } from '../../domain/overview'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useFinance } from '../data'
import { NO_CATEGORY } from '../labels'

const MonthsChart = lazy(() => import('./MonthsChart'))
const CHART_MONTHS = 6
const percent = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 1 })
const rateText = (bp: number | null) => (bp === null ? '—' : percent.format(bp / 10_000))

export function ReportsPage() {
  const { transactions, accounts, today } = useFinance()
  const [params, setParams] = useSearchParams()
  const months = monthsWithData(transactions, today, 36)
  const wanted = params.get('mes')
  const month = wanted && months.includes(wanted) ? wanted : monthOf(today)
  const until = months.indexOf(month) + 1
  const compared = months.slice(Math.max(0, until - CHART_MONTHS), until).map((m) => monthFlow(transactions, accounts, m, today))
  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1>Reportes</h1>
        <Field label="Mes" className="w-52">
          {(p) => (
            <select {...p} className="control" value={month} onChange={(e) => setParams({ mes: e.target.value }, { replace: true })}>
              {[...months].reverse().map((m) => (
                <option key={m} value={m}>
                  {formatMonth(m)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {transactions.length === 0 ? (
        <p>Registra o importa movimientos para ver tus reportes.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
            <Savings month={month} />
            <section aria-labelledby="months" className="space-y-3">
              <h2 id="months">Comparación mensual</h2>
              <ul aria-label="Series" className="flex gap-4 text-sm">
                {[
                  ['Ingresos', 'var(--c-series-1)'],
                  ['Gastos', 'var(--c-series-2)'],
                ].map(([label, color]) => (
                  <li key={label} className="flex items-center gap-2">
                    <span aria-hidden className="size-3 rounded-sm" style={{ background: color }} />
                    {label}
                  </li>
                ))}
              </ul>
              <Suspense fallback={<div className="h-60" />}>
                <MonthsChart months={compared} />
              </Suspense>
              <details>
                <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">Ver como tabla</summary>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-line border-b">
                      {['Mes', 'Ingresos', 'Gastos', 'Ahorro'].map((title, i) => (
                        <th key={title} scope="col" className={`py-2 ${i ? 'text-right' : 'text-left'}`}>
                          {title}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...compared].reverse().map((flow) => (
                      <tr key={flow.month} className="border-line border-b">
                        <th scope="row" className="py-2 text-left font-normal">
                          {formatMonth(flow.month)}
                        </th>
                        <td className="py-2 text-right">{formatMoney(flow.incomeMinor)}</td>
                        <td className="py-2 text-right">{formatMoney(flow.expenseMinor)}</td>
                        <td className="py-2 text-right">{rateText(flow.rateBp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </section>
          </div>
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
            <Categories month={month} />
            <NetWorth />
          </div>
        </>
      )}
    </div>
  )
}

const listLink = (range: { from: string; to: string }, extra: Record<string, string> = {}) =>
  `/movimientos?${new URLSearchParams({ ...range, scope: 'money', ...extra })}`

function Savings({ month }: { month: string }) {
  const { transactions, accounts, today } = useFinance()
  const flow = monthFlow(transactions, accounts, month, today)
  const { current } = comparedRanges(month, today)
  return (
    <section aria-labelledby="savings" className="space-y-3">
      <div>
        <h2 id="savings">Tasa de ahorro</h2>
        <p data-testid="savings-rate" className="text-4xl font-bold">
          {rateText(flow.rateBp)}
        </p>
        <p>
          {flow.rateBp === null
            ? 'Sin ingresos registrados en este periodo no se puede calcular.'
            : flow.savedMinor >= 0
              ? `Conservaste ${formatMoney(flow.savedMinor)} de lo que ganaste.`
              : `Gastaste ${formatMoney(-flow.savedMinor)} más de lo que ganaste.`}
        </p>
      </div>
      <dl>
        {(
          [
            ['Ingresos', flow.incomeMinor, listLink(current, { kind: 'income' })],
            ['Gastos', -flow.expenseMinor, listLink(current)],
          ] as const
        ).map(([label, minor, to]) => (
          <div key={label} className="border-line flex min-h-11 items-center justify-between border-b">
            <dt>{label}</dt>
            <dd>
              <Link to={to} className="link">
                <Money minor={minor} />
              </Link>
            </dd>
          </div>
        ))}
        <div className="flex min-h-11 items-center justify-between font-bold">
          <dt>Ahorro</dt>
          <dd>
            <Money minor={flow.savedMinor} />
          </dd>
        </div>
      </dl>
      <p className="text-muted text-sm">
        {month === monthOf(today) && 'Mes en curso, hasta hoy. '}No incluye vales ni transferencias. Una compra a meses
        cuenta completa el día de la compra.
      </p>
    </section>
  )
}

function Categories({ month }: { month: string }) {
  const { transactions, accounts, categories, categoryById, today } = useFinance()
  const ranges = comparedRanges(month, today)
  const changes = categoryChanges(transactions, accounts, categories, ranges)
  const biggest = Math.max(1, ...changes.map((c) => c.amountMinor))
  const isCurrent = month === monthOf(today)
  return (
    <section aria-labelledby="by-category" className="space-y-3">
      <div>
        <h2 id="by-category">Gasto por categoría</h2>
        <p className="text-muted text-sm">
          Contra {isCurrent ? 'los mismos días de' : ''} {formatMonth(monthOf(ranges.previous.from))}.
        </p>
      </div>
      {changes.length === 0 ? (
        <p>No hay gastos en estos meses.</p>
      ) : (
        <ul className="space-y-1">
          {changes.map((c) => (
            <li key={c.categoryId ?? 'none'}>
              <Link to={listLink(ranges.current, { categoryId: c.categoryId ?? 'none' })} className="block min-h-11 py-1.5">
                <span className="flex justify-between gap-3">
                  <span>{(c.categoryId && categoryById.get(c.categoryId)?.name) || NO_CATEGORY}</span>
                  <Money minor={c.amountMinor} className="font-semibold" />
                </span>
                <span aria-hidden className="bg-line mt-1 block h-1.5 overflow-hidden rounded-full">
                  <span className="bg-accent block h-full rounded-full" style={{ width: `${(Math.max(0, c.amountMinor) / biggest) * 100}%` }} />
                </span>
                <span className="text-muted mt-0.5 block text-sm">{describeChange(c)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function describeChange({ amountMinor, previousMinor }: CategoryChange) {
  const difference = amountMinor - previousMinor
  if (previousMinor === 0) return 'Sin gasto en el periodo anterior'
  if (difference === 0) return 'Igual que antes'
  return `${formatMoney(Math.abs(difference))} ${difference > 0 ? 'más' : 'menos'} que antes`
}

function NetWorth() {
  const { transactions, accounts, rate, today } = useFinance()
  const worth = netWorth(accounts, transactions, rate?.rateMicros ?? null, today)
  const groups: [string, WorthPart[]][] = [
    ['Tienes', worth.owned],
    ['Vales', worth.vouchers],
    ['Tarjetas y préstamos', worth.debts],
  ]
  return (
    <section aria-labelledby="worth" className="space-y-3">
      <div>
        <h2 id="worth">Patrimonio neto, hoy</h2>
        <p data-testid="net-worth" className="text-3xl font-bold">
          <Money minor={worth.totalMinor} />
        </p>
      </div>
      {groups
        .filter(([, parts]) => parts.length > 0)
        .map(([label, parts]) => (
          <div key={label}>
            <h3 className="text-muted text-sm font-semibold">{label}</h3>
            <ul className="divide-line divide-y">
              {parts.map(({ account, amountMinor }) => (
                <li key={account.id}>
                  <Link to={`/cuentas/${account.id}`} className="flex min-h-11 items-center justify-between gap-3">
                    <span>
                      {account.name}
                      {account.archivedAt && ' (archivada)'}
                    </span>
                    <Money minor={amountMinor} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      <p className="text-muted text-sm">
        {worth.missingRate
          ? 'Faltan tus cuentas en dólares: captura el tipo de cambio en Ajustes.'
          : rate && accounts.some((a) => a.currency === 'USD')
            ? `Los dólares se valúan con el tipo de cambio del ${formatDay(rate.date, today).toLowerCase()}.`
            : 'Suma de todas tus cuentas menos lo que debes.'}
      </p>
    </section>
  )
}
