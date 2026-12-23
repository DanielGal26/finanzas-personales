import Dexie, { type EntityTable } from 'dexie'
import type {
  Account,
  Allocation,
  Budget,
  CardStatement,
  Category,
  CategoryRule,
  FxRate,
  Goal,
  ImportBatch,
  InstallmentPlan,
  Job,
  RecurringOccurrence,
  RecurringRule,
  Settings,
  Shift,
  Tag,
  Transaction,
} from '../domain/schema'

export class FinanceDb extends Dexie {
  accounts!: EntityTable<Account, 'id'>
  categories!: EntityTable<Category, 'id'>
  tags!: EntityTable<Tag, 'id'>
  fxRates!: EntityTable<FxRate, 'date'>
  transactions!: EntityTable<Transaction, 'id'>
  settings!: EntityTable<Settings, 'id'>
  plans!: EntityTable<InstallmentPlan, 'id'>
  statements!: EntityTable<CardStatement, 'id'>
  rules!: EntityTable<RecurringRule, 'id'>
  occurrences!: EntityTable<RecurringOccurrence, 'id'>
  budgets!: EntityTable<Budget, 'id'>
  jobs!: EntityTable<Job, 'id'>
  shifts!: EntityTable<Shift, 'id'>
  goals!: EntityTable<Goal, 'id'>
  allocations!: EntityTable<Allocation, 'id'>
  categoryRules!: EntityTable<CategoryRule, 'id'>
  imports!: EntityTable<ImportBatch, 'id'>

  constructor() {
    super('finanzas-personales')
    // Nunca editar una versión publicada: agregar otra con su .upgrade().
    this.version(1).stores({
      accounts: 'id',
      categories: 'id',
      tags: 'id',
      fxRates: 'date',
      transactions: 'id, date, accountId, toAccountId',
      settings: 'id',
    })
    this.version(2)
      .stores({
        plans: 'id, cardId, transactionId',
        statements: 'id, cardId',
        rules: 'id, accountId, toAccountId',
        occurrences: 'id, ruleId, transactionId',
        budgets: 'id',
      })
      .upgrade((tx) => tx.table('accounts').toCollection().modify({ card: null }))
    this.version(3)
      .stores({
        jobs: 'id, ruleId',
        shifts: 'id, jobId',
        goals: 'id',
        allocations: 'id, goalId, accountId',
      })
      .upgrade(async (tx) => {
        await tx.table('accounts').toCollection().modify({ debt: null })
        await tx.table('settings').toCollection().modify({ manualIncomeMinor: null, extraDebtMinor: 0 })
      })
    this.version(4)
      .stores({ categoryRules: 'id, categoryId', imports: 'id' })
      .upgrade((tx) => tx.table('transactions').toCollection().modify({ importId: null }))
    this.on('populate', (tx) => {
      void tx.table('categories').bulkAdd(defaultCategories())
      void tx.table('settings').add(defaultSettings())
    })
  }
}

export const defaultSettings = (): Settings => ({
  id: 'app',
  theme: 'system',
  lastAccountId: null,
  lastBackupAt: null,
  manualIncomeMinor: null,
  extraDebtMinor: 0,
})

const DEFAULTS: [id: string, name: string, kind: Category['kind'], children?: [string, string][]][] = [
  ['comida', 'Comida', 'expense', [['restaurantes', 'Restaurantes'], ['cafe', 'Café y antojos']]],
  ['despensa', 'Despensa', 'expense'],
  ['tienda', 'Tienda', 'expense'],
  ['transporte', 'Transporte', 'expense', [['gasolina', 'Gasolina'], ['apps', 'Taxi y apps']]],
  ['casa', 'Casa', 'expense', [['renta', 'Renta'], ['servicios', 'Luz, agua y gas'], ['internet', 'Internet y celular']]],
  ['salud', 'Salud', 'expense'],
  ['suscripciones', 'Suscripciones', 'expense'],
  ['ocio', 'Salidas y ocio', 'expense'],
  ['ropa', 'Ropa', 'expense'],
  ['educacion', 'Educación', 'expense'],
  ['regalos', 'Regalos', 'expense'],
  ['comisiones', 'Comisiones e intereses', 'expense'],
  ['otros', 'Otros gastos', 'expense'],
  ['sueldo', 'Sueldo', 'income'],
  ['streaming', 'Streaming', 'income'],
  ['ventas', 'Ventas en línea', 'income'],
  ['vales', 'Vales de despensa', 'income'],
  ['otros-ingresos', 'Otros ingresos', 'income'],
]

export function defaultCategories(): Category[] {
  return DEFAULTS.flatMap(([slug, name, kind, children = []]) => {
    const parent = { id: `cat-${slug}`, name, parentId: null, kind, archivedAt: null }
    return [
      parent,
      ...children.map(([childSlug, childName]) => ({
        ...parent,
        id: `cat-${childSlug}`,
        name: childName,
        parentId: parent.id,
      })),
    ]
  })
}

export const db = new FinanceDb()
