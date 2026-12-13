// On-device AI (experimental): a small model runs in this browser, so photos
// are never uploaded. Shown on the Organize page next to the other options.
import { useEffect, useState } from 'react'
import { Cpu, ExternalLink } from 'lucide-react'
import { deviceSupported } from '../../lib/device/deviceClassifier.ts'
import { DEVICE_MODEL_DOWNLOAD_MB, DEVICE_MODEL_NAME, DEVICE_MODEL_PAGE, DEVICE_TEST_ACCURACY } from '../../lib/device/model.ts'
import { kvGet, kvSet } from '../../lib/storage/db.ts'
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

export function DevicePanel({ count, label, onRun, disabled }: { count: number; label: string; onRun: () => void; disabled?: boolean }) {
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [seen, setSeen] = useState<boolean | null>(null)
  const supported = deviceSupported()

  useEffect(() => {
    let stop = false
    kvGet<boolean>(NOTICE_KEY)
      .then((v) => !stop && setSeen(v === true))
      .catch(() => !stop && setSeen(false))
    return () => {
      stop = true
    }
  }, [])

  const start = () => {
    if (seen) onRun()
    else setNoticeOpen(true)
  }

  return (
    <section aria-labelledby="device-heading" className="flex flex-col gap-3 rounded-xl border border-ink-700 bg-ink-900 p-4 sm:flex-row sm:items-center sm:gap-4">
      <Cpu className="hidden size-5 shrink-0 text-volt sm:block" aria-hidden />
      <div className="min-w-0 flex-1">
        <h2 id="device-heading" className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-ink-100">
          On-device AI <Badge tone="volt">Free</Badge> <Badge>Experimental</Badge>
        </h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-400">
          {supported
            ? 'Sorts photos with a small AI model that runs in this browser. Photos aren’t uploaded.'
            : 'This browser can’t run the on-device model (it needs Web Workers and WebAssembly).'}
        </p>
      </div>
      <Button size="sm" variant="secondary" onClick={start} disabled={disabled || !supported || count === 0 || seen === null} className="self-start sm:self-center">
        <Cpu className="size-3.5" aria-hidden /> {label}
      </Button>
      <ConfirmDialog
        open={noticeOpen}
        wide
        title="Organize with on-device AI?"
        confirmVariant="primary"
        confirmLabel={`Download model and organize ${count} ${count === 1 ? 'photo' : 'photos'}`}
        onCancel={() => setNoticeOpen(false)}
        onConfirm={() => {
          setNoticeOpen(false)
          setSeen(true)
          void kvSet(NOTICE_KEY, true)
          onRun()
        }}
        body={<DeviceNotice />}
      />
    </section>
  )
}
