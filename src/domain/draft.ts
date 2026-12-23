import { isIsoDate } from './dates'
import {
  convert,
  impliedRate,
  minorToText,
  parseMoney,
  parseRate,
  rateToText,
  type Currency,
} from './money'
import {
  isCategorized,
  transactionSchema,
  type Account,
  type Category,
  type Transaction,
} from './schema'
import { maskCardNumbers } from './text'

export type DraftKind = 'expense' | 'income' | 'transfer' | 'refund'

/** Lo que la persona escribe, sin interpretar. */
export interface Draft {
  kind: DraftKind
  amountText: string
  currency: Currency
  accountId: string
  toAccountId: string
  /** Solo entre monedas distintas: lo que llega a la cuenta destino. */
  toAmountText: string
  rateText: string
  date: string
  payee: string
  note: string
  /** Con una sola parte, su monto se ignora y toma el total. */
  splits: { categoryId: string; amountText: string }[]
  refundOfId: string
}

export interface DraftContext {
  accounts: readonly Account[]
  categories: readonly Category[]
  now: string
}

export type DraftErrors = Partial<Record<keyof Draft, string>>
export type DraftResult =
  | { ok: true; value: Transaction }
  | { ok: false; errors: DraftErrors }

export const emptyDraft = (date: string, accountId: string): Draft => ({
  kind: 'expense',
  amountText: '',
  currency: 'MXN',
  accountId,
  toAccountId: '',
  toAmountText: '',
  rateText: '',
  date,
  payee: '',
  note: '',
  splits: [{ categoryId: '', amountText: '' }],
  refundOfId: '',
})

/** Convierte lo capturado en un movimiento válido, o explica qué corregir. */
export function buildTransaction(
  draft: Draft,
  ctx: DraftContext,
  meta: { id: string; tagIds: string[]; createdAt?: string; importId?: string | null },
): DraftResult {
  const errors: DraftErrors = {}
  const entered = parseMoney(draft.amountText)
  if (!entered) errors.amountText = 'Escribe un monto mayor a cero, por ejemplo 85.50.'
  if (!isIsoDate(draft.date)) errors.date = 'Elige una fecha válida.'
  const account = ctx.accounts.find((a) => a.id === draft.accountId)
  if (!account) errors.accountId = 'Elige una cuenta.'
  if (!account || !entered) return { ok: false, errors }

  const base = {
    id: meta.id,
    date: draft.date,
    accountId: account.id,
    payee: maskCardNumbers(draft.payee.trim()),
    note: maskCardNumbers(draft.note.trim()),
    tagIds: meta.tagIds,
    importId: meta.importId ?? null,
    createdAt: meta.createdAt ?? ctx.now,
    updatedAt: ctx.now,
    deletedAt: null,
  }

  if (draft.kind === 'transfer') {
    const target = ctx.accounts.find((a) => a.id === draft.toAccountId)
    if (!target) errors.toAccountId = 'Elige la cuenta destino.'
    else if (target.id === account.id) errors.toAccountId = 'Elige una cuenta distinta a la de origen.'
    if (!target) return { ok: false, errors }
    let toAmount: number | null = entered
    let rate: number | null = null
    if (target.currency !== account.currency) {
      toAmount = parseMoney(draft.toAmountText)
      if (!toAmount) errors.toAmountText = `Escribe cuánto llega en ${target.currency}.`
      else {
        rate =
          account.currency === 'USD' ? impliedRate(toAmount, entered) : impliedRate(entered, toAmount)
        if (rate <= 0) errors.toAmountText = 'Revisa los montos: el tipo de cambio no es posible.'
      }
    } else if (account.currency === 'USD') {
      rate = parseRate(draft.rateText)
      if (!rate) errors.rateText = 'Escribe cuántos pesos vale 1 dólar, por ejemplo 17.25.'
    }
    if (Object.keys(errors).length || !toAmount) return { ok: false, errors }
    return finish({
      ...base,
      kind: 'transfer',
      amountMinor: entered,
      toAccountId: target.id,
      toAmountMinor: toAmount,
      rateMicros: rate,
      mxnMinor:
        account.currency === 'USD' && target.currency === 'MXN'
          ? toAmount
          : convert(entered, account.currency, 'MXN', rate),
    })
  }

  const usesUsd = draft.currency === 'USD' || account.currency === 'USD'
  const rate = usesUsd ? parseRate(draft.rateText) : null
  if (usesUsd && !rate)
    errors.rateText = 'Escribe cuántos pesos vale 1 dólar, por ejemplo 17.25.'

  const single = draft.splits.length === 1
  const splits = draft.splits.map((split) => ({
    categoryId: split.categoryId || null,
    amountMinor: single ? entered : (parseMoney(split.amountText) ?? 0),
  }))
  const missing = entered - splits.reduce((sum, s) => sum + s.amountMinor, 0)
  if (splits.some((s) => s.amountMinor <= 0)) errors.splits = 'Cada parte necesita un monto.'
  else if (missing > 0) errors.splits = `Faltan ${minorToText(missing)} por repartir.`
  else if (missing < 0) errors.splits = `La división se pasa por ${minorToText(-missing)}.`
  if (Object.keys(errors).length) return { ok: false, errors }

  const amountMinor = convert(entered, draft.currency, account.currency, rate)
  if (amountMinor === 0)
    return { ok: false, errors: { amountText: 'Al convertirlo, el monto queda en cero.' } }
  const foreign = draft.currency !== account.currency
  const common = {
    ...base,
    amountMinor,
    mxnMinor: convert(entered, draft.currency, 'MXN', rate),
    originalCurrency: foreign ? draft.currency : null,
    originalMinor: foreign ? entered : null,
    rateMicros: rate,
    splits,
  }
  return finish(
    draft.kind === 'refund'
      ? { ...common, kind: 'refund', refundOfId: draft.refundOfId || null }
      : { ...common, kind: draft.kind },
  )
}

function finish(value: Transaction): DraftResult {
  const parsed = transactionSchema.safeParse(value)
  if (parsed.success) return { ok: true, value: parsed.data }
  const path = parsed.error.issues[0]?.path[0]
  if (path === 'payee') return { ok: false, errors: { payee: 'Usa máximo 80 caracteres.' } }
  if (path === 'note') return { ok: false, errors: { note: 'Usa máximo 500 caracteres.' } }
  throw parsed.error
}

/** Abre un movimiento guardado para editarlo. Los ajustes no se editan: se borran y se concilia. */
export function draftFrom(tx: Transaction, accounts: readonly Account[]): Draft | null {
  if (tx.kind === 'adjustment') return null
  const currency = accounts.find((a) => a.id === tx.accountId)?.currency ?? 'MXN'
  const draft: Draft = {
    ...emptyDraft(tx.date, tx.accountId),
    kind: tx.kind,
    amountText: minorToText(tx.amountMinor),
    currency,
    rateText: tx.rateMicros ? rateToText(tx.rateMicros) : '',
    payee: tx.payee,
    note: tx.note,
  }
  if (!isCategorized(tx))
    return { ...draft, toAccountId: tx.toAccountId, toAmountText: minorToText(tx.toAmountMinor) }
  return {
    ...draft,
    amountText: minorToText(tx.originalMinor ?? tx.amountMinor),
    currency: tx.originalCurrency ?? currency,
    splits: tx.splits.map((s) => ({
      categoryId: s.categoryId ?? '',
      amountText: minorToText(s.amountMinor),
    })),
    refundOfId: tx.kind === 'refund' ? (tx.refundOfId ?? '') : '',
  }
}
