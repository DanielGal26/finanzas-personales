import Papa from 'papaparse'
import { daysBetween, isIsoDate } from './dates'
import { allocate, minorToText, parseMoney, rateToText } from './money'
import type { Lookup } from './reports'
import { isCategorized, type CsvMapping, type Transaction, type TransactionKind } from './schema'
import { maskCardNumbers, normalize } from './text'

export const MAX_ROWS = 5000
/** Los bancos aplican un cargo hasta unos días después. */
const NEAR_DAYS = 3

export interface CsvTable {
  headers: string[]
  rows: string[][]
}

/** Los bancos suelen exportar en Windows-1252 y no en UTF-8. */
export function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const ENGLISH: Record<string, number> = { jan: 1, apr: 4, aug: 8, dec: 12 }

export function readDate(text: string, order: CsvMapping['dateOrder']): string | null {
  // Ignora la hora, si viene.
  const clean = normalize(text).trim().replace(/[t ]+\d{1,2}:\d{2}.*$/, '')
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(clean)
  const parts = compact ? compact.slice(1) : clean.split(/\s+de\s+|[\s/.-]+/)
  if (parts.length !== 3) return null
  const [a = '', b = '', c = ''] = parts
  const [year, month, day] =
    compact || a.length === 4 ? [a, b, c] : order === 'ymd' ? [a, b, c] : order === 'mdy' ? [c, a, b] : [c, b, a]
  const monthNumber = /^\p{L}+$/u.test(month)
    ? (ENGLISH[month.slice(0, 3)] ?? MONTHS.indexOf(month.slice(0, 3)) + 1)
    : Number(month)
  const iso = `${year.length === 2 ? `20${year}` : year}-${String(monthNumber).padStart(2, '0')}-${day.padStart(2, '0')}`
  return isIsoDate(iso) ? iso : null
}

/** Monto con signo en centavos. Acepta "$1,234.50", "-85", "(85.00)" y "85.00-". */
export function readAmount(text: string): number | null {
  let clean = text.replace(/[\s$+]|MXN|USD|M\.N\./gi, '').replace(/[−–]/g, '-')
  const negative = /^\(.*\)$/.test(clean) || clean.startsWith('-') || clean.endsWith('-')
  clean = clean.replace(/^[(-]+|[)-]+$/g, '').replace(/(\.\d\d)0+$/, '$1')
  const minor = parseMoney(clean)
  return minor === null ? null : negative && minor !== 0 ? -minor : minor
}

const ORDERS = ['dmy', 'mdy', 'ymd'] as const
const looksLikeDate = (cell: string) => /\d/.test(cell) && ORDERS.some((order) => readDate(cell, order))
const looksLikeAmount = (cell: string) => /\d/.test(cell) && !looksLikeDate(cell) && readAmount(cell) !== null

/** Separa encabezados y filas, sin los títulos que algunos bancos ponen arriba. */
export function readCsv(text: string): CsvTable | null {
  const { data } = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: 'greedy' })
  const first = data.findIndex((row) => row.some(looksLikeDate) && row.some(looksLikeAmount))
  if (first < 0) return null
  const rows = data.slice(first)
  const width = Math.max(...rows.slice(0, 50).map((row) => row.length))
  const above = data[first - 1]
  const titles = above && above.filter((cell) => cell.trim()).length > 1 ? above : []
  return {
    headers: Array.from({ length: width }, (_, i) => titles[i]?.trim() || `Columna ${i + 1}`),
    rows,
  }
}

