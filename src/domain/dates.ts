/** Fechas civiles `YYYY-MM-DD` y meses `YYYY-MM`, siempre en hora local del dispositivo. */
const pad = (n: number) => String(n).padStart(2, '0')
const DAY_MS = 86_400_000

const toUtc = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function toLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const ms = toUtc(text)
  return !Number.isNaN(ms) && fromUtc(ms) === text
}

export const addDays = (iso: string, days: number) => fromUtc(toUtc(iso) + days * DAY_MS)

export const daysBetween = (from: string, to: string) =>
  Math.round((toUtc(to) - toUtc(from)) / DAY_MS)

export const monthOf = (iso: string) => iso.slice(0, 7)

export function shiftMonth(month: string, by: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: addDays(`${shiftMonth(month, 1)}-01`, -1) }
}

/** Ese día del mes o, si no existe, el último. */
export function dateInMonth(month: string, day: number): string {
  const last = monthRange(month).to
  const wanted = `${month}-${pad(day)}`
  return wanted < last ? wanted : last
}
export const dayOf = (iso: string) => Number(iso.slice(8))

const dayFormat = new Intl.DateTimeFormat('es-MX', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})
const fullFormat = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('es-MX', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

const shortMonthFormat = new Intl.DateTimeFormat('es-MX', { month: 'short', timeZone: 'UTC' })

export function formatDay(iso: string, today: string): string {
  if (iso === today) return 'Hoy'
  if (iso === addDays(today, -1)) return 'Ayer'
  if (iso === addDays(today, 1)) return 'Mañana'
  // Sin año cuando no hay duda de cuál es.
  return iso.slice(0, 4) === today.slice(0, 4) || Math.abs(daysBetween(today, iso)) < 120
    ? dayFormat.format(toUtc(iso))
    : fullFormat.format(toUtc(iso))
}
export const formatFullDate = (iso: string) => fullFormat.format(toUtc(iso))
export const formatShortMonth = (month: string) => shortMonthFormat.format(toUtc(`${month}-01`))
export const formatMonth = (month: string) => monthFormat.format(toUtc(`${month}-01`))
