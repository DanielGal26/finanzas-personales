const compact = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  notation: 'compact',
  maximumFractionDigits: 1,
})
/** Solo para dibujar: los cálculos ya terminaron en centavos. */
export const axisLabel = (minor: number) => compact.format(minor / 100)
export const axisTick = { fill: 'var(--c-muted)', fontSize: 12 }
