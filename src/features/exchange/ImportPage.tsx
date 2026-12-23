import { ArrowLeft, CircleAlert, FileUp, TriangleAlert } from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { accountBalance } from '../../domain/balances'
import {
  decodeText,
  findDuplicates,
  guessMapping,
  MAX_ROWS,
  readCsv,
  readRows,
  type CsvRow,
  type CsvTable,
} from '../../domain/csv'
import { formatDay, toLocalDate } from '../../domain/dates'
import { buildTransaction, emptyDraft, type DraftKind } from '../../domain/draft'
import { formatMoney, minorToText, rateToText } from '../../domain/money'
import { suggestCategory } from '../../domain/rules'
import { isDebt, type Account, type Category, type CsvMapping, type ImportBatch, type Transaction } from '../../domain/schema'
import { maskCardNumbers, normalize } from '../../domain/text'
import { newId, restoreTransactions, saveImport, undoImport } from '../../db/repo'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { count } from '../labels'
import { CategorySelect } from '../transactions/CategorySelect'

const MAX_BYTES = 5_000_000
const PAGE = 50

/** Qué es una fila: gasto, ingreso, reembolso, "transfer:cuenta" o "" si falta decidir. */
type What = 'expense' | 'income' | 'refund' | '' | `transfer:${string}`
interface Choice {
  include?: boolean
  what?: What
  categoryId?: string
}
interface PreviewRow extends CsvRow {
  include: boolean
  what: What
  categoryId: string
  duplicate: Transaction | undefined
}

const kindOf = (what: What): Category['kind'] => (what === 'income' ? 'income' : 'expense')

