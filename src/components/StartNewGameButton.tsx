import { useCallback, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useCaptions } from '../state/CaptionsContext.tsx'
import { useWorkspace } from '../state/WorkspaceContext.tsx'
import { useOrganize } from '../state/OrganizeContext.tsx'
import { usePhotos } from '../state/PhotosContext.tsx'
import { useSession } from '../state/SessionContext.tsx'
import { Button, ConfirmDialog } from './ui.tsx'

/** "Start new game" with a confirmation step, because clearing can't be undone. */
export function StartNewGameButton({ size = 'md', goTo }: { size?: 'sm' | 'md'; goTo?: string }) {
  const { startNewGame } = useSession()
  const { clearAll } = usePhotos()
  const { clearOrganize } = useOrganize()
  const { clearCaptions } = useCaptions()
  const { clearWorkspace } = useWorkspace()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  const confirm = async () => {
    setBusy(true)
    try {
      await clearWorkspace()
      await clearCaptions()
      await clearOrganize()
      await clearAll()
      await startNewGame()
      setOpen(false)
      if (goTo) navigate(goTo)
    } catch {
      // The save indicator shows the storage error; keep the dialog open.
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size={size} variant="ghost" onClick={() => setOpen(true)}>
        <RotateCcw className="size-3.5" aria-hidden />
        Start new game
      </Button>
      <ConfirmDialog
        open={open}
        title="Start a new game?"
        body="This clears the game information, photos, captions and posts saved in GameDay Studio on this device. Your original photo files elsewhere on your device aren’t affected. This can’t be undone."
        confirmLabel="Clear and start new"
        onConfirm={() => void confirm()}
        onCancel={close}
        busy={busy}
      />
    </>
  )
}
