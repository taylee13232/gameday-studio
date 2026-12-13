// Catches unexpected crashes while showing a page, so one broken screen doesn't
// blank the whole app. Saved work lives in on-device storage and isn't affected.
import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

interface Props {
  children: ReactNode
  /** Changing this (e.g. the page address) clears the error. */
  resetKey?: string
  /** Whole-app fallback: no app frame is available to link from. */
  fullPage?: boolean
}

interface State {
  error: Error | null
  key?: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Only the error name, never page data or photos.
    console.error('GameDay Studio: a screen crashed', error.name, info.componentStack?.split('\n')[1]?.trim() ?? '')
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className={this.props.fullPage ? 'grid min-h-dvh place-items-center p-6' : 'py-10'}>
        <div className="mx-auto max-w-md rounded-xl border border-ink-600 bg-ink-850 p-6">
          <h1 className="flex items-center gap-2 font-display text-lg font-semibold">
            <AlertTriangle className="size-5 text-warn" aria-hidden /> Something went wrong on this screen
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            Your game details, photos, groups and captions are saved on this device and haven’t been lost. Reload the page to continue
            {this.props.fullPage ? '.' : ', or pick another step from the menu.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex h-9 items-center gap-2 rounded-lg bg-volt px-4 text-sm font-semibold text-ink-950 hover:brightness-110"
          >
            <RotateCcw className="size-4" aria-hidden /> Reload
          </button>
        </div>
      </div>
    )
  }
}
