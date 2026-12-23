import { Plus } from 'lucide-react'
import { useState } from 'react'
import {
  cardDebt,
  creditAvailable,
  currentStatement,
  installments,
  livePlans,
  nextClosing,
  remainingAfter,
  upcomingStatements,
} from '../../domain/cards'
import { formatFullDate, monthOf, shiftMonth } from '../../domain/dates'
import { formatMoney, minorToText, parseMoney } from '../../domain/money'
import type { Account, InstallmentPlan } from '../../domain/schema'
import { deletePlan, newId, savePlan, saveStatement, settlePlan } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Meter } from '../../ui/Meter'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useCapture } from '../capture'
import { useFinance } from '../data'
import { CategorySelect } from '../transactions/CategorySelect'

export function CardSection({ card, onConfigure }: { card: Account; onConfigure: () => void }) {
  const { books, today, transactions, plans, accounts } = useFinance()
  const openCapture = useCapture()
  const [panel, setPanel] = useState<'bank' | 'plan' | InstallmentPlan | null>(null)
  const terms = card.card
  const statement = currentStatement(card, books)
  if (!terms || !statement)
    return (
      <section className="border-warn border-l-4 py-1 pl-4">
        <h2>Faltan el límite y las fechas</h2>
        <p className="my-2">
          Sin ellos la app no puede calcular tu pago ni registrar compras a meses, y no lo descuenta de lo
          disponible.
        </p>
        <button type="button" className="btn btn-primary" onClick={onConfigure}>
          Configurar tarjeta
        </button>
      </section>
    )
  const available = creditAvailable(card, books) ?? 0
  const debt = cardDebt(card, transactions, today)
  const calendar = upcomingStatements(card, books, 6)
  const live = livePlans(plans, transactions)
    .filter((p) => p.cardId === card.id)
    .map((plan) => ({ plan, remaining: remainingAfter(plan, terms, statement.closing) }))
    .filter((p) => p.remaining > 0)
  const paid = statement.payableMinor === 0
  const payFrom = accounts.find((a) => a.type === 'debit' && !a.archivedAt && a.currency === card.currency)
  const money = (minor: number) => <Money minor={minor} currency={card.currency} />
  const lines: [string, number][] = [
    ...(statement.bankMinor === null
      ? ([
          ['Deuda total al corte', statement.debtMinor],
          ['MSI que aún no se cobran', -statement.unbilledMinor],
        ] as [string, number][])
      : ([['Cifra de tu estado de cuenta', statement.bankMinor]] as [string, number][])),
    ['Pagos y abonos después del corte', -statement.creditsMinor],
  ]

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
      <section aria-labelledby="statement" className="space-y-3">
        <h2 id="statement">Pago para no generar intereses</h2>
        <p data-testid="payable" className="text-3xl font-bold tracking-tight">
          {money(statement.payableMinor)}
        </p>
        <p className={statement.due < today && !paid ? 'text-danger font-semibold' : 'text-muted'}>
          {paid
            ? `Corte del ${formatFullDate(statement.closing)} cubierto.`
            : `${statement.due < today ? 'Venció' : 'Vence'} el ${formatFullDate(statement.due)}.`}
        </p>
        {statement.isEstimate && (
          <p className="text-warn text-sm font-semibold">
            Es una estimación: diste de alta la tarjeta después de su último corte. Captura la cifra de tu
            estado de cuenta.
          </p>
        )}
        {statement.bankMinor !== null &&
          statement.bankMinor !== statement.debtMinor - statement.unbilledMinor && (
            <p className="text-muted text-sm">
              La app calculaba {money(Math.max(0, statement.debtMinor - statement.unbilledMinor))}: hay una
              diferencia de {money(statement.bankMinor - (statement.debtMinor - statement.unbilledMinor))}.
              Revisa si falta un movimiento.
            </p>
          )}
        <div className="flex flex-wrap gap-2">
          {!paid && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() =>
                openCapture({
                  draft: {
                    kind: 'transfer',
                    amountText: minorToText(statement.payableMinor),
                    toAccountId: card.id,
                    payee: `Pago de ${card.name}`.slice(0, 80),
                    ...(payFrom ? { accountId: payFrom.id, currency: payFrom.currency } : {}),
                  },
                })
              }
            >
              Registrar pago
            </button>
          )}
          <button type="button" className="btn btn-quiet" onClick={() => setPanel('bank')}>
            Capturar cifra del banco
          </button>
        </div>
        <details>
          <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">De dónde sale</summary>
          <dl className="divide-line divide-y">
            {lines.map(([label, minor]) => (
              <div key={label} className="flex justify-between gap-3 py-2">
                <dt>{label}</dt>
                <dd>{money(minor)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 py-2 font-bold">
              <dt>Falta pagar</dt>
              <dd>{money(statement.payableMinor)}</dd>
            </div>
          </dl>
        </details>
        <div>
          <p className="mb-1 flex justify-between gap-3">
            <span>Crédito disponible</span>
            <span data-testid="credit" className="font-semibold">
              {money(available)}
            </span>
          </p>
          <Meter percent={(debt / terms.limitMinor) * 100} tone={available < 0 ? 'danger' : 'accent'} />
          <p className="text-muted mt-1 text-sm">
            Usas {money(Math.max(0, debt))} de {money(terms.limitMinor)}, con tus MSI completos.
          </p>
        </div>
      </section>

      <div className="space-y-8">
        <section aria-labelledby="msi">
          <div className="flex items-center justify-between gap-2">
            <h2 id="msi">Meses sin intereses</h2>
            <button type="button" className="btn btn-quiet" onClick={() => setPanel('plan')}>
              <Plus size={16} aria-hidden /> MSI en curso
            </button>
          </div>
          {live.length === 0 ? (
            <p className="text-muted mt-2 text-sm">
              Al registrar una compra con esta tarjeta puedes elegir los meses. Si ya pagabas alguna, agrégala
              aquí.
            </p>
          ) : (
            <ul className="divide-line divide-y">
              {live.map(({ plan, remaining }) => {
                const next = installments(plan, terms).find((i) => i.closing > statement.closing)
                return (
                  <li key={plan.id}>
                    <button type="button" className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left" onClick={() => setPanel(plan)}>
                      <span>
                        <span className="block font-semibold">{plan.description}</span>
                        <span className="text-muted block text-sm">
                          {plan.settledOn
                            ? 'Se liquida en el próximo corte'
                            : next && `Sigue la ${next.number} de ${plan.months}: ${formatMoney(next.amountMinor, card.currency)}`}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="text-muted block text-sm">Faltan</span>
                        <span className="font-semibold">{money(remaining)}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <section aria-labelledby="calendar">
          <h2 id="calendar">Calendario de pagos</h2>
          <p className="text-muted text-sm">Los cortes abiertos crecen con cada compra nueva.</p>
          <ul className="divide-line divide-y">
            {calendar.map((s) => (
              <li key={s.closing} className="flex justify-between gap-3 py-2">
                <span>
                  {formatFullDate(s.due)}
                  <span className="text-muted block text-sm">
                    Corte del {formatFullDate(s.closing)}
                    {s.isOpen && ' · abierto'}
                  </span>
                </span>
                {money(s.payableMinor)}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {panel === 'bank' && (
        <BankDialog card={card} closing={statement.closing} current={statement.bankMinor} onClose={() => setPanel(null)} />
      )}
      {panel === 'plan' && <PlanDialog card={card} onClose={() => setPanel(null)} />}
      {panel && typeof panel === 'object' && <PlanActions plan={panel} onClose={() => setPanel(null)} />}
    </div>
  )
}

function BankDialog({
  card,
  closing,
  current,
  onClose,
}: {
  card: Account
  closing: string
  current: number | null
  onClose: () => void
}) {
  const notify = useToast()
  const [text, setText] = useState(current === null ? '' : minorToText(current))
  const [error, setError] = useState('')
  const save = async (minor: number | null) => {
    await saveStatement(card.id, closing, minor)
    notify(minor === null ? 'Se usa la cifra calculada' : 'Cifra del banco guardada')
    onClose()
  }
  return (
    <Dialog title="Cifra de tu estado de cuenta" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          const minor = parseMoney(text)
          if (minor === null) setError('Escribe el monto como aparece en tu estado de cuenta.')
          else void save(minor)
        }}
      >
        <p>
          Corte del {formatFullDate(closing)}. Copia el “pago para no generar intereses”, aunque ya hayas pagado
          una parte.
        </p>
        <Field label="Pago para no generar intereses" error={error}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              inputMode="decimal"
              autoComplete="off"
              className="control text-xl font-bold"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setError('')
              }}
            />
          )}
        </Field>
        <div className="flex gap-2">
          {current !== null && (
            <button type="button" className="btn btn-quiet" onClick={() => void save(null)}>
              Usar la calculada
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

function PlanDialog({ card, onClose }: { card: Account; onClose: () => void }) {
  const { today, transactions, plans } = useFinance()
  const notify = useToast()
  const [id] = useState(newId)
  const [description, setDescription] = useState('')
  const [total, setTotal] = useState('')
  const [months, setMonths] = useState('12')
  const [billed, setBilled] = useState('0')
  const [categoryId, setCategoryId] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'description' | 'total' | 'months' | 'billed', string>>>({})
  const terms = card.card
  if (!terms) return null

  const submit = async () => {
    const totalMinor = parseMoney(total)
    const monthCount = Number(months)
    const billedCount = Number(billed)
    const next: typeof errors = {}
    if (!description.trim()) next.description = 'Escribe qué compraste.'
    if (!totalMinor) next.total = 'Escribe el precio completo.'
    if (!Number.isInteger(monthCount) || monthCount < 2 || monthCount > 60) next.months = 'De 2 a 60.'
    if (!Number.isInteger(billedCount) || billedCount < 0 || billedCount >= monthCount)
      next.billed = 'Debe ser menor al total de meses.'
    if (totalMinor && !Object.keys(next).length) {
      const plan: InstallmentPlan = {
        id,
        cardId: card.id,
        transactionId: null,
        categoryId: categoryId || null,
        description: description.trim(),
        totalMinor,
        months: monthCount,
        firstMonth: shiftMonth(monthOf(nextClosing(today, terms)), -billedCount),
        settledOn: null,
        createdAt: new Date().toISOString(),
      }
      const remaining = [...livePlans(plans, transactions).filter((p) => p.cardId === card.id), plan].reduce(
        (sum, p) => sum + remainingAfter(p, terms, today),
        0,
      )
      const debt = cardDebt(card, transactions, today)
      if (remaining > debt)
        next.total = `Lo que falta de tus MSI (${formatMoney(remaining, card.currency)}) supera la deuda registrada (${formatMoney(debt, card.currency)}). Concilia primero la tarjeta con su deuda total.`
      else {
        await savePlan(plan)
        notify('MSI en curso agregado')
        onClose()
        return
      }
    }
    setErrors(next)
  }

  return (
    <Dialog title="Agregar MSI en curso" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <p>
          Para compras que ya pagabas antes de usar la app. Su deuda ya está en el saldo de la tarjeta, así que
          no cuenta como gasto nuevo.
        </p>
        <Field label="Qué compraste" error={errors.description}>
          {(p) => <input {...p} data-autofocus maxLength={80} className="control" value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <Field label="Precio completo" error={errors.total}>
          {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control" value={total} onChange={(e) => setTotal(e.target.value)} />}
        </Field>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Meses en total" error={errors.months}>
            {(p) => <input {...p} inputMode="numeric" className="control" value={months} onChange={(e) => setMonths(e.target.value)} />}
          </Field>
          <Field label="Mensualidades ya cobradas" error={errors.billed} hint="Hasta el último corte.">
            {(p) => <input {...p} inputMode="numeric" className="control" value={billed} onChange={(e) => setBilled(e.target.value)} />}
          </Field>
        </div>
        <Field label="Categoría para el presupuesto">
          {(p) => <CategorySelect id={p.id} kind="expense" value={categoryId} onChange={setCategoryId} />}
        </Field>
        <button type="submit" className="btn btn-primary w-full">
          Agregar
        </button>
      </form>
    </Dialog>
  )
}

function PlanActions({ plan, onClose }: { plan: InstallmentPlan; onClose: () => void }) {
  const { today, transactions } = useFinance()
  const openCapture = useCapture()
  const notify = useToast()
  const [deleting, setDeleting] = useState(false)
  const purchase = transactions.find((tx) => tx.id === plan.transactionId)
  if (deleting)
    return (
      <Confirm
        title={`Quitar ${plan.description}`}
        action="Quitar MSI"
        onClose={onClose}
        onConfirm={async () => {
          await deletePlan(plan.id)
          notify('MSI quitado')
        }}
      >
        <p>La deuda de la tarjeta no cambia, pero todo lo que falta se considerará exigible en el corte.</p>
      </Confirm>
    )
  return (
    <Dialog title={plan.description} onClose={onClose}>
      <div className="space-y-4">
        <p>
          {plan.settledOn
            ? 'Lo que falta pasa al próximo corte.'
            : 'Si la pagas antes de tiempo o la cancelas, lo que falta deja de diferirse y pasa al próximo corte. Si te devuelven el dinero, registra también el reembolso.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              void settlePlan(plan.id, plan.settledOn ? null : today).then(() => {
                notify(plan.settledOn ? 'Vuelve a sus mensualidades' : 'Se liquida en el próximo corte', () =>
                  settlePlan(plan.id, plan.settledOn),
                )
                onClose()
              })
            }
          >
            {plan.settledOn ? 'Volver a mensualidades' : 'Liquidar lo que falta'}
          </button>
          {purchase ? (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                onClose()
                openCapture({ edit: purchase })
              }}
            >
              Ver la compra
            </button>
          ) : (
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
              Quitar
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
