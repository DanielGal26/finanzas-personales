import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import type { Category } from '../../domain/schema'
import { newId, saveCategory, setCategoryArchived } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'

export function CategoriesSection() {
  const { categories } = useFinance()
  const [editing, setEditing] = useState<Category | 'new' | null>(null)
  const group = (kind: Category['kind']) => categories.filter((c) => c.kind === kind && !c.parentId)
  return (
    <section aria-labelledby="categories" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 id="categories">Categorías</h2>
        <button type="button" className="btn btn-quiet" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden /> Nueva
        </button>
      </div>
      {(['expense', 'income'] as const).map((kind) => (
        <details key={kind}>
          <summary className="min-h-11 py-2.5 font-semibold">
            {kind === 'expense' ? 'De gasto' : 'De ingreso'}
          </summary>
          <ul className="divide-line divide-y">
            {group(kind)
              .flatMap((root) => [root, ...categories.filter((c) => c.parentId === root.id)])
              .map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`flex min-h-11 w-full items-center justify-between gap-2 text-left ${c.parentId ? 'pl-6' : ''}`}
                    onClick={() => setEditing(c)}
                  >
                    <span className={c.archivedAt ? 'text-muted' : ''}>
                      {c.name}
                      {c.archivedAt && ' (archivada)'}
                    </span>
                    <Pencil size={15} aria-hidden className="text-muted" />
                    <span className="sr-only">Editar</span>
                  </button>
                </li>
              ))}
          </ul>
        </details>
      ))}
      {editing && (
        <CategoryDialog category={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </section>
  )
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const { categories } = useFinance()
  const notify = useToast()
  const [name, setName] = useState(category?.name ?? '')
  const [kind, setKind] = useState<Category['kind']>(category?.kind ?? 'expense')
  const [parentId, setParentId] = useState(category?.parentId ?? '')
  const [error, setError] = useState('')
  const hasChildren = categories.some((c) => c.parentId === category?.id)
  const parents = categories.filter(
    (c) => c.kind === kind && !c.parentId && c.id !== category?.id && (!c.archivedAt || c.id === parentId),
  )
  const submit = async () => {
    const clean = name.trim()
    const repeated = categories.some(
      (c) =>
        c.id !== category?.id &&
        c.kind === kind &&
        (c.parentId ?? '') === parentId &&
        c.name.toLocaleLowerCase('es-MX') === clean.toLocaleLowerCase('es-MX'),
    )
    if (!clean) return setError('Escribe un nombre.')
    if (repeated) return setError('Ya existe una categoría con ese nombre.')
    await saveCategory({
      id: category?.id ?? newId(),
      name: clean,
      kind,
      parentId: parentId || null,
      archivedAt: category?.archivedAt ?? null,
    })
    notify('Categoría guardada')
    onClose()
  }
  return (
    <Dialog title={category ? 'Editar categoría' : 'Nueva categoría'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Nombre" error={error}>
          {(p) => (
            <input
              {...p}
              data-autofocus
              maxLength={40}
              className="control"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
            />
          )}
        </Field>
        {!category && (
          <Field label="Tipo">
            {(p) => (
              <select
                {...p}
                className="control"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as Category['kind'])
                  setParentId('')
                }}
              >
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
              </select>
            )}
          </Field>
        )}
        <Field
          label="Dentro de"
          hint={hasChildren ? 'Tiene subcategorías, así que debe ser principal.' : undefined}
        >
          {(p) => (
            <select {...p} className="control" disabled={hasChildren} value={parentId} onChange={(e) => setParentId(e.target.value)}>
              <option value="">Ninguna: es principal</option>
              {parents.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="flex gap-2">
          {category && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() =>
                void setCategoryArchived(category.id, !category.archivedAt).then(() => {
                  notify(category.archivedAt ? 'Categoría recuperada' : 'Categoría archivada')
                  onClose()
                })
              }
            >
              {category.archivedAt ? 'Recuperar' : 'Archivar'}
            </button>
          )}
          <button type="submit" className="btn btn-primary flex-1">
            Guardar
          </button>
        </div>
      </form>
    </Dialog>
  )
}
