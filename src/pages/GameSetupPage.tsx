import { useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowRight, Check, Circle, Info, ShieldCheck } from 'lucide-react'
import { StartNewGameButton } from '../components/StartNewGameButton.tsx'
import { SaveIndicator } from '../components/layout/StatusIndicators.tsx'
import { Badge, Button, ButtonLink, Card, CardHeader, Field, Segmented, Select, TextArea, TextInput } from '../components/ui.tsx'
import { cx, describedBy } from '../components/styles.ts'
import {
  LIMITS,
  formatGameDate,
  formatGameTime,
  isSetupComplete,
  needsScore,
  platformLabel,
  setupChecklist,
  splitHashtags,
  sportLabel,
  validateGame,
} from '../lib/gameInfo.ts'
import type { GameField } from '../lib/gameInfo.ts'
import { deviceTimeZone } from '../lib/gameClock.ts'
import { GAME_STATUSES, HOME_AWAY, PLATFORMS, SPORTS, TIME_ZONES } from '../lib/options.ts'
import { useGameStatus } from '../lib/useGameStatus.ts'
import { useSession } from '../state/SessionContext.tsx'
import type { GameInfo } from '../../shared/types.ts'

const fieldId = (f: GameField) => `field-${f}`

function Section({ step, title, description, children }: { step: number; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardHeader eyebrow={`Step ${step}`} title={title} description={description} />
      <div className="grid gap-5 p-5">{children}</div>
    </Card>
  )
}

function Counter({ value, max }: { value: string; max: number }) {
  const near = value.length > max * 0.9
  return (
    <span className={cx('text-[11px] tabular-nums', near ? 'text-warn' : 'text-ink-500')} aria-hidden>
      {value.length}/{max}
    </span>
  )
}

