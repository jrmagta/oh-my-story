import type { ReactNode } from 'react'
import { Check, Lock } from 'lucide-react'
import type { Category } from '../api'

/** The glyph for a status category: an empty ring, a half-filled ring, a check, a lock. Shape, not only colour. */
function StatusGlyph({ category }: { category: Category }) {
  if (category === 'done') return <Check size={12} strokeWidth={2.5} aria-hidden />
  if (category === 'blocked') return <Lock size={12} strokeWidth={2.5} aria-hidden />
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden>
      <circle cx={6} cy={6} r={4.5} fill="none" stroke="currentColor" strokeWidth={1.5} />
      {category === 'doing' && <path d="M6 1.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" />}
    </svg>
  )
}

/**
 * A status: its glyph and the workflow's own name, on the category's soft tint. compact shows the
 * glyph alone and keeps the name for screen readers (and text search).
 */
export function StatusChip({ category, name, compact }: { category: Category; name: string; compact?: boolean }) {
  return (
    <span className={`status-chip ${category} ${compact ? 'compact' : ''}`} title={compact ? name : undefined}>
      <StatusGlyph category={category} />
      {compact ? <span className="sr-only">{name}</span> : name}
    </span>
  )
}

/** An estimate: a mono figure in a pill whose ring takes the status colour; done fills it. */
export function Estimate({ value, category, title }: { value: string; category: Category; title: string }) {
  return (
    <span className={`estimate ${category}`} title={title}>
      {value}
    </span>
  )
}

/** A small count with an icon, on a card's footer; title says what it counts. */
export function Count({ icon, n, title, children }: { icon: ReactNode; n: number; title: string; children?: ReactNode }) {
  return (
    <span className="count" title={title}>
      {icon}
      {n}
      {children}
    </span>
  )
}
