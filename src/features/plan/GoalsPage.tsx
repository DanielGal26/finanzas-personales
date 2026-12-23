import { CircleAlert, CircleCheck, Plus } from 'lucide-react'
import { useState } from 'react'
import { formatFullDate, isIsoDate } from '../../domain/dates'
import { goalStatus } from '../../domain/goals'
import { minorToText, parseMoney } from '../../domain/money'
import { isDebt, isLiquid, type Goal } from '../../domain/schema'
import { deleteGoal, newId, saveAllocation, saveGoal, setGoalCompleted, UserError } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Meter } from '../../ui/Meter'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { count } from '../labels'
import { PlanTabs } from './PlanTabs'

type Panel = { kind: 'goal'; goal?: Goal } | { kind: 'move'; goal: Goal; release: boolean }

export function GoalsPage() {
  const { books } = useFinance()
  const [panel, setPanel] = useState<Panel | null>(null)
  const active = books.goals.filter((g) => !g.completedAt)
  const done = books.goals.filter((g) => g.completedAt)
  return (
    <div className="space-y-6">
      <PlanTabs />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Metas</h2>
        <button type="button" className="btn btn-primary" onClick={() => setPanel({ kind: 'goal' })}>
          <Plus size={16} aria-hidden /> Nueva meta
        </button>
      </div>
      {books.goals.length === 0 && (
        <p className="text-muted">
          Aparta dinero para algo concreto. Sigue en tu cuenta, pero deja de contar como disponible.
        </p>
      )}
      <ul className="grid grid-cols-1 items-start gap-8 lg:grid-cols-2">
        {active.map((goal) => (
          <li key={goal.id}>
            <GoalItem goal={goal} onPanel={setPanel} />
          </li>
        ))}
      </ul>
      {done.length > 0 && (
        <section aria-labelledby="done">
          <h2 id="done">Cumplidas</h2>
          <ul className="divide-line divide-y">
            {done.map((goal) => (
              <li key={goal.id}>
                <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left" onClick={() => setPanel({ kind: 'goal', goal })}>
                  <span className="flex items-center gap-2">
                    <CircleCheck size={18} aria-hidden className="text-positive" /> {goal.name}
                  </span>
                  <Money minor={goal.targetMinor} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {panel?.kind === 'goal' && <GoalDialog {...(panel.goal ? { goal: panel.goal } : {})} onClose={() => setPanel(null)} />}
      {panel?.kind === 'move' && <MoveDialog goal={panel.goal} release={panel.release} onClose={() => setPanel(null)} />}
    </div>
  )
}

function GoalItem({ goal, onPanel }: { goal: Goal; onPanel: (panel: Panel) => void }) {
  const { books, today, accountById } = useFinance()
  const notify = useToast()
  const status = goalStatus(goal, books.allocations, today)
  const complete = status.remainingMinor === 0
  return (
    <article aria-label={goal.name} className="space-y-2">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">{goal.name}</h3>
          {goal.targetDate && <p className="text-muted text-sm">Para el {formatFullDate(goal.targetDate)}</p>}
        </div>
        <button type="button" className="btn btn-quiet" onClick={() => onPanel({ kind: 'goal', goal })}>
          Editar<span className="sr-only"> {goal.name}</span>
        </button>
      </div>
      <p>
        <Money minor={status.savedMinor} className="text-2xl font-bold tracking-tight" />
        <span className="text-muted">
          {' '}
          de <Money minor={goal.targetMinor} /> · {status.percent} %
        </span>
      </p>
      <Meter percent={status.percent} />
      {complete ? (
        <p className="text-positive flex items-center gap-1 font-semibold">
          <CircleCheck size={18} aria-hidden /> Ya juntaste todo
        </p>
      ) : status.isLate ? (
        <p className="text-danger flex items-center gap-1 font-semibold">
          <CircleAlert size={18} aria-hidden />
          <span>
            Pasó la fecha y faltan <Money minor={status.remainingMinor} />
          </span>
        </p>
      ) : status.monthlyMinor !== null ? (
        <p>
          Aparta <Money minor={status.monthlyMinor} className="font-semibold" /> al mes:{' '}
          <span className="text-muted">
            faltan <Money minor={status.remainingMinor} /> en {count(status.monthsLeft ?? 1, 'mes', 'meses')}.
          </span>
        </p>
      ) : (
        <p className="text-muted">
          Faltan <Money minor={status.remainingMinor} />. Agrega una fecha para saber cuánto apartar.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {complete ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              void setGoalCompleted(goal.id, true).then(() =>
                notify('Meta cumplida: su dinero vuelve a estar disponible', () => setGoalCompleted(goal.id, false)),
              )
            }
          >
            Marcar como cumplida
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => onPanel({ kind: 'move', goal, release: false })}>
            Apartar
          </button>
        )}
        {status.savedMinor > 0 && (
          <button type="button" className="btn btn-quiet" onClick={() => onPanel({ kind: 'move', goal, release: true })}>
            Liberar
          </button>
        )}
      </div>
      {status.byAccount.length > 0 && (
        <details>
          <summary className="text-accent min-h-11 py-2.5 text-sm font-semibold">Dónde está</summary>
          <dl className="divide-line divide-y text-sm">
            {status.byAccount.map((p) => {
              const account = accountById.get(p.accountId)
              return (
                <div key={p.accountId} className="flex justify-between gap-3 py-2">
                  <dt>
                    {account?.name}
                    <span className="text-muted block">
                      {account && isLiquid(account.type) ? 'Se descuenta de lo disponible' : 'Ya estaba fuera de lo disponible'}
                    </span>
                  </dt>
                  <dd>
                    <Money minor={p.amountMinor} />
                  </dd>
                </div>
              )
            })}
          </dl>
        </details>
      )}
    </article>
  )
}

function GoalDialog({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const notify = useToast()
  const [id] = useState(() => goal?.id ?? newId())
  const [name, setName] = useState(goal?.name ?? '')
  const [target, setTarget] = useState(goal ? minorToText(goal.targetMinor) : '')
  const [date, setDate] = useState(goal?.targetDate ?? '')
  const [errors, setErrors] = useState<{ name?: string; target?: string; date?: string }>({})
  const [deleting, setDeleting] = useState(false)
  const submit = async () => {
    const targetMinor = parseMoney(target)
    const next: typeof errors = {}
    if (!name.trim()) next.name = 'Ponle un nombre.'
    if (!targetMinor) next.target = 'Escribe cuánto quieres juntar.'
    if (date && !isIsoDate(date)) next.date = 'Elige una fecha válida.'
    setErrors(next)
    if (!targetMinor || Object.keys(next).length) return
    await saveGoal({
      id,
      name: name.trim(),
      targetMinor,
      targetDate: date || null,
      completedAt: goal?.completedAt ?? null,
      isDemo: goal?.isDemo ?? false,
      createdAt: goal?.createdAt ?? new Date().toISOString(),
    })
    notify(goal ? 'Meta actualizada' : 'Meta creada')
    onClose()
  }
  if (deleting && goal)
    return (
      <Confirm
        title={`Eliminar ${goal.name}`}
        action="Eliminar meta"
        onClose={onClose}
        onConfirm={async () => {
          await deleteGoal(goal.id)
          notify('Meta eliminada')
        }}
      >
        <p>El dinero apartado vuelve a estar disponible. Tus saldos no cambian.</p>
        <p>No se puede deshacer.</p>
      </Confirm>
    )
  return (
    <Dialog title={goal ? 'Editar meta' : 'Nueva meta'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Nombre" error={errors.name}>
          {(p) => <input {...p} data-autofocus maxLength={60} placeholder="Vacaciones" className="control" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Cuánto quieres juntar, en MXN" error={errors.target}>
          {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control" value={target} onChange={(e) => setTarget(e.target.value)} />}
        </Field>
        <Field label="Para cuándo (opcional)" error={errors.date}>
          {(p) => <input {...p} type="date" className="control" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <div className="flex flex-wrap gap-2">
          {goal && (
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
              Eliminar
            </button>
          )}
          {goal?.completedAt && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() =>
                void setGoalCompleted(goal.id, false).then(() => {
                  notify('Meta reabierta')
                  onClose()
                })
              }
            >
              Reabrir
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

function MoveDialog({ goal, release, onClose }: { goal: Goal; release: boolean; onClose: () => void }) {
  const { accounts, books, today } = useFinance()
  const notify = useToast()
  const status = goalStatus(goal, books.allocations, today)
  const saved = new Set(status.byAccount.map((p) => p.accountId))
  const options = accounts.filter((a) =>
    release ? saved.has(a.id) : !a.archivedAt && !isDebt(a.type) && a.type !== 'voucher' && a.currency === 'MXN',
  )
  const [id] = useState(newId)
  const [accountId, setAccountId] = useState(options[0]?.id ?? '')
  const suggested = Math.min(status.monthlyMinor ?? 0, status.remainingMinor)
  const [text, setText] = useState(!release && suggested ? minorToText(suggested) : '')
  const [error, setError] = useState('')
  const submit = async () => {
    const minor = parseMoney(text)
    if (!minor) return setError('Escribe un monto mayor a cero.')
    try {
      await saveAllocation(
        { id, goalId: goal.id, accountId, date: today, amountMinor: release ? -minor : minor, createdAt: new Date().toISOString() },
        today,
      )
      notify(release ? 'Dinero liberado' : 'Dinero apartado')
      onClose()
    } catch (e) {
      setError(e instanceof UserError ? e.message : 'No se pudo guardar.')
    }
  }
  return (
    <Dialog title={release ? `Liberar de ${goal.name}` : `Apartar para ${goal.name}`} onClose={onClose}>
      {options.length === 0 ? (
        <p>Primero crea una cuenta en pesos: efectivo, débito, ahorro o inversión.</p>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <Field label="Monto" error={error}>
            {(p) => (
              <input
                {...p}
                data-autofocus
                inputMode="decimal"
                autoComplete="off"
                className="control text-xl font-bold"
                value={text}
                onChange={(e) => {
                  setText(e.target.value)
                  setError('')
                }}
              />
            )}
          </Field>
          <Field label="Cuenta donde está">
            {(p) => (
              <select {...p} className="control" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {options.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <p className="text-muted text-sm">
            El dinero no cambia de cuenta. Si lo pasas a ahorro, regístralo aparte como transferencia.
          </p>
          <button type="submit" className="btn btn-primary w-full">
            {release ? 'Liberar' : 'Apartar'}
          </button>
        </form>
      )}
    </Dialog>
  )
}
