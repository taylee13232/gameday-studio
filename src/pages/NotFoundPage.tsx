import { ButtonLink } from '../components/ui.tsx'

export function NotFoundPage() {
  return (
    <div className="flex flex-col items-start gap-4 py-16">
      <p className="eyebrow">404</p>
      <h1 className="font-display text-2xl font-bold tracking-tight">This page isn’t available</h1>
      <p className="max-w-md text-sm text-ink-400">It may not exist, or it may be part of a stage that isn’t built yet.</p>
      <ButtonLink to="/" variant="primary">
        Back to dashboard
      </ButtonLink>
    </div>
  )
}
