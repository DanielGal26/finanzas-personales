import { describe, expect, it } from 'vitest'
import { decryptText, encryptText, isEncrypted } from './cipher'
import { decodeText, exportCsv, findDuplicates, guessMapping, readAmount, readCsv, readDate, readRows, type CsvRow } from './csv'
import { buildTransaction, emptyDraft, type Draft } from './draft'
import { categoryChanges, comparedRanges, monthFlow, monthsWithData, netWorth } from './overview'
import { suggestCategory } from './rules'
import type { Account, Category } from './schema'
import { maskCardNumbers } from './text'

const today = '2026-12-15'
const now = '2026-12-15T18:00:00.000Z'
const account = (id: string, over: Partial<Account> = {}): Account => ({
  id, name: id, type: 'debit', currency: 'MXN', openingMinor: 0, openingDate: '2026-01-01', color: 'azul',
  archivedAt: null, isDemo: false, createdAt: now, card: null, debt: null, ...over,
})
const category = (id: string, over: Partial<Category> = {}): Category => ({
  id, name: id, parentId: null, kind: 'expense', archivedAt: null, ...over,
})
const accounts = [account('banco'), account('tarjeta', { type: 'credit' }), account('vales', { type: 'voucher' }), account('usd', { currency: 'USD', openingMinor: 10_000 })]
const categories = [category('Comida'), category('Café', { parentId: 'Comida' }), category('Tienda'), category('Sueldo', { kind: 'income' })]
let n = 0
const tx = (amountText: string, over: Partial<Draft> = {}) => {
  const result = buildTransaction(
    { ...emptyDraft(today, 'banco'), amountText, ...over },
    { accounts, categories, now },
    { id: `t${n++}`, tagIds: [] },
  )
  if (!result.ok) throw new Error(JSON.stringify(result.errors))
  return result.value
}
const load = (text: string, isDebt = false) => {
  const table = readCsv(text)
  if (!table) throw new Error('sin filas')
  const mapping = guessMapping(table, isDebt)
  return { table, mapping, ...readRows(table, mapping) }
}

describe('lectura de CSV', () => {
  it.each([
    ['05/12/2026', 'dmy', '2026-12-05'],
    ['5-dic-26', 'dmy', '2026-12-05'],
    ['5 de diciembre de 2026', 'dmy', '2026-12-05'],
    ['12/05/2026', 'mdy', '2026-12-05'],
    ['2026-12-05T13:20:00', 'dmy', '2026-12-05'],
    ['05/12/2026 13:20', 'dmy', '2026-12-05'],
    ['20261205', 'dmy', '2026-12-05'],
    ['31/02/2026', 'dmy', null],
    ['total', 'dmy', null],
  ] as const)('fecha %s', (text, order, expected) => expect(readDate(text, order)).toBe(expected))

  it.each([
    ['$1,234.50', 123_450],
    ['-$85', -8_500],
    ['(85.00)', -8_500],
    ['85.00-', -8_500],
    ['+ 85.0000', 8_500],
    ['1,234.50 MXN', 123_450],
    ['12.345', null],
    ['', null],
  ])('monto %s', (text, expected) => expect(readAmount(text)).toBe(expected))

  it('salta títulos, detecta cargos y abonos y avisa de filas que no entiende', () => {
    const { mapping, rows, problems } = load(
      'Banco Ejemplo\nPeriodo: diciembre\n\nFecha de cargo,Descripción,Cargo,Abono,Saldo\n' +
        '13/12/2026,OXXO REFORMA,85.00,,1000\n14/12/2026,"Nómina, quincena",,"5,000.00",6000\nTotal,,85.00,"5,000.00",\n',
    )
    expect(mapping).toMatchObject({ date: 0, payee: 1, dateOrder: 'dmy', amount: { kind: 'split', out: 2, in: 3 } })
    expect(rows.map((r) => [r.date, r.payee, r.amountMinor])).toEqual([
      ['2026-12-13', 'OXXO REFORMA', -8_500],
      ['2026-12-14', 'Nómina, quincena', 500_000],
    ])
    expect(problems).toHaveLength(1)
  })
  it('distingue mes/día y compras en positivo de una tarjeta; acepta punto y coma', () => {
    const { mapping, rows } = load('Fecha;Concepto;Importe\n12/28/2026;Cine;200\n12/02/2026;Café;50\n12/03/2026;Pago;-300\n', true)
    expect(mapping.dateOrder).toBe('mdy')
    expect(rows.map((r) => r.amountMinor)).toEqual([-20_000, -5_000, 30_000])
  })
  it('lee Windows-1252 y UTF-8', () => {
    expect(decodeText(new Uint8Array([0x4e, 0xf3, 0x6d]).buffer)).toBe('Nóm')
    expect(decodeText(new TextEncoder().encode('Nóm').buffer as ArrayBuffer)).toBe('Nóm')
  })
  it('un archivo sin movimientos no es válido', () => {
    expect(readCsv('hola\nmundo')).toBeNull()
    expect(readCsv('')).toBeNull()
  })
})

