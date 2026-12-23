import { Download, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { latestRate, liquidity } from '../../domain/balances'
import { parseBackup, type BackupData } from '../../domain/backup'
import { formatDay, formatFullDate, toLocalDate } from '../../domain/dates'
import { formatMoney } from '../../domain/money'
import { exportBackup, readAll, replaceAll, updateSettings } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'

async function downloadBackup() {
  const { exportedAt, text } = await exportBackup()
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `finanzas-respaldo-${toLocalDate(new Date(exportedAt))}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  await updateSettings({ lastBackupAt: exportedAt })
}

interface Preview {
  exportedAt: string
  incoming: BackupData
  current: BackupData
}

export function BackupSection() {
  const { settings, today } = useFinance()
  const notify = useToast()
  const input = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState('')
  const last = settings.lastBackupAt && toLocalDate(new Date(settings.lastBackupAt))

  const choose = async (file: File | undefined) => {
    setError('')
    if (!file) return
    const parsed = parseBackup(await file.text())
    if (!parsed.ok) setError(`${parsed.error} Tus datos actuales no cambiaron.`)
    else
      setPreview({ exportedAt: parsed.exportedAt, incoming: parsed.data, current: await readAll() })
  }

  return (
    <section aria-labelledby="backup" className="space-y-3">
      <h2 id="backup">Respaldo</h2>
      <p>
        Tus datos viven solo en este navegador. Descarga un respaldo y guárdalo en otro lugar: es la única
        forma de recuperarlos.
      </p>
      <p className="text-muted text-sm">
        {last ? `Último respaldo: ${formatDay(last, today).toLowerCase()}.` : 'Aún no has hecho un respaldo.'}{' '}
        El archivo no está cifrado: no lo compartas.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() =>
            void downloadBackup().then(
              () => notify('Respaldo generado. Confirma que quedó en tus descargas.'),
              () => setError('No se pudo crear el respaldo.'),
            )
          }
        >
          <Download size={16} aria-hidden /> Descargar respaldo
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => input.current?.click()}>
          <Upload size={16} aria-hidden /> Restaurar
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          aria-label="Archivo de respaldo"
          className="hidden"
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      {preview && (
        <Confirm
          title="Restaurar respaldo"
          action="Reemplazar mis datos"
          onClose={() => setPreview(null)}
          onConfirm={async () => {
            await replaceAll(preview.incoming)
            notify('Respaldo restaurado')
          }}
        >
          <p>
            Respaldo del {formatFullDate(toLocalDate(new Date(preview.exportedAt)))}. Todo lo que hay ahora
            se reemplaza y no se puede deshacer.
          </p>
          <Comparison {...preview} />
        </Confirm>
      )}
    </section>
  )
}

function Comparison({ current, incoming }: Preview) {
  const { today } = useFinance()
  const rows: [string, (d: BackupData) => string][] = [
    ['Cuentas', (d) => String(d.accounts.length)],
    ['Movimientos', (d) => String(d.transactions.filter((t) => !t.deletedAt).length)],
    ['Recurrentes', (d) => String(d.rules.length)],
    ['Presupuestos', (d) => String(new Set(d.budgets.map((b) => `${b.scope}:${b.categoryId}`)).size)],
    ['Turnos', (d) => String(d.shifts.length)],
    ['Metas', (d) => String(d.goals.length)],
    ['Categorías', (d) => String(d.categories.length)],
    [
      'Saldo líquido',
      (d) =>
        formatMoney(
          liquidity(d.accounts, d.transactions, latestRate(d.fxRates)?.rateMicros ?? null, today).totalMinor,
        ),
    ],
  ]
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-line border-b text-left">
          <td />
          <th scope="col" className="py-2 text-right">
            Ahora
          </th>
          <th scope="col" className="py-2 text-right">
            Respaldo
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, read]) => (
          <tr key={label} className="border-line border-b">
            <th scope="row" className="py-2 text-left font-normal">
              {label}
            </th>
            <td className="py-2 text-right">{read(current)}</td>
            <td className="py-2 text-right font-semibold">{read(incoming)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
