import { useState } from 'react'
import { addDays, dayOf, isIsoDate } from '../../domain/dates'
import { minorToText, parseMoney } from '../../domain/money'
import { pendingOccurrences } from '../../domain/schedule'
import { isLiquid, type RecurringRule } from '../../domain/schema'
import { deleteRule, newId, saveRule } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { FREQUENCIES } from '../labels'
import { CategorySelect } from '../transactions/CategorySelect'

type Errors = Partial<Record<'name' | 'amount' | 'account' | 'to' | 'date' | 'second' | 'end', string>>

export function RuleDialog({
  rule,
  kind: initialKind = 'expense',
  onClose,
}: {
  rule?: RecurringRule
  kind?: RecurringRule['kind']
  onClose: () => void
}) {
  const { accounts, accountById, books, today, transactions } = useFinance()
  const notify = useToast()
  const [id] = useState(() => rule?.id ?? newId())
  // Al editar se muestra la siguiente fecha pendiente, no la del primer pago.
  const [firstDate] = useState(
    () =>
      (rule &&
        pendingOccurrences([rule], books.occurrences, transactions, addDays(today, 400))[0]?.scheduledDate) ??
      rule?.startDate ??
      today,
  )
  const active = accounts.filter((a) => !a.archivedAt || a.id === rule?.accountId || a.id === rule?.toAccountId)
  const [kind, setKind] = useState(rule?.kind ?? initialKind)
  const [name, setName] = useState(rule?.name ?? '')
  const [amount, setAmount] = useState(rule ? minorToText(rule.amountMinor) : '')
  const [accountId, setAccountId] = useState(
    rule?.accountId ?? active.find((a) => isLiquid(a.type))?.id ?? active[0]?.id ?? '',
  )
  const [toAccountId, setToAccountId] = useState(rule?.toAccountId ?? '')
  const [categoryId, setCategoryId] = useState(rule?.categoryId ?? '')
  const [frequency, setFrequency] = useState<RecurringRule['frequency']>(rule?.frequency ?? 'monthly')
  const [date, setDate] = useState(firstDate)
  const [secondDay, setSecondDay] = useState(String(rule?.secondDay ?? 31))
  const [endDate, setEndDate] = useState(rule?.endDate ?? '')
  const [isPayday, setIsPayday] = useState(rule?.isPayday ?? true)
  const [errors, setErrors] = useState<Errors>({})
  const [deleting, setDeleting] = useState(false)
  const account = accountById.get(accountId)
  const canBePayday = kind === 'income' && !!account && isLiquid(account.type)

  const submit = async () => {
    const amountMinor = parseMoney(amount)
    const next: Errors = {}
    if (!name.trim()) next.name = 'Escribe un nombre, por ejemplo "Renta".'
    if (!amountMinor) next.amount = 'Escribe un monto. Si varía, pon uno aproximado.'
    if (!account) next.account = 'Elige una cuenta.'
    if (kind === 'transfer') {
      const to = accountById.get(toAccountId)
      if (!to) next.to = 'Elige la cuenta destino.'
      else if (to.id === accountId) next.to = 'Elige una cuenta distinta a la de origen.'
      else if (to.currency !== account?.currency) next.to = 'Ambas cuentas deben usar la misma moneda.'
    }
    if (!isIsoDate(date)) next.date = 'Elige una fecha válida.'
    else if (frequency === 'biweekly' && dayOf(date) === Number(secondDay))
      next.second = 'Elige un día distinto al de la próxima fecha.'
    if (endDate && (!isIsoDate(endDate) || endDate < date)) next.end = 'Debe ser posterior a la próxima fecha.'
    setErrors(next)
    if (!amountMinor || Object.keys(next).length) return
    const sameSchedule = rule && rule.frequency === frequency && date === firstDate
    await saveRule({
      id,
      name: name.trim(),
      kind,
      amountMinor,
      accountId,
      toAccountId: kind === 'transfer' ? toAccountId : null,
      categoryId: kind === 'transfer' ? null : categoryId || null,
      frequency,
      // Conserva el día original: el 31 no debe volverse 28 por editar en febrero.
      startDate: sameSchedule ? rule.startDate : date,
      secondDay: frequency === 'biweekly' ? Number(secondDay) : null,
      endDate: endDate || null,
      isPayday: canBePayday && isPayday,
      createdAt: rule?.createdAt ?? new Date().toISOString(),
    })
    notify(rule ? 'Recurrente actualizado' : 'Recurrente creado')
    onClose()
  }

  if (deleting && rule)
    return (
      <Confirm
        title={`Eliminar ${rule.name}`}
        action="Eliminar recurrente"
        onClose={onClose}
        onConfirm={async () => {
          await deleteRule(rule.id)
          notify('Recurrente eliminado')
        }}
      >
        <p>Dejará de aparecer en tus próximos pagos. No se puede deshacer.</p>
        <p>Los movimientos que ya registraste se conservan.</p>
      </Confirm>
    )

  const options = active.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name}
      {a.currency === 'USD' ? ' (USD)' : ''}
    </option>
  ))
  return (
    <Dialog title={rule ? 'Editar recurrente' : 'Nuevo recurrente'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Tipo">
            {(p) => (
              <select
                {...p}
                className="control"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind)
                  setCategoryId('')
                }}
              >
                <option value="expense">Pago</option>
                <option value="income">Ingreso</option>
                <option value="transfer">Transferencia</option>
              </select>
            )}
          </Field>
          <Field label={`Monto${account ? ` en ${account.currency}` : ''}`} error={errors.amount}>
            {(p) => <input {...p} inputMode="decimal" autoComplete="off" placeholder="0.00" className="control" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
        </div>
        <Field label="Nombre" error={errors.name}>
          {(p) => (
            <input {...p} data-autofocus maxLength={80} className="control" placeholder={kind === 'income' ? 'Nómina' : 'Renta'} value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label={kind === 'income' ? 'Entra a' : 'Sale de'} error={errors.account}>
            {(p) => (
              <select {...p} className="control" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {options}
              </select>
            )}
          </Field>
          {kind === 'transfer' ? (
            <Field label="Hacia" error={errors.to}>
              {(p) => (
                <select {...p} className="control" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
                  <option value="">Elegir…</option>
                  {options}
                </select>
              )}
            </Field>
          ) : (
            <Field label="Categoría">
              {(p) => <CategorySelect id={p.id} kind={kind} value={categoryId} onChange={setCategoryId} />}
            </Field>
          )}
          <Field label="Se repite">
            {(p) => (
              <select {...p} className="control" value={frequency} onChange={(e) => setFrequency(e.target.value as typeof frequency)}>
                {Object.entries(FREQUENCIES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field
            label="Próxima fecha"
            error={errors.date}
            hint={
              frequency !== 'weekly' && isIsoDate(date) && dayOf(date) > 28
                ? 'En meses más cortos se usa el último día.'
                : undefined
            }
          >
            {(p) => <input {...p} type="date" className="control" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          {frequency === 'biweekly' && (
            <Field label="El otro día del mes" error={errors.second}>
              {(p) => (
                <select {...p} className="control" value={secondDay} onChange={(e) => setSecondDay(e.target.value)}>
                  {Array.from({ length: 31 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i === 30 ? 'Último día' : `Día ${i + 1}`}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <Field label="Termina (opcional)" error={errors.end}>
            {(p) => <input {...p} type="date" className="control" value={endDate} onChange={(e) => setEndDate(e.target.value)} />}
          </Field>
        </div>
        {canBePayday && (
          <label className="flex min-h-11 items-start gap-2 text-sm">
            <input type="checkbox" className="accent-accent size-5 shrink-0" checked={isPayday} onChange={(e) => setIsPayday(e.target.checked)} />
            <span>
              Es mi día de pago: lo disponible se calcula hasta esta fecha. El monto es solo una referencia y no se
              suma antes de recibirlo.
            </span>
          </label>
        )}
        <div className="flex gap-2">
          {rule && (
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
              Eliminar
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
