import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'

/**
 * Keys for an open menu: Up and Down move between its items, Escape closes it and puts focus back
 * on the button that opened it.
 */
export function menuKeys(e: KeyboardEvent<HTMLElement>, close: () => void, opener: HTMLElement | null) {
  if (e.key === 'Escape') {
    e.stopPropagation()
    close()
    opener?.focus()
    return
  }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>('.menu-item:not(:disabled)')]
  if (!items.length) return
  e.preventDefault()
  const at = items.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1
  items[next]?.focus()
}

/**
 * A ⋯ button in a card's corner that opens a small menu. It sits over the
 * card rather than beside the title, so the title keeps the card's width.
 * Presses inside never start a drag. children gets close(), and is mounted
 * only while open, so a sub-panel's state resets each time.
 */
export function CardMenu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const close = () => setOpen(false)
  return (
    <span
      className={`card-menu ${open ? 'open' : ''}`}
      data-no-drag
      onKeyDown={(e) => open && menuKeys(e, close, button.current)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close()
      }}
    >
      <button
        ref={button}
        type="button"
        className="menu-btn"
        aria-label={`Actions for ${label}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Ellipsis size={16} strokeWidth={1.75} aria-hidden />
      </button>
      {open && (
        <div className="menu-pop" role="group" aria-label={`Actions for ${label}`}>
          {children(close)}
        </div>
      )}
    </span>
  )
}

/** One action in a CardMenu. */
export function MenuItem({ onClick, danger, children }: { onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={`menu-item ${danger ? 'danger' : ''}`} onClick={onClick}>
      {children}
    </button>
  )
}
