import { ChevronLeft, ChevronRight, CircleAlert, Plus, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { budgetStatuses, type BudgetStatus } from '../../domain/budgets'
import { conservativeIncome } from '../../domain/income'
import { formatDay, formatMonth, monthOf, shiftMonth } from '../../domain/dates'
import { minorToText, parseMoney } from '../../domain/money'
import type { Budget } from '../../domain/schema'
import { saveBudget } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Meter } from '../../ui/Meter'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { CategorySelect } from '../transactions/CategorySelect'
import { PlanTabs } from './PlanTabs'

export function useBudgetName() {
  const { categoryById } = useFinance()
  return ({ scope, categoryId }: Budget) => {
    const name = categoryId ? (categoryById.get(categoryId)?.name ?? 'Categoría') : 'Todos los vales'
    return scope === 'vouchers' && categoryId ? `${name} con vales` : name
  }
}

export function BudgetLine({ status }: { status: BudgetStatus }) {
  const name = useBudgetName()(status.budget)
  const { level, percent, spentMinor, availableMinor } = status
  const left = availableMinor - spentMinor
  const Icon = level === 'over' ? CircleAlert : TriangleAlert
  return (
    <span className="block space-y-1.5">
      <span className="flex justify-between gap-3">
        <span className="font-semibold">{name}</span>
        <span>
          <Money minor={spentMinor} className="font-semibold" />
          <span className="text-muted">
            {' '}
            de <Money minor={availableMinor} />
          </span>
        </span>
      </span>
      <Meter percent={percent} tone={level === 'over' ? 'danger' : level === 'near' ? 'warn' : 'accent'} />
      <span
        className={`flex items-center gap-1 text-sm ${
          level === 'over' ? 'text-danger font-semibold' : level === 'near' ? 'text-warn font-semibold' : 'text-muted'
        }`}
      >
        {level !== 'ok' && <Icon size={14} aria-hidden />}
        <span>
          {percent} % ·{' '}
          {left < 0 ? (
            <>
              Te pasaste por <Money minor={-left} />
            </>
          ) : left === 0 ? (
            'Lo usaste completo'
          ) : (
            <>
              Quedan <Money minor={left} />
            </>
          )}
        </span>
      </span>
    </span>
  )
}

