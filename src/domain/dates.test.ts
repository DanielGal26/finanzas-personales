import { expect, it } from 'vitest'
import { addDays, daysBetween, isIsoDate, monthRange, shiftMonth, toLocalDate } from './dates'

it('usa la fecha local, no la UTC', () => {
  // 23:30 del 31 de diciembre en México ya es 1 de enero en UTC
  expect(toLocalDate(new Date('2027-01-01T05:30:00Z'))).toBe('2026-12-31')
})

it('valida fechas reales', () => {
  expect(isIsoDate('2028-02-29')).toBe(true)
  expect(isIsoDate('2027-02-29')).toBe(false)
  expect(isIsoDate('2027-2-1')).toBe(false)
})

it('calcula días y meses', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  expect(daysBetween('2026-12-20', '2027-01-03')).toBe(14)
  expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  expect(shiftMonth('2026-01', -1)).toBe('2025-12')
})
