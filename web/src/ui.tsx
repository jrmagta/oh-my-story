import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from './api'

type Theme = 'oms-dark' | 'oms-light'

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'oms-light' ? 'oms-light' : 'oms-dark'
}

/** Opens the user guide, which the server embeds at /help/, in a new tab. */
export function HelpLink() {
  return (
    <a className="theme-toggle" href="/help/" target="_blank" rel="noreferrer" aria-label="Help" title="Help">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.7M12 17.2v.1" />
      </svg>
    </a>
  )
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme)
  const next: Theme = theme === 'oms-dark' ? 'oms-light' : 'oms-dark'
  const label = next === 'oms-light' ? 'Light' : 'Dark'
  return (
    // A moon offers the dark theme, a sun the light one; the words are the tooltip.
    <button
      type="button"
      className="theme-toggle"
      aria-label={`Switch to ${label.toLowerCase()} theme`}
      title={`Switch to ${label.toLowerCase()} theme`}
      onClick={() => {
        document.documentElement.dataset.theme = next
        try {
          localStorage.setItem('oms-theme', next)
        } catch {
          // Private windows may refuse storage; the switch still applies to this page.
        }
        setTheme(next)
      }}
    >
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
        {next === 'oms-dark' ? (
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
        ) : (
          <>
            <circle cx="12" cy="12" r="4.2" />
            <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
          </>
        )}
      </svg>
    </button>
  )
}

/** The mark (a backbone bar over a staircase of cards, three, two, one) and the wordmark. */
export function Logo() {
  const tiles = [3, 2, 1].flatMap((n, col) =>
    Array.from({ length: n }, (_, row) => (
      <rect key={`${col}-${row}`} className="logo-tile" x={2 + col * 10} y={12 + row * 7} width={8} height={5} rx={1.5} />
    )),
  )
  return (
    <Link to="/" className="logo" aria-label="Oh My Story home">
      <svg width={22} height={22} viewBox="0 0 32 32" aria-hidden>
        <rect className="logo-bar" x={2} y={2} width={28} height={8} rx={2.5} />
        {tiles}
      </svg>
      <span aria-hidden>oh my story</span>
    </Link>
  )
}

const avatarColours = ['amber', 'green', 'red'] as const

function initials(name: string): string {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase()
}

export function Avatar({ id, name, size = 30 }: { id: string; name: string; size?: number }) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (
    <span
      className={`ring-disc ${avatarColours[h % avatarColours.length]}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.37) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  )
}

/** Logo-only chrome for the sign-in, setup and invite screens. */
export function AuthShell({ kicker, title, children }: { kicker: string; title: string; children: ReactNode }) {
  return (
    <>
      <header className="topnav">
        <Logo />
        <div className="flex-1" />
        <ThemeToggle />
      </header>
      <main className="mx-auto w-full max-w-[440px] px-4 py-14">
        <p className="label-up">{kicker}</p>
        <h1 className="up mt-1 mb-8 text-[40px] leading-none tracking-tight">{title}</h1>
        {children}
      </main>
    </>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-4 block">
      <span className="label-up mb-1.5 block">{label}</span>
      {children}
      {hint && <span className="text-ink-muted mt-1 block text-[13px] font-medium">{hint}</span>}
    </label>
  )
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message
  return 'Something went wrong. Check your connection and try again.'
}

export function ErrorAlert({ error }: { error: unknown }) {
  if (!error) return null
  return (
    <div role="alert" className="bg-status-blocked-soft text-status-blocked mb-5 rounded-[var(--oms-radius-md)] px-4 py-3 font-semibold">
      {typeof error === 'string' ? error : errorMessage(error)}
    </div>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="bg-status-done-soft text-status-done mb-5 rounded-[var(--oms-radius-md)] px-4 py-3 font-semibold">
      {children}
    </div>
  )
}

export function Loading() {
  return (
    <div className="flex justify-center py-24" role="status" aria-label="Loading">
      <span className="loading loading-spinner loading-lg text-primary" />
    </div>
  )
}

/** Two clicks: the first arms the button for a few seconds, the second acts. */
export function ConfirmButton(props: { label: string; confirm: string; name: string; busy: boolean; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const t = setTimeout(() => setArmed(false), 4000)
    return () => clearTimeout(t)
  }, [armed])
  return (
    <button
      type="button"
      className={`btn btn-sm ${armed ? 'btn-error' : 'btn-ol'}`}
      aria-label={armed ? `${props.confirm}: ${props.name}` : `${props.label} ${props.name}`}
      disabled={props.busy}
      onClick={() => (armed ? props.onConfirm() : setArmed(true))}
    >
      {armed ? props.confirm : props.label}
    </button>
  )
}

/**
 * Text that becomes an input when editable and clicked. Enter or leaving the
 * field saves; Escape cancels. Saving an empty or unchanged value does nothing.
 */
export function InlineText(props: {
  value: string
  label: string
  editable: boolean
  onSave: (v: string) => void
  className?: string
  maxLength?: number
}) {
  const [editing, setEditing] = useState(false)
  if (!props.editable) return <span className={props.className}>{props.value}</span>
  if (!editing) {
    return (
      <button
        type="button"
        className={`inline-edit ${props.className ?? ''}`}
        aria-label={`Rename ${props.label}`}
        onClick={() => setEditing(true)}
      >
        {props.value}
      </button>
    )
  }
  return (
    <TextInput
      label={`New name for ${props.label}`}
      initial={props.value}
      maxLength={props.maxLength ?? 500}
      // Takes the colours of whatever it is on (a coloured panel header, a card): see .title-input.
      className={`title-input ${props.className ?? ''}`}
      onDone={(v) => {
        setEditing(false)
        if (v !== null && v !== props.value) props.onSave(v)
      }}
    />
  )
}

/** A one-line input that reports its trimmed value on Enter or blur, or null on Escape or when empty. */
export function TextInput(props: {
  label: string
  initial?: string
  placeholder?: string
  maxLength?: number
  className?: string
  keepOpen?: boolean
  onDone: (v: string | null) => void
}) {
  const [value, setValue] = useState(props.initial ?? '')
  const done = useRef(false)
  const finish = (v: string | null) => {
    if (done.current) return
    const t = v?.trim() ?? ''
    if (props.keepOpen && v !== null && t) {
      props.onDone(t)
      setValue('')
      return
    }
    done.current = true
    props.onDone(t ? t : null)
  }
  return (
    <input
      autoFocus
      className={`input input-sm w-full ${props.className ?? ''}`}
      aria-label={props.label}
      placeholder={props.placeholder}
      maxLength={props.maxLength ?? 500}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(props.keepOpen ? null : value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(value)
        } else if (e.key === 'Escape') {
          finish(null)
        }
      }}
    />
  )
}

export interface ToastMessage {
  id: number
  text: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

/** Bottom-left notices that disappear after a few seconds. */
export function Toasts({ items, dismiss }: { items: ToastMessage[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <Toast key={t.id} t={t} dismiss={dismiss} />
      ))}
    </div>
  )
}

function Toast({ t, dismiss }: { t: ToastMessage; dismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(t.id), t.tone === 'error' ? 8000 : 6000)
    return () => clearTimeout(timer)
  }, [t, dismiss])
  return (
    <div role={t.tone === 'error' ? 'alert' : 'status'} className={`toast-item ${t.tone}`}>
      <span className="flex-1">{t.text}</span>
      {t.action && (
        <button
          type="button"
          className="btn btn-xs btn-ol"
          onClick={() => {
            t.action?.run()
            dismiss(t.id)
          }}
        >
          {t.action.label}
        </button>
      )}
    </div>
  )
}