export function guessMapping({ headers, rows }: CsvTable, isDebt: boolean): CsvMapping {
  const sample = rows.slice(0, 50)
  const names = headers.map(normalize)
  // "Fecha de cargo" es una fecha, no un cargo.
  const named = (pattern: RegExp) => names.findIndex((name) => pattern.test(name) && !/^fecha/.test(name))
  const cells = (column: number) => sample.map((row) => row[column] ?? '').filter((cell) => cell.trim())
  const share = (column: number, test: (cell: string) => boolean) =>
    cells(column).filter(test).length / (sample.length || 1)
  const best = (test: (cell: string) => boolean, skip: number[] = []) =>
    headers.reduce((top, _, i) => (!skip.includes(i) && share(i, test) > (top < 0 ? 0 : share(top, test)) ? i : top), -1)

  const dateNamed = names.findIndex((name) => /^(fecha|date|dia)\b/.test(name))
  const date = Math.max(0, dateNamed >= 0 ? dateNamed : best(looksLikeDate))
  const dateOrder =
    ORDERS.map((order) => ({ order, hits: cells(date).filter((cell) => readDate(cell, order)).length }))
      .sort((a, b) => b.hits - a.hits)[0]?.order ?? 'dmy'
  const out = named(/cargo|retiro|debito|egreso/)
  const into = named(/abono|deposito|credito|ingreso/)
  const split = out >= 0 && into >= 0 && out !== into
  const amountNamed = named(/^(importe|monto|amount|cantidad)/)
  const amount = amountNamed >= 0 ? amountNamed : best(looksLikeAmount, [date, named(/saldo|balance/)])
  const used = split ? [date, out, into] : [date, amount]
  const payeeNamed = named(/descripcion|concepto|detalle|comercio|movimiento|description|payee/)
  const payee = payeeNamed >= 0 ? payeeNamed : best((cell) => /\p{L}{3}/u.test(cell), used)
  const category = named(/^categor/)
  const values = split ? [] : cells(amount).map((cell) => readAmount(cell) ?? 0)
  return {
    headers,
    date,
    dateOrder,
    payee: Math.max(0, payee),
    amount: split
      ? { kind: 'split', out, in: into }
      : {
          kind: 'signed',
          column: Math.max(0, amount),
          // En una tarjeta, las compras suelen venir en positivo.
          expenseIsPositive: isDebt && values.filter((v) => v > 0).length > values.length / 2,
        },
    category: category >= 0 ? category : null,
  }
}

export interface CsvRow {
  index: number
  date: string
  payee: string
  note: string
  /** Efecto en la cuenta: negativo si sale dinero. */
  amountMinor: number
  categoryName: string
}
export interface CsvProblem {
  index: number
  reason: string
  text: string
}

