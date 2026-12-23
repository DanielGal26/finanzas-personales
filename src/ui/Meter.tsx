interface Props {
  /** 0 a 100 o más. */
  percent: number
  tone?: 'accent' | 'warn' | 'danger'
}

/** Barra decorativa: el dato siempre va también en texto. */
export function Meter({ percent, tone = 'accent' }: Props) {
  const color = { accent: 'bg-accent', warn: 'bg-warn', danger: 'bg-danger' }[tone]
  return (
    <span aria-hidden className="bg-line block h-1.5 overflow-hidden rounded-full">
      <span
        className={`${color} block h-full rounded-full`}
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </span>
  )
}
