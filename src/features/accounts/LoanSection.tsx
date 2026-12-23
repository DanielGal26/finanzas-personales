import { Link } from 'react-router'
import { accountBalance } from '../../domain/balances'
import { loanDues, loanRule } from '../../domain/debts'
import { addDays, formatFullDate } from '../../domain/dates'
import { minorToText } from '../../domain/money'
import type { Account } from '../../domain/schema'
import { Money } from '../../ui/Money'
import { useCapture } from '../capture'
import { useFinance } from '../data'

export function LoanSection({ loan, onConfigure }: { loan: Account; onConfigure: () => void }) {
  const { transactions, today, rules, accounts } = useFinance()
  const openCapture = useCapture()
  if (accountBalance(loan, transactions, today) >= 0) return null
  if (!loan.debt)
    return (
      <section className="border-warn border-l-4 py-1 pl-4">
        <h2>Faltan la tasa y el pago mínimo</h2>
        <p className="my-2">Con ellos la app descuenta el pago de cada mes y compara cómo salir antes de la deuda.</p>
        <button type="button" className="btn btn-primary" onClick={onConfigure}>
          Capturar condiciones
        </button>
      </section>
    )
  const rule = loanRule(loan.id, rules, today)
  const dues = rule ? [] : loanDues(loan, transactions, today, addDays(today, 31))
  const next = dues[0]
  const payFrom = accounts.find((a) => a.type === 'debit' && !a.archivedAt && a.currency === loan.currency)
  return (
    <section aria-labelledby="loan" className="space-y-2">
      <h2 id="loan">Próximo pago</h2>
      {rule ? (
        <p>
          Se paga con el recurrente{' '}
          <Link className="link" to="/plan">
            {rule.name}
          </Link>
          , así que no se descuenta otra vez.
        </p>
      ) : next ? (
        <>
          <p data-testid="loan-due" className="text-3xl font-bold tracking-tight">
            <Money minor={next.leftMinor} currency={loan.currency} />
          </p>
          <p className={next.date < today ? 'text-danger font-semibold' : 'text-muted'}>
            {next.date < today ? 'Venció' : 'Vence'} el {formatFullDate(next.date)}.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              openCapture({
                draft: {
                  kind: 'transfer',
                  amountText: minorToText(next.leftMinor),
                  toAccountId: loan.id,
                  payee: `Pago de ${loan.name}`.slice(0, 80),
                  ...(payFrom ? { accountId: payFrom.id, currency: payFrom.currency } : {}),
                },
              })
            }
          >
            Registrar pago
          </button>
        </>
      ) : (
        <p>El pago de este mes está cubierto.</p>
      )}
      <p className="text-muted text-sm">
        Tasa anual de {loan.debt.annualRateBp / 100} %. Registra los intereses que te cobren como gasto en esta cuenta,
        o concilia con el saldo real.{' '}
        <Link className="link" to="/plan/deudas">
          Comparar estrategias
        </Link>
      </p>
    </section>
  )
}
