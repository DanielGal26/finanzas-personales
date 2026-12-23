import { accountBalance } from './balances'
import { addDays, dateInMonth, monthOf, shiftMonth } from './dates'
import { pendingOccurrences } from './schedule'
import type {
  Account,
  CardStatement,
  CardTerms,
  InstallmentPlan,
  RecurringOccurrence,
  RecurringRule,
  Transaction,
} from './schema'

export interface CardBooks {
  transactions: readonly Transaction[]
  plans: readonly InstallmentPlan[]
  statements: readonly CardStatement[]
  rules: readonly RecurringRule[]
  occurrences: readonly RecurringOccurrence[]
  today: string
}

/** Primer corte en esa fecha o después: una compra el día de corte entra en ese corte. */
export function nextClosing(date: string, terms: CardTerms): string {
  const closing = dateInMonth(monthOf(date), terms.closingDay)
  return closing >= date ? closing : dateInMonth(shiftMonth(monthOf(date), 1), terms.closingDay)
}

/** Último corte ya cerrado. El día de corte sigue abierto. */
export function previousClosing(date: string, terms: CardTerms): string {
  const closing = dateInMonth(monthOf(date), terms.closingDay)
  return closing < date ? closing : dateInMonth(shiftMonth(monthOf(date), -1), terms.closingDay)
}

export function dueDate(closing: string, { due }: CardTerms): string {
  if (due.kind === 'after') return addDays(closing, due.days)
  const sameMonth = dateInMonth(monthOf(closing), due.day)
  return sameMonth > closing ? sameMonth : dateInMonth(shiftMonth(monthOf(closing), 1), due.day)
}

export interface Installment {
  number: number
  closing: string
  amountMinor: number
}

/** Mensualidades iguales; los centavos sobrantes van en la última. */
export function installments(plan: InstallmentPlan, terms: CardTerms): Installment[] {
  const each = Math.floor(plan.totalMinor / plan.months)
  const settled = plan.settledOn && nextClosing(plan.settledOn, terms)
  return Array.from({ length: plan.months }, (_, i) => {
    const closing = dateInMonth(shiftMonth(plan.firstMonth, i), terms.closingDay)
    return {
      number: i + 1,
      closing: settled && closing > settled ? settled : closing,
      amountMinor: i === plan.months - 1 ? plan.totalMinor - each * (plan.months - 1) : each,
    }
  })
}

/** Planes cuya compra sigue existiendo. */
export function livePlans(plans: readonly InstallmentPlan[], txs: readonly Transaction[]) {
  const live = new Set(txs.filter((tx) => !tx.deletedAt).map((tx) => tx.id))
  return plans.filter((plan) => !plan.transactionId || live.has(plan.transactionId))
}

/** Lo que falta por cobrar de un plan después de ese corte. */
export const remainingAfter = (plan: InstallmentPlan, terms: CardTerms, closing: string) =>
  installments(plan, terms)
    .filter((i) => i.closing > closing)
    .reduce((sum, i) => sum + i.amountMinor, 0)

/** Deuda total de hoy, con el MSI completo. Negativa si hay saldo a favor. */
export const cardDebt = (card: Account, txs: readonly Transaction[], today: string) =>
  0 - accountBalance(card, txs, today)

export const creditAvailable = (card: Account, books: CardBooks) =>
  card.card ? card.card.limitMinor - cardDebt(card, books.transactions, books.today) : null

export interface Statement {
  closing: string
  due: string
  /** Deuda total al corte. */
  debtMinor: number
  /** Parte de esa deuda en mensualidades que aún no se cobran. */
  unbilledMinor: number
  /** Cifra capturada del banco, si existe. */
  bankMinor: number | null
  /** Pagos y abonos posteriores al corte. */
  creditsMinor: number
  /** Lo que falta pagar para no generar intereses. */
  payableMinor: number
  /** La cuenta se dio de alta después del corte: conviene capturar la cifra del banco. */
  isEstimate: boolean
}

export const statementId = (cardId: string, closing: string) => `${cardId}:${closing}`

function unbilledAt(card: Account, terms: CardTerms, books: CardBooks, closing: string): number {
  const dates = new Map(books.transactions.map((tx) => [tx.id, tx.date]))
  return livePlans(books.plans, books.transactions)
    .filter((p) => p.cardId === card.id)
    .filter((p) => !p.transactionId || (dates.get(p.transactionId) ?? '') <= closing)
    .reduce((sum, p) => sum + remainingAfter(p, terms, closing), 0)
}

/** Último estado de cuenta cerrado, con lo que falta pagar hoy. */
export function currentStatement(card: Account, books: CardBooks): Statement | null {
  const terms = card.card
  if (!terms) return null
  const closing = previousClosing(books.today, terms)
  const debtMinor = cardDebt(card, books.transactions, closing)
  const unbilledMinor = unbilledAt(card, terms, books, closing)
  let creditsMinor = 0
  for (const tx of books.transactions) {
    if (tx.deletedAt || tx.date <= closing || tx.date < card.openingDate) continue
    if (tx.kind === 'transfer' && tx.toAccountId === card.id) creditsMinor += tx.toAmountMinor
    else if (tx.accountId !== card.id) continue
    else if (tx.kind === 'refund' || tx.kind === 'income') creditsMinor += tx.amountMinor
    else if (tx.kind === 'adjustment') creditsMinor += Math.max(0, tx.amountMinor)
  }
  const bankMinor =
    books.statements.find((s) => s.id === statementId(card.id, closing))?.payMinor ?? null
  return {
    closing,
    due: dueDate(closing, terms),
    debtMinor,
    unbilledMinor,
    bankMinor,
    creditsMinor,
    payableMinor: Math.max(0, (bankMinor ?? debtMinor - unbilledMinor) - creditsMinor),
    isEstimate: bankMinor === null && closing < card.openingDate && debtMinor > 0,
  }
}

export interface UpcomingStatement {
  closing: string
  due: string
  payableMinor: number
  /** Aún no cierra: puede crecer con nuevas compras. */
  isOpen: boolean
}

/** Calendario de pagos: el corte cerrado y los siguientes con lo que ya se conoce. */
export function upcomingStatements(card: Account, books: CardBooks, count: number): UpcomingStatement[] {
  const terms = card.card
  const current = currentStatement(card, books)
  if (!terms || !current) return []
  const list: UpcomingStatement[] = [
    { closing: current.closing, due: current.due, payableMinor: current.payableMinor, isOpen: false },
  ]
  const onCard = books.rules.filter((r) => r.kind === 'expense' && r.accountId === card.id)
  let earlier = current.payableMinor
  let closing = current.closing
  while (list.length < count) {
    closing = nextClosing(addDays(closing, 1), terms)
    const charges = pendingOccurrences(onCard, books.occurrences, books.transactions, closing)
    const billed =
      cardDebt(card, books.transactions, closing) -
      unbilledAt(card, terms, books, closing) +
      charges.reduce((sum, o) => sum + o.amountMinor, 0)
    const payableMinor = Math.max(0, billed - earlier)
    earlier += payableMinor
    list.push({ closing, due: dueDate(closing, terms), payableMinor, isOpen: true })
  }
  return list
}
