import { Download, FileUp, ListFilter, Search, SquareCheck, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { exportCsv } from '../../domain/csv'
import { formatDay } from '../../domain/dates'
import { formatMoney } from '../../domain/money'
import { byNewest, filterTransactions, summarize, type Filters } from '../../domain/reports'
import type { Transaction, TransactionKind } from '../../domain/schema'
import { addTag, deleteTransactions, restoreTransactions, setCategory } from '../../db/repo'
import { downloadFile } from '../../ui/download'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useCapture } from '../capture'
import { useFinance } from '../data'
import { count, KINDS, NO_CATEGORY } from '../labels'
import { CategorySelect } from './CategorySelect'
import { TransactionRow } from './TransactionRow'

const PAGE = 100
const KEYS = ['kind', 'accountId', 'categoryId', 'tagId', 'from', 'to', 'scope'] as const

export function TransactionsPage() {
  const { transactions, accounts, categories, tags, today, categoryById } = useFinance()
  const [params, setParams] = useSearchParams()
  const [limit, setLimit] = useState(PAGE)
  const [selection, setSelection] = useState<Set<string> | null>(null)
  const openCapture = useCapture()

  const filters = useMemo<Filters>(() => {
    const value = (key: string) => params.get(key) || undefined
    const scope = value('scope')
    const kind = value('kind')
    return {
      ...(value('text') ? { text: value('text') as string } : {}),
      ...(kind && kind in KINDS ? { kind: kind as TransactionKind } : {}),
      ...(value('accountId') ? { accountId: value('accountId') as string } : {}),
      ...(value('categoryId') ? { categoryId: value('categoryId') as string } : {}),
      ...(value('tagId') ? { tagId: value('tagId') as string } : {}),
      ...(value('from') ? { from: value('from') as string } : {}),
      ...(value('to') ? { to: value('to') as string } : {}),
      ...(scope === 'money' || scope === 'vouchers' ? { scope } : {}),
    }
  }, [params])
  const active = KEYS.filter((key) => filters[key]).length
  const [showFilters, setShowFilters] = useState(active > 0)

  const setFilter = (key: string, value: string) => {
    setLimit(PAGE)
    setSelection((s) => s && new Set())
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  }

  const found = useMemo(
    () => filterTransactions(transactions, filters, { accounts, categories, tags }).sort(byNewest),
    [transactions, filters, accounts, categories, tags],
  )
  const totals = useMemo(() => {
    const summary = summarize(found, accounts)
    if (filters.categoryId) {
      const wanted = filters.categoryId === 'none' ? null : filters.categoryId
      const amount = summary.byCategory
        .filter(
          (c) =>
            c.categoryId === wanted ||
            (c.categoryId && categoryById.get(c.categoryId)?.parentId === wanted),
        )
        .reduce((sum, c) => sum + c.amountMinor, 0)
      if (categoryById.get(filters.categoryId)?.kind === 'income')
        return `Ingresos ${formatMoney(summary.money.incomeMinor + summary.vouchers.incomeMinor)}`
      return `Gasto en la categoría ${formatMoney(amount)}${filters.scope ? '' : ', sin vales'}`
    }
    const vouchers = filters.scope === 'vouchers'
    const flow = vouchers ? summary.vouchers : summary.money
    return `Ingresos ${formatMoney(flow.incomeMinor)} · Gastos ${formatMoney(flow.expenseMinor)}${
      vouchers ? ' en vales' : summary.vouchers.expenseMinor ? ', sin vales' : ''
    }`
  }, [found, accounts, filters, categoryById])

  const days: { date: string; items: Transaction[] }[] = []
  for (const tx of found.slice(0, limit)) {
    const last = days.at(-1)
    if (last?.date === tx.date) last.items.push(tx)
    else days.push({ date: tx.date, items: [tx] })
  }
  const toggle = (id: string) =>
    setSelection((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1>Movimientos</h1>
        {transactions.length > 0 && (
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => setSelection(selection ? null : new Set())}
          >
            {selection ? <X size={16} aria-hidden /> : <SquareCheck size={16} aria-hidden />}
            {selection ? 'Cancelar' : 'Seleccionar'}
          </button>
        )}
      </div>

      {transactions.length === 0 ? (
        <div className="space-y-3 py-10 text-center">
          <p className="font-semibold">Aún no hay movimientos</p>
          <p className="text-muted">Aquí verás cada gasto, ingreso y transferencia.</p>
          {accounts.some((a) => !a.archivedAt) && (
            <button type="button" className="btn btn-primary" onClick={() => openCapture()}>
              Registrar el primero
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={18} aria-hidden className="text-muted absolute top-3.5 left-3" />
              <input
                type="search"
                aria-label="Buscar movimientos"
                placeholder="Comercio, nota, cuenta…"
                className="control pl-10"
                value={params.get('text') ?? ''}
                onChange={(e) => setFilter('text', e.target.value)}
              />
            </div>
            <button
              type="button"
              className="btn btn-quiet"
              aria-expanded={showFilters}
              onClick={() => setShowFilters(!showFilters)}
            >
              <ListFilter size={16} aria-hidden />
              Filtros{active > 0 && ` (${active})`}
            </button>
          </div>

          {showFilters && (
            <div className="border-line grid grid-cols-2 gap-3 border-y py-4 md:grid-cols-4">
              <Field label="Tipo">
                {(p) => (
                  <select {...p} className="control" value={filters.kind ?? ''} onChange={(e) => setFilter('kind', e.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(KINDS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Cuenta">
                {(p) => (
                  <select {...p} className="control" value={filters.accountId ?? ''} onChange={(e) => setFilter('accountId', e.target.value)}>
                    <option value="">Todas</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Categoría">
                {(p) => (
                  <select {...p} className="control" value={filters.categoryId ?? ''} onChange={(e) => setFilter('categoryId', e.target.value)}>
                    <option value="">Todas</option>
                    <option value="none">{NO_CATEGORY}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Etiqueta">
                {(p) => (
                  <select {...p} className="control" value={filters.tagId ?? ''} onChange={(e) => setFilter('tagId', e.target.value)}>
                    <option value="">Todas</option>
                    {tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Desde">
                {(p) => <input {...p} type="date" className="control" value={filters.from ?? ''} onChange={(e) => setFilter('from', e.target.value)} />}
              </Field>
              <Field label="Hasta">
                {(p) => <input {...p} type="date" className="control" value={filters.to ?? ''} onChange={(e) => setFilter('to', e.target.value)} />}
              </Field>
              <Field label="Dinero o vales">
                {(p) => (
                  <select {...p} className="control" value={filters.scope ?? ''} onChange={(e) => setFilter('scope', e.target.value)}>
                    <option value="">Ambos</option>
                    <option value="money">Sin vales</option>
                    <option value="vouchers">Solo vales</option>
                  </select>
                )}
              </Field>
              <button
                type="button"
                className="btn btn-quiet self-end"
                onClick={() => setParams({}, { replace: true })}
              >
                Quitar filtros
              </button>
            </div>
          )}

          <p className="text-muted text-sm" role="status">
            {count(found.length, 'movimiento', 'movimientos')} · {totals}
          </p>
          <div className="flex flex-wrap gap-x-5">
            <button
              type="button"
              className="link inline-flex min-h-11 items-center gap-1.5 text-sm"
              disabled={found.length === 0}
              onClick={() =>
                downloadFile(`finanzas-movimientos-${today}.csv`, exportCsv(found, { accounts, categories, tags }), 'text/csv;charset=utf-8')
              }
            >
              <Download size={16} aria-hidden /> Exportar CSV
            </button>
            <Link to="/ajustes/importar" className="link inline-flex min-h-11 items-center gap-1.5 text-sm">
              <FileUp size={16} aria-hidden /> Importar CSV
            </Link>
          </div>
          {found.length === 0 && (
            <p className="py-8 text-center">Nada coincide con tu búsqueda. Prueba con menos filtros.</p>
          )}

          {days.map((day) => (
            <section key={day.date} aria-label={formatDay(day.date, today)}>
              <h2 className="text-muted mb-1 text-sm first-letter:uppercase">{formatDay(day.date, today)}</h2>
              <ul className="bg-surface border-line divide-line divide-y rounded-lg border">
                {day.items.map((tx) => (
                  <li key={tx.id}>
                    {selection ? (
                      <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
                        <input
                          type="checkbox"
                          className="accent-accent size-5 shrink-0"
                          checked={selection.has(tx.id)}
                          onChange={() => toggle(tx.id)}
                        />
                        <TransactionRow tx={tx} />
                      </label>
                    ) : (
                      <button
                        type="button"
                        className="flex min-h-14 w-full items-center px-3 py-2"
                        onClick={() => openCapture({ edit: tx })}
                      >
                        <TransactionRow tx={tx} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {found.length > limit && (
            <button type="button" className="btn btn-quiet w-full" onClick={() => setLimit(limit + PAGE)}>
              Mostrar más ({found.length - limit})
            </button>
          )}
        </>
      )}
      {selection && (
        <BulkBar
          ids={[...selection]}
          onSelectAll={() => setSelection(new Set(found.map((tx) => tx.id)))}
          onDone={() => setSelection(null)}
        />
      )}
    </div>
  )
}

function BulkBar({ ids, onSelectAll, onDone }: { ids: string[]; onSelectAll: () => void; onDone: () => void }) {
  const notify = useToast()
  const [panel, setPanel] = useState<'category' | 'tag' | null>(null)
  const none = ids.length === 0
  return (
    <div className="bg-surface border-line sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-lg border p-2 shadow-lg md:bottom-4">
      <span className="px-2 text-sm font-semibold">{count(ids.length, 'elegido', 'elegidos')}</span>
      <button type="button" className="btn btn-quiet" onClick={onSelectAll}>
        Todos
      </button>
      <button type="button" className="btn btn-quiet" disabled={none} onClick={() => setPanel('category')}>
        Categoría
      </button>
      <button type="button" className="btn btn-quiet" disabled={none} onClick={() => setPanel('tag')}>
        Etiqueta
      </button>
      <button
        type="button"
        className="btn btn-danger"
        disabled={none}
        onClick={() =>
          void deleteTransactions(ids).then(() => {
            onDone()
            notify(count(ids.length, 'movimiento borrado', 'movimientos borrados'), () =>
              restoreTransactions(ids),
            )
          })
        }
      >
        Borrar
      </button>
      {panel && <BulkDialog panel={panel} ids={ids} onClose={() => setPanel(null)} onDone={onDone} />}
    </div>
  )
}

function BulkDialog({
  panel,
  ids,
  onClose,
  onDone,
}: {
  panel: 'category' | 'tag'
  ids: string[]
  onClose: () => void
  onDone: () => void
}) {
  const notify = useToast()
  const [kind, setKind] = useState<'expense' | 'income'>('expense')
  const [value, setValue] = useState('')
  const [error, setError] = useState('')
  const apply = async () => {
    if (!value.trim()) {
      setError(panel === 'tag' ? 'Escribe una etiqueta.' : 'Elige una categoría.')
      return
    }
    if (panel === 'tag') {
      await addTag(ids, value)
      notify(`Etiqueta agregada a ${count(ids.length, 'movimiento', 'movimientos')}`)
    } else {
      const changed = await setCategory(ids, value)
      const skipped = ids.length - changed
      notify(
        `Categoría cambiada en ${count(changed, 'movimiento', 'movimientos')}` +
          (skipped ? `; ${skipped} sin cambio por ser de otro tipo o estar divididos` : ''),
      )
    }
    onDone()
  }
  return (
    <Dialog title={panel === 'tag' ? 'Agregar etiqueta' : 'Cambiar categoría'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void apply()
        }}
      >
        {panel === 'tag' ? (
          <Field label="Etiqueta" error={error}>
            {(p) => (
              <input {...p} data-autofocus maxLength={30} className="control" value={value} onChange={(e) => setValue(e.target.value)} />
            )}
          </Field>
        ) : (
          <>
            <Field label="Aplicar a">
              {(p) => (
                <select
                  {...p}
                  className="control"
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value as typeof kind)
                    setValue('')
                  }}
                >
                  <option value="expense">Gastos y reembolsos</option>
                  <option value="income">Ingresos</option>
                </select>
              )}
            </Field>
            <Field label="Nueva categoría" error={error}>
              {(p) => <CategorySelect id={p.id} kind={kind} value={value} onChange={setValue} emptyLabel="Elegir…" />}
            </Field>
          </>
        )}
        <button type="submit" className="btn btn-primary w-full">
          Aplicar a {count(ids.length, 'movimiento', 'movimientos')}
        </button>
      </form>
    </Dialog>
  )
}
