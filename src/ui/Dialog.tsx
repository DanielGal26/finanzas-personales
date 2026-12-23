import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

interface Props {
  title: string
  onClose: () => void
  children: ReactNode
}

/** Ventana modal nativa: atrapa el foco, cierra con Escape y devuelve el foco al salir. */
export function Dialog({ title, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
      className="bg-canvas text-ink fixed inset-x-0 top-auto bottom-0 m-0 max-h-[94dvh] w-full max-w-none overflow-y-auto rounded-t-2xl p-0 sm:inset-0 sm:m-auto sm:h-fit sm:max-w-lg sm:rounded-2xl"
    >
      <div className="bg-canvas sticky top-0 z-10 flex items-center justify-between gap-4 px-4 pt-3 pb-2 sm:px-6">
        <h2 id={titleId} className="text-lg">
          {title}
        </h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="btn -mr-3 px-3">
          <X size={20} aria-hidden />
        </button>
      </div>
      <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-6">{children}</div>
    </dialog>
  )
}
