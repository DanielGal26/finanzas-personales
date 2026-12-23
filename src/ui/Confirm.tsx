import { useState, type ReactNode } from 'react'
import { Dialog } from './Dialog'
import { Field } from './Field'

interface Props {
  title: string
  action: string
  /** Palabra que hay que escribir para habilitar la acción. */
  typeToConfirm?: string
  onConfirm: () => Promise<void>
  onClose: () => void
  children: ReactNode
}

export function Confirm({ title, action, typeToConfirm, onConfirm, onClose, children }: Props) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async () => {
    setBusy(true)
    try {
      await onConfirm()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar.')
      setBusy(false)
    }
  }
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-2">{children}</div>
        {typeToConfirm && (
          <Field label={`Escribe ${typeToConfirm} para confirmar`}>
            {(p) => (
              <input
                {...p}
                className="control"
                autoComplete="off"
                autoCapitalize="characters"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            )}
          </Field>
        )}
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-quiet" onClick={onClose} data-autofocus>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy || (!!typeToConfirm && typed.trim().toUpperCase() !== typeToConfirm)}
            onClick={() => void run()}
          >
            {action}
          </button>
        </div>
      </div>
    </Dialog>
  )
}
