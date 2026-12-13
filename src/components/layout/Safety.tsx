// Keeps work from being lost: warns when the browser won't let the app save,
// and asks before leaving while photos are still being saved or AI is running.
import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { kvGet } from '../../lib/storage/db.ts'
import { useOrganize } from '../../state/OrganizeContext.tsx'
import { usePhotos } from '../../state/PhotosContext.tsx'

export function StorageWarning() {
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let stop = false
    kvGet('session:v1').catch((err: unknown) => {
      if (!stop) setProblem(err instanceof Error ? err.message : 'On-device storage isn’t available.')
    })
    return () => {
      stop = true
    }
  }, [])
  if (!problem) return null
  return (
    <div role="alert" className="mb-6 flex gap-3 rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-ink-200">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
      <p>
        <strong className="font-semibold">This browser isn’t letting the app save your work</strong> ({problem}). Anything you do now will be lost
        when you close or reload the page. Private browsing and some privacy settings block saving; try a normal window or another browser.
      </p>
    </div>
  )
}

export function LeaveGuard() {
  const { progress } = usePhotos()
  const { analyzing } = useOrganize()
  const busy = !!progress || analyzing
  useEffect(() => {
    if (!busy) return
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      // Older browsers need returnValue set to show the prompt.
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [busy])
  return null
}
