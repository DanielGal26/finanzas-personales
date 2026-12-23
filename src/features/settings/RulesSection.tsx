import { Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { suggestCategory } from '../../domain/rules'
import { isCategorized, type Category, type CategoryRule } from '../../domain/schema'
import { normalize } from '../../domain/text'
import { deleteCategoryRule, newId, saveCategoryRule, setCategory } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { count } from '../labels'
import { CategorySelect } from '../transactions/CategorySelect'

export function RulesSection() {
  const { categoryRules, categories, categoryById, transactions } = useFinance()
  const notify = useToast()
  const [editing, setEditing] = useState<CategoryRule | 'new' | null>(null)

  // Movimientos sin categoría que alguna regla reconoce, agrupados por categoría.
  const pending = new Map<string, string[]>()
  for (const tx of transactions) {
    if (!isCategorized(tx) || tx.splits.length > 1 || tx.splits[0]?.categoryId) continue
    const id = suggestCategory(tx.payee, tx.kind === 'income' ? 'income' : 'expense', categoryRules, categories)
    if (id) pending.set(id, [...(pending.get(id) ?? []), tx.id])
  }
  const total = [...pending.values()].reduce((sum, ids) => sum + ids.length, 0)
  const apply = async () => {
    for (const [categoryId, ids] of pending) await setCategory(ids, categoryId)
    notify(`Categoría asignada a ${count(total, 'movimiento', 'movimientos')}`)
  }

  return (
    <section aria-labelledby="rules" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 id="rules">Reglas de categoría</h2>
        <button type="button" className="btn btn-quiet" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden /> Nueva regla
        </button>
      </div>
      <p>Asignan la categoría según el comercio, al registrar y al importar. Por ejemplo, “OXXO” → Tienda.</p>
      {categoryRules.length > 0 && (
        <ul className="divide-line divide-y">
          {categoryRules.map((rule) => (
            <li key={rule.id}>
              <button
                type="button"
                className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
                onClick={() => setEditing(rule)}
              >
                <span className="min-w-0 break-words">
                  “{rule.text}” → <strong>{categoryById.get(rule.categoryId)?.name}</strong>
                  {categoryById.get(rule.categoryId)?.archivedAt && ' (archivada, no se aplica)'}
                </span>
                <Pencil size={15} aria-hidden className="text-muted shrink-0" />
                <span className="sr-only">Editar</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {total > 0 && (
        <button type="button" className="btn btn-quiet" onClick={() => void apply()}>
          Aplicar a {count(total, 'movimiento sin categoría', 'movimientos sin categoría')}
        </button>
      )}
      {editing && <RuleDialog rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

function RuleDialog({ rule, onClose }: { rule: CategoryRule | null; onClose: () => void }) {
  const { categoryRules, categoryById } = useFinance()
  const notify = useToast()
  const [text, setText] = useState(rule?.text ?? '')
  const [kind, setKind] = useState<Category['kind']>(categoryById.get(rule?.categoryId ?? '')?.kind ?? 'expense')
  const [categoryId, setCategoryId] = useState(rule?.categoryId ?? '')
  const [errors, setErrors] = useState<{ text?: string; category?: string }>({})
  const submit = async () => {
    const clean = text.trim()
    const next: typeof errors = {}
    if (clean.length < 2) next.text = 'Escribe al menos 2 letras del comercio.'
    else if (
      categoryRules.some(
        (r) =>
          r.id !== rule?.id &&
          normalize(r.text) === normalize(clean) &&
          categoryById.get(r.categoryId)?.kind === kind,
      )
    )
      next.text = 'Ya hay una regla con ese texto.'
    if (!categoryId) next.category = 'Elige una categoría.'
    setErrors(next)
    if (Object.keys(next).length) return
    await saveCategoryRule({
      id: rule?.id ?? newId(),
      text: clean,
      categoryId,
      createdAt: rule?.createdAt ?? new Date().toISOString(),
    })
    notify('Regla guardada')
    onClose()
  }
  return (
    <Dialog title={rule ? 'Editar regla' : 'Nueva regla'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Si el comercio contiene" error={errors.text} hint="No distingue mayúsculas ni acentos.">
          {(p) => (
            <input {...p} data-autofocus maxLength={60} className="control" value={text} onChange={(e) => setText(e.target.value)} />
          )}
        </Field>
        <Field label="Aplicar a">
          {(p) => (
            <select
              {...p}
              className="control"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Category['kind'])
                setCategoryId('')
              }}
            >
              <option value="expense">Gastos y reembolsos</option>
              <option value="income">Ingresos</option>
            </select>
          )}
        </Field>
        <Field label="Usar la categoría" error={errors.category}>
          {(p) => <CategorySelect id={p.id} kind={kind} value={categoryId} onChange={setCategoryId} emptyLabel="Elegir…" />}
        </Field>
        <div className="flex gap-2">
          {rule && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void deleteCategoryRule(rule.id).then(() => {
                  notify('Regla eliminada', () => saveCategoryRule(rule))
                  onClose()
                })
              }
            >
              Eliminar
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
