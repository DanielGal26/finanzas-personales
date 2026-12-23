import { useState } from 'react'
import { loadDemo, removeDemo } from '../../db/demo'
import { UserError } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { count } from '../labels'

export function LoadDemoButton() {
  const { today, accounts } = useFinance()
  const notify = useToast()
  return (
    <button
      type="button"
      className="btn btn-quiet"
      disabled={accounts.length > 0}
      onClick={() =>
        void loadDemo(today).then(
          () => notify('Datos de ejemplo cargados'),
          (e: unknown) => notify(e instanceof UserError ? e.message : 'No se pudo cargar el ejemplo.'),
        )
      }
    >
      Ver con datos de ejemplo
    </button>
  )
}

export function DemoBanner() {
  const { accounts, transactions } = useFinance()
  const notify = useToast()
  const [confirming, setConfirming] = useState(false)
  const demo = new Set(accounts.filter((a) => a.isDemo).map((a) => a.id))
  if (demo.size === 0) return null
  const affected = transactions.filter(
    (tx) => demo.has(tx.accountId) || (tx.kind === 'transfer' && demo.has(tx.toAccountId)),
  )
  return (
    <div className="bg-tint mb-6 flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-2 text-sm">
      <span>Estás viendo datos ficticios.</span>
      <button type="button" className="link min-h-11" onClick={() => setConfirming(true)}>
        Borrar ejemplo
      </button>
      {confirming && (
        <Confirm
          title="Borrar datos de ejemplo"
          action="Borrar ejemplo"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await removeDemo()
            notify('Datos de ejemplo borrados')
          }}
        >
          <p>
            Se borran {count(demo.size, 'cuenta', 'cuentas')} de ejemplo y{' '}
            {count(affected.length, 'movimiento que las usa', 'movimientos que las usan')}, incluidos los
            que hayas agregado tú. No se puede deshacer.
          </p>
          <p>Tus cuentas propias y sus demás movimientos se conservan.</p>
        </Confirm>
      )}
    </div>
  )
}
