import { createContext, useContext, useEffect, useState } from 'react'
import { api, generated, type Avatar, type AvatarChoice, type AvatarStyle } from './api'

/** The chooser's names for the styles, in the order it shows them. */
export const avatarStyleNames: Record<AvatarStyle, string> = {
  notionists: 'Notionists',
  'notionists-neutral': 'Notionists Neutral',
  'open-peeps': 'Open Peeps',
  'pixel-art': 'Pixel Art',
  shapes: 'Shapes',
  rings: 'Rings',
}

type StyleModule = Parameters<typeof import('@dicebear/core').createAvatar>[0]

// Each style is its own chunk, loaded the first time an avatar in it is drawn (docs/M7.md).
const styles: Record<AvatarStyle, () => Promise<StyleModule>> = {
  notionists: () => import('@dicebear/notionists'),
  'notionists-neutral': () => import('@dicebear/notionists-neutral'),
  'open-peeps': () => import('@dicebear/open-peeps'),
  'pixel-art': () => import('@dicebear/pixel-art'),
  shapes: () => import('@dicebear/shapes'),
  rings: () => import('@dicebear/rings'),
}

// Soft tints for the disc behind the figure; DiceBear picks one from the seed.
const tints = ['f6dcc9', 'f5e6b8', 'd9eacb', 'cde3f0', 'e2d8f1', 'f3d3de']

const keyOf = (a: AvatarChoice) => `${a.style}\n${a.seed}`

/** data: URLs already drawn, by style and seed. Drawing is cheap but cards can show many avatars. */
const drawn = new Map<string, string>()

/** Draws a into a data: URL (the app's CSP allows data: images), loading DiceBear on first use. */
export async function drawAvatar(a: AvatarChoice): Promise<string> {
  const key = keyOf(a)
  const hit = drawn.get(key)
  if (hit) return hit
  const [{ createAvatar }, style] = await Promise.all([import('@dicebear/core'), styles[a.style]()])
  const uri = createAvatar(style, { seed: a.seed, backgroundColor: tints, radius: 50 }).toDataUri()
  drawn.set(key, uri)
  return uri
}

/** Where an uploaded avatar is fetched: through the session, or through the link on a share page. */
export const AvatarImageURL = createContext<(id: string) => string>(api.avatarURL)

/**
 * The URL to show a as: an uploaded picture's, or a generated avatar drawn as a data: URL. null
 * while a generated one loads, and when a is null (show initials).
 */
export function useAvatarImage(a: Avatar | null | undefined): string | null {
  const imageURL = useContext(AvatarImageURL)
  const g = generated(a)
  const key = g ? keyOf(g) : null
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!g || drawn.has(keyOf(g))) return
    let live = true
    void drawAvatar(g).then(() => live && redraw((n) => n + 1))
    return () => {
      live = false
    }
  }, [key]) // key stands for g
  if (a && 'image' in a) return imageURL(a.image)
  return key ? (drawn.get(key) ?? null) : null
}

/** A fresh seed for the chooser's options. */
export const randomSeed = () => crypto.randomUUID().slice(0, 8)
