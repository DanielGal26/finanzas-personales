import { createContext, use } from 'react'
import type { DraftKind } from '../domain/draft'
import type { Transaction } from '../domain/schema'

export type CaptureTarget = { kind?: DraftKind; accountId?: string } | { edit: Transaction }

/** Abre la captura desde cualquier pantalla. */
export const CaptureContext = createContext<(target?: CaptureTarget) => void>(() => undefined)
export const useCapture = () => use(CaptureContext)