export function BudgetsPage() {
  const { books, today } = useFinance()
  const current = monthOf(today)
  const [month, setMonth] = useState(current)
  const [editing, setEditing] = useState<Budget | 'new' | null>(null)
  const statuses = budgetStatuses(books, month)
  const groups = [
    { title: 'Dinero', list: statuses.filter((s) => s.budget.scope === 'money') },
    { title: 'Vales', list: statuses.filter((s) => s.budget.scope === 'vouchers') },
  ]
  return (
    <div className="space-y-6">
      <PlanTabs />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center">
          <button type="button" aria-label="Mes anterior" className="btn px-3" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft size={20} aria-hidden />
          </button>
          <h2 aria-live="polite" className="min-w-40 text-center first-letter:uppercase">
            {formatMonth(month)}
          </h2>
          <button
            type="button"
            aria-label="Mes siguiente"
            className="btn px-3"
            disabled={month >= current}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={20} aria-hidden />
          </button>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden /> Nuevo presupuesto
        </button>
      </div>
      {statuses.length === 0 && (
        <p className="text-muted">
          {month === current
            ? 'Empieza con la categoría que más se te va de las manos. Te avisamos al 80 % y al 100 %.'
            : 'No había presupuestos este mes.'}
        </p>
      )}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        {groups.map(
          ({ title, list }) =>
            list.length > 0 && (
              <section key={title} aria-label={`Presupuestos de ${title.toLowerCase()}`}>
                <h3 className="text-muted text-sm font-semibold">{title}</h3>
                <ul className="divide-line divide-y">
                  {list.map((s) => (
                    <li key={s.budget.id} className="py-3">
                      <BudgetLine status={s} />
                      <div className="flex items-start justify-between gap-3">
                        <details className="flex-1">
                          <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">
                            De dónde sale
                          </summary>
                          <BudgetDetail status={s} />
                        </details>
                        {month === current && (
                          <button type="button" className="text-accent min-h-11 text-sm font-semibold" onClick={() => setEditing(s.budget)}>
                            Editar<span className="sr-only"> presupuesto</span>
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ),
        )}
      </div>
      {month === current && statuses.length > 0 && <AgainstIncome statuses={statuses} />}
      {editing && <BudgetDialog budget={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** ¿Lo presupuestado cabe en un mes de ingreso bajo? */
function AgainstIncome({ statuses }: { statuses: BudgetStatus[] }) {
  const { books, categoryById } = useFinance()
  const { monthlyMinor } = conservativeIncome(books)
  const money = statuses.filter((s) => s.budget.scope === 'money')
  const budgeted = new Set(money.map((s) => s.budget.categoryId))
  // Una subcategoría ya está dentro del presupuesto de su categoría.
  const total = money
    .filter((s) => !budgeted.has(categoryById.get(s.budget.categoryId ?? '')?.parentId ?? ''))
    .reduce((sum, s) => sum + s.budget.amountMinor, 0)
  if (total === 0) return null
  return (
    <section aria-labelledby="against" className="border-line border-t pt-4">
      <h2 id="against">Contra tu ingreso conservador</h2>
      {monthlyMinor === null ? (
        <p className="mt-1">
          Presupuestaste <Money minor={total} />.{' '}
          <Link className="link" to="/plan/ingresos">
            Indica tu ingreso mensual
          </Link>{' '}
          para saber si cabe.
        </p>
      ) : (
        <p className="mt-1">
          Presupuestaste <Money minor={total} /> de{' '}
          <Link className="link" to="/plan/ingresos">
            <Money minor={monthlyMinor} />
          </Link>
          .{' '}
          {total > monthlyMinor ? (
            <strong className="text-danger">
              Te pasas por <Money minor={total - monthlyMinor} />.
            </strong>
          ) : (
            <>
              Quedan <Money minor={monthlyMinor - total} /> sin asignar.
            </>
          )}
        </p>
      )}
    </section>
  )
}

function BudgetDetail({ status }: { status: BudgetStatus }) {
  const { today } = useFinance()
  const { budget, carriedMinor, items, spentMinor } = status
  return (
    <dl className="divide-line divide-y text-sm">
      <div className="flex justify-between gap-3 py-2">
        <dt>Presupuesto del mes</dt>
        <dd>
          <Money minor={budget.amountMinor} />
        </dd>
      </div>
      {carriedMinor > 0 && (
        <div className="flex justify-between gap-3 py-2">
          <dt>Sobrante del mes anterior</dt>
          <dd>
            <Money minor={carriedMinor} />
          </dd>
        </div>
      )}
      {[...items]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((i) => (
          <div key={i.id} className="flex justify-between gap-3 py-2">
            <dt>
              {i.label}
              <span className="text-muted block">{formatDay(i.date, today)}</span>
            </dt>
            <dd>
              <Money minor={i.amountMinor} />
            </dd>
          </div>
        ))}
      <div className="flex justify-between gap-3 py-2 font-bold">
        <dt>Gastado</dt>
        <dd>
          <Money minor={spentMinor} />
        </dd>
      </div>
    </dl>
  )
}

function BudgetDialog({ budget, onClose }: { budget: Budget | null; onClose: () => void }) {
  const { today, books } = useFinance()
  const notify = useToast()
  const nameOf = useBudgetName()
  const [scope, setScope] = useState<Budget['scope']>(budget?.scope ?? 'money')
  const [categoryId, setCategoryId] = useState(budget?.categoryId ?? '')
  const [amount, setAmount] = useState(budget ? minorToText(budget.amountMinor) : '')
  const [rollover, setRollover] = useState(budget?.rollover ?? false)
  const [errors, setErrors] = useState<{ category?: string; amount?: string }>({})
  const month = monthOf(today)
  const save = async (amountMinor: number) => {
    await saveBudget({ scope, categoryId: categoryId || null, fromMonth: month, amountMinor, rollover })
    notify(amountMinor === 0 ? 'Presupuesto quitado desde este mes' : 'Presupuesto guardado')
    onClose()
  }
  const submit = () => {
    const amountMinor = parseMoney(amount)
    const next: typeof errors = {}
    if (!amountMinor) next.amount = 'Escribe un monto mayor a cero.'
    if (scope === 'money' && !categoryId) next.category = 'Elige una categoría.'
    else if (
      !budget &&
      budgetStatuses(books, month).some(
        (s) => s.budget.scope === scope && s.budget.categoryId === (categoryId || null),
      )
    )
      next.category = 'Ya tiene presupuesto. Edítalo en la lista.'
    setErrors(next)
    if (amountMinor && !next.category) void save(amountMinor)
  }
  return (
    <Dialog title={budget ? `Presupuesto de ${nameOf(budget)}` : 'Nuevo presupuesto'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {!budget && (
          <>
            <Field label="Se paga con">
              {(p) => (
                <select {...p} className="control" value={scope} onChange={(e) => setScope(e.target.value as Budget['scope'])}>
                  <option value="money">Dinero</option>
                  <option value="vouchers">Vales</option>
                </select>
              )}
            </Field>
            <Field label="Categoría" error={errors.category} hint="Incluye sus subcategorías.">
              {(p) => (
                <CategorySelect
                  id={p.id}
                  kind="expense"
                  value={categoryId}
                  onChange={setCategoryId}
                  emptyLabel={scope === 'vouchers' ? 'Todo lo que pago con vales' : 'Elegir…'}
                />
              )}
            </Field>
          </>
        )}
        <Field label="Monto mensual" error={errors.amount} hint="Aplica desde este mes. Los anteriores no cambian.">
          {(p) => (
            <input {...p} data-autofocus inputMode="decimal" autoComplete="off" className="control text-xl font-bold" value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="accent-accent size-5" checked={rollover} onChange={(e) => setRollover(e.target.checked)} />
          Pasar lo que sobre al mes siguiente
        </label>
        <div className="flex gap-2">
          {budget && (
            <button type="button" className="btn btn-danger" onClick={() => void save(0)}>
              Quitar
            </button>
          )}
          <button type="submit" className="btn btn-primary flex-1">
            Guardar
          </button>
        </div>
      </form>
    </Dialog>
  )
}
