import { createContext, use } from 'react'
import type { Draft } from '../domain/draft'
import type { Transaction } from '../domain/schema'

export interface NewCapture {
  /** Valores con los que abre el formulario. */
  draft?: Partial<Draft>
  /** Ocurrencia recurrente que se está registrando. */
  confirms?: { ruleId: string; scheduledDate: string }
}
export type CaptureTarget = NewCapture | { edit: Transaction }

/** Abre la captura desde cualquier pantalla. */
export const CaptureContext = createContext<(target?: CaptureTarget) => void>(() => undefined)
export const useCapture = () => use(CaptureContext)
