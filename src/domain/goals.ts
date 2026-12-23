import { dayOf, monthOf } from './dates'
import { isLiquid, type Account, type Allocation, type Goal } from './schema'

const sum = (list: readonly Allocation[]) => list.reduce((total, a) => total + a.amountMinor, 0)

/** Apartados de metas activas. Una meta completada libera su dinero. */
export function activeAllocations(goals: readonly Goal[], allocations: readonly Allocation[]) {
  const active = new Set(goals.filter((g) => !g.completedAt).map((g) => g.id))
  return allocations.filter((a) => active.has(a.goalId))
}

/** Apartado en efectivo o débito: lo único que reduce el disponible. */
export function setAside(
  accounts: readonly Account[],
  goals: readonly Goal[],
  allocations: readonly Allocation[],
) {
  const liquid = new Set(accounts.filter((a) => isLiquid(a.type) && !a.archivedAt).map((a) => a.id))
  const own = activeAllocations(goals, allocations).filter((a) => liquid.has(a.accountId))
  const parts = goals
    .map((goal) => ({ goal, amountMinor: sum(own.filter((a) => a.goalId === goal.id)) }))
    .filter((p) => p.amountMinor !== 0)
  return { totalMinor: parts.reduce((total, p) => total + p.amountMinor, 0), parts }
}

/** Meses que quedan para aportar, mínimo uno. */
export function monthsUntil(today: string, target: string): number {
  const index = (iso: string) => Number(monthOf(iso).slice(0, 4)) * 12 + Number(iso.slice(5, 7))
  return Math.max(1, index(target) - index(today) + (dayOf(target) > dayOf(today) ? 1 : 0))
}

export interface GoalStatus {
  savedMinor: number
  remainingMinor: number
  percent: number
  /** Aportación mensual para llegar a tiempo. null sin fecha, vencida o ya cubierta. */
  monthlyMinor: number | null
  monthsLeft: number | null
  isLate: boolean
  /** Apartado por cuenta. */
  byAccount: { accountId: string; amountMinor: number }[]
}

export function goalStatus(goal: Goal, allocations: readonly Allocation[], today: string): GoalStatus {
  const own = allocations.filter((a) => a.goalId === goal.id)
  const savedMinor = sum(own)
  const remainingMinor = Math.max(0, goal.targetMinor - savedMinor)
  const isLate = remainingMinor > 0 && goal.targetDate !== null && goal.targetDate < today
  const monthsLeft =
    goal.targetDate && remainingMinor > 0 && !isLate ? monthsUntil(today, goal.targetDate) : null
  return {
    savedMinor,
    remainingMinor,
    percent: Math.floor((savedMinor * 100) / goal.targetMinor),
    monthsLeft,
    // Hacia arriba, para no quedarse corto.
    monthlyMinor: monthsLeft && Math.ceil(remainingMinor / monthsLeft),
    isLate,
    byAccount: [...Map.groupBy(own, (a) => a.accountId)]
      .map(([accountId, list]) => ({ accountId, amountMinor: sum(list) }))
      .filter((p) => p.amountMinor !== 0),
  }
}
