import { NavLink } from 'react-router'

export function PlanTabs() {
  return (
    <div className="space-y-3">
      <h1>Plan</h1>
      <nav aria-label="Secciones del plan" className="border-line flex border-b">
        {[
          ['/plan', 'Pagos'],
          ['/plan/presupuestos', 'Presupuestos'],
        ].map(([to = '', label]) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              `-mb-px flex min-h-11 items-center border-b-2 px-4 text-sm font-semibold ${
                isActive ? 'border-accent text-accent' : 'text-muted border-transparent'
              }`
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
