// App frame: sidebar on desktop, top bar + slide-out menu on mobile.
import { useEffect, useState } from 'react'
import { Menu, X } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { ErrorBoundary } from '../ErrorBoundary.tsx'
import { LeaveGuard, StorageWarning } from './Safety.tsx'
import { useSession } from '../../state/SessionContext.tsx'
import { useAi } from '../../state/AiContext.tsx'
import { formatGameDate } from '../../lib/gameInfo.ts'
import { cx } from '../styles.ts'
import { NAV_ITEMS } from './navigation.ts'
import { AiModeBadge, SaveIndicator } from './StatusIndicators.tsx'

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 rounded-md">
      <span className="grid size-8 place-items-center rounded-lg bg-volt text-white shadow-sm" aria-hidden>
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M4 17 9 7l4 7 3-5 4 8" />
        </svg>
      </span>
      <span className="leading-none">
        <span className="block font-display text-[15px] font-bold tracking-tight text-volt">GameDay</span>
        <span className="eyebrow block !text-[9px] !tracking-[0.22em]">Studio</span>
      </span>
    </Link>
  )
}

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main">
      <p className="eyebrow px-3 pb-2">Workflow</p>
      <ul className="flex flex-col gap-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          if (!item.to) {
            return (
              <li key={item.label}>
                <span
                  aria-disabled="true"
                  className="flex h-9 cursor-not-allowed items-center gap-3 rounded-lg px-3 text-sm text-ink-500"
                >
                  <Icon className="size-4" aria-hidden />
                  <span className="flex-1">{item.label}</span>
                  <span className="rounded border border-ink-700 px-1.5 text-[10px] font-medium tracking-wide text-ink-500 uppercase">
                    Soon
                  </span>
                </span>
              </li>
            )
          }
          return (
            <li key={item.label}>
              <NavLink
                to={item.to}
                end={item.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cx(
                    'relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                    isActive ? 'bg-volt/[0.08] text-volt' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-volt" aria-hidden />}
                    <Icon className={cx('size-4', isActive && 'text-volt')} aria-hidden />
                    {item.label}
                  </>
                )}
              </NavLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function SidebarContents({ onNavigate }: { onNavigate?: () => void }) {
  const ai = useAi().status
  return (
    <div className="flex h-full flex-col gap-8 px-3 py-5">
      <div className="px-2">
        <Logo />
      </div>
      <NavList onNavigate={onNavigate} />
      <div className="mt-auto px-1">
        <AiModeBadge status={ai} />
      </div>
    </div>
  )
}

function CurrentGameChip() {
  const { game } = useSession()
  if (!game.team.trim() && !game.opponent.trim()) return null
  const date = formatGameDate(game.date, 'short')
  return (
    <Link
      to="/setup"
      className="hidden min-w-0 items-center gap-2 rounded-lg border border-ink-700 bg-ink-850 px-3 py-1.5 text-[13px] hover:border-ink-600 md:flex"
    >
      <span className="size-1.5 shrink-0 rounded-full bg-volt" aria-hidden />
      <span className="truncate font-medium">
        {game.team.trim() || 'Your team'} <span className="text-ink-500">vs</span> {game.opponent.trim() || 'Opponent'}
      </span>
      {date && <span className="shrink-0 text-ink-500">· {date}</span>}
    </Link>
  )
}

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { pathname } = useLocation()

  // Close the mobile menu with Escape (links close it on click); lock page scroll while open.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false)
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [menuOpen])

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-volt px-3 py-2 text-sm font-medium text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh border-r border-ink-700 bg-ink-900 lg:block">
        <SidebarContents />
      </aside>

      {/* Mobile slide-out menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-ink-100/45 backdrop-blur-sm"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
          />
          <div id="mobile-menu" className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-ink-700 bg-ink-900 shadow-2xl">
            <button
              type="button"
              className="absolute top-4 right-3 grid size-9 place-items-center rounded-lg text-ink-300 hover:bg-ink-800"
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
            >
              <X className="size-5" aria-hidden />
            </button>
            <SidebarContents onNavigate={() => setMenuOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-700 bg-ink-900/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <span className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-volt via-volt to-sky" aria-hidden />
          <button
            type="button"
            className="-ml-1.5 grid size-9 place-items-center rounded-lg text-ink-300 hover:bg-ink-800 lg:hidden"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            onClick={() => setMenuOpen(true)}
          >
            <Menu className="size-5" aria-hidden />
          </button>
          <div className="lg:hidden">
            <Logo />
          </div>
          <CurrentGameChip />
          <div className="ml-auto">
            <SaveIndicator compact />
          </div>
        </header>

        <main id="main" className="w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
          <StorageWarning />
          <ErrorBoundary resetKey={pathname}>
            <Outlet />
          </ErrorBoundary>
          <LeaveGuard />
        </main>
      </div>
    </div>
  )
}
