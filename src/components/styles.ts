// Style helpers shared by components (kept apart from components so fast refresh works).
import type { ReactNode } from 'react'

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

export type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type Size = 'sm' | 'md'

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap'
const buttonVariants: Record<Variant, string> = {
  primary: 'bg-volt text-ink-950 hover:bg-volt-dim',
  secondary: 'border border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-750',
  ghost: 'text-ink-300 hover:bg-ink-800 hover:text-ink-100',
  danger: 'bg-bad text-ink-950 hover:bg-bad/85',
}
const buttonSizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-10 px-4 text-sm',
}

export function buttonClass(variant: Variant = 'secondary', size: Size = 'md', extra?: string): string {
  return cx(buttonBase, buttonVariants[variant], buttonSizes[size], extra)
}

export function describedBy(id: string, error?: string, hint?: ReactNode): string | undefined {
  if (error) return `${id}-error`
  if (hint) return `${id}-hint`
  return undefined
}
