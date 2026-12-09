import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { CircleHelp, Moon, Sun, X } from 'lucide-react'
import { ApiError, type Avatar as AvatarValue, type Persona } from './api'
import { useAvatarImage } from './avatars'
import { neutralSwatch, palette, textOn } from './map/colours'

type Theme = 'oms-dark' | 'oms-light'

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'oms-light' ? 'oms-light' : 'oms-dark'
}

/** Opens the user guide, which the server embeds at /help/, in a new tab. */
export function HelpLink() {
  return (
    <a className="iconbtn" href="/help/" target="_blank" rel="noreferrer" aria-label="Help" title="Help">
      <CircleHelp size={18} strokeWidth={1.75} aria-hidden />
    </a>
  )
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme)
  const next: Theme = theme === 'oms-dark' ? 'oms-light' : 'oms-dark'
  const label = next === 'oms-light' ? 'Light' : 'Dark'
  const Icon = next === 'oms-dark' ? Moon : Sun
  return (
    // A moon offers the dark theme, a sun the light one; the words are the tooltip.
    <button
      type="button"
      className="iconbtn"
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
      <Icon size={18} strokeWidth={1.75} aria-hidden />
    </button>
  )
}

/** The mark (a backbone bar over a staircase of cards, three, two, one) and the wordmark. */
export function Logo({ size = 18 }: { size?: number }) {
  const tiles = [3, 2, 1].flatMap((n, col) =>
    Array.from({ length: n }, (_, row) => (
      <rect key={`${col}-${row}`} className="logo-tile" x={2 + col * 10} y={12 + row * 7} width={8} height={5} rx={1.5} />
    )),
  )
  return (
    <Link to="/" className="logo" aria-label="Oh My Story home" style={{ fontSize: size }}>
      <svg width={Math.round(size * 1.22)} height={Math.round(size * 1.22)} viewBox="0 0 32 32" aria-hidden>
        <rect className="logo-bar" x={2} y={2} width={28} height={8} rx={2.5} />
        {tiles}
      </svg>
      <span aria-hidden>oh my story</span>
    </Link>
  )
}

function initials(name: string): string {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase()
}

/**
 * The person's chosen avatar, drawn in the browser; otherwise (and while DiceBear loads) initials on a
 * swatch picked from their id, so they keep their colour everywhere.
 */
export function Avatar({ id, name, avatar, size = 28 }: { id: string; name: string; avatar?: AvatarValue | null; size?: number }) {
  const src = useAvatarImage(avatar)
  if (src) return <img className="oms-avatar" src={src} width={size} height={size} alt="" aria-hidden />
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const bg = palette[h % palette.length]?.hex ?? neutralSwatch
  return (
    <span
      className="oms-avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: bg, color: textOn(bg) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  )
}

/** A persona's avatar, or (without one, and while it loads) its colour as a dot of dot px. */
export function PersonaMark({ persona, size, dot }: { persona: Persona; size: number; dot: number }) {
  const src = useAvatarImage(persona.avatar)
  if (src) return <img className="oms-avatar" src={src} width={size} height={size} alt="" aria-hidden />
  return <i className="persona-dot" style={{ width: dot, height: dot, background: persona.colour }} aria-hidden />
}

/** Sign-in, setup and invite: the lockup over one box on the canvas. */
export function AuthShell({ kicker, title, children }: { kicker: string; title: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-top">
        <Logo size={32} />
        <ThemeToggle />
      </div>
      <div className="auth-box">
        <p className="label-up">{kicker}</p>
        <h1 className="auth-title">{title}</h1>
        {children}
      </div>
    </main>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-4 block">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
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
    <div role="alert" className="bg-status-blocked-soft text-status-blocked border-status-blocked/40 mb-5 rounded-[var(--oms-radius-md)] border px-4 py-3 font-medium">
      {typeof error === 'string' ? error : errorMessage(error)}
    </div>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="bg-status-done-soft text-status-done border-status-done/40 mb-5 rounded-[var(--oms-radius-md)] border px-4 py-3 font-medium">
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

/** Notices at the bottom centre. Others go after a few seconds; errors stay until dismissed. */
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
    if (t.tone === 'error') return
    const timer = setTimeout(() => dismiss(t.id), 6000)
    return () => clearTimeout(timer)
  }, [t, dismiss])
  return (
    <div role={t.tone === 'error' ? 'alert' : 'status'} className={`toast-item ${t.tone}`}>
      <span className="flex-1">{t.text}</span>
      {t.action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            t.action?.run()
            dismiss(t.id)
          }}
        >
          {t.action.label}
        </button>
      )}
      <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
        <X size={16} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  )
}
