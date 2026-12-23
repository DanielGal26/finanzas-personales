import { addDays, dateInMonth, dayOf, monthOf, shiftMonth } from './dates'
import type { RecurringOccurrence, RecurringRule, Transaction } from './schema'

export const occurrenceId = (ruleId: string, scheduledDate: string) => `${ruleId}:${scheduledDate}`

/** Fechas de una regla hasta `until`, incluida. Siempre parten del día original. */
export function scheduledDates(rule: RecurringRule, until: string): string[] {
  const end = rule.endDate && rule.endDate < until ? rule.endDate : until
  const dates: string[] = []
  const startMonth = monthOf(rule.startDate)
  const day = dayOf(rule.startDate)
  if (rule.frequency === 'weekly') {
    for (let date = rule.startDate; date <= end; date = addDays(date, 7)) dates.push(date)
    return dates
  }
  const step = rule.frequency === 'yearly' ? 12 : 1
  for (let i = 0; ; i += step) {
    const month = shiftMonth(startMonth, i)
    if (`${month}-01` > end) return dates
    const inMonth = new Set([dateInMonth(month, day)])
    if (rule.secondDay) inMonth.add(dateInMonth(month, rule.secondDay))
    dates.push(...[...inMonth].sort().filter((date) => date >= rule.startDate && date <= end))
  }
}

export interface PendingOccurrence {
  id: string
  rule: RecurringRule
  scheduledDate: string
  /** Fecha y monto vigentes, con los cambios de esta sola ocurrencia. */
  date: string
  amountMinor: number
}

/** Lo que falta confirmar u omitir hasta `until`, incluido lo vencido. */
export function pendingOccurrences(
  rules: readonly RecurringRule[],
  occurrences: readonly RecurringOccurrence[],
  txs: readonly Transaction[],
  until: string,
): PendingOccurrence[] {
  const byId = new Map(occurrences.map((o) => [o.id, o]))
  const live = new Set(txs.filter((tx) => !tx.deletedAt).map((tx) => tx.id))
  return rules
    .flatMap((rule) => {
      // Una ocurrencia adelantada puede venir de una fecha posterior al rango.
      const reach = occurrences.reduce(
        (max, o) =>
          o.ruleId === rule.id && o.date && o.date <= until && o.scheduledDate > max
            ? o.scheduledDate
            : max,
        until,
      )
      return scheduledDates(rule, reach).flatMap((scheduledDate) => {
        const id = occurrenceId(rule.id, scheduledDate)
        const saved = byId.get(id)
        if (saved?.status === 'skipped') return []
        if (saved?.status === 'confirmed' && saved.transactionId && live.has(saved.transactionId))
          return []
        const date = saved?.date ?? scheduledDate
        if (date > until) return []
        return [{ id, rule, scheduledDate, date, amountMinor: saved?.amountMinor ?? rule.amountMinor }]
      })
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.rule.name.localeCompare(b.rule.name))
}
