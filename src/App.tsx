import { ArrowLeftRight, CalendarDays, ChartColumn, House, Plus, Settings, Wallet } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { NavLink, Route, Routes, useLocation } from 'react-router'
import { AccountPage } from './features/accounts/AccountPage'
import { AccountsPage } from './features/accounts/AccountsPage'
import { CaptureContext, type CaptureTarget } from './features/capture'
import { useFinance } from './features/data'
import { ImportPage } from './features/exchange/ImportPage'
import { HomePage } from './features/home/HomePage'
import { ReportsPage } from './features/reports/ReportsPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { DemoBanner } from './features/settings/DemoSection'
import { DebtsPage } from './features/plan/DebtsPage'
import { GoalsPage } from './features/plan/GoalsPage'
import { ProjectionPage } from './features/plan/ProjectionPage'
import { IncomePage } from './features/plan/IncomePage'
import { BudgetsPage } from './features/plan/BudgetsPage'
import { PaymentsPage } from './features/plan/PaymentsPage'
import { TransactionDialog } from './features/transactions/TransactionDialog'
import { TransactionsPage } from './features/transactions/TransactionsPage'
import { activateUpdate, usePwa } from './pwa'

interface NavLinkItem {
  to: string
  label: string
  icon: typeof House
  desktopOnly?: boolean
}
const LINKS: NavLinkItem[] = [
  { to: '/', label: 'Inicio', icon: House },
  { to: '/movimientos', label: 'Movimientos', icon: ArrowLeftRight },
  { to: '/plan', label: 'Plan', icon: CalendarDays },
  { to: '/cuentas', label: 'Cuentas', icon: Wallet },
  // En celular se abren desde Inicio.
  { to: '/reportes', label: 'Reportes', icon: ChartColumn, desktopOnly: true },
  { to: '/ajustes', label: 'Ajustes', icon: Settings, desktopOnly: true },
]

function NavItem({ to, label, icon: Icon, desktopOnly }: NavLinkItem) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        `${desktopOnly ? 'hidden md:flex' : 'flex'} min-h-14 flex-1 flex-col items-center justify-center gap-0.5 border-t-2 text-xs font-semibold md:min-h-11 md:flex-none md:flex-row md:justify-start md:gap-3 md:rounded-lg md:border-0 md:px-3 md:text-sm ${
          isActive ? 'border-accent text-accent md:bg-tint' : 'text-muted border-transparent'
        }`
      }
    >
      <Icon size={20} aria-hidden />
      {label}
    </NavLink>
  )
}

function UpdateBanner() {
  const { update } = usePwa()
  if (!update) return null
  return (
    <div role="status" className="bg-tint mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-2 text-sm">
      <span>Hay una versión nueva de la app.</span>
      <button type="button" className="link min-h-11" onClick={activateUpdate}>
        Actualizar ahora
      </button>
    </div>
  )
}

export function App() {
  const { accounts } = useFinance()
  const [target, setTarget] = useState<CaptureTarget | null>(null)
  const open = useCallback((next?: CaptureTarget) => setTarget(next ?? {}), [])
  const { pathname } = useLocation()
  useEffect(() => {
    // Con llaves: scrollTo puede devolver una promesa y React la tomaría como limpieza.
    window.scrollTo(0, 0)
  }, [pathname])
  const canCapture = accounts.some((a) => !a.archivedAt)

  return (
    <CaptureContext value={open}>
      <div className="md:grid md:min-h-dvh md:grid-cols-[14rem_minmax(0,1fr)]">
        <nav
          aria-label="Principal"
          className="bg-surface border-line fixed inset-x-0 bottom-0 z-20 flex border-t pb-[env(safe-area-inset-bottom)] md:sticky md:inset-auto md:top-0 md:h-dvh md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-4"
        >
          <p className="hidden px-3 py-4 text-lg font-bold tracking-tight md:block">
            Finanzas personales
          </p>
          {LINKS.slice(0, 2).map((link) => (
            <NavItem key={link.to} {...link} />
          ))}
          <button
            type="button"
            onClick={() => open()}
            disabled={!canCapture}
            title={canCapture ? undefined : 'Primero crea una cuenta'}
            className="bg-accent text-on-accent mx-1 my-1.5 flex w-14 items-center justify-center rounded-xl md:order-last md:mx-0 md:mt-4 md:min-h-12 md:w-full md:gap-2 md:text-sm md:font-semibold"
          >
            <Plus size={24} aria-hidden />
            <span className="sr-only md:not-sr-only">Registrar</span>
          </button>
          {LINKS.slice(2).map((link) => (
            <NavItem key={link.to} {...link} />
          ))}
        </nav>
        <main className="mx-auto w-full max-w-5xl px-4 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-10 md:py-8">
          <UpdateBanner />
          <DemoBanner />
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/movimientos" element={<TransactionsPage />} />
            <Route path="/cuentas" element={<AccountsPage />} />
            <Route path="/cuentas/:id" element={<AccountPage />} />
            <Route path="/plan" element={<PaymentsPage />} />
            <Route path="/plan/presupuestos" element={<BudgetsPage />} />
            <Route path="/plan/ingresos" element={<IncomePage />} />
            <Route path="/plan/metas" element={<GoalsPage />} />
            <Route path="/plan/deudas" element={<DebtsPage />} />
            <Route path="/plan/proyeccion" element={<ProjectionPage />} />
            <Route path="/reportes" element={<ReportsPage />} />
            <Route path="/ajustes" element={<SettingsPage />} />
            <Route path="/ajustes/importar" element={<ImportPage />} />
            <Route
              path="*"
              element={
                <p>
                  Esta página no existe.{' '}
                  <NavLink className="link" to="/">
                    Ir a Inicio
                  </NavLink>
                </p>
              }
            />
          </Routes>
        </main>
      </div>
      {target && <TransactionDialog target={target} onClose={() => setTarget(null)} />}
    </CaptureContext>
  )
}
