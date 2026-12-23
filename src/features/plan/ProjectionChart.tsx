import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatDay } from '../../domain/dates'
import type { ProjectionPoint } from '../../domain/projection'
import { Money } from '../../ui/Money'

const compact = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', notation: 'compact', maximumFractionDigits: 1 })
// Solo para dibujar: los cálculos ya terminaron en centavos.
const axisLabel = (minor: number) => compact.format(minor / 100)

export default function ProjectionChart({ points, lowest, today }: { points: ProjectionPoint[]; lowest: ProjectionPoint; today: string }) {
  const tick = { fill: 'var(--c-muted)', fontSize: 12 }
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={points} margin={{ top: 12, right: 12, bottom: 0, left: 0 }} title="Saldo proyectado por día">
        <CartesianGrid vertical={false} stroke="var(--c-line)" />
        <XAxis
          dataKey="date"
          tickFormatter={(date: string) => formatDay(date, today)}
          tick={tick}
          tickLine={false}
          axisLine={false}
          minTickGap={36}
        />
        <YAxis tickFormatter={axisLabel} tick={tick} tickLine={false} axisLine={false} width={56} />
        <Tooltip
          cursor={{ stroke: 'var(--c-control)', strokeWidth: 1 }}
          content={({ active, payload }) => {
            const point = payload[0]?.payload as ProjectionPoint | undefined
            if (!active || !point) return null
            return (
              <div className="bg-surface border-line max-w-60 rounded-lg border px-3 py-2 text-sm">
                <p className="text-base font-bold">
                  <Money minor={point.balanceMinor} />
                </p>
                <p className="text-muted">{formatDay(point.date, today)}</p>
                {point.events.map((e) => (
                  <p key={e.id} className="flex justify-between gap-3">
                    <span className="truncate">{e.label}</span>
                    <Money minor={e.amountMinor} signed />
                  </p>
                ))}
                {point.dailyMinor > 0 && (
                  <p className="flex justify-between gap-3">
                    Gasto cotidiano <Money minor={-point.dailyMinor} />
                  </p>
                )}
              </div>
            )
          }}
        />
        <ReferenceLine y={0} stroke="var(--c-control)" />
        <Area
          type="stepAfter"
          dataKey="balanceMinor"
          stroke="var(--c-accent)"
          strokeWidth={2}
          fill="var(--c-accent)"
          fillOpacity={0.1}
          isAnimationActive={false}
          activeDot={{ r: 5, stroke: 'var(--c-canvas)', strokeWidth: 2 }}
        />
        <ReferenceDot
          x={lowest.date}
          y={lowest.balanceMinor}
          r={5}
          fill={lowest.balanceMinor < 0 ? 'var(--c-danger)' : 'var(--c-accent)'}
          stroke="var(--c-canvas)"
          strokeWidth={2}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}
