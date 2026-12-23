import { CircleCheck, MonitorDown } from 'lucide-react'
import { installApp, usePwa } from '../../pwa'

export function InstallSection() {
  const { install, offline } = usePwa()
  const installed = matchMedia('(display-mode: standalone)').matches
  return (
    <section aria-labelledby="install" className="space-y-3">
      <h2 id="install">Instalar y usar sin internet</h2>
      {offline ? (
        <p className="flex items-center gap-2">
          <CircleCheck size={18} aria-hidden className="text-positive shrink-0" /> Lista para abrir sin internet.
        </p>
      ) : (
        <p>Aún no está lista para abrir sin internet. Requiere una dirección HTTPS y terminar la primera carga.</p>
      )}
      {install && (
        <button type="button" className="btn btn-quiet" onClick={() => void installApp()}>
          <MonitorDown size={16} aria-hidden /> Instalar app
        </button>
      )}
      {!installed && !install && (
        <p className="text-muted text-sm">
          Para instalarla en iPhone: Compartir → Agregar a inicio. En Android: menú del navegador → Instalar app.
        </p>
      )}
      {!installed && (
        <p className="text-muted text-sm">
          En iPhone, la app instalada guarda sus datos aparte de Safari. Instálala antes de capturar o pasa tus
          datos con un respaldo.
        </p>
      )}
    </section>
  )
}