export function ImportPage() {
  const { accounts } = useFinance()
  const active = accounts.filter((a) => !a.archivedAt)
  const [accountId, setAccountId] = useState('')
  const [file, setFile] = useState<{ key: string; name: string; table: CsvTable } | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const account = active.find((a) => a.id === accountId)

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return
    setError('')
    setFile(null)
    if (chosen.size > MAX_BYTES) return setError('El archivo pesa más de 5 MB. Descarga un periodo más corto.')
    const table = readCsv(decodeText(await chosen.arrayBuffer()))
    if (!table)
      return setError('No encontré movimientos. Debe ser un CSV con fecha y monto; si es de Excel, guárdalo primero como CSV.')
    if (table.rows.length > MAX_ROWS)
      return setError(`Tiene más de ${MAX_ROWS.toLocaleString('es-MX')} filas. Divídelo en periodos más cortos.`)
    setFile({ key: newId(), name: maskCardNumbers(chosen.name).slice(0, 120), table })
  }

  return (
    <div className="space-y-6">
      <div>
        <Link to="/ajustes" className="link inline-flex min-h-11 items-center gap-1 text-sm">
          <ArrowLeft size={16} aria-hidden /> Ajustes
        </Link>
        <h1>Importar CSV</h1>
      </div>
      {active.length === 0 ? (
        <p>
          Primero{' '}
          <Link className="link" to="/cuentas">
            crea la cuenta
          </Link>{' '}
          a la que pertenece el archivo.
        </p>
      ) : (
        <section aria-label="Archivo" className="max-w-xl space-y-4">
          <p>Descarga los movimientos de tu banco en CSV. El archivo se lee aquí y no sale de tu dispositivo.</p>
          <Field label="¿De qué cuenta es?">
            {(p) => (
              <select {...p} className="control" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Elegir…</option>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.currency === 'USD' ? ' (USD)' : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <button type="button" className="btn btn-primary" disabled={!account} onClick={() => input.current?.click()}>
            <FileUp size={16} aria-hidden /> {file ? 'Cambiar archivo' : 'Elegir archivo'}
          </button>
          <input
            ref={input}
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            aria-label="Archivo CSV"
            className="hidden"
            onChange={(e) => {
              void choose(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {error && (
            <p role="alert" className="text-danger flex gap-2">
              <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0" /> {error}
            </p>
          )}
        </section>
      )}
      {account && file && <Review key={`${file.key}:${account.id}`} account={account} name={file.name} table={file.table} />}
      {!file && <History />}
    </div>
  )
}

function Review({ account, name, table }: { account: Account; name: string; table: CsvTable }) {
  const { accounts, categories, categoryRules, transactions, imports, rate, today } = useFinance()
  const notify = useToast()
  const navigate = useNavigate()
  const saving = useRef(false)
  const [mapping, setMapping] = useState<CsvMapping>(() => {
    const known = imports.find(
      (b) => b.accountId === account.id && JSON.stringify(b.mapping.headers) === JSON.stringify(table.headers),
    )
    return known?.mapping ?? guessMapping(table, isDebt(account.type))
  })
  const [choices, setChoices] = useState<Record<number, Choice>>({})
  const [rateText, setRateText] = useState(rate ? rateToText(rate.rateMicros) : '')
  const [limit, setLimit] = useState(PAGE)
  const [failure, setFailure] = useState('')

  const { rows: read, problems } = useMemo(() => readRows(table, mapping), [table, mapping])
  const duplicates = useMemo(() => findDuplicates(read, account.id, transactions), [read, account.id, transactions])
  const categoryByName = useMemo(
    () => new Map(categories.filter((c) => !c.archivedAt).map((c) => [`${c.kind}:${normalize(c.name)}`, c.id])),
    [categories],
  )
  const rows = read.map((row): PreviewRow => {
    const choice = choices[row.index] ?? {}
    // Un abono a una deuda puede ser pago o reembolso: no se adivina.
    const what = choice.what ?? (row.amountMinor < 0 ? 'expense' : isDebt(account.type) ? '' : 'income')
    const kind = kindOf(what)
    const duplicate = duplicates.get(row.index)
    return {
      ...row,
      duplicate,
      include: choice.include ?? !duplicate,
      what,
      categoryId:
        choice.categoryId ??
        categoryByName.get(`${kind}:${normalize(row.categoryName)}`) ??
        suggestCategory(row.payee, kind, categoryRules, categories) ??
        '',
    }
  })
  const chosen = rows.filter((r) => r.include)
  const undecided = chosen.filter((r) => !r.what)
  const sum = (test: (r: PreviewRow) => boolean) => chosen.filter(test).reduce((total, r) => total + r.amountMinor, 0)
  const before = accountBalance(account, transactions, today)
  const older = chosen.filter((r) => r.date < account.openingDate).length
  const after = before + sum((r) => r.date >= account.openingDate && r.date <= today)
  const partners = accounts.filter((a) => a.id !== account.id && !a.archivedAt && a.currency === account.currency)

  const choose = (index: number, change: Choice) =>
    setChoices((all) => ({ ...all, [index]: { ...all[index], ...change } }))
  const remap = (change: Partial<CsvMapping>) => {
    setMapping((m) => ({ ...m, ...change }))
    setChoices({})
    setFailure('')
  }

  const submit = async () => {
    if (saving.current) return
    setFailure('')
    const missing = undecided[0]
    if (missing)
      return setFailure(
        `Indica qué ${undecided.length === 1 ? 'es el abono marcado' : `son los ${undecided.length} abonos marcados`} con “Elegir…”, empezando por ${missing.payee || formatMoney(missing.amountMinor)}.`,
      )
    const now = new Date().toISOString()
    const batchId = newId()
    const built: Transaction[] = []
    for (const row of chosen) {
      const other = row.what.startsWith('transfer:') ? row.what.slice('transfer:'.length) : null
      const leaves = row.amountMinor < 0
      const result = buildTransaction(
        {
          ...emptyDraft(row.date, other && !leaves ? other : account.id),
          kind: other ? 'transfer' : (row.what as DraftKind),
          toAccountId: other ? (leaves ? other : account.id) : '',
          amountText: minorToText(Math.abs(row.amountMinor)),
          currency: account.currency,
          rateText,
          payee: row.payee,
          note: row.note,
          splits: [{ categoryId: row.categoryId, amountText: '' }],
        },
        { accounts, categories, now },
        { id: newId(), tagIds: [], importId: batchId },
      )
      if (!result.ok) return setFailure(`${row.payee || row.date}: ${Object.values(result.errors)[0]}`)
      built.push(result.value)
    }
    saving.current = true
    const batch: ImportBatch = { id: batchId, fileName: name, accountId: account.id, mapping, createdAt: now }
    try {
      await saveImport(batch, built)
    } catch (error) {
      console.error(error)
      saving.current = false
      return setFailure('No se pudo guardar en este dispositivo. No se importó nada; revisa el espacio disponible.')
    }
    notify(`${count(built.length, 'movimiento importado', 'movimientos importados')}`, () => undoImport(batchId))
    void navigate(`/movimientos?accountId=${account.id}`)
  }

  return (
    <>
      <MappingForm account={account} table={table} mapping={mapping} onChange={remap} />
      {account.currency === 'USD' && (
        <Field className="max-w-xl" label="Pesos por 1 dólar" hint="Queda guardado en cada movimiento de este archivo.">
          {(p) => (
            <input {...p} inputMode="decimal" autoComplete="off" className="control" value={rateText} onChange={(e) => setRateText(e.target.value)} />
          )}
        </Field>
      )}

      <section aria-labelledby="preview" className="space-y-4">
        <h2 id="preview">Vista previa</h2>
        {rows.length === 0 ? (
          <p>Con estas columnas no se reconoce ninguna fila. Revisa la fecha y el monto.</p>
        ) : (
          <dl className="border-line grid grid-cols-2 gap-x-4 gap-y-3 border-y py-3 md:grid-cols-4">
            {(
              [
                ['Por importar', `${chosen.length} de ${rows.length}`],
                ['Salidas', formatMoney(sum((r) => r.amountMinor < 0), account.currency)],
                ['Entradas', formatMoney(sum((r) => r.amountMinor > 0), account.currency)],
                [`Saldo de ${account.name}`, formatMoney(after, account.currency)],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted text-sm">{label}</dt>
                <dd className="font-bold">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {duplicates.size > 0 && (
          <p className="flex gap-2">
            <TriangleAlert size={18} aria-hidden className="text-warn mt-0.5 shrink-0" />
            <span>
              {count(duplicates.size, 'fila parece ya registrada', 'filas parecen ya registradas')}: mismo monto y fecha
              cercana. No se importan, salvo que las marques.
            </span>
          </p>
        )}
        {older > 0 && (
          <p className="text-muted text-sm">
            {count(older, 'movimiento es anterior', 'movimientos son anteriores')} al saldo inicial de la cuenta: cuentan
            en reportes, pero no cambian el saldo.
          </p>
        )}
        {problems.length > 0 && (
          <details>
            <summary className="min-h-11 py-2.5 font-semibold">
              {count(problems.length, 'fila omitida', 'filas omitidas')}
            </summary>
            <ul className="text-sm">
              {problems.slice(0, PAGE).map((p) => (
                <li key={p.index} className="py-1 break-words">
                  <span className="font-semibold">{p.reason}:</span> {p.text}
                </li>
              ))}
            </ul>
          </details>
        )}
        <ul className="bg-surface border-line divide-line divide-y rounded-lg border">
          {rows.slice(0, limit).map((row) => (
            <PreviewItem key={row.index} row={row} account={account} partners={partners} onChange={(c) => choose(row.index, c)} />
          ))}
        </ul>
        {rows.length > limit && (
          <button type="button" className="btn btn-quiet w-full" onClick={() => setLimit(limit + PAGE)}>
            Mostrar más ({rows.length - limit})
          </button>
        )}
        {failure && (
          <p role="alert" className="text-danger flex gap-2">
            <CircleAlert size={18} aria-hidden className="mt-0.5 shrink-0" /> {failure}
          </p>
        )}
        <button type="button" className="btn btn-primary w-full sm:w-auto" disabled={chosen.length === 0} onClick={() => void submit()}>
          Importar {count(chosen.length, 'movimiento', 'movimientos')}
        </button>
      </section>
    </>
  )
}

function MappingForm({
  account,
  table,
  mapping,
  onChange,
}: {
  account: Account
  table: CsvTable
  mapping: CsvMapping
  onChange: (change: Partial<CsvMapping>) => void
}) {
  const { amount } = mapping
  const column = (label: string, value: number | null, pick: (column: number) => void, optional = false) => (
    <Field
      label={label}
      hint={value === null ? undefined : `Ejemplo: ${maskCardNumbers(table.rows.find((r) => r[value]?.trim())?.[value] ?? '').slice(0, 40) || 'vacía'}`}
    >
      {(p) => (
        <select {...p} className="control" value={value ?? -1} onChange={(e) => pick(Number(e.target.value))}>
          {optional && <option value={-1}>No viene</option>}
          {table.headers.map((header, i) => (
            <option key={i} value={i}>
              {header}
            </option>
          ))}
        </select>
      )}
    </Field>
  )
  return (
    <section aria-labelledby="columns" className="space-y-3">
      <h2 id="columns">Columnas</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {column('Fecha', mapping.date, (date) => onChange({ date }))}
        <Field label="Orden de la fecha">
          {(p) => (
            <select
              {...p}
              className="control"
              value={mapping.dateOrder}
              onChange={(e) => onChange({ dateOrder: e.target.value as CsvMapping['dateOrder'] })}
            >
              <option value="dmy">Día, mes, año</option>
              <option value="mdy">Mes, día, año</option>
              <option value="ymd">Año, mes, día</option>
            </select>
          )}
        </Field>
        {column('Descripción', mapping.payee, (payee) => onChange({ payee }))}
        <Field label="El monto viene en">
          {(p) => (
            <select
              {...p}
              className="control"
              value={amount.kind}
              onChange={(e) =>
                onChange({
                  amount:
                    e.target.value === 'split'
                      ? { kind: 'split', out: 0, in: 0, ...guessSplit(amount) }
                      : { kind: 'signed', column: amount.kind === 'split' ? amount.out : amount.column, expenseIsPositive: isDebt(account.type) },
                })
              }
            >
              <option value="signed">Una columna</option>
              <option value="split">Cargos y abonos aparte</option>
            </select>
          )}
        </Field>
        {amount.kind === 'signed' ? (
          <>
            {column('Monto', amount.column, (value) => onChange({ amount: { ...amount, column: value } }))}
            <Field label="Signo del monto">
              {(p) => (
                <select
                  {...p}
                  className="control"
                  value={amount.expenseIsPositive ? 'positive' : 'negative'}
                  onChange={(e) => onChange({ amount: { ...amount, expenseIsPositive: e.target.value === 'positive' } })}
                >
                  <option value="negative">Lo que sale es negativo</option>
                  <option value="positive">Lo que sale es positivo</option>
                </select>
              )}
            </Field>
          </>
        ) : (
          <>
            {column('Cargos', amount.out, (value) => onChange({ amount: { ...amount, out: value } }))}
            {column('Abonos', amount.in, (value) => onChange({ amount: { ...amount, in: value } }))}
          </>
        )}
        {column('Categoría', mapping.category, (value) => onChange({ category: value < 0 ? null : value }), true)}
      </div>
    </section>
  )
}

const guessSplit = (amount: CsvMapping['amount']) => (amount.kind === 'signed' ? { out: amount.column, in: amount.column } : {})

function PreviewItem({
  row,
  account,
  partners,
  onChange,
}: {
  row: PreviewRow
  account: Account
  partners: Account[]
  onChange: (choice: Choice) => void
}) {
  const { today } = useFinance()
  const noteId = useId()
  const label = row.payee || 'Sin descripción'
  const leaves = row.amountMinor < 0
  return (
    <li className="space-y-2 px-3 py-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          className="accent-accent size-5 shrink-0"
          checked={row.include}
          aria-describedby={row.duplicate ? noteId : undefined}
          onChange={(e) => onChange({ include: e.target.checked })}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold break-words">{label}</span>
          <span className="text-muted block text-sm first-letter:uppercase">{formatDay(row.date, today)}</span>
        </span>
        <Money minor={row.amountMinor} currency={account.currency} signed className="font-semibold" />
      </label>
      {row.duplicate && (
        <p id={noteId} className="text-warn pl-8 text-sm">
          Parece ya registrado: {row.duplicate.payee || 'sin descripción'}, {formatDay(row.duplicate.date, today).toLowerCase()}.
        </p>
      )}
      {row.include && (
        <div className="grid grid-cols-1 gap-2 pl-8 sm:grid-cols-2">
          <select
            aria-label={`Qué es ${label}`}
            aria-invalid={!row.what}
            className="control"
            value={row.what}
            onChange={(e) => onChange({ what: e.target.value as What, ...(kindOf(e.target.value as What) === kindOf(row.what) ? {} : { categoryId: '' }) })}
          >
            {!row.what && <option value="">Elegir…</option>}
            {leaves ? <option value="expense">Gasto</option> : null}
            {!leaves && !isDebt(account.type) && <option value="income">Ingreso</option>}
            {!leaves && <option value="refund">Reembolso</option>}
            {partners.map((a) => (
              <option key={a.id} value={`transfer:${a.id}`}>
                {leaves ? 'Transferencia a' : isDebt(account.type) ? 'Pago desde' : 'Transferencia desde'} {a.name}
              </option>
            ))}
          </select>
          {row.what && !row.what.startsWith('transfer:') && (
            <CategorySelect
              aria-label={`Categoría de ${label}`}
              kind={kindOf(row.what)}
              value={row.categoryId}
              onChange={(categoryId) => onChange({ categoryId })}
            />
          )}
        </div>
      )}
    </li>
  )
}

function History() {
  const { imports, transactions, accountById, today } = useFinance()
  const notify = useToast()
  const kept = imports
    .map((batch) => ({ batch, total: transactions.filter((tx) => tx.importId === batch.id).length }))
    .filter(({ total }) => total > 0)
  if (kept.length === 0) return null
  return (
    <section aria-labelledby="history" className="max-w-xl space-y-2">
      <h2 id="history">Importaciones anteriores</h2>
      <ul className="divide-line divide-y">
        {kept.map(({ batch, total }) => (
          <li key={batch.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="font-semibold break-words">{batch.fileName}</p>
              <p className="text-muted text-sm">
                {count(total, 'movimiento', 'movimientos')} · {accountById.get(batch.accountId)?.name ?? 'Cuenta eliminada'} ·{' '}
                {formatDay(toLocalDate(new Date(batch.createdAt)), today).toLowerCase()}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-danger shrink-0"
              onClick={() =>
                void undoImport(batch.id).then((ids) =>
                  notify(`${count(ids.length, 'movimiento enviado', 'movimientos enviados')} a la papelera`, () =>
                    restoreTransactions(ids),
                  ),
                )
              }
            >
              Deshacer<span className="sr-only"> importación de {batch.fileName}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
