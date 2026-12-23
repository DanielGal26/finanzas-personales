import { useState } from 'react'
import { isIsoDate } from '../../domain/dates'
import { shiftEstimate } from '../../domain/income'
import { formatMoney, minorToText, parseMoney } from '../../domain/money'
import type { PendingOccurrence } from '../../domain/schedule'
import { editOccurrence, restoreOccurrence, skipOccurrence } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useCapture } from '../capture'
import { useFinance } from '../data'

/** Registrar, omitir o cambiar una sola fecha de un recurrente. */
export function OccurrenceDialog({
  occurrence,
  onClose,
  onEditRule,
}: {
  occurrence: PendingOccurrence
  onClose: () => void
  onEditRule?: () => void
}) {
  const { today, accountById, books } = useFinance()
  const { rule, scheduledDate } = occurrence
  // Si ya se cambió el monto de esta fecha, ese manda.
  const estimate = occurrence.amountMinor === rule.amountMinor ? shiftEstimate(occurrence, books) : null
  const key = { ruleId: rule.id, scheduledDate }
  const openCapture = useCapture()
  const notify = useToast()
  const [date, setDate] = useState(occurrence.date)
  const [amount, setAmount] = useState(minorToText(estimate ?? occurrence.amountMinor))
  const [errors, setErrors] = useState<{ date?: string; amount?: string }>({})
  const account = accountById.get(rule.accountId)

  const read = () => {
    const amountMinor = parseMoney(amount)
    const valid = isIsoDate(date)
    setErrors({
      ...(amountMinor ? {} : { amount: 'Escribe un monto mayor a cero.' }),
      ...(valid ? {} : { date: 'Elige una fecha válida.' }),
    })
    return amountMinor && valid ? { date, amountMinor } : null
  }

  return (
    <Dialog title={rule.name} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-muted">
          {rule.kind === 'income' ? 'Ingreso esperado en' : 'Sale de'} {account?.name}
          {rule.toAccountId && ` hacia ${accountById.get(rule.toAccountId)?.name}`}.
        </p>
        {estimate !== null && (
          <p className="text-sm">
            Tus turnos suman {formatMoney(estimate, account?.currency)} netos estimados. Escribe lo que recibiste.
          </p>
        )}
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label={`Monto en ${account?.currency ?? 'MXN'}`} error={errors.amount}>
            {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <Field label="Fecha" error={errors.date}>
            {(p) => <input {...p} type="date" className="control" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>
        <button
          type="button"
          data-autofocus
          className="btn btn-primary w-full"
          onClick={() => {
            const values = read()
            if (!values) return
            onClose()
            openCapture({
              confirms: key,
              draft: {
                kind: rule.kind,
                accountId: rule.accountId,
                toAccountId: rule.toAccountId ?? '',
                currency: account?.currency ?? 'MXN',
                amountText: minorToText(values.amountMinor),
                date: values.date > today ? today : values.date,
                payee: rule.name,
                splits: [{ categoryId: rule.categoryId ?? '', amountText: '' }],
              },
            })
          }}
        >
          {rule.kind === 'income' ? 'Registrar ingreso' : 'Registrar pago'}
        </button>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              const values = read()
              if (!values) return
              void editOccurrence(key, values).then(() => {
                notify('Cambiaste solo esta fecha')
                onClose()
              })
            }}
          >
            Guardar solo esta vez
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() =>
              void skipOccurrence(key).then(() => {
                notify(`${rule.name}: omitido esta vez`, () => restoreOccurrence(key))
                onClose()
              })
            }
          >
            Omitir esta vez
          </button>
          {onEditRule && (
            <button type="button" className="btn btn-quiet" onClick={onEditRule}>
              Editar todas
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
