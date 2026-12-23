import type { Category } from '../../domain/schema'
import { useFinance } from '../data'
import { NO_CATEGORY } from '../labels'

interface Props {
  id?: string
  'aria-label'?: string
  kind: Category['kind']
  value: string
  onChange: (id: string) => void
  emptyLabel?: string
}

/** Categorías activas con sus subcategorías; conserva la actual aunque esté archivada. */
export function CategorySelect({ kind, value, onChange, emptyLabel = NO_CATEGORY, ...rest }: Props) {
  const { categories } = useFinance()
  const visible = categories.filter((c) => c.kind === kind && (!c.archivedAt || c.id === value))
  const roots = visible.filter((c) => !c.parentId || !visible.some((p) => p.id === c.parentId))
  return (
    <select {...rest} className="control" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {roots.flatMap((root) => [
        <option key={root.id} value={root.id}>
          {root.name}
        </option>,
        ...visible
          .filter((c) => c.parentId === root.id)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {root.name} › {c.name}
            </option>
          )),
      ])}
    </select>
  )
}
