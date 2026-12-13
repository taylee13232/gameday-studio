// How photos get organized. On-device AI is the default: a small model runs in
// this browser, so photos are never uploaded. Demo Mode is the fallback: it
// doesn't look at the photos at all, and says so.
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Cpu, ExternalLink, FlaskConical, Loader2 } from 'lucide-react'
import { DEVICE_MODEL_DOWNLOAD_MB, DEVICE_MODEL_NAME, DEVICE_MODEL_PAGE, DEVICE_TEST_ACCURACY } from '../../lib/device/model.ts'
import { kvGet, kvSet } from '../../lib/storage/db.ts'
import { cx } from '../styles.ts'
import { Badge, Button, ConfirmDialog } from '../ui.tsx'

const NOTICE_KEY = 'device:notice:v1'

export function DeviceNotice() {
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-relaxed text-ink-300 marker:text-ink-500">
      <li>
        <strong className="font-medium text-ink-100">Your photos stay on this device.</strong> A small, open AI model, {DEVICE_MODEL_NAME}, runs in
        this browser and only looks at each photo to pick a group. Nothing about the photos is sent anywhere.
      </li>
      <li>
        The first time, the browser downloads the model (about {DEVICE_MODEL_DOWNLOAD_MB} MB) from{' '}
        <a href={DEVICE_MODEL_PAGE} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-volt underline-offset-2 hover:underline">
          Hugging Face <ExternalLink className="size-3" aria-hidden />
        </a>
        , then keeps it for next time. Use Wi-Fi if your data plan is limited.
      </li>
      <li>
        It’s free and <strong className="font-medium text-ink-100">experimental</strong>. In our small test it put {DEVICE_TEST_ACCURACY} photos in
        the right group. Check the groups and move any photo that doesn’t fit.
      </li>
      <li>It sorts photos only. It doesn’t write descriptions, and it can’t recognize who anyone is.</li>
    </ul>
  )
}

/**
 * The one-time notice before the first on-device run (it starts a large download).
 * `start(count, run)` runs right away once the notice has been accepted on this device.
 */
// eslint-disable-next-line react/only-export-components -- the hook and its dialog belong together
export function useDeviceNotice() {
  const [seen, setSeen] = useState<boolean | null>(null)
  const [pending, setPending] = useState<{ count: number; run: () => void } | null>(null)

  useEffect(() => {
    let stop = false
    kvGet<boolean>(NOTICE_KEY)
      .then((v) => !stop && setSeen(v === true))
      .catch(() => !stop && setSeen(false))
    return () => {
      stop = true
    }
  }, [])

  const start = useCallback(
    (count: number, run: () => void) => {
      if (seen) run()
      else setPending({ count, run })
    },
    [seen],
  )

  const dialog = (
    <ConfirmDialog
      open={pending !== null}
      wide
      title="Organize with on-device AI?"
      confirmVariant="primary"
      confirmLabel={`Download model and organize ${pending?.count ?? 0} ${pending?.count === 1 ? 'photo' : 'photos'}`}
      onCancel={() => setPending(null)}
      onConfirm={() => {
        const run = pending?.run
        setPending(null)
        setSeen(true)
        void kvSet(NOTICE_KEY, true)
        run?.()
      }}
      body={<DeviceNotice />}
    />
  )

  return { ready: seen !== null, start, dialog }
}

function Option({
  id,
  icon,
  title,
  badges,
  children,
  action,
  emphasis,
}: {
  id: string
  icon: ReactNode
  title: string
  badges: ReactNode
  children: ReactNode
  action: ReactNode
  emphasis?: boolean
}) {
  return (
    <section
      aria-labelledby={id}
      className={cx(
        'flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:gap-4',
        emphasis ? 'border-sky-deep/40 bg-sky/20' : 'border-ink-700 bg-ink-900',
      )}
    >
      <span className="hidden shrink-0 sm:block">{icon}</span>
      <div className="min-w-0 flex-1">
        <h3 id={id} className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-ink-100">
          {title} {badges}
        </h3>
        <div className="mt-1 text-[12.5px] leading-relaxed text-ink-400">{children}</div>
      </div>
      <div className="self-start sm:self-center">{action}</div>
    </section>
  )
}

export function OnDeviceOption({
  label,
  onRun,
  disabled,
  busy,
  primary,
}: {
  label: string
  onRun: () => void
  disabled?: boolean
  busy?: boolean
  primary?: boolean
}) {
  return (
    <Option
      id="device-heading"
      emphasis={primary}
      icon={<Cpu className="size-5 text-volt" aria-hidden />}
      title="On-device AI"
      badges={
        <>
          {primary && <Badge tone="sky">Recommended</Badge>}
          <Badge tone="volt">Free</Badge>
          <Badge>Experimental</Badge>
        </>
      }
      action={
        <Button size={primary ? 'md' : 'sm'} variant={primary ? 'primary' : 'secondary'} onClick={onRun} disabled={disabled}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Cpu className="size-4" aria-hidden />} {label}
        </Button>
      }
    >
      A small AI model looks at each photo right here in your browser and picks a group. Photos aren’t uploaded. The first time, the browser
      downloads the model (about {DEVICE_MODEL_DOWNLOAD_MB} MB) and keeps it for next time.
    </Option>
  )
}

export function DemoOption({ label, onRun, disabled, primary }: { label: string; onRun: () => void; disabled?: boolean; primary?: boolean }) {
  return (
    <Option
      id="demo-heading"
      icon={<FlaskConical className="size-5 text-warn" aria-hidden />}
      title="Demo Mode"
      badges={<Badge tone="warn">Doesn’t analyze photos</Badge>}
      action={
        <Button size={primary ? 'md' : 'sm'} variant={primary ? 'primary' : 'secondary'} onClick={onRun} disabled={disabled}>
          <FlaskConical className="size-4" aria-hidden /> {label}
        </Button>
      }
    >
      A fallback for trying the workflow. It places photos into groups with a placeholder rule that doesn’t look at them, so the groups
      won’t match what’s in the photos.
    </Option>
  )
}
