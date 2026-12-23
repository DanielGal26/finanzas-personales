import { FileUp } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { formatDay } from '../../domain/dates'
import { parseRate, rateToText } from '../../domain/money'
import { byNewest } from '../../domain/reports'
import type { Settings } from '../../domain/schema'
import { emptyTrash, restoreTransactions, saveRate, updateSettings, wipeAll } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { count } from '../labels'
import { TransactionRow } from '../transactions/TransactionRow'
import { BackupSection } from './BackupSection'
import { CategoriesSection } from './CategoriesSection'
import { InstallSection } from './InstallSection'
import { RulesSection } from './RulesSection'
import { LoadDemoButton } from './DemoSection'

export function SettingsPage() {
  const { accounts } = useFinance()
  return (
    <div className="space-y-6">
      <h1>Ajustes</h1>
      <div className="grid grid-cols-1 items-start gap-x-12 gap-y-8 lg:grid-cols-2">
        <BackupSection />
        <InstallSection />
        <section aria-labelledby="import" className="space-y-3">
          <h2 id="import">Importar movimientos</h2>
          <p>Trae los movimientos de tu banco desde un archivo CSV, con vista previa y detección de duplicados.</p>
          <Link to="/ajustes/importar" className="btn btn-quiet">
            <FileUp size={16} aria-hidden /> Importar CSV
          </Link>
        </section>
        <RulesSection />
        <CategoriesSection />
        <RateSection />
        <ThemeSection />
        <TrashSection />
        <section aria-labelledby="demo" className="space-y-3">
          <h2 id="demo">Datos de ejemplo</h2>
          <p>
            {accounts.some((a) => a.isDemo)
              ? 'Están activos. Bórralos desde el aviso de arriba.'
              : accounts.length
                ? 'Solo se pueden cargar cuando no hay cuentas, para no mezclarlos con lo tuyo.'
                : 'Carga dos meses de datos ficticios para conocer la app.'}
          </p>
          {accounts.length === 0 && <LoadDemoButton />}
        </section>
        <WipeSection />
      </div>
    </div>
  )
}

function RateSection() {
  const { rate, today } = useFinance()
  const notify = useToast()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  return (
    <section aria-labelledby="rate" className="space-y-3">
      <h2 id="rate">Tipo de cambio</h2>
      <p>Sirve para mostrar en pesos tus saldos en dólares. No cambia movimientos ya guardados.</p>
      <form
        noValidate
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const rateMicros = parseRate(text)
          if (!rateMicros) return setError('Escribe un número como 17.25.')
          void saveRate({ date: today, rateMicros, isDemo: false }).then(() => {
            setText('')
            notify('Tipo de cambio guardado')
          })
        }}
      >
        <Field
          className="flex-1"
          label="Pesos por 1 dólar, hoy"
          error={error}
          hint={
            rate
              ? `Último: ${rateToText(rate.rateMicros)} (${formatDay(rate.date, today).toLowerCase()})`
              : undefined
          }
        >
          {(p) => (
            <input
              {...p}
              inputMode="decimal"
              autoComplete="off"
              className="control"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setError('')
              }}
            />
          )}
        </Field>
        <button type="submit" className="btn btn-quiet mt-6">
          Guardar
        </button>
      </form>
    </section>
  )
}

function ThemeSection() {
  const { settings } = useFinance()
  return (
    <section aria-labelledby="theme" className="space-y-3">
      <h2 id="theme">Apariencia</h2>
      <Field label="Tema">
        {(p) => (
          <select
            {...p}
            className="control"
            value={settings.theme}
            onChange={(e) => void updateSettings({ theme: e.target.value as Settings['theme'] })}
          >
            <option value="system">Igual que el dispositivo</option>
            <option value="light">Claro</option>
            <option value="dark">Oscuro</option>
          </select>
        )}
      </Field>
    </section>
  )
}

function TrashSection() {
  const { deleted, today } = useFinance()
  const notify = useToast()
  const [confirming, setConfirming] = useState(false)
  return (
    <section aria-labelledby="trash" className="space-y-3">
      <h2 id="trash">Papelera</h2>
      {deleted.length === 0 ? (
        <p className="text-muted">Los movimientos que borres quedan aquí hasta que la vacíes.</p>
      ) : (
        <>
          <details>
            <summary className="min-h-11 py-2.5 font-semibold">
              {count(deleted.length, 'movimiento borrado', 'movimientos borrados')}
            </summary>
            <ul className="divide-line divide-y">
              {[...deleted].sort(byNewest).map((tx) => (
                <li key={tx.id} className="flex items-center gap-2 py-2">
                  <TransactionRow tx={tx} showDate={formatDay(tx.date, today)} />
                  <button
                    type="button"
                    className="btn btn-quiet"
                    onClick={() => void restoreTransactions([tx.id]).then(() => notify('Movimiento recuperado'))}
                  >
                    Recuperar
                  </button>
                </li>
              ))}
            </ul>
          </details>
          <button type="button" className="btn btn-danger" onClick={() => setConfirming(true)}>
            Vaciar papelera
          </button>
        </>
      )}
      {confirming && (
        <Confirm
          title="Vaciar papelera"
          action="Borrar para siempre"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await emptyTrash()
            notify('Papelera vacía')
          }}
        >
          <p>
            Se borran para siempre {count(deleted.length, 'movimiento', 'movimientos')}. No se puede deshacer.
          </p>
        </Confirm>
      )}
    </section>
  )
}

function WipeSection() {
  const { accounts, transactions } = useFinance()
  const notify = useToast()
  const [confirming, setConfirming] = useState(false)
  return (
    <section aria-labelledby="wipe" className="space-y-3">
      <h2 id="wipe">Borrar todo</h2>
      <p>Elimina cuentas, movimientos, categorías propias y ajustes de este dispositivo.</p>
      <button type="button" className="btn btn-danger" onClick={() => setConfirming(true)}>
        Borrar todos mis datos
      </button>
      {confirming && (
        <Confirm
          title="Borrar todos mis datos"
          action="Borrar todo"
          typeToConfirm="BORRAR"
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await wipeAll()
            notify('Se borraron todos los datos')
          }}
        >
          <p>
            Se eliminan {count(accounts.length, 'cuenta', 'cuentas')} y{' '}
            {count(transactions.length, 'movimiento', 'movimientos')}. No se puede deshacer: descarga antes un
            respaldo.
          </p>
        </Confirm>
      )}
    </section>
  )
}
