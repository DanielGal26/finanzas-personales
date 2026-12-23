import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router'

export function PlanTabs() {
  const nav = useRef<HTMLElement>(null)
  // En celular no caben todas: deja a la vista la sección abierta.
  useEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>('[aria-current]')
    if (nav.current && active) nav.current.scrollLeft = active.offsetLeft - 48
  }, [])
  return (
    <div className="space-y-3">
      <h1>Plan</h1>
      <nav
        ref={nav}
        aria-label="Secciones del plan"
        className="border-line relative -mx-4 flex overflow-x-auto border-b px-4 md:mx-0 md:px-0"
      >
        {[
          ['/plan', 'Pagos'],
          ['/plan/presupuestos', 'Presupuestos'],
          ['/plan/ingresos', 'Ingresos'],
          ['/plan/metas', 'Metas'],
          ['/plan/deudas', 'Deudas'],
          ['/plan/proyeccion', 'Proyección'],
        ].map(([to = '', label]) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              `flex min-h-11 shrink-0 items-center border-b-2 px-4 text-sm font-semibold ${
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
