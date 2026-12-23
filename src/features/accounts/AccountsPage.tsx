import { ChevronRight, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { accountBalance } from '../../domain/balances'
import type { Account, AccountType } from '../../domain/schema'
import { Money } from '../../ui/Money'
import { useFinance } from '../data'
import { ACCOUNT_TYPES, COLORS } from '../labels'
import { AccountDialog } from './AccountDialog'

const GROUPS: { title: string; types: AccountType[] }[] = [
  { title: 'Dinero a la mano', types: ['debit', 'cash'] },
  { title: 'Vales', types: ['voucher'] },
  { title: 'Ahorro e inversión', types: ['savings', 'investment'] },
  { title: 'Lo que debes', types: ['credit', 'loan'] },
]

export function AccountsPage() {
  const { accounts } = useFinance()
  const [creating, setCreating] = useState(false)
  const active = accounts.filter((a) => !a.archivedAt)
  const archived = accounts.filter((a) => a.archivedAt)
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-2">
        <h1>Cuentas</h1>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={16} aria-hidden /> Nueva cuenta
        </button>
      </div>
      {accounts.length === 0 && (
        <p className="text-muted">Agrega tu cuenta de débito, tu cartera y tus vales con su saldo de hoy.</p>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        {GROUPS.map(({ title, types }) => (
          <AccountGroup key={title} title={title} accounts={active.filter((a) => types.includes(a.type))} />
        ))}
        <AccountGroup title="Archivadas" accounts={archived} />
      </div>
      {creating && <AccountDialog onClose={() => setCreating(false)} />}
    </div>
  )
}

function AccountGroup({ title, accounts }: { title: string; accounts: Account[] }) {
  const { transactions, today } = useFinance()
  if (accounts.length === 0) return null
  return (
    <section aria-label={title}>
      <h2 className="text-muted mb-1 text-sm">{title}</h2>
      <ul className="bg-surface border-line divide-line divide-y rounded-lg border">
        {accounts.map((a) => (
          <li key={a.id}>
            <Link to={`/cuentas/${a.id}`} className="flex min-h-16 items-center gap-3 px-3 py-2">
              <span aria-hidden className="h-9 w-1 rounded-full" style={{ background: COLORS[a.color] }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{a.name}</span>
                <span className="text-muted block text-sm">{ACCOUNT_TYPES[a.type]}</span>
              </span>
              <Money minor={accountBalance(a, transactions, today)} currency={a.currency} className="font-semibold" />
              <ChevronRight size={16} aria-hidden className="text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
