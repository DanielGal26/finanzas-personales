/** Todo el dinero son enteros en centavos ("minor"). Nunca usar flotantes para operar. */
export type Currency = 'MXN' | 'USD'

const RATE_SCALE = 1_000_000n
const MAX_MINOR = 99_999_999_999 // $999,999,999.99

/** Lee un monto positivo escrito por una persona. Devuelve centavos o null si no es válido. */
export function parseMoney(text: string): number | null {
  let clean = text.trim().replace(/^\$\s*/, '')
  if (/^\d+,\d{1,2}$/.test(clean)) clean = clean.replace(',', '.') // "12,50"
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(clean)) clean = clean.replaceAll(',', '')
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(clean)
  if (!match || !(match[1] || match[2])) return null
  const minor = Number((match[1] || '0') + (match[2] ?? '').padEnd(2, '0'))
  return minor <= MAX_MINOR ? minor : null
}

/** MXN por 1 USD, como entero ×1,000,000. */
export function parseRate(text: string): number | null {
  const match = /^(\d{1,4})(?:\.(\d{0,6}))?$/.exec(text.trim())
  if (!match) return null
  const micros = Number((match[1] ?? '') + (match[2] ?? '').padEnd(6, '0'))
  return micros > 0 ? micros : null
}

export function rateToText(micros: number): string {
  return String(micros / 1_000_000)
}

/** Texto editable, sin símbolo ni separadores: 123450 → "1234.50". */
export function minorToText(minor: number): string {
  const abs = Math.abs(minor)
  const cents = String(abs % 100).padStart(2, '0')
  return `${minor < 0 ? '-' : ''}${Math.floor(abs / 100)}.${cents}`
}

function divideRounded(numerator: bigint, denominator: bigint): number {
  const negative = numerator < 0n
  const abs = negative ? -numerator : numerator
  const result = Number((abs * 2n + denominator) / (denominator * 2n))
  return negative && result !== 0 ? -result : result
}

/** a × b ÷ c en enteros, redondeado al más cercano. */
export const mulDiv = (a: number, b: number, c: number) => divideRounded(BigInt(a) * BigInt(b), BigInt(c))

export function convert(
  minor: number,
  from: Currency,
  to: Currency,
  rateMicros: number | null,
): number {
  if (from === to) return minor
  if (!rateMicros) throw new Error('Falta el tipo de cambio')
  const rate = BigInt(rateMicros)
  return from === 'USD'
    ? divideRounded(BigInt(minor) * rate, RATE_SCALE)
    : divideRounded(BigInt(minor) * RATE_SCALE, rate)
}

/** Tipo de cambio implícito en una transferencia entre monedas. */
export function impliedRate(mxnMinor: number, usdMinor: number): number {
  return divideRounded(BigInt(mxnMinor) * RATE_SCALE, BigInt(usdMinor))
}

/** Reparte un total según pesos. Los centavos sobrantes van en la última parte. */
export function allocate(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (sum === 0) return weights.map((_, i) => (i === weights.length - 1 ? total : 0))
  let left = total
  return weights.map((weight, i) => {
    if (i === weights.length - 1) return left
    const part = Number((BigInt(total) * BigInt(weight)) / BigInt(sum))
    left -= part
    return part
  })
}

const formatters = {
  MXN: new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }),
  USD: new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'USD' }),
}

export function formatMoney(minor: number, currency: Currency = 'MXN'): string {
  return formatters[currency].format(minorToText(minor) as `${number}`)
}
