import { describe, expect, it } from 'vitest'
import { allocate, convert, formatMoney, parseMoney, parseRate } from './money'

describe('parseMoney', () => {
  it.each([
    ['1234.5', 123450],
    ['$1,234.50', 123450],
    ['1,234', 123400],
    ['1,234,567.89', 123456789],
    ['12,50', 1250],
    ['.5', 50],
    ['5.', 500],
    ['0.29', 29],
    ['1.10', 110],
    [' 85 ', 8500],
  ])('lee %s', (text, expected) => expect(parseMoney(text)).toBe(expected))

  it.each(['', 'abc', '1.234', '-5', '1.2.3', '12,34,5', '1e5', '99999999999'])(
    'rechaza "%s"',
    (text) => expect(parseMoney(text)).toBeNull(),
  )
})

describe('tipo de cambio', () => {
  it('se guarda como entero ×1,000,000', () => {
    expect(parseRate('17.2534')).toBe(17_253_400)
    expect(parseRate('0')).toBeNull()
    expect(parseRate('17.12345678')).toBeNull()
  })

  it('convierte redondeando al centavo', () => {
    expect(convert(1000, 'USD', 'MXN', 17_253_400)).toBe(17253)
    expect(convert(17253, 'MXN', 'USD', 17_253_400)).toBe(1000)
    expect(convert(1, 'USD', 'MXN', 17_500_000)).toBe(18)
    expect(convert(-1, 'USD', 'MXN', 17_500_000)).toBe(-18)
    expect(convert(500, 'MXN', 'MXN', null)).toBe(500)
  })

  it('no pierde precisión con montos grandes', () => {
    expect(convert(99_999_999_999, 'USD', 'MXN', 17_253_411)).toBe(1_725_341_099_983)
  })
})

describe('allocate', () => {
  it('reparte sin perder ni crear centavos', () => {
    expect(allocate(100, [1, 1, 1])).toEqual([33, 33, 34])
    expect(allocate(17253, [600, 400])).toEqual([10351, 6902])
    expect(allocate(0, [1, 2])).toEqual([0, 0])
  })
})

it('da formato es-MX', () => {
  expect(formatMoney(123450)).toBe('$1,234.50')
  expect(formatMoney(-500)).toBe('-$5.00')
  expect(formatMoney(100, 'USD')).toMatch(/USD\s1\.00/)
})
