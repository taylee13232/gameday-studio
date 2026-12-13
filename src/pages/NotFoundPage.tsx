import { ButtonLink } from '../components/ui.tsx'

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-start gap-4 py-16">
      <p className="eyebrow">404</p>
      <h1 className="font-display text-2xl font-bold tracking-tight text-volt">This page isn’t available</h1>
      <p className="max-w-md text-sm text-ink-400">Check the address, or go back to the dashboard.</p>
      <ButtonLink to="/" variant="primary">
        Back to dashboard
      </ButtonLink>
    </div>
  )
}
