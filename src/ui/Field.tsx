import { CircleAlert } from 'lucide-react'
import { useId, type ReactNode } from 'react'

interface ControlProps {
  id: string
  'aria-invalid': boolean
  'aria-describedby': string | undefined
}
interface Props {
  label: string
  hint?: string | undefined
  error?: string | undefined
  className?: string
  children: (props: ControlProps) => ReactNode
}

export function Field({ label, hint, error, className = '', children }: Props) {
  const id = useId()
  const message = error ?? hint
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': !!error,
        'aria-describedby': message ? `${id}-m` : undefined,
      })}
      {message && (
        <p id={`${id}-m`} className={`mt-1 text-sm ${error ? 'text-danger' : 'text-muted'}`}>
          {error && <CircleAlert size={15} aria-hidden className="mr-1 inline align-[-2px]" />}
          {message}
        </p>
      )}
    </div>
  )
}
