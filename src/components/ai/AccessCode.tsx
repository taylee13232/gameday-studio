// The shared access code that unlocks paid AI on this device. Without it the app
// stays in demo mode, so a public link can't run up AI costs.
import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { KeyRound } from 'lucide-react'
import { useAi } from '../../state/AiContext.tsx'
import type { UnlockResult } from '../../state/AiContext.tsx'
import { ConfirmDialog, TextInput } from '../ui.tsx'

const MESSAGES: Record<Exclude<UnlockResult, 'ok'>, string> = {
  wrong: 'That code isn’t right. Check it with whoever runs this app.',
  limited: 'Too many wrong codes. Wait about 10 minutes, then try again.',
  unavailable: 'AI isn’t set up on the server right now, so the app stays in demo mode.',
  offline: 'Couldn’t reach the server. Check your connection and try again.',
}

export function AccessCodeControl() {
  const { aiAvailable, hasAccessCode, status, unlock, lock } = useAi()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  const close = () => {
    setOpen(false)
    setCode('')
    setError(null)
  }

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!code.trim() || busy) return
    setBusy(true)
    const result = await unlock(code)
    setBusy(false)
    if (result === 'ok') close()
    else setError(MESSAGES[result])
  }

  if (hasAccessCode && status === 'live') {
    return (
      <button type="button" onClick={() => void lock()} className="mt-2 text-[11px] font-medium text-ink-400 underline-offset-2 hover:text-ink-200 hover:underline">
        Forget access code on this device
      </button>
    )
  }
  if (!aiAvailable) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-volt underline-offset-2 hover:underline"
      >
        <KeyRound className="size-3" aria-hidden /> Enter access code
      </button>
      <ConfirmDialog
        open={open}
        title="Unlock AI on this device"
        confirmVariant="primary"
        confirmLabel={busy ? 'Checking…' : 'Unlock AI'}
        confirmDisabled={!code.trim()}
        busy={busy}
        focusCancel={false}
        onCancel={close}
        onConfirm={() => void submit()}
        body={
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
            <p>AI features cost money, so they’re locked behind a shared access code. Without it, everything still works in demo mode.</p>
            <label htmlFor={id} className="mt-1 text-[13px] font-medium text-ink-200">
              Access code
            </label>
            <TextInput
              id={id}
              type="password"
              autoComplete="off"
              autoFocus
              value={code}
              invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
              onChange={(e) => {
                setCode(e.target.value)
                setError(null)
              }}
            />
            {error && (
              <p id={`${id}-error`} role="alert" className="text-[13px] text-bad">
                {error}
              </p>
            )}
            <p className="text-[12px] text-ink-500">The code is saved on this device until you choose “Forget access code”.</p>
          </form>
        }
      />
    </>
  )
}