export function GameSetupPage() {
  const { game, updateGame, loaded } = useSession()
  const [touched, setTouched] = useState<Partial<Record<GameField, boolean>>>({})
  const [showAll, setShowAll] = useState(false)

  const errors = validateGame(game)
  const liveStatus = useGameStatus(game)
  const deviceZone = deviceTimeZone()
  const errorFor = (f: GameField) => (showAll || touched[f] ? errors[f] : undefined)
  const touch = (f: GameField) => () => setTouched((t) => (t[f] ? t : { ...t, [f]: true }))
  const set = <K extends GameField>(f: K) => (value: GameInfo[K]) => updateGame({ [f]: value } as Partial<GameInfo>)

  /** Props shared by every text-like control. */
  const control = (f: GameField, hint?: ReactNode) => ({
    id: fieldId(f),
    name: f,
    invalid: Boolean(errorFor(f)),
    'aria-describedby': describedBy(fieldId(f), errorFor(f), hint),
    onBlur: touch(f),
    disabled: !loaded,
  })

  const checklist = setupChecklist(game)
  const complete = isSetupComplete(game)
  const doneCount = checklist.filter((i) => i.done).length

  const focusField = (f: GameField) => {
    setShowAll(true)
    const el = document.getElementById(fieldId(f)) ?? document.querySelector<HTMLElement>(`[name="${f}"]`)
    el?.focus()
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  const hints = {
    team: 'As it should appear in captions.',
    notes: (
      <>
        Only confirmed facts. Captions will use these details and nothing else. They won’t guess names, stats or
        results.
      </>
    ),
    handle: 'Your team’s account on the selected platform.',
    hashtags: 'Separate with spaces or commas. The # is optional.',
  }

  return (
    <div>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Game Setup</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-volt sm:text-[28px]">Game information</h1>
          <p className="mt-1.5 max-w-xl text-sm text-ink-400">
            Enter verified details about the game. Changes save automatically to this device.
          </p>
        </div>
        <div className="-ml-3 self-start sm:ml-0 sm:self-auto">
          <StartNewGameButton size="sm" goTo="/setup" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <form className="flex min-w-0 flex-col gap-6" noValidate onSubmit={(e) => e.preventDefault()} aria-label="Game information">
          <Section step={1} title="Matchup">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field id={fieldId('sport')} label="Sport" required error={errorFor('sport')}>
                <Select {...control('sport')} value={game.sport} onChange={(e) => set('sport')(e.target.value)}>
                  <option value="" disabled>
                    Choose a sport
                  </option>
                  {SPORTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </Field>
              {game.sport === 'other' && (
                <Field id={fieldId('sportOther')} label="Sport name" required error={errorFor('sportOther')}>
                  <TextInput
                    {...control('sportOther')}
                    value={game.sportOther}
                    maxLength={LIMITS.name}
                    placeholder="e.g. Beach Volleyball"
                    onChange={(e) => set('sportOther')(e.target.value)}
                  />
                </Field>
              )}
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field id={fieldId('team')} label="Your team" required hint={hints.team} error={errorFor('team')}>
                <TextInput
                  {...control('team', hints.team)}
                  value={game.team}
                  maxLength={LIMITS.name}
                  autoComplete="organization"
                  placeholder="e.g. Westbrook Hawks"
                  onChange={(e) => set('team')(e.target.value)}
                />
              </Field>
              <Field id={fieldId('opponent')} label="Opponent" required error={errorFor('opponent')}>
                <TextInput
                  {...control('opponent')}
                  value={game.opponent}
                  maxLength={LIMITS.name}
                  autoComplete="off"
                  placeholder="e.g. Lakeside Pioneers"
                  onChange={(e) => set('opponent')(e.target.value)}
                />
              </Field>
            </div>
            <Segmented name="homeAway" label="Your team is" value={game.homeAway} options={HOME_AWAY} onChange={set('homeAway')} disabled={!loaded} />
          </Section>

          <Section step={2} title="Date & venue">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field id={fieldId('date')} label="Game date" required error={errorFor('date')}>
                <TextInput {...control('date')} type="date" value={game.date} onChange={(e) => set('date')(e.target.value)} />
              </Field>
              <Field id={fieldId('time')} label="Start time" error={errorFor('time')}>
                <TextInput {...control('time')} type="time" value={game.time} onChange={(e) => set('time')(e.target.value)} />
              </Field>
              <Field id={fieldId('timeZone')} label="Time zone" hint="Where the game is played. Used to tell whether it has started.">
                <Select {...control('timeZone', true)} value={game.timeZone} onChange={(e) => set('timeZone')(e.target.value)}>
                  <option value="">This device ({TIME_ZONES.find((z) => z.id === deviceZone)?.label ?? deviceZone.replace(/_/g, ' ')})</option>
                  {TIME_ZONES.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.label} ({z.id.replace(/_/g, ' ')})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field id={fieldId('venue')} label="Venue" error={errorFor('venue')}>
                <TextInput
                  {...control('venue')}
                  value={game.venue}
                  maxLength={LIMITS.venue}
                  placeholder="e.g. Memorial Arena"
                  onChange={(e) => set('venue')(e.target.value)}
                />
              </Field>
              <Field id={fieldId('occasion')} label="Occasion" error={errorFor('occasion')}>
                <TextInput
                  {...control('occasion')}
                  value={game.occasion}
                  maxLength={LIMITS.occasion}
                  placeholder="e.g. Senior Night, Conference opener"
                  onChange={(e) => set('occasion')(e.target.value)}
                />
              </Field>
            </div>
          </Section>

          <Section
            step={3}
            title="Game details"
            description="Enter a score only if it’s confirmed. With no score entered, captions won’t mention one."
          >
            <Segmented name="status" label="Game status" value={game.status} options={GAME_STATUSES} onChange={set('status')} disabled={!loaded} />
            {game.status === 'upcoming' && liveStatus === 'in-progress' && (
              <p role="note" className="flex items-start gap-2 text-[12.5px] text-ink-400">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                The start time has passed, so captions treat this game as in progress. Mark it Final when it ends.
              </p>
            )}
            {needsScore(game.status) && (
              <div className="grid grid-cols-2 gap-5 sm:max-w-md">
                <Field id={fieldId('teamScore')} label={`${game.team.trim() || 'Your team'} score`} required error={errorFor('teamScore')}>
                  <TextInput
                    {...control('teamScore')}
                    inputMode="numeric"
                    value={game.teamScore}
                    maxLength={3}
                    placeholder="0"
                    className="tabular-nums"
                    onChange={(e) => set('teamScore')(e.target.value.replace(/\D/g, ''))}
                  />
                </Field>
                <Field id={fieldId('opponentScore')} label={`${game.opponent.trim() || 'Opponent'} score`} required error={errorFor('opponentScore')}>
                  <TextInput
                    {...control('opponentScore')}
                    inputMode="numeric"
                    value={game.opponentScore}
                    maxLength={3}
                    placeholder="0"
                    className="tabular-nums"
                    onChange={(e) => set('opponentScore')(e.target.value.replace(/\D/g, ''))}
                  />
                </Field>
              </div>
            )}
            <Field
              id={fieldId('notes')}
              label="Verified notes"
              hint={hints.notes}
              error={errorFor('notes')}
              counter={<Counter value={game.notes} max={LIMITS.notes} />}
            >
              <TextArea
                {...control('notes', hints.notes)}
                value={game.notes}
                maxLength={LIMITS.notes}
                placeholder="e.g. Clinched the conference title. First home win of the season."
                onChange={(e) => set('notes')(e.target.value)}
              />
            </Field>
          </Section>

          <Section step={4} title="Social platform" description="Captions will be written for the platform you choose.">
            <fieldset disabled={!loaded}>
              <legend className="mb-2 text-[13px] font-medium text-ink-300">
                Platform<span className="ml-1 text-volt" aria-hidden>*</span>
              </legend>
              <div
                className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
                aria-describedby={errorFor('platform') ? `${fieldId('platform')}-error` : undefined}
              >
                {PLATFORMS.map((p, i) => {
                  const selected = game.platform === p.id
                  return (
                    <label
                      key={p.id}
                      className={cx(
                        'relative flex cursor-pointer flex-col gap-0.5 rounded-lg border px-3.5 py-3 transition-colors',
                        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-volt',
                        selected ? 'border-sky-deep/60 bg-sky/40' : 'border-ink-700 bg-white hover:border-ink-600',
                      )}
                    >
                      <input
                        type="radio"
                        name="platform"
                        id={i === 0 ? fieldId('platform') : undefined}
                        value={p.id}
                        checked={selected}
                        onChange={() => set('platform')(p.id)}
                        onBlur={touch('platform')}
                        className="sr-only"
                      />
                      <span className="flex items-center justify-between text-sm font-semibold">
                        {p.label}
                        {selected ? (
                          <Check className="size-4 text-volt" aria-hidden />
                        ) : (
                          <Circle className="size-4 text-ink-600" aria-hidden />
                        )}
                      </span>
                      <span className="text-[12px] text-ink-400">{p.description}</span>
                    </label>
                  )
                })}
              </div>
              {errorFor('platform') && (
                <p id={`${fieldId('platform')}-error`} className="mt-2 text-[12px] text-bad" role="alert">
                  {errorFor('platform')}
                </p>
              )}
            </fieldset>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field id={fieldId('teamHandle')} label="Team account" hint={hints.handle} error={errorFor('teamHandle')}>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-ink-500">@</span>
                  <TextInput
                    {...control('teamHandle', hints.handle)}
                    value={game.teamHandle}
                    maxLength={LIMITS.handle}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="teamaccount"
                    className="pl-7"
                    onChange={(e) => set('teamHandle')(e.target.value.replace(/^@+/, ''))}
                  />
                </div>
              </Field>
              <Field id={fieldId('hashtags')} label="Hashtags" hint={hints.hashtags} error={errorFor('hashtags')}>
                <TextInput
                  {...control('hashtags', hints.hashtags)}
                  value={game.hashtags}
                  maxLength={LIMITS.hashtags}
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="#GameDay #GoHawks"
                  onChange={(e) => set('hashtags')(e.target.value)}
                />
              </Field>
            </div>
          </Section>

          {/* Bottom bar: status and next step */}
          <div className="flex flex-col gap-3 rounded-xl border border-ink-700 bg-ink-900 p-4 sm:flex-row sm:items-center sm:justify-between">
            <SaveIndicator />
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {!complete && (
                <Button size="sm" variant="ghost" onClick={() => focusField(checklist.find((i) => !i.done)!.field)}>
                  Show what’s missing
                </Button>
              )}
              <ButtonLink to="/upload" variant={complete ? 'primary' : 'secondary'}>
                Next: Upload photos <ArrowRight className="size-4" aria-hidden />
              </ButtonLink>
            </div>
          </div>
        </form>

        {/* Side panel: checklist + caption facts */}
        <aside className="flex flex-col gap-6 xl:sticky xl:top-20 xl:self-start" aria-label="Setup summary">
          <Card>
            <CardHeader
              eyebrow="Checklist"
              title={complete ? 'Ready for photos' : 'Required details'}
              action={
                <Badge tone={complete ? 'ok' : 'neutral'}>
                  {doneCount}/{checklist.length}
                </Badge>
              }
            />
            <ul className="p-2">
              {checklist.map((item) => (
                <li key={item.label}>
                  <button
                    type="button"
                    onClick={() => focusField(item.field)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-ink-800"
                  >
                    {item.done ? (
                      <Check className="size-4 text-ok" aria-hidden />
                    ) : (
                      <Circle className="size-4 text-ink-600" aria-hidden />
                    )}
                    <span className={item.done ? 'text-ink-300' : 'text-ink-100'}>{item.label}</span>
                    <span className="sr-only">{item.done ? '(done)' : '(missing)'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <CaptionFactsCard game={game} />
        </aside>
      </div>
    </div>
  )
}

function CaptionFactsCard({ game }: { game: GameInfo }) {
  const rows: { label: string; value: string | null }[] = [
    { label: 'Sport', value: sportLabel(game) || null },
    {
      label: 'Matchup',
      value: game.team.trim() && game.opponent.trim() ? `${game.team.trim()} vs ${game.opponent.trim()}` : null,
    },
    { label: 'Date', value: [formatGameDate(game.date), formatGameTime(game.time)].filter(Boolean).join(' · ') || null },
    { label: 'Venue', value: game.venue.trim() || null },
    { label: 'Occasion', value: game.occasion.trim() || null },
    {
      label: 'Score',
      value:
        needsScore(game.status) && game.teamScore && game.opponentScore
          ? `${game.teamScore}–${game.opponentScore} (${game.status === 'final' ? 'final' : 'in progress'})`
          : null,
    },
    { label: 'Notes', value: game.notes.trim() ? `${game.notes.trim().length} characters of verified notes` : null },
    { label: 'Platform', value: platformLabel(game.platform) || null },
    { label: 'Account', value: game.teamHandle.trim() ? `@${game.teamHandle.trim()}` : null },
    { label: 'Hashtags', value: splitHashtags(game.hashtags).map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' ') || null },
  ]
  return (
    <Card>
      <CardHeader
        eyebrow="Caption facts"
        title="What captions can use"
        action={<ShieldCheck className="size-4 shrink-0 text-volt" aria-hidden />}
      />
      <dl className="divide-y divide-ink-700/70 px-5 text-[13px]">
        {rows.map((r) => (
          <div key={r.label} className="flex gap-3 py-2">
            <dt className="w-20 shrink-0 text-ink-500">{r.label}</dt>
            <dd className={cx('min-w-0 break-words', r.value ? 'text-ink-100' : 'text-ink-500 italic')}>
              {r.value ?? (r.label === 'Score' ? 'None, so no score will be mentioned' : 'Not provided')}
            </dd>
          </div>
        ))}
      </dl>
      <p className="flex gap-2 border-t border-ink-700 px-5 py-3 text-[12px] leading-relaxed text-ink-400">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        AI captions will be limited to these facts. Anything else they mention will be flagged for you to verify.
      </p>
    </Card>
  )
}
