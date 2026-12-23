import { useSyncExternalStore } from 'react'

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>
}
interface PwaState {
  /** El navegador ofrece instalar la app. */
  install: InstallPrompt | null
  /** Versión nueva descargada, en espera de activarse. */
  update: ServiceWorker | null
  /** Todos los archivos ya están guardados en el dispositivo. */
  offline: boolean
}

let state: PwaState = { install: null, update: null, offline: false }
const listeners = new Set<() => void>()
const change = (next: Partial<PwaState>) => {
  state = { ...state, ...next }
  listeners.forEach((notify) => notify())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const usePwa = () => useSyncExternalStore(subscribe, () => state)

export async function installApp() {
  await state.install?.prompt()
  change({ install: null })
}
export const activateUpdate = () => state.update?.postMessage('activate')

/** Pide al navegador no borrar los datos cuando falte espacio. */
export const keepStorage = () => {
  if ('storage' in navigator && 'persist' in navigator.storage) void navigator.storage.persist().catch(() => false)
}

export function startPwa() {
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    change({ install: event as InstallPrompt })
  })
  addEventListener('appinstalled', () => change({ install: null }))
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const workers = navigator.serviceWorker
  // La primera instalación toma el control sin recargar; una actualización sí recarga.
  let controlled = !!workers.controller
  workers.addEventListener('controllerchange', () => {
    if (controlled) location.reload()
    controlled = true
  })
  void workers.ready.then(() => change({ offline: true }))
  workers.register('./sw.js').then(
    (registration) => {
      const check = (worker: ServiceWorker | null) => {
        if (worker?.state === 'installed' && workers.controller) change({ update: worker })
      }
      check(registration.waiting)
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        worker?.addEventListener('statechange', () => check(worker))
      })
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update().catch(() => undefined)
      })
    },
    // Sin service worker la app funciona igual, pero necesita internet para abrir.
    (error: unknown) => console.warn('No se pudo preparar el uso sin internet', error),
  )
}
