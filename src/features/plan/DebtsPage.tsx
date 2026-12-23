import { CircleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { formatMonth, monthOf, shiftMonth } from '../../domain/dates'
import { debtList, payoff, type Payoff, type Strategy } from '../../domain/debts'
import { minorToText, parseMoney } from '../../domain/money'
import { updateSettings } from '../../db/repo'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useFinance } from '../data'
import { count } from '../labels'
import { PlanTabs } from './PlanTabs'

const STRATEGIES: Record<Strategy, { name: string; how: string }> = {
  snowball: { name: 'Bola de nieve', how: 'Primero la deuda más chica: ves resultados antes.' },
  avalanche: { name: 'Avalancha', how: 'Primero la tasa más alta: pagas menos intereses.' },
}

export function DebtsPage() {
  const { books, settings } = useFinance()
  const { debts, incomplete, installmentsMinor } = debtList(books)
  const [text, setText] = useState(settings.extraDebtMinor ? minorToText(settings.extraDebtMinor) : '')
  const typed = parseMoney(text || '0')
  const extra = typed ?? settings.extraDebtMinor
  const minimums = debts.reduce((sum, d) => sum + d.minPaymentMinor, 0)
  const total = debts.reduce((sum, d) => sum + d.balanceMinor, 0)
  const results = {
    snowball: payoff(debts, extra, 'snowball'),
    avalanche: payoff(debts, extra, 'avalanche'),
  }
  return (
    <div className="space-y-6">
      <PlanTabs />
      {incomplete.length > 0 && (
        <div className="border-warn border-l-4 py-1 pl-4">
          <p className="font-semibold">No están en la comparación</p>
          <ul>
            {incomplete.map((a) => (
              <li key={a.id}>
                <Link className="link inline-flex min-h-11 items-center" to={`/cuentas/${a.id}`}>
                  {a.name}
                </Link>
                : {a.debt ? 'falta un tipo de cambio en Ajustes' : 'falta su tasa y pago mínimo. Edita la cuenta'}
              </li>
            ))}
          </ul>
        </div>
      )}
      {debts.length === 0 ? (
        <p className="text-muted">
          {incomplete.length > 0
            ? 'Captura las condiciones de tus deudas para comparar cómo pagarlas.'
            : 'No hay deudas con intereses. Agrega un préstamo o una tarjeta en Cuentas si tienes alguna.'}
        </p>
      ) : (
        <>
          <section aria-labelledby="debts">
            <h2 id="debts">Lo que debes con intereses</h2>
            <p className="text-3xl font-bold tracking-tight">
              <Money minor={total} />
            </p>
            <ul className="divide-line mt-2 divide-y">
              {debts.map((d) => (
                <li key={d.id}>
                  <Link to={`/cuentas/${d.id}`} className="flex min-h-14 items-center justify-between gap-3 py-2">
                    <span>
                      <span className="block font-semibold">{d.name}</span>
                      <span className="text-muted block text-sm">
                        {d.annualRateBp / 100} % anual · mínimo <Money minor={d.minPaymentMinor} />
                      </span>
                    </span>
                    <Money minor={d.balanceMinor} />
                  </Link>
                </li>
              ))}
            </ul>
            {installmentsMinor > 0 && (
              <p className="text-muted text-sm">
                Aparte, debes <Money minor={installmentsMinor} /> a meses sin intereses.
              </p>
            )}
          </section>
          <section aria-labelledby="compare" className="space-y-4">
            <h2 id="compare">Compara estrategias</h2>
            <div className="max-w-sm">
              <Field
                label="Pago extra al mes"
                error={typed === null ? 'Escribe un monto como 500.' : undefined}
                hint="Además de los mínimos."
              >
                {(p) => (
                  <input
                    {...p}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0"
                    className="control"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value)
                      const minor = parseMoney(e.target.value || '0')
                      if (minor !== null) void updateSettings({ extraDebtMinor: minor })
                    }}
                  />
                )}
              </Field>
            </div>
            <p>
              Pagas <Money minor={minimums + extra} className="font-semibold" /> cada mes hasta terminar.
            </p>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              {(['snowball', 'avalanche'] as const).map((key) => (
                <Result key={key} strategy={key} result={results[key]} />
              ))}
            </div>
            <Verdict snowball={results.snowball} avalanche={results.avalanche} />
            <p className="text-muted text-sm">
              Estimación con interés mensual = tasa anual ÷ 12, sin IVA, comisiones ni compras nuevas.
            </p>
          </section>
        </>
      )}
    </div>
  )
}

function Result({ strategy, result }: { strategy: Strategy; result: Payoff }) {
  const { today } = useFinance()
  const { name, how } = STRATEGIES[strategy]
  const exit = (month: number) => formatMonth(shiftMonth(monthOf(today), month))
  return (
    <article aria-label={name} className="border-accent space-y-2 border-t-2 pt-3">
      <h3 className="font-semibold">{name}</h3>
      <p className="text-muted text-sm">{how}</p>
      {result.months === null ? (
        <p className="text-danger flex items-start gap-2 font-semibold">
          <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0" />
          Con este pago la deuda no termina: casi todo se va en intereses. Aumenta el pago extra.
        </p>
      ) : (
        <>
          <dl className="divide-line divide-y">
            <div className="flex justify-between gap-3 py-2">
              <dt>Sales de deudas</dt>
              <dd className="text-right font-semibold">
                {exit(result.months)}
                <span className="text-muted block text-sm font-normal">{count(result.months, 'mes', 'meses')}</span>
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-2">
              <dt>Intereses totales</dt>
              <dd className="font-semibold">
                <Money minor={result.interestMinor} />
              </dd>
            </div>
          </dl>
          <ol className="text-sm">
            {result.order.map((d, i) => (
              <li key={d.id} className="flex justify-between gap-3 py-1">
                <span>
                  {i + 1}. {d.name}
                </span>
                <span className="text-muted">{exit(d.month)}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </article>
  )
}

function Verdict({ snowball, avalanche }: { snowball: Payoff; avalanche: Payoff }) {
  if (snowball.months === null || avalanche.months === null) return null
  const saved = snowball.interestMinor - avalanche.interestMinor
  const months = snowball.months - avalanche.months
  return (
    <p data-testid="verdict" className="font-semibold">
      {saved > 0 ? (
        <>
          Con avalancha pagas <Money minor={saved} /> menos de intereses
          {months > 0 && ` y terminas ${count(months, 'mes', 'meses')} antes`}.
        </>
      ) : (
        'Las dos cuestan lo mismo: elige la que te sea más fácil mantener.'
      )}
    </p>
  )
}
