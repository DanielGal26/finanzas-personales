import { formatMoney, type Currency } from '../domain/money'

interface Props {
  minor: number
  currency?: Currency
  /** Muestra + y color en montos positivos. */
  signed?: boolean
  className?: string
}

export function Money({ minor, currency = 'MXN', signed = false, className = '' }: Props) {
  const text = formatMoney(minor, currency)
  const tone = signed && minor > 0 ? 'text-positive' : ''
  return (
    <span className={`whitespace-nowrap ${tone} ${className}`}>
      {signed && minor > 0 ? `+${text}` : text}
    </span>
  )
}
