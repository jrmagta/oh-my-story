import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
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

/** Room kept between a menu and the window's edges. */
const edge = 8

/**
 * A ⋯ button in a card's corner that opens a small menu. It sits over the
 * card rather than beside the title, so the title keeps the card's width.
 * The open menu is drawn in <body>, fixed to the window: inside the card it
 * would sit under whatever later cards raise (their ⋯ buttons, add slots),
 * and the map would clip it at its left edge. It hangs below the button,
 * right edges aligned, and moves to stay in the window. Presses inside never
 * start a drag. A press outside, Escape, or focus leaving closes it. children
 * gets close(), and is mounted only while open, so a sub-panel's state resets
 * each time.
 */
export function CardMenu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const close = () => setOpen(false)

  useLayoutEffect(() => {
    const el = pop.current
    if (!open || !el) return
    const place = () => {
      const b = button.current?.getBoundingClientRect()
      if (!b) return
      const w = el.offsetWidth
      const h = el.offsetHeight
      const left = Math.max(edge, Math.min(b.right - w, window.innerWidth - edge - w))
      // Keep clear of the deployment's banner bars too, at the window's top and bottom.
      const bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--oms-banner-height')) || 0
      const below = b.bottom + 4
      const top = below + h > window.innerHeight - edge - bar && b.top - 4 - h >= edge + bar ? b.top - 4 - h : below
      el.style.left = `${left}px`
      el.style.top = `${top}px`
      el.style.visibility = 'visible'
    }
    place()
    const resized = new ResizeObserver(place)
    resized.observe(el)
    const outside = (e: Event) => {
      const t = e.target as Node
      if (!el.contains(t) && !button.current?.contains(t)) close()
    }
    const escape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Before anything else: Escape here closes the menu, not the panel behind it.
      e.stopPropagation()
      close()
      button.current?.focus()
    }
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    return () => {
      resized.disconnect()
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return (
    <span
      className={`card-menu ${open ? 'open' : ''}`}
      data-no-drag
      onKeyDown={(e) => open && menuKeys(e, close, button.current)}
      onBlur={(e) => {
        const to = e.relatedTarget
        if (to && !e.currentTarget.contains(to) && !pop.current?.contains(to)) close()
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
      {open &&
        createPortal(
          <div ref={pop} className="menu-pop floating" role="group" aria-label={`Actions for ${label}`} data-no-drag>
            {children(close)}
          </div>,
          document.body,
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
