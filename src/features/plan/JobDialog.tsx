import { useState } from 'react'
import { minorToText, parseMoney } from '../../domain/money'
import type { Job, NightKind } from '../../domain/schema'
import { deleteJob, newId, saveJob } from '../../db/repo'
import { Confirm } from '../../ui/Confirm'
import { Dialog } from '../../ui/Dialog'
import { Field } from '../../ui/Field'
import { useToast } from '../../ui/toast'
import { useFinance } from '../data'
import { FREQUENCIES, NIGHT_KINDS } from '../labels'

export function JobDialog({ job, onClose }: { job?: Job; onClose: () => void }) {
  const { rules } = useFinance()
  const notify = useToast()
  const incomeRules = rules.filter((r) => r.kind === 'income')
  const [id] = useState(() => job?.id ?? newId())
  const [name, setName] = useState(job?.name ?? '')
  const [ruleId, setRuleId] = useState(job ? (job.ruleId ?? '') : (incomeRules.find((r) => r.isPayday)?.id ?? ''))
  const [hourly, setHourly] = useState(job ? minorToText(job.hourlyMinor) : '')
  const [nightKind, setNightKind] = useState<NightKind | ''>(job?.night?.kind ?? '')
  const [nightValue, setNightValue] = useState(job?.night ? minorToText(job.night.value) : '')
  const [deduction, setDeduction] = useState(job ? minorToText(job.deductionBp) : '')
  const [lag, setLag] = useState(String(job?.lagDays ?? 0))
  const [errors, setErrors] = useState<Partial<Record<'name' | 'hourly' | 'night' | 'deduction' | 'lag', string>>>({})
  const [deleting, setDeleting] = useState(false)

  const submit = async () => {
    const hourlyMinor = parseMoney(hourly)
    const night = nightKind ? parseMoney(nightValue.replace('%', '')) : null
    const deductionBp = parseMoney(deduction.replace('%', '') || '0')
    const lagDays = /^\d{1,2}$/.test(lag.trim()) ? Number(lag) : -1
    const next: typeof errors = {}
    if (!name.trim()) next.name = 'Ponle un nombre.'
    if (!hourlyMinor) next.hourly = 'Escribe cuánto te pagan por hora.'
    if (nightKind && !night) next.night = 'Escribe un valor mayor a cero.'
    if (deductionBp === null || deductionBp > 9_999) next.deduction = 'Un porcentaje menor a 100.'
    if (lagDays < 0 || lagDays > 60) next.lag = 'De 0 a 60 días.'
    setErrors(next)
    if (!hourlyMinor || deductionBp === null || Object.keys(next).length) return
    await saveJob({
      id,
      name: name.trim(),
      ruleId: ruleId || null,
      hourlyMinor,
      night: nightKind && night ? { kind: nightKind, value: night } : null,
      deductionBp,
      lagDays,
      isDemo: job?.isDemo ?? false,
      createdAt: job?.createdAt ?? new Date().toISOString(),
    })
    notify(job ? 'Trabajo actualizado' : 'Trabajo agregado')
    onClose()
  }

  if (deleting && job)
    return (
      <Confirm
        title={`Eliminar ${job.name}`}
        action="Eliminar trabajo"
        onClose={onClose}
        onConfirm={async () => {
          await deleteJob(job.id)
          notify('Trabajo eliminado')
        }}
      >
        <p>También se eliminan sus turnos. No se puede deshacer.</p>
        <p>Los ingresos que ya registraste se conservan.</p>
      </Confirm>
    )

  return (
    <Dialog title={job ? 'Editar trabajo' : 'Nuevo trabajo'} onClose={onClose}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="Nombre" error={errors.name}>
          {(p) => <input {...p} data-autofocus maxLength={60} className="control" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div className="grid grid-cols-2 items-start gap-3">
          <Field label="Tarifa por hora" error={errors.hourly}>
            {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control" value={hourly} onChange={(e) => setHourly(e.target.value)} />}
          </Field>
          <Field label="Descuentos (%)" error={errors.deduction} hint="Impuestos y seguro. 0 si tu tarifa es neta.">
            {(p) => <input {...p} inputMode="decimal" autoComplete="off" placeholder="0" className="control" value={deduction} onChange={(e) => setDeduction(e.target.value)} />}
          </Field>
          <Field label="Extra por noche">
            {(p) => (
              <select {...p} className="control" value={nightKind} onChange={(e) => setNightKind(e.target.value as NightKind | '')}>
                <option value="">Sin extra</option>
                {Object.entries(NIGHT_KINDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {nightKind && (
            <Field label={nightKind === 'percent' ? 'Porcentaje extra' : 'Monto extra'} error={errors.night}>
              {(p) => <input {...p} inputMode="decimal" autoComplete="off" className="control" value={nightValue} onChange={(e) => setNightValue(e.target.value)} />}
            </Field>
          )}
        </div>
        <Field
          label="Se paga con"
          hint={incomeRules.length ? 'Define los periodos y compara lo estimado con lo recibido.' : 'Primero agrega tu ingreso en Pagos.'}
        >
          {(p) => (
            <select {...p} className="control" value={ruleId} onChange={(e) => setRuleId(e.target.value)}>
              <option value="">Sin ingreso ligado</option>
              {incomeRules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {FREQUENCIES[r.frequency].toLowerCase()}
                </option>
              ))}
            </select>
          )}
        </Field>
        {ruleId && (
          <Field label="Días entre el cierre y el pago" error={errors.lag} hint="Si te pagan el viernes lo trabajado hasta el martes, son 3.">
            {(p) => <input {...p} inputMode="numeric" className="control" value={lag} onChange={(e) => setLag(e.target.value)} />}
          </Field>
        )}
        {job && <p className="text-muted text-sm">Los turnos ya registrados conservan su tarifa.</p>}
        <div className="flex gap-2">
          {job && (
            <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)}>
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
