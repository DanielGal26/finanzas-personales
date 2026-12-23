import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Books } from '../domain/available'
import { latestRate } from '../domain/balances'
import { toLocalDate } from '../domain/dates'
import type { Account, Category, CategoryRule, FxRate, ImportBatch, InstallmentPlan, RecurringRule, Settings, Tag, Transaction } from '../domain/schema'
import { readAll } from '../db/repo'

interface FinanceData {
  accounts: Account[]
  categories: Category[]
  tags: Tag[]
  /** Sin borrados. */
  transactions: Transaction[]
  deleted: Transaction[]
  rate: FxRate | null
  settings: Settings
  rules: RecurringRule[]
  plans: InstallmentPlan[]
  categoryRules: CategoryRule[]
  imports: ImportBatch[]
  /** Todo lo que necesitan los cálculos de tarjetas, pagos y presupuestos. */
  books: Books
  today: string
  accountById: Map<string, Account>
  categoryById: Map<string, Category>
}

const DataContext = createContext<FinanceData | null>(null)

export function useFinance(): FinanceData {
  const data = use(DataContext)
  if (!data) throw new Error('useFinance fuera de DataProvider')
  return data
}

/** Fecha local; se actualiza si la app queda abierta al cambiar el día. */
function useToday() {
  const [today, setToday] = useState(() => toLocalDate(new Date()))
  useEffect(() => {
    const update = () => setToday(toLocalDate(new Date()))
    const timer = setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return today
}

type Loaded = { data: Awaited<ReturnType<typeof readAll>> } | { failed: true }

export function DataProvider({ children }: { children: ReactNode }) {
  const loaded = useLiveQuery(async (): Promise<Loaded> => {
    try {
      return { data: await readAll() }
    } catch (error) {
      console.error(error)
      return { failed: true }
    }
  }, [])
  const today = useToday()
  const value = useMemo<FinanceData | null>(() => {
    if (!loaded || 'failed' in loaded) return null
    const { accounts, categories, tags, fxRates, settings, rules, plans, statements, occurrences, budgets, jobs, shifts, goals, allocations, categoryRules, imports } =
      loaded.data
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'es-MX')
    const transactions = loaded.data.transactions.filter((tx) => !tx.deletedAt)
    const rate = latestRate(fxRates)
    return {
      accounts: accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || byName(a, b)),
      categories: categories.sort(byName),
      tags: tags.sort(byName),
      transactions,
      deleted: loaded.data.transactions.filter((tx) => tx.deletedAt),
      rate,
      settings,
      rules: rules.sort(byName),
      plans,
      categoryRules: categoryRules.sort((a, b) => a.text.localeCompare(b.text, 'es-MX')),
      imports: imports.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      books: {
        accounts,
        categories,
        transactions,
        rules,
        plans,
        statements,
        occurrences,
        budgets,
        jobs: jobs.sort(byName),
        shifts,
        goals: goals.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        allocations,
        manualIncomeMinor: settings.manualIncomeMinor,
        rateMicros: rate?.rateMicros ?? null,
        today,
      },
      today,
      accountById: new Map(accounts.map((a) => [a.id, a])),
      categoryById: new Map(categories.map((c) => [c.id, c])),
    }
  }, [loaded, today])

  const theme = value?.settings.theme ?? 'system'
  useEffect(() => {
    if (theme === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = theme
  }, [theme])

  if (loaded && 'failed' in loaded)
    return (
      <main className="mx-auto max-w-md space-y-3 p-6">
        <h1>No se pudieron abrir tus datos</h1>
        <p>
          El navegador bloqueó el almacenamiento o no queda espacio. Sal del modo privado, libera
          espacio y vuelve a abrir la app. No borres los datos del sitio: ahí está tu información.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
          Reintentar
        </button>
      </main>
    )
  if (!value) return null
  return <DataContext value={value}>{children}</DataContext>
}
