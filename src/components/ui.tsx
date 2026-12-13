// Shared interface building blocks: buttons, cards, badges, form fields.
import { useEffect, useId, useRef } from 'react'
import type { ComponentProps, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { Link } from 'react-router'
import type { LinkProps } from 'react-router'
import { buttonClass, cx } from './styles.ts'
import type { Size, Variant } from './styles.ts'


/* ---------- Buttons ---------- */

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  type = 'button',
  ...props
}: ComponentProps<'button'> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />
}

export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />
}

/* ---------- Surfaces ---------- */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('rounded-xl border border-ink-700 bg-ink-850 shadow-[0_1px_3px_rgba(28,33,48,0.06)]', className)}>{children}</section>
}

export function CardHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-ink-700 px-5 py-4">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow mb-1">{eyebrow}</p>}
        <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink-100">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-ink-400">{description}</p>}
      </div>
      {action}
    </div>
  )
}

type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'volt' | 'sky'
const badgeTones: Record<Tone, string> = {
  neutral: 'border-ink-600 bg-ink-800 text-ink-300',
  ok: 'border-ok/30 bg-ok/10 text-ok',
  warn: 'border-warn/30 bg-warn/10 text-warn',
  bad: 'border-bad/30 bg-bad/10 text-bad',
  volt: 'border-volt/30 bg-volt/10 text-volt',
  sky: 'border-sky-deep/30 bg-sky/50 text-sky-deep',
}

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap',
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

/* ---------- Form fields ---------- */

const controlBase =
  'w-full rounded-lg border bg-white px-3 text-sm text-ink-100 placeholder:text-ink-500 transition-colors focus:outline-none focus-visible:outline-none focus:border-volt focus:ring-2 focus:ring-volt/20 disabled:opacity-60'

function controlClass(invalid: boolean, extra?: string) {
  return cx(controlBase, invalid ? 'border-bad' : 'border-field hover:border-ink-400', extra)
}

interface FieldProps {
  id: string
  label: string
  required?: boolean
  hint?: ReactNode
  error?: string
  counter?: ReactNode
  className?: string
  children: ReactNode
}

/** Label + control + hint/error, with the accessibility wiring done once. */
export function Field({ id, label, required, hint, error, counter, className, children }: FieldProps) {
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-ink-300">
          {label}
          {required ? (
            <span className="ml-1 text-volt" aria-hidden>
              *
            </span>
          ) : (
            <span className="ml-1.5 text-[11px] font-normal text-ink-500">Optional</span>
          )}
        </label>
        {counter}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-[12px] text-bad" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] leading-relaxed text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  )
}


export function TextInput({ invalid = false, className, ...props }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input aria-invalid={invalid || undefined} className={controlClass(invalid, cx('h-10', className))} {...props} />
}

export function Select({ invalid = false, className, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }) {
  return (
    <select aria-invalid={invalid || undefined} className={controlClass(invalid, cx('h-10 appearance-none bg-[length:16px] bg-[right_0.75rem_center] bg-no-repeat pr-9 select-chevron', className))} {...props} />
  )
}

export function TextArea({ invalid = false, className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }) {
  return <textarea aria-invalid={invalid || undefined} className={controlClass(invalid, cx('min-h-28 py-2.5 leading-relaxed', className))} {...props} />
}

/** Accessible segmented control built on native radio buttons. */
export function Segmented<T extends string>({
  name,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  name: string
  label: string
  value: T
  options: { id: T; label: string }[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1.5 text-[13px] font-medium text-ink-300">{label}</legend>
      <div className="inline-flex w-full rounded-lg border border-ink-700 bg-ink-800 p-1 sm:w-auto sm:self-start">
        {options.map((o) => (
          <label
            key={o.id}
            className={cx(
              'relative flex-1 cursor-pointer rounded-md px-3 py-1.5 text-center text-[13px] font-medium transition-colors sm:flex-none',
              'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-volt',
              value === o.id ? 'bg-sky text-ink-100 shadow-sm' : 'text-ink-400 hover:text-ink-100',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.id}
              checked={value === o.id}
              onChange={() => onChange(o.id)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/* ---------- Dialog ---------- */

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  confirmVariant = 'danger',
  confirmDisabled,
  wide,
  focusCancel = true,
}: {
  open: boolean
  title: string
  body: ReactNode
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
  confirmVariant?: Variant
  confirmDisabled?: boolean
  wide?: boolean
  /** Off when the body has its own field to focus. */
  focusCancel?: boolean
}) {
  const titleId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    if (focusCancel) cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previouslyFocused?.focus()
    }
  }, [open, onCancel, focusCancel])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-100/45 p-4 backdrop-blur-sm sm:items-center">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx('max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-xl border border-ink-600 bg-ink-850 p-5 shadow-2xl', wide ? 'max-w-lg' : 'max-w-md')}
      >
        <h2 id={titleId} className="font-display text-base font-semibold">
          {title}
        </h2>
        <div className="mt-2 text-sm leading-relaxed text-ink-300">{body}</div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button ref={cancelRef} onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button variant={confirmVariant} onClick={onConfirm} disabled={busy || confirmDisabled}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
