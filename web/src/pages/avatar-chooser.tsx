import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Shuffle, X } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, avatarStyles, type AvatarChoice, type AvatarStyle, type User } from '../api'
import { avatarStyleNames, randomSeed, useAvatarImage } from '../avatars'
import { Avatar, ErrorAlert } from '../ui'

const optionCount = 9
const freshSeeds = () => Array.from({ length: optionCount }, randomSeed)

/**
 * Your own avatar: a style tab, then one of nine drawn from random seeds (Shuffle draws nine more).
 * Picking one saves it; Use initials goes back to none.
 */
export function AvatarChooser({ user, close }: { user: User; close: () => void }) {
  const qc = useQueryClient()
  const [style, setStyle] = useState<AvatarStyle>(user.avatar?.style ?? avatarStyles[0])
  const [seeds, setSeeds] = useState(freshSeeds)
  // The current avatar leads its own style's options, so it can be seen and kept.
  const shown = user.avatar?.style === style ? [user.avatar.seed, ...seeds.slice(1)] : seeds
  const save = useMutation({
    mutationFn: api.putMyAvatar,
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
        aria-label="Your avatar"
        onKeyDown={(e) => {
          if (e.key === 'Escape') close()
        }}
      >
        <div className="flex items-center gap-3">
          <Avatar id={user.id} name={user.displayName} avatar={user.avatar} size={40} />
          <h2 className="box-title flex-1">Your avatar</h2>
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
                current={user.avatar?.style === style && user.avatar.seed === seed}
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
          <button type="button" className="btn btn-sm btn-ghost" disabled={!user.avatar || save.isPending} onClick={() => save.mutate(null)}>
            Use initials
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