export function readRows({ rows }: CsvTable, mapping: CsvMapping) {
  const good: CsvRow[] = []
  const bad: CsvProblem[] = []
  rows.forEach((row, index) => {
    const cell = (column: number) => (row[column] ?? '').trim()
    const fail = (reason: string): void => {
      bad.push({ index, reason, text: maskCardNumbers(row.filter((c) => c.trim()).join(' · ')).slice(0, 120) })
    }
    const date = readDate(cell(mapping.date), mapping.dateOrder)
    if (!date) return fail('Fecha no reconocida')
    const amountMinor = rowAmount(cell, mapping.amount)
    if (amountMinor === null) return fail('Monto no reconocido')
    if (amountMinor === 0) return fail('Monto en cero')
    // Nuestra exportación antepone ' a lo que parece fórmula.
    const full = maskCardNumbers(cell(mapping.payee).replace(/^'(?=[=+\-@])/, '').replace(/\s+/g, ' '))
    good.push({
      index,
      date,
      payee: full.slice(0, 80).trim(),
      note: full.length > 80 ? full.slice(0, 500) : '',
      amountMinor,
      categoryName: mapping.category === null ? '' : cell(mapping.category),
    })
  })
  return { rows: good, problems: bad }
}

function rowAmount(cell: (column: number) => string, amount: CsvMapping['amount']): number | null {
  if (amount.kind === 'signed') {
    const value = readAmount(cell(amount.column))
    return value && amount.expenseIsPositive ? -value : value
  }
  const out = cell(amount.out) ? readAmount(cell(amount.out)) : 0
  const into = cell(amount.in) ? readAmount(cell(amount.in)) : 0
  if (out === null || into === null || (!cell(amount.out) && !cell(amount.in))) return null
  return Math.abs(into) - Math.abs(out)
}

/** Cambio que causa un movimiento en el saldo de la cuenta. */
function effectOn(tx: Transaction, accountId: string): number | null {
  if (tx.accountId === accountId)
    return tx.kind === 'expense' || tx.kind === 'transfer' ? -tx.amountMinor : tx.amountMinor
  return tx.kind === 'transfer' && tx.toAccountId === accountId ? tx.toAmountMinor : null
}

/** Empareja cada fila con un movimiento ya registrado. Cada movimiento cubre una sola fila. */
export function findDuplicates(
  rows: readonly CsvRow[],
  accountId: string,
  txs: readonly Transaction[],
): Map<number, Transaction> {
  const byEffect = new Map<number, Transaction[]>()
  for (const tx of txs) {
    const effect = tx.deletedAt || tx.kind === 'adjustment' ? null : effectOn(tx, accountId)
    if (effect !== null) byEffect.set(effect, [...(byEffect.get(effect) ?? []), tx])
  }
  const found = new Map<number, Transaction>()
  const used = new Set<string>()
  for (let distance = 0; distance <= NEAR_DAYS; distance++)
    for (const row of rows) {
      if (found.has(row.index)) continue
      const match = byEffect
        .get(row.amountMinor)
        ?.find((tx) => !used.has(tx.id) && Math.abs(daysBetween(tx.date, row.date)) === distance)
      if (!match) continue
      used.add(match.id)
      found.set(row.index, match)
    }
  return found
}

const KIND_NAMES: Record<TransactionKind, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  refund: 'Reembolso',
  adjustment: 'Ajuste',
}
/** Evita que Excel ejecute como fórmula un texto capturado. */
const safeText = (text: string) => (/^[=+\-@\t\r]/.test(text) ? `'${text}` : text)

/** Una fila por movimiento; si está dividido, una por categoría. */
export function exportCsv(txs: readonly Transaction[], { accounts, categories, tags }: Lookup): string {
  const names = new Map([...accounts, ...categories, ...tags].map((x) => [x.id, x.name]))
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const name = (id: string | null) => safeText((id && names.get(id)) ?? '')
  const rows = txs.flatMap((tx) => {
    const parts = isCategorized(tx) ? tx.splits : [{ categoryId: null, amountMinor: 1 }]
    const weights = parts.map((p) => p.amountMinor)
    const effect = effectOn(tx, tx.accountId) ?? 0
    const amounts = allocate(Math.abs(effect), weights)
    const pesos = 'mxnMinor' in tx ? allocate(tx.mxnMinor, weights) : []
    return parts.map((part, i) => {
      const signed = (amounts[i] ?? 0) * Math.sign(effect)
      return {
        Fecha: tx.date,
        Tipo: KIND_NAMES[tx.kind],
        Cuenta: name(tx.accountId),
        Comercio: safeText(tx.payee),
        Categoría: name(part.categoryId),
        Monto: minorToText(signed),
        Moneda: accountById.get(tx.accountId)?.currency ?? '',
        'Monto en MXN': pesos.length ? minorToText((pesos[i] ?? 0) * Math.sign(effect)) : '',
        'Tipo de cambio': tx.rateMicros ? rateToText(tx.rateMicros) : '',
        'Cuenta destino': tx.kind === 'transfer' ? name(tx.toAccountId) : '',
        'Monto destino': tx.kind === 'transfer' ? minorToText(tx.toAmountMinor) : '',
        Etiquetas: safeText(tx.tagIds.map((id) => names.get(id) ?? '').join(', ')),
        Nota: safeText(tx.note),
      }
    })
  })
  // Con marca UTF-8 para que Excel muestre bien los acentos.
  return `\uFEFF${Papa.unparse(rows)}`
}
