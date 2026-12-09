import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Shuffle, X } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { avatarStyles, type AvatarChoice, type AvatarStyle } from '../api'
import { avatarStyleNames, randomSeed, useAvatarImage } from '../avatars'
import { ErrorAlert } from '../ui'

const optionCount = 9
const freshSeeds = () => Array.from({ length: optionCount }, randomSeed)

/**
 * Choosing an avatar, for yourself or a persona: a style tab, then one of nine drawn from random seeds
 * (Shuffle draws nine more). Picking one saves it; the clear button (Use initials, Use colour dot) goes
 * back to none.
 */
export function AvatarChooser(props: {
  title: string
  /** What it looks like now, beside the title. */
  preview: ReactNode
  current: AvatarChoice | null
  clearLabel: string
  save: (a: AvatarChoice | null) => Promise<unknown>
  close: () => void
}) {
  const { current, close } = props
  const qc = useQueryClient()
  const [style, setStyle] = useState<AvatarStyle>(current?.style ?? avatarStyles[0])
  const [seeds, setSeeds] = useState(freshSeeds)
  // The current avatar leads its own style's options, so it can be seen and kept.
  const shown = current?.style === style ? [current.seed, ...seeds.slice(1)] : seeds
  const save = useMutation({
    mutationFn: props.save,
    onSuccess: async () => {
      // Every list that names people (members, comments, presence on reconnect) picks it up.
      await qc.invalidateQueries()
      close()
    },
  })

  return createPortal(
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className="palette avatar-chooser"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
      >
        <div className="flex items-center gap-3">
          {props.preview}
          <h2 className="box-title flex-1">{props.title}</h2>
          <button type="button" className="iconbtn iconbtn-sm" aria-label="Close" onClick={close}>
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
        <ErrorAlert error={save.error} />
        <div className="seg avatar-styles" role="group" aria-label="Style">
          {avatarStyles.map((s) => (
            <button key={s} type="button" aria-pressed={s === style} onClick={() => setStyle(s)}>
              {avatarStyleNames[s]}
            </button>
          ))}
        </div>
        <ul className="avatar-options" aria-label={`${avatarStyleNames[style]} avatars`}>
          {shown.map((seed, i) => (
            <li key={`${style}-${seed}`}>
              <Option
                choice={{ style, seed }}
                label={`${avatarStyleNames[style]} avatar ${i + 1}`}
                current={current?.style === style && current.seed === seed}
                autoFocus={i === 0}
                disabled={save.isPending}
                pick={(c) => save.mutate(c)}
              />
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-sm btn-ol" onClick={() => setSeeds(freshSeeds())}>
            <Shuffle size={14} strokeWidth={1.75} aria-hidden />
            Shuffle
          </button>
          <span className="flex-1" />
          <button type="button" className="btn btn-sm btn-ghost" disabled={!current || save.isPending} onClick={() => save.mutate(null)}>
            {props.clearLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Option(props: { choice: AvatarChoice; label: string; current: boolean; autoFocus: boolean; disabled: boolean; pick: (c: AvatarChoice) => void }) {
  const src = useAvatarImage(props.choice)
  return (
    <button
      type="button"
      className="avatar-option"
      aria-label={props.label}
      aria-pressed={props.current}
      autoFocus={props.autoFocus}
      disabled={props.disabled}
      onClick={() => props.pick(props.choice)}
    >
      {src ? <img src={src} width={64} height={64} alt="" /> : <span className="avatar-option-wait" />}
    </button>
  )
}
