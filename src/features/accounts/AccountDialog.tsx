import { useState } from 'react'
import { isIsoDate } from '../../domain/dates'
import { minorToText, parseMoney, type Currency } from '../../domain/money'
import { isDebt, type Account, type AccountColor, type AccountType } from '../../domain/schema'
import { newId, saveAccount, UserError } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { ACCOUNT_TYPES, COLORS } from '../labels'

type Errors = Partial<Record<'name' | 'balance' | 'date' | 'form', string>>

export function AccountDialog({ account, onClose }: { account?: Account; onClose: () => void }) {
  const { today, accounts, transactions } = useFinance()
  const notify = useToast()
  const palette = Object.keys(COLORS) as AccountColor[]
  const [id] = useState(() => account?.id ?? newId())
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'debit')
  const [currency, setCurrency] = useState<Currency>(account?.currency ?? 'MXN')
  const [negative, setNegative] = useState(!!account && account.openingMinor < 0 && !isDebt(account.type))
  const [balance, setBalance] = useState(account ? minorToText(Math.abs(account.openingMinor)) : '')
  const [date, setDate] = useState(account?.openingDate ?? today)
  const [color, setColor] = useState<AccountColor>(
    account?.color ?? palette[accounts.length % palette.length] ?? 'azul',
  )
  const [errors, setErrors] = useState<Errors>({})
  const debt = isDebt(type)
  const hasMovements =
    !!account &&
    transactions.some((tx) => tx.accountId === id || (tx.kind === 'transfer' && tx.toAccountId === id))

  const submit = async () => {
    const amount = parseMoney(balance || '0')
    const next: Errors = {}
    if (!name.trim()) next.name = 'Ponle un nombre, por ejemplo "Nómina".'
    if (/\d{12,}/.test(name.replace(/[\s-]/g, '')))
      next.name = 'No escribas el número de la tarjeta o cuenta. Usa un nombre.'
    if (amount === null) next.balance = 'Escribe un monto como 1250.50, sin signo.'
    if (!isIsoDate(date)) next.date = 'Elige una fecha válida.'
    setErrors(next)
    if (amount === null || Object.keys(next).length) return
    try {
      await saveAccount({
        id,
        name: name.trim(),
        type,
        currency,
        openingMinor: amount !== 0 && (debt || negative) ? -amount : amount,
        openingDate: date,
        color,
        archivedAt: account?.archivedAt ?? null,
        isDemo: account?.isDemo ?? false,
        createdAt: account?.createdAt ?? new Date().toISOString(),
      })
      // Pide al navegador que no borre los datos por falta de uso.
      void navigator.storage?.persist?.()
      notify(account ? 'Cuenta actualizada' : 'Cuenta creada')
      onClose()
    } catch (error) {
      setErrors({ form: error instanceof UserError ? error.message : 'No se pudo guardar la cuenta.' })
    }
  }

  return (
    <Dialog title={account ? 'Editar cuenta' : 'Nueva cuenta'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Nombre" error={errors.name} hint="Nunca escribas números de tarjeta, NIP ni contraseñas.">
          {(p) => (
            <input {...p} data-autofocus maxLength={60} className="control" value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tipo">
            {(p) => (
              <select {...p} className="control" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
                {Object.entries(ACCOUNT_TYPES).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Moneda" hint={hasMovements ? 'Fija: ya tiene movimientos.' : undefined}>
            {(p) => (
              <select {...p} className="control" disabled={hasMovements} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                <option value="MXN">MXN</option>
                <option value="USD">USD</option>
              </select>
            )}
          </Field>
          <Field label={debt ? 'Cuánto debes' : 'Saldo inicial'} error={errors.balance}>
            {(p) => (
              <input {...p} inputMode="decimal" autoComplete="off" placeholder="0.00" className="control" value={balance} onChange={(e) => setBalance(e.target.value)} />
            )}
          </Field>
          <Field label="A la fecha" error={errors.date}>
            {(p) => <input {...p} type="date" className="control" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
        </div>
        {!debt && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="accent-accent size-5" checked={negative} onChange={(e) => setNegative(e.target.checked)} />
            Está sobregirada (saldo negativo)
          </label>
        )}
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">Color</legend>
          <div className="flex flex-wrap gap-1">
            {palette.map((c) => (
              <label key={c} className="has-checked:border-accent has-focus-visible:outline-accent flex size-11 cursor-pointer items-center justify-center rounded-full border-2 border-transparent has-focus-visible:outline-2">
                <input type="radio" name="color" className="sr-only" checked={color === c} onChange={() => setColor(c)} />
                <span aria-hidden className="size-7 rounded-full" style={{ background: COLORS[c] }} />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {errors.form && (
          <p role="alert" className="text-danger text-sm">
            {errors.form}
          </p>
        )}
        <button type="submit" className="btn btn-primary w-full">
          {account ? 'Guardar cambios' : 'Crear cuenta'}
        </button>
      </form>
    </Dialog>
  )
}
