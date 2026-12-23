import type { AccountColor, AccountType, NightKind, RecurringRule, TransactionKind } from '../domain/schema'

export const ACCOUNT_TYPES: Record<AccountType, string> = {
  debit: 'Débito',
  cash: 'Efectivo',
  voucher: 'Vales',
  savings: 'Ahorro',
  credit: 'Tarjeta de crédito',
  loan: 'Préstamo',
  investment: 'Inversión',
}

export const KINDS: Record<TransactionKind, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  refund: 'Reembolso',
  adjustment: 'Ajuste',
}

export const COLORS: Record<AccountColor, string> = {
  azul: '#2f6db5',
  verde: '#2e8b57',
  magenta: '#b5387a',
  ocre: '#b97a12',
  morado: '#7350b0',
  terracota: '#bc5233',
  gris: '#6b7a78',
}

export const NO_CATEGORY = 'Sin categoría'
export const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('es-MX')} ${n === 1 ? one : many}`

export const FREQUENCIES: Record<RecurringRule['frequency'], string> = {
  weekly: 'Cada semana',
  biweekly: 'Cada quincena',
  monthly: 'Cada mes',
  yearly: 'Cada año',
}

export const NIGHT_KINDS: Record<NightKind, string> = {
  shift: 'Monto por turno',
  hour: 'Monto por hora',
  percent: 'Porcentaje de la tarifa',
}
