import type { CSSProperties } from 'react'

/** Swatches offered for objectives, activities and steps (the design system's swatch-* tokens); any other #RRGGBB can be picked too. */
export const palette: { name: string; hex: string }[] = [
  { name: 'Marigold', hex: '#F5B21B' },
  { name: 'Coral', hex: '#E8664A' },
  { name: 'Rose', hex: '#D9608F' },
  { name: 'Violet', hex: '#7C5CC4' },
  { name: 'Blue', hex: '#2E6CC7' },
  { name: 'Teal', hex: '#1E9A8A' },
  { name: 'Green', hex: '#4C9A3C' },
  { name: 'Slate', hex: '#6B7280' },
]

/** The fallback swatch: Slate. */
export const neutralSwatch = '#6B7280'

/** Ink or white text on a colour, whichever contrasts more (WCAG). */
export function textOn(hex: string): '#17181C' | '#FFFFFF' {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const l = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  // Contrast with ink (#17181C, luminance 0.0087) against contrast with white.
  return (l + 0.05) / 0.0587 >= 1.05 / (l + 0.05) ? '#17181C' : '#FFFFFF'
}

/** CSS variables for a coloured backbone card; none for the level's default look. */
export function nodeStyle(colour: string | null): CSSProperties {
  return colour ? ({ '--node-bg': colour, '--node-fg': textOn(colour) } as CSSProperties) : {}
}
