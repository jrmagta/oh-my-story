import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Attachment, type FileOwner, type Link } from '../api'
import { errorMessage } from '../ui'
import { mapKey, useMap } from '../pages/map'
import { ago } from './history'

/** The types the server sends for the browser to show; the rest download. */
export const imageTypes = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

/** "512 B", "48 KB", "2.4 MB", "12 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  const mb = kb / 1024
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

interface Upload {
  id: string
  name: string
  done: number
  error?: string
}

/**
 * A card's links and files, in the Details tab. Editors add a link with Add
 * link, and drop files anywhere on the section or pick them with Add files;
 * each uploads at once with its own progress bar. Images show a thumbnail
 * that opens full size.
 */
export function AttachmentSection({ owner }: { owner: FileOwner }) {
  const { ws, view, canEdit, run, files: source } = useMap()
  const qc = useQueryClient()
  const files = useQuery({
    queryKey: [...mapKey(ws.slug, view.map.id), 'attachments', owner.id],
    queryFn: () => source.list(owner),
  })
  const links = useQuery({
    queryKey: [...mapKey(ws.slug, view.map.id), 'links', owner.id],
    queryFn: () => source.links(owner),
  })
  const [addingLink, setAddingLink] = useState(false)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const change = (id: string, f: (u: Upload) => Upload | null) =>
    setUploads((us) => us.flatMap((u) => (u.id === id ? (f(u) ?? []) : [u])))
  const add = (list: FileList | null) => {
    for (const file of Array.from(list ?? [])) {
      const id = crypto.randomUUID()
      setUploads((us) => [...us, { id, name: file.name, done: 0 }])
      api
        .uploadAttachment(ws.slug, view.map.id, owner, file, (done) => change(id, (u) => ({ ...u, done })))
        .then(async () => {
          // The list and the card's count both come from the map's queries.
          await qc.invalidateQueries({ queryKey: mapKey(ws.slug, view.map.id) })
          change(id, () => null)
        })
        .catch((e: unknown) => change(id, (u) => ({ ...u, error: errorMessage(e) })))
    }
  }
  const hasFiles = (e: React.DragEvent) => canEdit && e.dataTransfer.types.includes('Files')

  const list = files.data ?? []
  const linkList = links.data ?? []
  const total = list.length + linkList.length
  return (
    <section
      className={`border-line border-b px-5 py-4 attachments ${over ? 'drop-over' : ''}`}
      aria-label="Attachments"
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        add(e.dataTransfer.files)
      }}
    >
      <div className="mb-2 flex items-center">
        <h3 className="label-up flex-1">Attachments{total > 0 && ` (${total})`}</h3>
        {canEdit && (
          <>
            {!addingLink && (
              <button type="button" className="btn btn-xs btn-ol mr-2" onClick={() => setAddingLink(true)}>
                + Add link
              </button>
            )}
            <button type="button" className="btn btn-xs btn-ol" onClick={() => input.current?.click()}>
              + Add files
            </button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              aria-label="Files to attach"
              onChange={(e) => {
                add(e.target.files)
                e.target.value = ''
              }}
            />
          </>
        )}
      </div>
      {addingLink && <AddLinkForm owner={owner} onDone={() => setAddingLink(false)} />}
      <LinkList
        links={linkList}
        onRemove={
          canEdit
            ? (l) =>
                run(() => api.deleteLink(ws.slug, view.map.id, l.id), {
                  done: `Deleted ${l.title || l.url}`,
                  undo: () => api.restoreLink(ws.slug, view.map.id, l.id),
                })
            : undefined
        }
      />
      <FileList
        files={list}
        removeLabel="Delete"
        onRemove={
          canEdit
            ? (a) =>
                run(() => api.deleteAttachment(ws.slug, view.map.id, a.id), {
                  done: `Deleted ${a.name}`,
                  undo: () => api.restoreAttachment(ws.slug, view.map.id, a.id),
                })
            : undefined
        }
      />
      {uploads.length > 0 && (
        <ul className="att-list" aria-label="Uploading">
          {uploads.map((u) => (
            <li key={u.id} className={u.error ? 'failed' : ''}>
              <span className="min-w-0 flex-1">
                <span className="att-name">{u.name}</span>
                {u.error ? (
                  <span className="att-meta att-error" role="alert">
                    {u.error}
                  </span>
                ) : (
                  <progress className="att-progress" value={u.done} max={1} aria-label={`Uploading ${u.name}`} />
                )}
              </span>
              {u.error && (
                <button type="button" className="att-x" aria-label={`Dismiss ${u.name}`} onClick={() => change(u.id, () => null)}>
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {files.isSuccess && links.isSuccess && total === 0 && uploads.length === 0 && !addingLink && (
        <p className="text-ink-muted font-medium">{canEdit ? 'Drop files here, or use Add files.' : 'No files or links.'}</p>
      )}
    </section>
  )
}

/** The address and optional title of a new link; Enter adds it, Escape cancels. */
function AddLinkForm({ owner, onDone }: { owner: FileOwner; onDone: () => void }) {
  const { ws, view } = useMap()
  const qc = useQueryClient()
  const [url, setUrl] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const submit = async () => {
    setSaving(true)
    setError(null)
    try {
      await api.addLink(ws.slug, view.map.id, owner, { url: url.trim(), title: title.trim() })
      // The list and the card's count both come from the map's queries.
      await qc.invalidateQueries({ queryKey: mapKey(ws.slug, view.map.id) })
      onDone()
    } catch (e) {
      setError(errorMessage(e))
      setSaving(false)
    }
  }
  return (
    <form
      className="link-form"
      aria-label="Add link"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onDone()
        }
      }}
    >
      <input
        className="input input-sm w-full"
        type="url"
        required
        autoFocus
        placeholder="https://…"
        aria-label="Link address"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <input
        className="input input-sm w-full"
        placeholder="Title (optional)"
        aria-label="Link title"
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {error && (
        <p className="att-error text-sm font-semibold" role="alert">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn btn-xs btn-primary" disabled={saving || !url.trim()}>
          Add link
        </button>
        <button type="button" className="btn btn-xs btn-ol" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** The host a link points at, without "www.", for the line under its title. */
function linkHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Links as a list: the title (or address) opens it in a new tab, then host, who added it and age. */
export function LinkList({ links, onRemove }: { links: Link[]; onRemove?: (l: Link) => void }) {
  const { shared } = useMap()
  if (links.length === 0) return null
  return (
    <ul className="att-list" aria-label="Links">
      {links.map((l) => {
        const name = l.title || l.url
        return (
          <li key={l.id}>
            <span className="att-icon" aria-hidden>
              <LinkIcon />
            </span>
            <span className="min-w-0 flex-1">
              <a className="att-name" href={l.url} target="_blank" rel="noopener noreferrer">
                {name}
              </a>
              <span className="att-meta">
                {[linkHost(l.url), ...(shared ? [] : [l.adderName || 'Removed user']), ago(l.createdAt)].join(' · ')}
              </span>
            </span>
            {onRemove && (
              <button type="button" className="att-x" aria-label={`Delete ${name}`} onClick={() => onRemove(l)}>
                ✕
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export function LinkIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size}>
      <path
        d="M6.5 9.5l3-3M7 4.5l1-1a2.8 2.8 0 0 1 4 4l-1 1M9 11.5l-1 1a2.8 2.8 0 0 1-4-4l1-1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * Files as a list: images as thumbnails that open full size, the name as a
 * download link, then size, uploader and age. onRemove adds a ✕ to each.
 */
export function FileList({
  files,
  label = 'Files',
  removeLabel = 'Remove',
  onRemove,
}: {
  files: Attachment[]
  label?: string
  removeLabel?: string
  onRemove?: (a: Attachment) => void
}) {
  const { shared, files: source } = useMap()
  const [viewing, setViewing] = useState<Attachment | null>(null)
  if (files.length === 0) return null
  return (
    <>
      <ul className="att-list" aria-label={label}>
        {files.map((a) => {
          const url = source.url(a.id)
          return (
            <li key={a.id}>
              {imageTypes.has(a.contentType) ? (
                <button type="button" className="att-thumb" aria-label={`View ${a.name}`} onClick={() => setViewing(a)}>
                  <img src={url} alt="" loading="lazy" />
                </button>
              ) : (
                <span className="att-icon" aria-hidden>
                  <FileIcon />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <a className="att-name" href={url} download={a.name}>
                  {a.name}
                </a>
                <span className="att-meta">
                  {[fileSize(a.size), ...(shared ? [] : [a.uploaderName || 'Removed user']), ago(a.createdAt)].join(' · ')}
                </span>
              </span>
              {onRemove && (
                <button type="button" className="att-x" aria-label={`${removeLabel} ${a.name}`} onClick={() => onRemove(a)}>
                  ✕
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {viewing && <ImageViewer file={viewing} url={source.url(viewing.id)} onClose={() => setViewing(null)} />}
    </>
  )
}

/** An image full size, over everything; Escape, Close or a click outside it closes. */
function ImageViewer({ file, url, onClose }: { file: Attachment; url: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="att-viewer"
      aria-label={file.name}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close()
      }}
    >
      <img src={url} alt={file.name} />
      <div className="att-viewer-bar">
        <span className="min-w-0 flex-1 truncate font-bold">{file.name}</span>
        <a className="btn btn-xs btn-ol" href={url} download={file.name}>
          Download
        </a>
        <button type="button" className="btn btn-xs btn-primary" onClick={() => ref.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}

export function FileIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size}>
      <path d="M4 1.5h5l3.5 3.5v9.5h-8.5z M9 1.5V5h3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}
