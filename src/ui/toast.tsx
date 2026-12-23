import { X } from 'lucide-react'
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react'

interface Toast {
  key: number
  text: string
  undo?: (() => Promise<unknown>) | undefined
}
type Notify = (text: string, undo?: Toast['undo']) => void

const ToastContext = createContext<Notify>(() => undefined)
export const useToast = () => use(ToastContext)

const VISIBLE_MS = 8000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null)
  const notify = useCallback<Notify>((text, undo) => setToast({ key: Date.now(), text, undo }), [])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [toast])
  return (
    <ToastContext value={notify}>
      {children}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-30 flex justify-center px-4 md:bottom-6"
      >
        {toast && (
          <div
            key={toast.key}
            className="bg-ink text-canvas pointer-events-auto flex items-center gap-1 rounded-lg py-1 pr-1 pl-4 text-sm shadow-lg"
          >
            <span className="py-2 pr-2">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                className="min-h-11 px-3 font-bold underline underline-offset-4"
                onClick={() => {
                  void toast.undo?.()
                  setToast(null)
                }}
              >
                Deshacer
              </button>
            )}
            <button
              type="button"
              aria-label="Cerrar aviso"
              className="min-h-11 px-3"
              onClick={() => setToast(null)}
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </ToastContext>
  )
}
