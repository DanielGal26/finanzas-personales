import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatMonth, formatShortMonth } from '../../domain/dates'
import type { MonthFlow } from '../../domain/overview'
import { axisLabel, axisTick } from '../../ui/chart'
import { Money } from '../../ui/Money'

export default function MonthsChart({ months }: { months: MonthFlow[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={months} barGap={2} margin={{ top: 12, right: 4, bottom: 0, left: 0 }} title="Ingresos y gastos por mes">
        <CartesianGrid vertical={false} stroke="var(--c-line)" />
        <XAxis dataKey="month" tickFormatter={formatShortMonth} tick={axisTick} tickLine={false} axisLine={false} />
        <YAxis tickFormatter={axisLabel} tick={axisTick} tickLine={false} axisLine={false} width={56} />
        <Tooltip
          cursor={{ fill: 'var(--c-line)', opacity: 0.4 }}
          content={({ active, payload }) => {
            const flow = payload[0]?.payload as MonthFlow | undefined
            if (!active || !flow) return null
            return (
              <div className="bg-surface border-line rounded-lg border px-3 py-2 text-sm">
                <p className="font-bold">{formatMonth(flow.month)}</p>
                <p className="flex justify-between gap-4">
                  Ingresos <Money minor={flow.incomeMinor} />
                </p>
                <p className="flex justify-between gap-4">
                  Gastos <Money minor={flow.expenseMinor} />
                </p>
              </div>
            )
          }}
        />
        <ReferenceLine y={0} stroke="var(--c-control)" />
        <Bar dataKey="incomeMinor" fill="var(--c-series-1)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        <Bar dataKey="expenseMinor" fill="var(--c-series-2)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  )
}
