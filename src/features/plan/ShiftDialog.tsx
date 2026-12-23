import { useState } from 'react'
import { isIsoDate } from '../../domain/dates'
import { shiftPay } from '../../domain/income'
import { minorToText, mulDiv, parseMoney } from '../../domain/money'
import type { Job, Shift } from '../../domain/schema'
import { deleteShift, newId, saveShift } from '../../db/repo'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { Money } from '../../ui/Money'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'

/** "8.5" horas → 510 minutos. */
const parseHours = (text: string) => {
  const hundredths = parseMoney(text)
  const minutes = hundredths === null ? 0 : mulDiv(hundredths, 60, 100)
  return minutes >= 1 && minutes <= 1440 ? minutes : null
}
const hoursText = (minutes: number) => String(Math.round((minutes / 60) * 100) / 100)

export function ShiftDialog({ job, shift, onClose }: { job: Job; shift?: Shift; onClose: () => void }) {
  const { today, books } = useFinance()
  const notify = useToast()
  const last = books.shifts.filter((s) => s.jobId === job.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const initial = shift ?? last
  const night = shift?.night ?? job.night
  const [id] = useState(() => shift?.id ?? newId())
  const [date, setDate] = useState(shift?.date ?? today)
  const [hours, setHours] = useState(initial ? hoursText(initial.minutes) : '8')
  const [hourly, setHourly] = useState(minorToText(shift?.hourlyMinor ?? job.hourlyMinor))
  const [isNight, setIsNight] = useState(!!shift?.night)
  const [nightHours, setNightHours] = useState(shift?.night ? hoursText(shift.night.minutes) : '')
  const [errors, setErrors] = useState<Partial<Record<'date' | 'hours' | 'hourly' | 'night', string>>>({})

  const minutes = parseHours(hours)
  const hourlyMinor = parseMoney(hourly)
  const byShift = night?.kind === 'shift'
  const nightMinutes = byShift || !nightHours.trim() ? minutes : parseHours(nightHours)
  const nightPay = isNight && night && nightMinutes ? { kind: night.kind, value: night.value, minutes: nightMinutes } : null
  const pay = minutes && hourlyMinor ? shiftPay({ minutes, hourlyMinor, night: nightPay }) : null

  const submit = async () => {
    const next: typeof errors = {}
    if (!isIsoDate(date)) next.date = 'Elige una fecha válida.'
    if (!minutes) next.hours = 'Hasta 24 horas, por ejemplo 8.5.'
    if (!hourlyMinor) next.hourly = 'Escribe la tarifa.'
    if (isNight && night && (!nightMinutes || (minutes && nightMinutes > minutes)))
      next.night = 'No puede superar las horas del turno.'
    setErrors(next)
    if (!minutes || !hourlyMinor || Object.keys(next).length) return
    await saveShift({
      id,
      jobId: job.id,
      date,
      minutes,
      hourlyMinor,
      night: nightPay,
      createdAt: shift?.createdAt ?? new Date().toISOString(),
    })
    notify(shift ? 'Turno actualizado' : 'Turno registrado')
    onClose()
  }

  return (
    <Dialog title={shift ? 'Editar turno' : 'Registrar turno'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Fecha" error={errors.date}>
          {(p) => <input {...p} type="date" className="control" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Horas" error={errors.hours}>
            {(p) => <input {...p} data-autofocus inputMode="decimal" autoComplete="off" className="control text-xl font-bold" value={hours} onChange={(e) => setHours(e.target.value)} />}
          </Field>
          <Field label="Tarifa por hora" error={errors.hourly}>
            {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control text-xl" value={hourly} onChange={(e) => setHourly(e.target.value)} />}
          </Field>
        </div>
        {night && (
          <>
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="accent-accent size-5" checked={isNight} onChange={(e) => setIsNight(e.target.checked)} />
              Turno de noche
            </label>
            {isNight && !byShift && (
              <Field label="Horas de noche" error={errors.night} hint="Vacío: todo el turno.">
                {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control" value={nightHours} onChange={(e) => setNightHours(e.target.value)} />}
              </Field>
            )}
          </>
        )}
        <p aria-live="polite" className="flex justify-between gap-3">
          Antes de descuentos
          <strong data-testid="shift-pay">{pay ? <Money minor={pay.baseMinor + pay.nightMinor} /> : '—'}</strong>
        </p>
        <div className="flex gap-2">
          {shift && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void deleteShift(shift.id).then(() => {
                  notify('Turno borrado', () => saveShift(shift))
                  onClose()
                })
              }
            >
              Borrar turno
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
