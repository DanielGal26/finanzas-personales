import { Download, TriangleAlert, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { latestRate, liquidity } from '../../domain/balances'
import { parseBackup, type BackupData } from '../../domain/backup'
import { canEncrypt, decryptText, encryptText, isEncrypted, MIN_PASSWORD } from '../../domain/cipher'
import { formatDay, formatFullDate, toLocalDate } from '../../domain/dates'
import { formatMoney } from '../../domain/money'
import { exportBackup, readAll, replaceAll, updateSettings } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Dialog } from '../../ui/Dialog'
import { downloadFile } from '../../ui/download'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'

async function downloadBackup(password: string | null) {
  const { exportedAt, text } = await exportBackup()
  const day = toLocalDate(new Date(exportedAt))
  downloadFile(
    `finanzas-respaldo-${password === null ? '' : 'cifrado-'}${day}.json`,
    password === null ? text : await encryptText(text, password),
    'application/json',
  )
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
  const [locked, setLocked] = useState<string | null>(null)
  const [encrypt, setEncrypt] = useState(false)
  const [password, setPassword] = useState('')
  const [repeated, setRepeated] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const last = settings.lastBackupAt && toLocalDate(new Date(settings.lastBackupAt))

  const download = async () => {
    setError('')
    if (encrypt && [...password].length < MIN_PASSWORD) return setProblem(`Usa al menos ${MIN_PASSWORD} caracteres.`)
    if (encrypt && password !== repeated) return setProblem('Las contraseñas no coinciden.')
    setBusy(true)
    try {
      await downloadBackup(encrypt ? password : null)
      setPassword('')
      setRepeated('')
      notify('Respaldo generado. Confirma que quedó en tus descargas.')
    } catch (e) {
      console.error(e)
      setError('No se pudo crear el respaldo.')
    }
    setBusy(false)
  }

  const choose = async (file: File | undefined) => {
    setError('')
    if (!file) return
    const text = await file.text()
    if (!isEncrypted(text)) return review(text)
    if (canEncrypt()) setLocked(text)
    else setError('Para abrir un respaldo cifrado, usa la app en una dirección HTTPS.')
  }

  const review = async (text: string) => {
    const parsed = parseBackup(text)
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
        {!encrypt && 'Sin contraseña, cualquiera que abra el archivo puede leerlo.'}
      </p>
      <label className="flex min-h-11 items-center gap-2">
        <input
          type="checkbox"
          className="accent-accent size-5"
          checked={encrypt}
          disabled={!canEncrypt()}
          onChange={(e) => {
            setEncrypt(e.target.checked)
            setProblem('')
          }}
        />
        Cifrar con contraseña
      </label>
      {!canEncrypt() && <p className="text-muted text-sm">El cifrado requiere abrir la app en una dirección HTTPS.</p>}
      {encrypt && (
        <div className="space-y-3">
          <p className="flex gap-2">
            <TriangleAlert size={18} aria-hidden className="text-warn mt-0.5 shrink-0" />
            <span>Si olvidas la contraseña, nadie puede recuperar ese respaldo. No uses la de tu banco.</span>
          </p>
          <Field label="Contraseña del respaldo" hint={`Mínimo ${MIN_PASSWORD} caracteres.`}>
            {(p) => (
              <input {...p} type="password" autoComplete="new-password" className="control" value={password} onChange={(e) => { setPassword(e.target.value); setProblem('') }} />
            )}
          </Field>
          <Field label="Repite la contraseña" error={problem}>
            {(p) => (
              <input {...p} type="password" autoComplete="new-password" className="control" value={repeated} onChange={(e) => { setRepeated(e.target.value); setProblem('') }} />
            )}
          </Field>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void download()}
        >
          <Download size={16} aria-hidden /> {busy ? 'Preparando…' : 'Descargar respaldo'}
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
      {locked && (
        <UnlockDialog
          text={locked}
          onClose={() => setLocked(null)}
          onOpen={(text) => {
            setLocked(null)
            void review(text)
          }}
        />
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

function UnlockDialog({ text, onOpen, onClose }: { text: string; onOpen: (text: string) => void; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    const opened = await decryptText(text, password)
    setBusy(false)
    if (opened === null) setError('La contraseña no es correcta o el archivo está dañado. Tus datos actuales no cambiaron.')
    else onOpen(opened)
  }
  return (
    <Dialog title="Respaldo cifrado" onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Contraseña con la que lo cifraste" error={error}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              type="password"
              autoComplete="off"
              className="control"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setError('')
              }}
            />
          )}
        </Field>
        <button type="submit" className="btn btn-primary w-full" disabled={busy || !password}>
          {busy ? 'Abriendo…' : 'Abrir respaldo'}
        </button>
      </form>
    </Dialog>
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
    ['Reglas', (d) => String(d.categoryRules.length)],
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
