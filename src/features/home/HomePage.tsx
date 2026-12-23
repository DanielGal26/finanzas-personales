import { ChevronRight, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { accountBalance, liquidity } from '../../domain/balances'
import { backupIsDue } from '../../domain/backup'
import { formatDay, formatMonth, monthOf, monthRange } from '../../domain/dates'
import { byNewest, filterTransactions, summarize } from '../../domain/reports'
import { Money } from '../../ui/Money'
import { AccountDialog } from '../accounts/AccountDialog'
import { useCapture } from '../capture'
import { useFinance } from '../data'
import { COLORS, NO_CATEGORY } from '../labels'
import { LoadDemoButton } from '../settings/DemoSection'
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

function Dashboard() {
  const { accounts, transactions, categories, tags, rate, today, settings, accountById, categoryById } =
    useFinance()
  const openCapture = useCapture()
  const liquid = liquidity(accounts, transactions, rate?.rateMicros ?? null, today)
  const vouchers = accounts.filter((a) => a.type === 'voucher' && !a.archivedAt)
  const month = monthOf(today)
  const range = { from: monthRange(month).from, to: today }
  const inMonth = filterTransactions(transactions, range, { accounts, categories, tags })
  const summary = summarize(inMonth, accounts, categories)
  const top = summary.byCategory.filter((c) => c.amountMinor > 0).slice(0, 6)
  const biggest = top[0]?.amountMinor ?? 1
  const positive = liquid.parts.filter((p) => p.amountMinor > 0)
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
      <h1 className="sr-only">Inicio</h1>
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

      <section aria-labelledby="liquid">
        <h2 id="liquid" className="text-muted">
          Saldo líquido
        </h2>
        <p
          data-testid="liquid"
          className={`text-5xl font-bold tracking-tight md:text-6xl ${liquid.totalMinor < 0 ? 'text-danger' : ''}`}
        >
          <Money minor={liquid.totalMinor} />
        </p>
        <p className="text-muted mt-1 text-sm">
          Efectivo y débito al día de hoy. Todavía no descuenta pagos por venir.
        </p>
        {positive.length > 0 && (
          <div aria-hidden className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full">
            {positive.map((p) => (
              <span
                key={p.accountId}
                style={{
                  flexGrow: p.amountMinor,
                  background: COLORS[accountById.get(p.accountId)?.color ?? 'gris'],
                }}
              />
            ))}
          </div>
        )}
        <details className="mt-2">
          <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">De dónde sale</summary>
          <ul className="divide-line divide-y">
            {liquid.parts.map((p) => {
              const account = accountById.get(p.accountId)
              return (
                <li key={p.accountId}>
                  <Link to={`/cuentas/${p.accountId}`} className="flex min-h-11 items-center gap-3 py-1">
                    <span
                      aria-hidden
                      className="size-3 rounded-full"
                      style={{ background: COLORS[account?.color ?? 'gris'] }}
                    />
                    <span className="flex-1">{account?.name}</span>
                    <Money minor={p.amountMinor} />
                    <ChevronRight size={16} aria-hidden className="text-muted" />
                  </Link>
                </li>
              )
            })}
          </ul>
          {rate && accounts.some((a) => a.currency === 'USD' && !a.archivedAt) && (
            <p className="text-muted pt-2 text-sm">
              Dólares a {rate.rateMicros / 1_000_000} pesos, tu tipo de cambio del{' '}
              {formatDay(rate.date, today).toLowerCase()}.
            </p>
          )}
        </details>
        {liquid.missingRate && (
          <p className="text-warn mt-2 text-sm font-semibold">
            Falta sumar tus dólares.{' '}
            <Link className="link" to="/ajustes">
              Escribe un tipo de cambio
            </Link>
          </p>
        )}
        {vouchers.length > 0 && (
          <div className="border-line mt-3 border-t pt-3">
            <p className="text-muted text-sm">Vales, aparte de tu dinero</p>
            {vouchers.map((a) => (
              <Link key={a.id} to={`/cuentas/${a.id}`} className="flex min-h-11 items-center justify-between gap-3">
                <span className="font-semibold">{a.name}</span>
                <Money minor={accountBalance(a, transactions, today)} currency={a.currency} className="font-semibold" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="spending">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="spending">En qué se va</h2>
            <span className="text-muted text-sm">{formatMonth(month)}</span>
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
