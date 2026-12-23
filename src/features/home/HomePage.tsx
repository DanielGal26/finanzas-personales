import { CircleCheck, Settings, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { project } from '../../domain/projection'
import { budgetStatuses } from '../../domain/budgets'
import { accountBalance } from '../../domain/balances'
import { backupIsDue } from '../../domain/backup'
import { netWorth } from '../../domain/overview'
import { formatDay, formatMonth, monthOf, monthRange } from '../../domain/dates'
import { byNewest, filterTransactions, summarize } from '../../domain/reports'
import { Money } from '../../ui/Money'
import { AccountDialog } from '../accounts/AccountDialog'
import { useCapture } from '../capture'
import { useFinance } from '../data'
import { count, NO_CATEGORY } from '../labels'
import { BudgetLine } from '../plan/BudgetsPage'
import { LoadDemoButton } from '../settings/DemoSection'
import { Spendable } from './Spendable'
import { TransactionRow } from '../transactions/TransactionRow'

export function HomePage() {
  const { accounts } = useFinance()
  return accounts.length === 0 ? <Welcome /> : <Dashboard />
}

function Welcome() {
  const [creating, setCreating] = useState(false)
  return (
    <div className="max-w-xl space-y-5 py-6">
      <h1 className="text-3xl">Empieza con el dinero que tienes hoy</h1>
      <p>
        Crea tu primera cuenta con su saldo actual: la de débito, tu cartera o tus vales. Después
        registra cada gasto en unos segundos.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          Crear mi primera cuenta
        </button>
        <LoadDemoButton />
      </div>
      <p className="text-muted text-sm">
        Todo se guarda solo en este dispositivo. Si ya tienes un respaldo,{' '}
        <Link className="link" to="/ajustes">
          restáuralo en Ajustes
        </Link>
        .
      </p>
      {creating && <AccountDialog onClose={() => setCreating(false)} />}
    </div>
  )
}

function SettingsLink() {
  return (
    <Link to="/ajustes" aria-label="Ajustes" className="btn -mr-3 px-3">
      <Settings size={22} aria-hidden />
    </Link>
  )
}

/** Avisa si el saldo quedará negativo en 30 días. */
function NegativeAlert() {
  const { books, today } = useFinance()
  const { firstNegative } = project(books, 30, true)
  if (!firstNegative || firstNegative.date === today) return null
  return (
    <section aria-label="Alerta de saldo" className="border-danger border-l-4 py-1 pl-4">
      <p className="text-danger flex items-center gap-2 font-semibold">
        <TriangleAlert size={18} aria-hidden /> Tu saldo quedaría negativo
      </p>
      <p>
        El {formatDay(firstNegative.date, today).toLowerCase()} llegaría a{' '}
        <Money minor={firstNegative.balanceMinor} />.{' '}
        <Link className="link" to="/plan/proyeccion">
          Ver proyección
        </Link>
      </p>
    </section>
  )
}

/** Presupuestos que ya pasaron el 80 %. */
function BudgetAlerts() {
  const { books, today } = useFinance()
  const statuses = budgetStatuses(books, monthOf(today))
  if (statuses.length === 0) return null
  const alerts = statuses.filter((s) => s.level !== 'ok').sort((a, b) => b.percent - a.percent)
  return (
    <section aria-labelledby="budgets">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 id="budgets">Presupuesto</h2>
        <Link className="link text-sm" to="/plan/presupuestos">
          Ver todos
        </Link>
      </div>
      {alerts.length > 0 ? (
        <ul className="space-y-4">
          {alerts.map((s) => (
            <li key={s.budget.id}>
              <BudgetLine status={s} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-2">
          <CircleCheck size={18} aria-hidden className="text-positive" />
          {count(statuses.length, 'presupuesto', 'presupuestos')} por debajo del 80 %.
        </p>
      )}
    </section>
  )
}

function Dashboard() {
  const { accounts, transactions, categories, tags, today, settings, categoryById, rate } = useFinance()
  const worth = netWorth(accounts, transactions, rate?.rateMicros ?? null, today)
  const openCapture = useCapture()
  const vouchers = accounts.filter((a) => a.type === 'voucher' && !a.archivedAt)
  const month = monthOf(today)
  const range = { from: monthRange(month).from, to: today }
  const inMonth = filterTransactions(transactions, range, { accounts, categories, tags })
  const summary = summarize(inMonth, accounts, categories)
  const top = summary.byCategory.filter((c) => c.amountMinor > 0).slice(0, 6)
  const biggest = top[0]?.amountMinor ?? 1
  const listLink = (extra: Record<string, string>) =>
    `/movimientos?${new URLSearchParams({ ...range, ...extra })}`
  const recent = transactions
    .filter((tx) => tx.date <= today)
    .sort(byNewest)
    .slice(0, 5)
  const firstUse =
    accounts.filter((a) => !a.isDemo).map((a) => a.createdAt).sort()[0] ?? null

  return (
    <div className="space-y-8">
      <div className="mb-1! flex items-center justify-between md:hidden">
        <h1 className="text-base">Inicio</h1>
        <SettingsLink />
      </div>
      <h1 className="sr-only hidden md:block">Inicio</h1>
      {backupIsDue(settings.lastBackupAt, firstUse, new Date()) && (
        <p className="border-warn flex items-start gap-2 border-l-4 py-1 pl-3 text-sm">
          <TriangleAlert size={18} aria-hidden className="text-warn mt-0.5 shrink-0" />
          <span>
            Llevas 14 días o más sin respaldar.{' '}
            <Link className="link" to="/ajustes">
              Respaldar ahora
            </Link>
          </span>
        </p>
      )}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        <Spendable />
        <div className="space-y-8">
        {vouchers.length > 0 && (
          <section aria-label="Vales">
            <p className="text-muted text-sm">Vales, aparte de tu dinero</p>
            {vouchers.map((a) => (
              <Link key={a.id} to={`/cuentas/${a.id}`} className="flex min-h-11 items-center justify-between gap-3">
                <span className="font-semibold">{a.name}</span>
                <Money minor={accountBalance(a, transactions, today)} currency={a.currency} className="font-semibold" />
              </Link>
            ))}
          </section>
        )}
          <Link to="/reportes" className="flex min-h-11 items-center justify-between gap-3">
            <span>
              <span className="font-semibold">Patrimonio neto</span>
              {worth.missingRate && <span className="text-muted block text-sm">Sin tus dólares: falta el tipo de cambio</span>}
            </span>
            <Money minor={worth.totalMinor} className="font-semibold" />
          </Link>
          <NegativeAlert />
          <BudgetAlerts />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="spending">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="spending">
              En qué se va <span className="text-muted text-sm font-normal">{formatMonth(month)}</span>
            </h2>
            <Link className="link text-sm" to="/reportes">
              Ver reportes
            </Link>
          </div>
          <dl className="border-line mb-4 grid grid-cols-2 gap-4 border-y py-3">
            <div>
              <dt className="text-muted text-sm">Gastos</dt>
              <dd className="text-xl font-bold">
                <Link to={listLink({ scope: 'money' })}>
                  <Money minor={summary.money.expenseMinor} />
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-muted text-sm">Ingresos</dt>
              <dd className="text-xl font-bold">
                <Link to={listLink({ scope: 'money', kind: 'income' })}>
                  <Money minor={summary.money.incomeMinor} />
                </Link>
              </dd>
            </div>
          </dl>
          {top.length === 0 ? (
            <p className="text-muted">Todavía no hay gastos este mes.</p>
          ) : (
            <ul className="space-y-1">
              {top.map((c) => (
                <li key={c.categoryId ?? 'none'}>
                  <Link
                    to={listLink({ scope: 'money', categoryId: c.categoryId ?? 'none' })}
                    className="block min-h-11 py-1.5"
                  >
                    <span className="flex justify-between gap-3">
                      <span>{(c.categoryId && categoryById.get(c.categoryId)?.name) || NO_CATEGORY}</span>
                      <Money minor={c.amountMinor} className="font-semibold" />
                    </span>
                    <span aria-hidden className="bg-line mt-1 block h-1.5 overflow-hidden rounded-full">
                      <span
                        className="bg-accent block h-full rounded-full"
                        style={{ width: `${(c.amountMinor / biggest) * 100}%` }}
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {summary.vouchers.expenseMinor > 0 && (
            <p className="text-muted mt-3 text-sm">
              Aparte, pagaste{' '}
              <Link className="link" to={listLink({ scope: 'vouchers' })}>
                <Money minor={summary.vouchers.expenseMinor} />
              </Link>{' '}
              con vales.
            </p>
          )}
        </section>

        <section aria-labelledby="recent">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="recent">Últimos movimientos</h2>
            {recent.length > 0 && (
              <Link className="link text-sm" to="/movimientos">
                Ver todos
              </Link>
            )}
          </div>
          {recent.length === 0 ? (
            <div className="space-y-3">
              <p className="text-muted">Registra tu primer gasto: monto, categoría y listo.</p>
              <button type="button" className="btn btn-primary" onClick={() => openCapture()}>
                Registrar gasto
              </button>
            </div>
          ) : (
            <ul className="bg-surface border-line divide-line divide-y rounded-lg border">
              {recent.map((tx) => (
                <li key={tx.id}>
                  <button
                    type="button"
                    className="flex min-h-14 w-full items-center px-3 py-2"
                    onClick={() => openCapture({ edit: tx })}
                  >
                    <TransactionRow tx={tx} showDate={formatDay(tx.date, today)} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
