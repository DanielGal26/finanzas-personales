import { Info, Plus, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { budgetStatuses } from '../../domain/budgets'
import { formatDay, formatFullDate, monthOf } from '../../domain/dates'
import {
  buildTransaction,
  draftFrom,
  emptyDraft,
  type Draft,
  type DraftErrors,
  type DraftKind,
} from '../../domain/draft'
import { formatMoney, minorToText, parseMoney, rateToText, type Currency } from '../../domain/money'
import { suggestCategory } from '../../domain/rules'
import { byNewest, frequentCategories } from '../../domain/reports'
import { isCategorized, type Category, type Transaction } from '../../domain/schema'
import { deleteTransactions, newId, restoreTransactions, saveTransaction, UserError } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import type { CaptureTarget } from '../capture'
import { useFinance } from '../data'
import { KINDS } from '../labels'
import { CategorySelect } from './CategorySelect'

const DRAFT_KINDS: DraftKind[] = ['expense', 'income', 'transfer', 'refund']
const CHIPS = 8
const MSI_MONTHS = [3, 6, 9, 12, 13, 15, 18, 20, 24]

export function TransactionDialog({ target, onClose }: { target: CaptureTarget; onClose: () => void }) {
  if ('edit' in target && target.edit.kind === 'adjustment')
    return <AdjustmentDialog tx={target.edit} onClose={onClose} />
  return <TransactionForm target={target} onClose={onClose} />
}

function useDelete(onClose: () => void) {
  const notify = useToast()
  return async (tx: Transaction) => {
    await deleteTransactions([tx.id])
    onClose()
    notify('Movimiento borrado', () => restoreTransactions([tx.id]))
  }
}

function AdjustmentDialog({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const { accountById } = useFinance()
  const remove = useDelete(onClose)
  const account = accountById.get(tx.accountId)
  return (
    <Dialog title="Ajuste de saldo" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-2xl font-bold">
          <Money minor={tx.amountMinor} currency={account?.currency ?? 'MXN'} signed />
        </p>
        <p>
          {account?.name}, {formatFullDate(tx.date)}. {tx.note}.
        </p>
        <p className="text-muted text-sm">
          Un ajuste no es ingreso ni gasto. Para corregirlo, bórralo y vuelve a conciliar la cuenta.
        </p>
        <button type="button" className="btn btn-danger" onClick={() => void remove(tx)}>
          <Trash2 size={16} aria-hidden /> Borrar ajuste
        </button>
      </div>
    </Dialog>
  )
}

function TransactionForm({ target, onClose }: { target: CaptureTarget; onClose: () => void }) {
  const data = useFinance()
  const { accounts, categories, tags, transactions, rate, settings, today, accountById, plans, books, categoryRules } = data
  const notify = useToast()
  const remove = useDelete(onClose)
  const editing = 'edit' in target ? target.edit : null
  const created = 'edit' in target ? null : target
  const [id] = useState(() => editing?.id ?? newId())
  const formRef = useRef<HTMLFormElement>(null)
  const saving = useRef(false)
  const splitsId = useId()
  /** Categoría puesta por una regla; elegir otra a mano tiene prioridad. */
  const suggested = useRef('')

  const active = accounts.filter(
    (a) =>
      !a.archivedAt ||
      a.id === editing?.accountId ||
      a.id === created?.draft?.accountId ||
      a.id === created?.draft?.toAccountId ||
      (editing?.kind === 'transfer' && a.id === editing.toAccountId),
  )
  const defaultRate = rate ? rateToText(rate.rateMicros) : ''

  const [draft, setDraft] = useState<Draft>(() => {
    const saved = editing && draftFrom(editing, accounts)
    if (saved) return { ...saved, rateText: saved.rateText || defaultRate }
    const wanted = created?.draft
    const account =
      active.find((a) => a.id === (wanted?.accountId ?? settings.lastAccountId)) ?? active[0]
    return {
      ...emptyDraft(today, account?.id ?? ''),
      currency: account?.currency ?? 'MXN',
      rateText: defaultRate,
      ...wanted,
    }
  })
  const [months, setMonths] = useState(
    () => plans.find((p) => p.transactionId && p.transactionId === editing?.id)?.months ?? 1,
  )
  const [tagText, setTagText] = useState(() =>
    (editing?.tagIds ?? []).map((t) => tags.find((x) => x.id === t)?.name ?? '').filter(Boolean).join(', '),
  )
  const [errors, setErrors] = useState<DraftErrors>({})
  const [failure, setFailure] = useState('')
  const [more, setMore] = useState(
    () => !!editing && (!!editing.note || editing.tagIds.length > 0 || draft.splits.length > 1),
  )

  const set = (changes: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...changes }))
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !(key in changes))))
  }

  const account = accountById.get(draft.accountId)
  const toAccount = accountById.get(draft.toAccountId)
  const isTransfer = draft.kind === 'transfer'
  const crossCurrency = isTransfer && !!account && !!toAccount && account.currency !== toAccount.currency
  const needsRate = isTransfer
    ? !crossCurrency && account?.currency === 'USD' && !!toAccount
    : draft.currency === 'USD' || account?.currency === 'USD'
  const allowsMsi = draft.kind === 'expense' && !!account?.card
  const categoryKind: Category['kind'] = draft.kind === 'income' ? 'income' : 'expense'
  const isSplit = draft.splits.length > 1
  const selected = draft.splits[0]?.categoryId ?? ''
  const frequent = frequentCategories(transactions, categories, categoryKind).slice(0, CHIPS)
  const total = parseMoney(draft.amountText) ?? 0
  const left = total - draft.splits.reduce((sum, s) => sum + (parseMoney(s.amountText) ?? 0), 0)

  const changeAccount = (accountId: string) =>
    set({ accountId, currency: accountById.get(accountId)?.currency ?? 'MXN' })
  const changeKind = (kind: DraftKind) => {
    const sameCategories = (kind === 'income') === (draft.kind === 'income') && kind !== 'transfer'
    set({
      kind,
      ...(sameCategories ? {} : { splits: [{ categoryId: '', amountText: '' }] }),
      ...(kind === 'transfer' ? { currency: account?.currency ?? 'MXN' } : {}),
      refundOfId: '',
    })
  }
  const changePayee = (payee: string) => {
    if (isTransfer || isSplit || (selected && selected !== suggested.current)) return set({ payee })
    suggested.current = suggestCategory(payee, categoryKind, categoryRules, categories) ?? ''
    set({ payee, splits: [{ categoryId: suggested.current, amountText: '' }] })
  }
  const setSplit = (index: number, change: Partial<Draft['splits'][number]>) =>
    set({ splits: draft.splits.map((s, i) => (i === index ? { ...s, ...change } : s)) })

  const submit = async () => {
    if (saving.current) return
    setFailure('')
    const result = buildTransaction(
      draft,
      { accounts, categories, now: new Date().toISOString() },
      { id, tagIds: [], ...(editing ? { createdAt: editing.createdAt, importId: editing.importId } : {}) },
    )
    if (!result.ok) {
      // Enfoca en el mismo paso: si llegara después, desviaría lo que ya se está tecleando.
      flushSync(() => {
        setErrors(result.errors)
        if (result.errors.note || result.errors.splits) setMore(true)
      })
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    saving.current = true
    try {
      await saveTransaction(result.value, tagText.split(','), {
        months: allowsMsi ? months : 1,
        ...(created?.confirms ? { confirms: created.confirms } : {}),
      })
      onClose()
      const warning = allowsMsi && months > 1 ? null : budgetWarning(result.value)
      notify(
        warning
          ? warning
          : editing
          ? 'Cambios guardados'
          : `${KINDS[draft.kind]} guardado: ${formatMoney(total, draft.currency)}`.replace(
              'Transferencia guardado',
              'Transferencia guardada',
            ),
        editing ? undefined : () => deleteTransactions([id]),
      )
    } catch (error) {
      if (!(error instanceof UserError)) console.error(error)
      saving.current = false
      setFailure(
        error instanceof UserError
          ? error.message
          : 'No se pudo guardar en este dispositivo. Revisa el espacio disponible e inténtalo otra vez.',
      )
    }
  }

  /** Aviso si este movimiento hace que un presupuesto cruce el 80 o el 100 %. */
  const budgetWarning = (tx: Transaction) => {
    const month = monthOf(tx.date)
    const before = new Map(budgetStatuses(books, month).map((s) => [s.budget.id, s.level]))
    const crossed = budgetStatuses(
      { ...books, transactions: [...transactions.filter((t) => t.id !== tx.id), tx] },
      month,
    ).find((s) => s.level !== 'ok' && s.level !== before.get(s.budget.id) && before.get(s.budget.id) !== 'over')
    if (!crossed) return null
    const name = data.categoryById.get(crossed.budget.categoryId ?? '')?.name ?? 'Vales'
    return `Guardado. ${name} va al ${crossed.percent} % de su presupuesto.`
  }

  const accountOptions = active.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name}
      {a.currency === 'USD' ? ' (USD)' : ''}
    </option>
  ))
  const enteredCurrency: Currency = isTransfer ? (account?.currency ?? 'MXN') : draft.currency

  return (
    <Dialog title={editing ? `Editar ${KINDS[draft.kind].toLowerCase()}` : 'Registrar'} onClose={onClose}>
      <form
        ref={formRef}
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        {created?.confirms && (
          <p className="text-muted text-sm">Revisa el monto y la fecha reales antes de guardar.</p>
        )}
        <div role="group" aria-label="Tipo de movimiento" className="border-line flex border-b">
          {DRAFT_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={draft.kind === kind}
              onClick={() => changeKind(kind)}
              className={`-mb-px min-h-11 flex-1 border-b-2 text-sm font-semibold ${
                draft.kind === kind ? 'border-accent text-accent' : 'text-muted border-transparent'
              }`}
            >
              {kind === 'transfer' ? 'Transferir' : KINDS[kind]}
            </button>
          ))}
        </div>

        <Field label={`Monto en ${enteredCurrency}`} error={errors.amountText}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="done"
              placeholder="0.00"
              className="control min-h-16 text-3xl font-bold"
              value={draft.amountText}
              onChange={(e) => set({ amountText: e.target.value })}
            />
          )}
        </Field>

        {!isTransfer && !isSplit && (
          <div>
            <p className="mb-1 text-sm font-semibold">Categoría</p>
            <div role="group" aria-label="Categorías frecuentes" className="mb-2 flex flex-wrap gap-2">
              {frequent.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={selected === c.id}
                  onClick={() => setSplit(0, { categoryId: selected === c.id ? '' : c.id })}
                  className={`min-h-11 rounded-full border px-4 text-sm font-semibold ${
                    selected === c.id
                      ? 'bg-accent text-on-accent border-accent'
                      : 'bg-surface border-control'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <CategorySelect
              aria-label="Todas las categorías"
              kind={categoryKind}
              value={selected}
              onChange={(categoryId) => setSplit(0, { categoryId })}
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field
            label={isTransfer ? 'De' : draft.kind === 'expense' ? 'Pagué con' : 'Entró a'}
            error={errors.accountId}
          >
            {(p) => (
              <select
                {...p}
                className="control"
                value={draft.accountId}
                onChange={(e) => changeAccount(e.target.value)}
              >
                {accountOptions}
              </select>
            )}
          </Field>
          {isTransfer && (
            <Field label="A" error={errors.toAccountId}>
              {(p) => (
                <select
                  {...p}
                  className="control"
                  value={draft.toAccountId}
                  onChange={(e) => set({ toAccountId: e.target.value })}
                >
                  <option value="">Elegir…</option>
                  {accountOptions}
                </select>
              )}
            </Field>
          )}
          <Field label="Fecha" error={errors.date}>
            {(p) => (
              <input
                {...p}
                type="date"
                className="control"
                value={draft.date}
                onChange={(e) => set({ date: e.target.value })}
              />
            )}
          </Field>
        </div>

        {allowsMsi && (
          <Field
            label="Meses sin intereses"
            hint={
              months > 1 && total > 0 && draft.currency === account.currency
                ? `${months} pagos de ${formatMoney(Math.floor(total / months), draft.currency)}. El presupuesto cuenta cada mensualidad.`
                : undefined
            }
          >
            {(p) => (
              <select {...p} className="control" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
                <option value={1}>De contado</option>
                {[...new Set([...MSI_MONTHS, ...(months > 1 ? [months] : [])])]
                  .sort((a, b) => a - b)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n} meses
                    </option>
                  ))}
              </select>
            )}
          </Field>
        )}

        {crossCurrency && (
          <Field
            label={`Llega en ${toAccount.currency}`}
            error={errors.toAmountText}
            hint="Lo que realmente recibe la cuenta. Con eso se guarda el tipo de cambio."
          >
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                autoComplete="off"
                className="control"
                value={draft.toAmountText}
                onChange={(e) => set({ toAmountText: e.target.value })}
              />
            )}
          </Field>
        )}
        {needsRate && (
          <Field
            label="Pesos por 1 dólar"
            error={errors.rateText}
            hint="Queda guardado en este movimiento y no se recalcula."
          >
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                autoComplete="off"
                placeholder="17.25"
                className="control"
                value={draft.rateText}
                onChange={(e) => set({ rateText: e.target.value })}
              />
            )}
          </Field>
        )}
        {account && draft.date && (draft.date < account.openingDate || draft.date > today) && (
          <p className="text-muted flex gap-2 text-sm">
            <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
            {draft.date > today
              ? 'Tiene fecha futura: cambiará el saldo cuando llegue ese día.'
              : `Es anterior al saldo inicial de ${account.name}: aparecerá en reportes, pero no cambia el saldo.`}
          </p>
        )}

        <Field label={isTransfer ? 'Concepto (opcional)' : 'Comercio o concepto (opcional)'} error={errors.payee}>
          {(p) => (
            <input
              {...p}
              className="control"
              maxLength={80}
              value={draft.payee}
              onChange={(e) => changePayee(e.target.value)}
            />
          )}
        </Field>

        <details open={more} onToggle={(e) => setMore(e.currentTarget.open)}>
          <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">Más opciones</summary>
          <div className="space-y-4 pt-1">
            {!isTransfer && (
              <Field label="Moneda del monto">
                {(p) => (
                  <select
                    {...p}
                    className="control"
                    value={draft.currency}
                    onChange={(e) => set({ currency: e.target.value as Currency })}
                  >
                    <option value="MXN">Pesos (MXN)</option>
                    <option value="USD">Dólares (USD)</option>
                  </select>
                )}
              </Field>
            )}
            {draft.kind === 'refund' && (
              <RefundSelect
                value={draft.refundOfId}
                onChange={(tx) =>
                  set({
                    refundOfId: tx?.id ?? '',
                    ...(tx && isCategorized(tx) && tx.splits[0]
                      ? { splits: [{ categoryId: tx.splits[0].categoryId ?? '', amountText: '' }] }
                      : {}),
                  })
                }
              />
            )}
            {!isTransfer && (
              <fieldset aria-describedby={errors.splits || isSplit ? splitsId : undefined}>
                <legend className="mb-1 text-sm font-semibold">División</legend>
                {isSplit &&
                  draft.splits.map((split, i) => (
                    <div key={i} className="mb-2 grid grid-cols-[1fr_7rem_auto] gap-2">
                      <CategorySelect
                        aria-label={`Categoría de la parte ${i + 1}`}
                        kind={categoryKind}
                        value={split.categoryId}
                        onChange={(categoryId) => setSplit(i, { categoryId })}
                      />
                      <input
                        aria-label={`Monto de la parte ${i + 1}`}
                        aria-invalid={!!errors.splits}
                        inputMode="decimal"
                        autoComplete="off"
                        className="control text-right"
                        value={split.amountText}
                        onChange={(e) => setSplit(i, { amountText: e.target.value })}
                      />
                      <button
                        type="button"
                        aria-label={`Quitar la parte ${i + 1}`}
                        className="btn px-2"
                        onClick={() => set({ splits: draft.splits.filter((_, j) => j !== i) })}
                      >
                        <Trash2 size={18} aria-hidden />
                      </button>
                    </div>
                  ))}
                {(isSplit || errors.splits) && (
                  <p
                    id={splitsId}
                    className={`mb-2 text-sm ${errors.splits ? 'text-danger' : 'text-muted'}`}
                  >
                    {errors.splits ??
                      (left === 0 ? 'La división suma el total.' : `Por repartir: ${minorToText(left)}`)}
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => {
                    const [first] = draft.splits
                    const base =
                      isSplit || !first ? draft.splits : [{ ...first, amountText: draft.amountText }]
                    set({
                      splits: [
                        ...base,
                        { categoryId: '', amountText: isSplit && left > 0 ? minorToText(left) : '' },
                      ],
                    })
                  }}
                >
                  <Plus size={16} aria-hidden />
                  {isSplit ? 'Agregar parte' : 'Dividir entre categorías'}
                </button>
              </fieldset>
            )}
            <Field label="Etiquetas" hint="Sepáralas con comas.">
              {(p) => (
                <input {...p} className="control" value={tagText} onChange={(e) => setTagText(e.target.value)} />
              )}
            </Field>
            <Field label="Nota" error={errors.note}>
              {(p) => (
                <textarea
                  {...p}
                  rows={2}
                  maxLength={500}
                  className="control"
                  value={draft.note}
                  onChange={(e) => set({ note: e.target.value })}
                />
              )}
            </Field>
          </div>
        </details>

        {failure && (
          <p role="alert" className="text-danger text-sm">
            {failure}
          </p>
        )}
        <div className="bg-canvas sticky bottom-0 flex gap-2 py-2">
          {editing && (
            <button
              type="button"
              className="btn btn-danger"
              aria-label="Borrar movimiento"
              onClick={() => void remove(editing)}
            >
              <Trash2 size={18} aria-hidden />
            </button>
          )}
          <button type="submit" className="btn btn-primary min-h-12 flex-1 text-base">
            Guardar
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function RefundSelect({ value, onChange }: { value: string; onChange: (tx: Transaction | null) => void }) {
  const { transactions, today, categoryById } = useFinance()
  const expenses = transactions
    .filter((tx) => tx.kind === 'expense')
    .sort(byNewest)
    .filter((tx, i) => i < 50 || tx.id === value)
  return (
    <Field label="Reembolso de" hint="Opcional. Relaciona la compra original y toma su categoría.">
      {(p) => (
        <select
          {...p}
          className="control"
          value={value}
          onChange={(e) => onChange(expenses.find((tx) => tx.id === e.target.value) ?? null)}
        >
          <option value="">Sin relacionar</option>
          {expenses.map((tx) => (
            <option key={tx.id} value={tx.id}>
              {formatDay(tx.date, today)} · {tx.payee || categoryById.get(isCategorized(tx) ? (tx.splits[0]?.categoryId ?? '') : '')?.name || 'Gasto'} ·{' '}
              {isCategorized(tx) ? formatMoney(tx.mxnMinor) : ''}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
}
