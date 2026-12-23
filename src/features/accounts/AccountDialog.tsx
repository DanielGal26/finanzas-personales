import { useState } from 'react'
import { isIsoDate } from '../../domain/dates'
import { minorToText, parseMoney, type Currency } from '../../domain/money'
import { isDebt, type Account, type AccountColor, type AccountType } from '../../domain/schema'
import { newId, saveAccount, UserError } from '../../db/repo'
import { keepStorage } from '../../pwa'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { ACCOUNT_TYPES, COLORS } from '../labels'

type Errors = Partial<Record<'name' | 'balance' | 'date' | 'limit' | 'closing' | 'due' | 'rate' | 'minimum' | 'payDay' | 'form', string>>

const parseDay = (text: string, max: number) => {
  const day = /^\d{1,2}$/.test(text.trim()) ? Number(text) : 0
  return day >= 1 && day <= max ? day : null
}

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
  const terms = account?.card
  const [limit, setLimit] = useState(terms ? minorToText(terms.limitMinor) : '')
  const [closing, setClosing] = useState(terms ? String(terms.closingDay) : '')
  const [dueKind, setDueKind] = useState<'after' | 'fixed'>(terms?.due.kind ?? 'after')
  const [due, setDue] = useState(
    terms ? String(terms.due.kind === 'after' ? terms.due.days : terms.due.day) : '20',
  )
  const [rate, setRate] = useState(account?.debt ? minorToText(account.debt.annualRateBp) : '')
  const [minimum, setMinimum] = useState(account?.debt ? minorToText(account.debt.minPaymentMinor) : '')
  const [payDay, setPayDay] = useState(account?.debt?.payDay ? String(account.debt.payDay) : '')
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
    let card: Account['card'] = null
    if (type === 'credit' && (limit.trim() || closing.trim())) {
      const limitMinor = parseMoney(limit)
      const closingDay = parseDay(closing, 31)
      const dueNumber = parseDay(due, dueKind === 'after' ? 60 : 31)
      if (!limitMinor) next.limit = 'Escribe el límite de crédito.'
      if (!closingDay) next.closing = 'Un día del 1 al 31.'
      if (!dueNumber) next.due = dueKind === 'after' ? 'De 1 a 60 días.' : 'Un día del 1 al 31.'
      if (limitMinor && closingDay && dueNumber)
        card = {
          limitMinor,
          closingDay,
          due: dueKind === 'after' ? { kind: 'after', days: dueNumber } : { kind: 'fixed', day: dueNumber },
        }
    }
    let terms: Account['debt'] = null
    if (debt && (rate.trim() || minimum.trim() || (type === 'loan' && payDay.trim()))) {
      // "45.5" se lee igual que un monto: 4550 puntos base.
      const annualRateBp = parseMoney(rate.replace('%', ''))
      const minPaymentMinor = parseMoney(minimum)
      const day = type === 'loan' ? parseDay(payDay, 31) : null
      if (annualRateBp === null || annualRateBp > 100_000) next.rate = 'Un porcentaje como 45.5.'
      if (!minPaymentMinor) next.minimum = 'Escribe el pago mínimo de cada mes.'
      if (type === 'loan' && !day) next.payDay = 'Un día del 1 al 31.'
      if (annualRateBp !== null && minPaymentMinor)
        terms = {
          annualRateBp,
          minPaymentMinor,
          payDay: day,
          // Otro día de pago empieza de nuevo: no debe inventar atrasos.
          since: account?.debt?.payDay === day ? account.debt.since : today,
        }
    }
    setErrors(next)
    if (amount === null || Object.keys(next).length) return
    try {
      keepStorage()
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
        card,
        debt: terms,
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
          <Field label={debt ? 'Cuánto debes' : 'Saldo inicial'} error={errors.balance} hint={type === 'credit' ? 'Todo, con lo que falta de tus MSI.' : undefined}>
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
        {type === 'credit' && (
          <fieldset className="border-line grid grid-cols-2 gap-3 border-t pt-3">
            <legend className="sr-only">Datos de la tarjeta</legend>
            <Field label="Límite de crédito" error={errors.limit}>
              {(p) => (
                <input {...p} inputMode="decimal" autoComplete="off" className="control" value={limit} onChange={(e) => setLimit(e.target.value)} />
              )}
            </Field>
            <Field label="Día de corte" error={errors.closing}>
              {(p) => (
                <input {...p} inputMode="numeric" autoComplete="off" placeholder="15" className="control" value={closing} onChange={(e) => setClosing(e.target.value)} />
              )}
            </Field>
            <Field label="Fecha límite">
              {(p) => (
                <select {...p} className="control" value={dueKind} onChange={(e) => setDueKind(e.target.value as typeof dueKind)}>
                  <option value="after">Días tras el corte</option>
                  <option value="fixed">Día fijo del mes</option>
                </select>
              )}
            </Field>
            <Field label={dueKind === 'after' ? 'Cuántos días' : 'Qué día'} error={errors.due}>
              {(p) => (
                <input {...p} inputMode="numeric" autoComplete="off" className="control" value={due} onChange={(e) => setDue(e.target.value)} />
              )}
            </Field>
            <p className="text-muted col-span-2 text-sm">
              Con estos datos la app calcula tu pago y tus MSI. Puedes agregarlos después.
            </p>
          </fieldset>
        )}
        {debt && (
          <fieldset className="border-line grid grid-cols-2 items-start gap-3 border-t pt-3">
            <legend className="sr-only">Costo de la deuda</legend>
            <Field label="Tasa anual (%)" error={errors.rate} hint="La ordinaria, sin IVA.">
              {(p) => (
                <input {...p} inputMode="decimal" autoComplete="off" placeholder="45.5" className="control" value={rate} onChange={(e) => setRate(e.target.value)} />
              )}
            </Field>
            <Field label="Pago mínimo mensual" error={errors.minimum}>
              {(p) => (
                <input {...p} inputMode="decimal" autoComplete="off" className="control" value={minimum} onChange={(e) => setMinimum(e.target.value)} />
              )}
            </Field>
            {type === 'loan' && (
              <Field label="Día de pago" error={errors.payDay}>
                {(p) => (
                  <input {...p} inputMode="numeric" autoComplete="off" placeholder="5" className="control" value={payDay} onChange={(e) => setPayDay(e.target.value)} />
                )}
              </Field>
            )}
            <p className="text-muted col-span-2 text-sm">
              {type === 'loan'
                ? 'Agrega el pago a tus próximos pagos y permite comparar estrategias. Es opcional.'
                : 'Solo si no pagas el total cada mes. Sirve para comparar estrategias en Plan → Deudas.'}
            </p>
          </fieldset>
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
