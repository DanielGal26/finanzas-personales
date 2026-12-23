import type { Books } from './available'
import { addDays, dateInMonth, dayOf, daysBetween, monthOf, shiftMonth } from './dates'
import { mulDiv } from './money'
import { summarize } from './reports'
import { occurrenceId, type PendingOccurrence } from './schedule'
import type { Job, RecurringRule, Shift } from './schema'

// ── Turnos ──────────────────────────────────────────────────────────────

export function shiftPay({ hourlyMinor, minutes, night }: Pick<Shift, 'hourlyMinor' | 'minutes' | 'night'>) {
  const baseMinor = mulDiv(hourlyMinor, minutes, 60)
  const nightMinor = !night
    ? 0
    : night.kind === 'shift'
      ? night.value
      : night.kind === 'hour'
        ? mulDiv(night.value, night.minutes, 60)
        : mulDiv(hourlyMinor * night.minutes, night.value, 600_000)
  return { baseMinor, nightMinor }
}

/** Fecha de la regla más cercana en `date` o después; `back` busca la anterior a `date`. */
function ruleDate(rule: RecurringRule, date: string, back = false): string {
  if (rule.frequency === 'weekly') {
    const weeks = daysBetween(rule.startDate, date) / 7
    return addDays(rule.startDate, 7 * (back ? Math.ceil(weeks) - 1 : Math.ceil(weeks)))
  }
  const days = [dayOf(rule.startDate), ...(rule.secondDay ? [rule.secondDay] : [])]
  const months =
    rule.frequency === 'yearly'
      ? [-1, 0, 1].map((y) => shiftMonth(`${date.slice(0, 4)}-${rule.startDate.slice(5, 7)}`, y * 12))
      : [-1, 0, 1].map((m) => shiftMonth(monthOf(date), m))
  const all = months.flatMap((m) => days.map((d) => dateInMonth(m, d))).sort()
  return (back ? all.filter((d) => d < date).at(-1) : all.find((d) => d >= date)) ?? date
}

export interface PayPeriod {
  /** Fecha de pago programada. */
  payDate: string
  from: string
  to: string
  shifts: Shift[]
  baseMinor: number
  nightMinor: number
  deductionMinor: number
  /** Estimado neto. */
  netMinor: number
  /** Lo que se registró para ese pago. null si aún no llega. */
  receivedMinor: number | null
}

type PeriodBooks = Pick<Books, 'shifts' | 'occurrences' | 'transactions'>

export function payPeriod(job: Job, rule: RecurringRule, books: PeriodBooks, payDate: string): PayPeriod {
  const from = addDays(ruleDate(rule, payDate, true), 1 - job.lagDays)
  const to = addDays(payDate, -job.lagDays)
  const shifts = books.shifts
    .filter((s) => s.jobId === job.id && s.date >= from && s.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
  const pays = shifts.map(shiftPay)
  const baseMinor = pays.reduce((sum, p) => sum + p.baseMinor, 0)
  const nightMinor = pays.reduce((sum, p) => sum + p.nightMinor, 0)
  const deductionMinor = mulDiv(baseMinor + nightMinor, job.deductionBp, 10_000)
  const occurrence = books.occurrences.find((o) => o.id === occurrenceId(rule.id, payDate))
  const received =
    occurrence?.status === 'confirmed' &&
    books.transactions.find((tx) => tx.id === occurrence.transactionId && !tx.deletedAt)
  return {
    payDate,
    from,
    to,
    shifts,
    baseMinor,
    nightMinor,
    deductionMinor,
    netMinor: baseMinor + nightMinor - deductionMinor,
    receivedMinor: received ? received.amountMinor : null,
  }
}

/** Periodos con turnos, más el que está en curso. El más reciente primero. */
export function payPeriods(job: Job, rule: RecurringRule, books: PeriodBooks & { today: string }): PayPeriod[] {
  const payDateFor = (date: string) => ruleDate(rule, addDays(date, job.lagDays))
  const dates = new Set([
    payDateFor(books.today),
    ...books.shifts.filter((s) => s.jobId === job.id).map((s) => payDateFor(s.date)),
  ])
  return [...dates].sort((a, b) => b.localeCompare(a)).map((date) => payPeriod(job, rule, books, date))
}

// ── Ingreso conservador ─────────────────────────────────────────────────

export const MONTHS_NEEDED = 3

export interface ConservativeIncome {
  source: 'months' | 'manual' | 'missing'
  monthlyMinor: number | null
  /** Meses completos considerados; `used` marca los que forman el promedio. */
  months: { month: string; incomeMinor: number; used: boolean }[]
}

/** Promedio de los 3 meses completos más bajos entre los 6 anteriores. */
export function conservativeIncome({
  accounts,
  transactions,
  today,
  manualIncomeMinor,
}: Pick<Books, 'accounts' | 'transactions' | 'today' | 'manualIncomeMinor'>): ConservativeIncome {
  const live = transactions.filter((tx) => !tx.deletedAt)
  const start = [...accounts.map((a) => a.openingDate), ...live.map((tx) => tx.date)].sort()[0] ?? today
  const byMonth = Map.groupBy(live, (tx) => monthOf(tx.date))
  const months = [-6, -5, -4, -3, -2, -1]
    .map((by) => shiftMonth(monthOf(today), by))
    .filter((month) => `${month}-01` >= start && byMonth.has(month))
    .map((month) => ({
      month,
      incomeMinor: summarize(byMonth.get(month) ?? [], accounts).money.incomeMinor,
      used: false,
    }))
  if (months.length < MONTHS_NEEDED)
    return { source: manualIncomeMinor ? 'manual' : 'missing', monthlyMinor: manualIncomeMinor, months }
  const lowest = [...months].sort((a, b) => a.incomeMinor - b.incomeMinor).slice(0, MONTHS_NEEDED)
  for (const month of lowest) month.used = true
  const total = lowest.reduce((sum, m) => sum + m.incomeMinor, 0)
  return { source: 'months', monthlyMinor: Math.floor(total / MONTHS_NEEDED), months }
}

// ── Ingreso esperado ────────────────────────────────────────────────────

/** Lo que suman los turnos de ese pago, o null si no hay. En la moneda de la cuenta. */
export function shiftEstimate({ rule, scheduledDate }: PendingOccurrence, books: PeriodBooks & Pick<Books, 'jobs'>) {
  const periods = books.jobs
    .filter((job) => job.ruleId === rule.id)
    .map((job) => payPeriod(job, rule, books, scheduledDate))
    .filter((p) => p.shifts.length > 0)
  return periods.length ? periods.reduce((sum, p) => sum + p.netMinor, 0) : null
}

/** Monto de un ingreso pendiente: el editado, el de los turnos o el del recurrente. */
export function expectedAmount(o: PendingOccurrence, books: PeriodBooks & Pick<Books, 'jobs'>) {
  if (o.amountMinor !== o.rule.amountMinor) return { amountMinor: o.amountMinor, source: 'edited' as const }
  const estimate = shiftEstimate(o, books)
  return estimate === null
    ? { amountMinor: o.amountMinor, source: 'rule' as const }
    : { amountMinor: estimate, source: 'shifts' as const }
}