describe('duplicados', () => {
  const row = (index: number, date: string, amountMinor: number): CsvRow => ({ index, date, amountMinor, payee: '', note: '', categoryName: '' })
  it('cada movimiento cubre una sola fila, primero la de fecha exacta', () => {
    const saved = tx('50')
    const found = findDuplicates([row(0, '2026-12-14', -5_000), row(1, today, -5_000), row(2, today, -5_000)], 'banco', [saved])
    expect([...found.keys()]).toEqual([1])
  })
  it('acepta 3 días de diferencia, no 4, y no confunde cargo con abono', () => {
    const saved = [tx('50')]
    expect(findDuplicates([row(0, '2026-12-18', -5_000)], 'banco', saved).size).toBe(1)
    expect(findDuplicates([row(0, '2026-12-19', -5_000)], 'banco', saved).size).toBe(0)
    expect(findDuplicates([row(0, today, 5_000)], 'banco', saved).size).toBe(0)
  })
  it('encuentra el pago de tarjeta desde ambas cuentas', () => {
    const saved = [tx('300', { kind: 'transfer', toAccountId: 'tarjeta' })]
    expect(findDuplicates([row(0, today, -30_000)], 'banco', saved).size).toBe(1)
    expect(findDuplicates([row(0, today, 30_000)], 'tarjeta', saved).size).toBe(1)
  })
})

describe('exportar', () => {
  it('reparte divisiones, protege fórmulas y se puede volver a leer', () => {
    const list = [
      tx('100', { payee: '=2+2', splits: [{ categoryId: 'Comida', amountText: '33.33' }, { categoryId: 'Tienda', amountText: '66.67' }] }),
      tx('10', { currency: 'USD', rateText: '17.5', accountId: 'usd', note: 'Ñandú, "sí"' }),
    ]
    const text = exportCsv(list, { accounts, categories, tags: [] })
    expect(text).toContain("'=2+2")
    expect(text).toContain('-175.00')
    const { rows, problems } = load(text)
    expect(problems).toEqual([])
    expect(rows.map((r) => [r.payee, r.amountMinor, r.categoryName])).toEqual([
      ['=2+2', -3_333, 'Comida'],
      ['=2+2', -6_667, 'Tienda'],
      ['', -1_000, ''],
    ])
  })
})

it('las reglas ignoran acentos, respetan el tipo y prefieren el texto más largo', () => {
  const rule = (text: string, categoryId: string) => ({ id: text, text, categoryId, createdAt: now })
  const rules = [rule('oxxo', 'Tienda'), rule('OXXO café', 'Café'), rule('nomina', 'Sueldo')]
  expect(suggestCategory('Compra OXXO 123', 'expense', rules, categories)).toBe('Tienda')
  expect(suggestCategory('Oxxo Cafe', 'expense', rules, categories)).toBe('Café')
  expect(suggestCategory('Nómina', 'expense', rules, categories)).toBeNull()
  expect(suggestCategory('Nómina', 'income', rules, categories)).toBe('Sueldo')
  const archived = categories.map((c) => (c.id === 'Tienda' ? { ...c, archivedAt: now } : c))
  expect(suggestCategory('oxxo', 'expense', rules, archived)).toBeNull()
})

