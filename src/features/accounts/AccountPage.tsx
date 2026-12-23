import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { explainBalance, type BalancePart } from '../../domain/balances'
import { formatFullDate, formatDay } from '../../domain/dates'
import { formatMoney, minorToText, parseMoney } from '../../domain/money'
import { byNewest } from '../../domain/reports'
import { isDebt, type Account } from '../../domain/schema'
import { deleteAccount, reconcile, setAccountArchived, UserError } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useCapture } from '../capture'
import { useFinance } from '../data'
import { ACCOUNT_TYPES, count } from '../labels'
import { TransactionRow } from '../transactions/TransactionRow'
import { CardSection } from './CardSection'
import { LoanSection } from './LoanSection'
import { AccountDialog } from './AccountDialog'

const PARTS: Record<BalancePart['key'], string> = {
  opening: 'Saldo inicial',
  income: 'Ingresos',
  expense: 'Gastos',
  refund: 'Reembolsos',
  transferIn: 'Transferencias recibidas',
  transferOut: 'Transferencias enviadas',
  adjustment: 'Ajustes por conciliación',
}

export function AccountPage() {
  const { id = '' } = useParams()
  const { accountById, transactions, today } = useFinance()
  const [panel, setPanel] = useState<'edit' | 'reconcile' | 'delete' | null>(null)
  const navigate = useNavigate()
  const notify = useToast()
  const openCapture = useCapture()
  const account = accountById.get(id)
  if (!account)
    return (
      <p>
        Esta cuenta ya no existe.{' '}
        <Link className="link" to="/cuentas">
          Ver cuentas
        </Link>
      </p>
    )
  const own = transactions.filter(
    (tx) => tx.accountId === id || (tx.kind === 'transfer' && tx.toAccountId === id),
  )
  const { totalMinor, parts } = explainBalance(account, transactions, today)
  const close = () => setPanel(null)

  return (
    <div className="space-y-6">
      <Link to="/cuentas" className="link inline-flex min-h-11 items-center gap-1 text-sm">
        <ArrowLeft size={16} aria-hidden /> Cuentas
      </Link>
      <div>
        <h1>{account.name}</h1>
        <p className="text-muted text-sm">
          {ACCOUNT_TYPES[account.type]} en {account.currency}
          {account.archivedAt && ' · Archivada'}
        </p>
        <p data-testid="balance" className="mt-2 text-4xl font-bold tracking-tight">
          <Money minor={totalMinor} currency={account.currency} />
        </p>
        {isDebt(account.type) && totalMinor < 0 && <p className="text-muted text-sm">Es lo que debes.</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {!account.archivedAt && (
          <button type="button" className="btn btn-primary" onClick={() => setPanel('reconcile')}>
            Conciliar
          </button>
        )}
        <button type="button" className="btn btn-quiet" onClick={() => setPanel('edit')}>
          Editar
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          onClick={() =>
            void setAccountArchived(id, !account.archivedAt).then(() =>
              notify(account.archivedAt ? 'Cuenta recuperada' : 'Cuenta archivada', () =>
                setAccountArchived(id, !!account.archivedAt),
              ),
            )
          }
        >
          {account.archivedAt ? 'Recuperar' : 'Archivar'}
        </button>
        <button type="button" className="btn btn-danger" onClick={() => setPanel('delete')}>
          Eliminar
        </button>
      </div>

      {account.type === 'credit' && <CardSection card={account} onConfigure={() => setPanel('edit')} />}

      {account.type === 'loan' && <LoanSection loan={account} onConfigure={() => setPanel('edit')} />}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        <section aria-labelledby="explain">
          <h2 id="explain" className="mb-1">
            De dónde sale este saldo
          </h2>
          <dl className="divide-line divide-y">
            {parts.map((part) => (
              <div key={part.key} className="flex justify-between gap-3 py-2">
                <dt>
                  {PARTS[part.key]}
                  <span className="text-muted block text-sm">
                    {part.key === 'opening'
                      ? formatFullDate(account.openingDate)
                      : count(part.count, 'movimiento', 'movimientos')}
                  </span>
                </dt>
                <dd>
                  <Money minor={part.amountMinor} currency={account.currency} />
                </dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 py-2 font-bold">
              <dt>Saldo de hoy</dt>
              <dd>
                <Money minor={totalMinor} currency={account.currency} />
              </dd>
            </div>
          </dl>
        </section>
        <section aria-labelledby="movements">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 id="movements">Movimientos</h2>
            {own.length > 0 && (
              <Link className="link text-sm" to={`/movimientos?accountId=${id}`}>
                Ver {count(own.length, 'movimiento', 'movimientos')}
              </Link>
            )}
          </div>
          {own.length === 0 ? (
            <p className="text-muted">Esta cuenta aún no tiene movimientos.</p>
          ) : (
            <ul className="bg-surface border-line divide-line divide-y rounded-lg border">
              {own
                .sort(byNewest)
                .slice(0, 8)
                .map((tx) => (
                  <li key={tx.id}>
                    <button type="button" className="flex min-h-14 w-full items-center px-3 py-2" onClick={() => openCapture({ edit: tx })}>
                      <TransactionRow tx={tx} showDate={formatDay(tx.date, today)} />
                    </button>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </div>

      {panel === 'edit' && <AccountDialog account={account} onClose={close} />}
      {panel === 'reconcile' && <ReconcileDialog account={account} current={totalMinor} onClose={close} />}
      {panel === 'delete' && (
        <Confirm
          title={`Eliminar ${account.name}`}
          action="Eliminar cuenta"
          onClose={close}
          onConfirm={async () => {
            await deleteAccount(id)
            notify('Cuenta eliminada')
            void navigate('/cuentas')
          }}
        >
          <p>Solo se puede eliminar una cuenta sin movimientos, y no se puede deshacer.</p>
          <p>Si ya no la usas, archívala: deja de sumar y conservas su historial.</p>
        </Confirm>
      )}
    </div>
  )
}

function ReconcileDialog({ account, current, onClose }: { account: Account; current: number; onClose: () => void }) {
  const { today } = useFinance()
  const notify = useToast()
  const debt = isDebt(account.type)
  const [text, setText] = useState('')
  const [negative, setNegative] = useState(debt ? current <= 0 : current < 0)
  const [error, setError] = useState('')
  const amount = parseMoney(text)
  const real = amount === null ? null : negative && amount !== 0 ? -amount : amount
  const submit = async () => {
    if (real === null) {
      setError('Escribe el saldo que ves en tu banco o al contar tu efectivo.')
      return
    }
    try {
      const difference = await reconcile(account.id, real, today)
      notify(
        difference === 0
          ? 'El saldo ya coincidía'
          : `Ajuste registrado: ${formatMoney(difference, account.currency)}`,
      )
      onClose()
    } catch (e) {
      setError(e instanceof UserError ? e.message : 'No se pudo guardar el ajuste.')
    }
  }
  return (
    <Dialog title={`Conciliar ${account.name}`} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <p>
          La app calcula <Money minor={current} currency={account.currency} className="font-bold" />.
        </p>
        <Field label={debt ? 'Deuda real de hoy' : 'Saldo real de hoy'} error={error}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              inputMode="decimal"
              autoComplete="off"
              placeholder={minorToText(Math.abs(current))}
              className="control text-xl font-bold"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setError('')
              }}
            />
          )}
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-accent size-5"
            checked={debt ? !negative : negative}
            onChange={(e) => setNegative(debt ? !e.target.checked : e.target.checked)}
          />
          {debt ? 'Tengo saldo a favor' : 'Está sobregirada (saldo negativo)'}
        </label>
        {real !== null && (
          <p className="text-muted text-sm">
            {real === current
              ? 'Coincide: no hace falta ajustar.'
              : `Se registrará un ajuste de ${formatMoney(real - current, account.currency)}. No cuenta como ingreso ni gasto.`}
          </p>
        )}
        <button type="submit" className="btn btn-primary w-full">
          Conciliar
        </button>
      </form>
    </Dialog>
  )
}