it('nunca conserva un número de tarjeta completo', () => {
  // Número de prueba público, no pertenece a nadie.
  expect(maskCardNumbers('PAGO 4111 1111 1111 1111 OK')).toBe('PAGO •••• 1111 OK')
  expect(maskCardNumbers('ref 4111111111111112')).toBe('ref 4111111111111112')
  expect(tx('10', { payee: '4111-1111-1111-1111', note: '4111111111111111' })).toMatchObject({ payee: '•••• 1111', note: '•••• 1111' })
})

describe('reportes', () => {
  const list = [
    tx('1000', { kind: 'income', date: '2026-12-01' }),
    tx('250', { date: '2026-12-05', splits: [{ categoryId: 'Café', amountText: '' }] }),
    tx('50', { kind: 'refund', date: '2026-12-06', splits: [{ categoryId: 'Comida', amountText: '' }] }),
    tx('900', { date: '2026-12-20' }),
    tx('70', { accountId: 'vales' }),
    tx('300', { kind: 'transfer', toAccountId: 'tarjeta' }),
    tx('100', { date: '2026-11-10', splits: [{ categoryId: 'Tienda', amountText: '' }] }),
    tx('400', { date: '2026-11-25', splits: [{ categoryId: 'Tienda', amountText: '' }] }),
  ]
  it('tasa de ahorro sin vales, transferencias ni fechas futuras', () => {
    expect(monthFlow(list, accounts, '2026-12', today)).toEqual({
      month: '2026-12', incomeMinor: 100_000, expenseMinor: 20_000, savedMinor: 80_000, rateBp: 8_000,
    })
    expect(monthFlow(list, accounts, '2026-11', today).rateBp).toBeNull()
    expect(monthsWithData(list, today, 6)).toEqual(['2026-11', '2026-12'])
  })
  it('compara el mes en curso contra los mismos días del anterior', () => {
    const changes = (month: string) => categoryChanges(list, accounts, categories, comparedRanges(month, today))
    expect(changes('2026-12')).toEqual([
      { categoryId: 'Comida', amountMinor: 20_000, previousMinor: 0 },
      { categoryId: 'Tienda', amountMinor: 0, previousMinor: 10_000 },
    ])
    expect(comparedRanges('2026-02', '2026-03-31').current.to).toBe('2026-02-28')
    expect(comparedRanges('2026-03', '2026-03-31').previous.to).toBe('2026-02-28')
  })
  it('el patrimonio suma sus partes y avisa si falta el tipo de cambio', () => {
    const worth = netWorth(accounts, list, 20_000_000, today)
    // banco 1000−250+50−300−500, sin lo futuro; tarjeta +300; vales −70; 100 USD a 20
    expect(worth.owned.map((p) => p.amountMinor)).toEqual([0, 200_000])
    expect(worth.debts[0]?.amountMinor).toBe(30_000)
    expect(worth.vouchers[0]?.amountMinor).toBe(-7_000)
    expect(worth.totalMinor).toBe(223_000)
    expect(netWorth(accounts, list, null, today)).toMatchObject({ totalMinor: 23_000, missingRate: true })
  })
})

describe('cifrado', () => {
  it('solo abre con la contraseña correcta y detecta alteraciones', async () => {
    const secret = await encryptText('{"saldo":"ñ"}', 'contraseña larga')
    expect(isEncrypted(secret)).toBe(true)
    expect(secret).not.toContain('saldo')
    expect(await decryptText(secret, 'contraseña larga')).toBe('{"saldo":"ñ"}')
    expect(await decryptText(secret, 'otra contraseña')).toBeNull()
    const file = JSON.parse(secret)
    const flipped = (file.data[0] === 'A' ? 'B' : 'A') + file.data.slice(1)
    expect(await decryptText(JSON.stringify({ ...file, data: flipped }), 'contraseña larga')).toBeNull()
    expect(await decryptText(JSON.stringify({ ...file, iterations: 1 }), 'contraseña larga')).toBeNull()
    expect((await encryptText('x', 'contraseña larga')).slice(0, 200)).not.toBe(secret.slice(0, 200))
  })
  it('un respaldo normal no se confunde con uno cifrado', () => {
    expect(isEncrypted('{"format":"finanzas-personales"}')).toBe(false)
    expect(isEncrypted('null')).toBe(false)
    expect(isEncrypted('roto')).toBe(false)
  })
})
