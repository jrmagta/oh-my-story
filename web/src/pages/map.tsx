import { createContext, useCallback, useContext, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Link2, MessageSquare, Paperclip, Plus, X } from 'lucide-react'
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router'
import { api, ApiError, atLeast, type Category, type Level, type MapNode, type MapView, type Membership, type Release, type Status, type Step, type Attachment, type FileOwner, type Link as CardLink } from '../api'
import { MapDnd, refs, useDrag, useDrop, useStillClick } from '../map/dnd'
import { HistoryList } from '../map/HistoryList'
import { liveLabel, useLiveMap, type LiveState, type PresentUser } from '../map/live'
import { backbone, bands, cellKey, cells, inheritedColour, nodeColour, type Adding, type Band, type Card, type Column } from '../map/layout'
import { amount, formatEstimate, progress, totals, type Total, type Totals } from '../map/estimates'
import { neutralSwatch, nodeStyle, palette } from '../map/colours'
import { colourFor, TagChooser } from '../map/TagPicker'
import { CardMenu, MenuItem } from '../map/CardMenu'
import { Count, Estimate, StatusChip } from '../map/StepBits'
import { matching, readFilter, writeFilter, type Filter } from '../map/filter'
import { FilterBar } from '../map/FilterBar'
import { toggled, UNSCHEDULED_BAND, useViewPrefs, type ViewPrefs } from '../map/viewPrefs'
import { applyMove, type Move } from '../map/moves'
import { Avatar, ErrorAlert, errorMessage, InlineText, Loading, PersonaMark, TextInput, Toasts, type ToastMessage } from '../ui'
import { InTopBar, PageHead } from './app'
import { NodePanel, StepPanel } from './step-panel'
import { ShareDialog } from './share'
import { DependencyLines, DependencyMark } from '../map/Dependencies'
import { MapViewport } from '../map/navigation'
import { exportName, exportView, type ExportKind } from '../map/exportView'
import { Roadmap } from './roadmap'

export const mapKey = (slug: string, mapId: string) => ['ws', slug, 'map', mapId] as const

export type ViewMode = 'map' | 'roadmap'

export interface MapCtx {
  ws: Membership
  view: MapView
  canEdit: boolean
  /** Read-only through a share link: no people, comments, history, presence or saved views. */
  shared: boolean
  /** The map laid out as backbone over release bands, or as a roadmap of releases across. */
  mode: ViewMode
  setMode: (m: ViewMode) => void
  statuses: Map<string, Status>
  /** Step counts and estimate sums for the map, each node and each release; only matching steps while a filter is on. */
  totals: Totals
  /** The filter in the URL, and the ids of the steps it matches (null when no filter is on). */
  filter: Filter
  match: Set<string> | null
  setFilter: (f: Filter) => void
  /** This browser's view of the map: card size, collapsed activities and bands, the release in focus. */
  prefs: ViewPrefs
  setPrefs: (p: ViewPrefs) => void
  /** Runs a write, then reloads the map. undo, when given, is offered in a notice. */
  run: (write: () => Promise<unknown>, opts?: { done?: string; undo?: () => Promise<unknown> }) => Promise<boolean>
  selectedStep: string | null
  openStep: (id: string | null) => void
  /** The objective or activity whose details are open. */
  selectedNode: string | null
  openNode: (id: string | null) => void
  /** Shows a move at once, saves it, and puts things back if saving fails. */
  move: (m: Move) => void
  /** The objective or activity being typed in, and where it goes; the grid gives it a column there. */
  adding: Adding | null
  setAdding: Dispatch<SetStateAction<Adding | null>>
  /** Steps whose dependency lines are drawn, picked with the mark on their card. */
  depLines: ReadonlySet<string>
  toggleDepLines: (stepId: string) => void
  /** A card's files and links, and a file's URL: through the workspace, or through the share link. */
  files: Files
}

export interface Files {
  list: (owner: FileOwner) => Promise<Attachment[]>
  links: (owner: FileOwner) => Promise<CardLink[]>
  url: (id: string) => string
}

const Ctx = createContext<MapCtx | null>(null)

/** MapCtx.depLines and its toggle, for this visit only. */
/** "2 files", "1 link", "2 files and 1 link": what a card's paperclip counts. */
export function attachedLabel({ attachmentCount: f, linkCount: l }: { attachmentCount: number; linkCount: number }): string {
  const parts = [f > 0 && `${f} file${f === 1 ? '' : 's'}`, l > 0 && `${l} link${l === 1 ? '' : 's'}`].filter(Boolean)
  return parts.join(' and ')
}

export function useDepLines(): [ReadonlySet<string>, (stepId: string) => void] {
  const [shown, setShown] = useState<ReadonlySet<string>>(new Set())
  const toggle = useCallback((id: string) => {
    setShown((s) => {
      const n = new Set(s)
      if (!n.delete(id)) n.add(id)
      return n
    })
  }, [])
  return [shown, toggle]
}
export const MapProvider = Ctx.Provider

/**
 * The map's step selection (?step=) and filter, both in the URL. The filter is state mirrored into
 * the URL so a reload or a shared link keeps it; reading it back from the URL on every change would
 * lag, because the router updates the URL asynchronously (a checkbox flicked back, fast typing
 * dropped characters).
 */
export function useMapSearch() {
  const [search, setSearch] = useSearchParams()
  const selectedStep = search.get('step')
  const selectedNode = search.get('node')
  // One details panel at a time: opening a step or node closes the other (and the activity feed).
  const open = useCallback(
    (key: 'step' | 'node', id: string | null) =>
      setSearch(
        (s) => {
          const n = new URLSearchParams(s)
          n.delete('step')
          n.delete('node')
          if (id) {
            n.set(key, id)
            n.delete('activity')
          }
          return n
        },
        { replace: true },
      ),
    [setSearch],
  )
  const openStep = useCallback((id: string | null) => open('step', id), [open])
  const openNode = useCallback((id: string | null) => open('node', id), [open])
  const [filter, setFilterState] = useState(() => readFilter(search))
  const setFilter = useCallback(
    (f: Filter) => {
      setFilterState(f)
      setSearch((s) => writeFilter(s, f), { replace: true })
    },
    [setSearch],
  )
  // Map or Roadmap, in the URL so a link or reload keeps it.
  const mode: ViewMode = search.get('view') === 'roadmap' ? 'roadmap' : 'map'
  const setMode = useCallback(
    (m: ViewMode) =>
      setSearch((s) => {
        const n = new URLSearchParams(s)
        if (m === 'roadmap') n.set('view', 'roadmap')
        else n.delete('view')
        return n
      }),
    [setSearch],
  )
  return { search, setSearch, selectedStep, openStep, selectedNode, openNode, filter, setFilter, mode, setMode }
}

/** What the map shows that follows from the payload and the filter. */
export function deriveMap(view: MapView, filter: Filter) {
  const statuses = new Map(view.workflow.statuses.map((s) => [s.id, s]))
  const match = matching(view, filter)
  return { statuses, match, totals: totals(view, statuses, match) }
}

export function useMap(): MapCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useMap outside MapPage')
  return c
}

export function MapPage() {
  const ws = useOutletContext<Membership>()
  const { mapId = '' } = useParams()
  const qc = useQueryClient()
  const { search, setSearch, selectedStep, openStep, selectedNode, openNode, filter, setFilter, mode, setMode } = useMapSearch()
  const key = useMemo(() => mapKey(ws.slug, mapId), [ws.slug, mapId])
  const query = useQuery({ queryKey: key, queryFn: () => api.map(ws.slug, mapId), retry: false })
  const live = useLiveMap(ws.slug, mapId, key)

  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const nextToast = useRef(1)
  const toast = useCallback((t: Omit<ToastMessage, 'id'>) => setToasts((ts) => [...ts, { ...t, id: nextToast.current++ }]), [])
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), [])

  const run = useCallback<MapCtx['run']>(
    async (write, opts) => {
      try {
        await write()
        if (opts?.done) {
          const undo = opts.undo
          toast({
            text: opts.done,
            tone: 'info',
            action: undo && {
              label: 'Undo',
              run: () => {
                undo()
                  .catch((e: unknown) => toast({ text: errorMessage(e), tone: 'error' }))
                  .finally(() => qc.invalidateQueries({ queryKey: key }))
              },
            },
          })
        }
        return true
      } catch (e) {
        toast({ text: errorMessage(e), tone: 'error' })
        return false
      } finally {
        await qc.invalidateQueries({ queryKey: key })
      }
    },
    [qc, toast, key],
  )

  const move = useCallback(
    (m: Move) => {
      const before = qc.getQueryData<MapView>(key)
      if (!before) return
      void qc.cancelQueries({ queryKey: key })
      qc.setQueryData<MapView>(key, applyMove(before, m))
      const save = async () => {
        switch (m.kind) {
          case 'step': {
            const step = before.steps.find((s) => s.id === m.stepId)
            const r = await api.moveStep(ws.slug, mapId, m.stepId, {
              activityId: m.activityId,
              releaseId: m.releaseId,
              version: step?.version ?? 0,
              ...m.position,
            })
            if (r.stale && step) {
              toast({ text: `${step.key} was changed by someone else while you moved it. It is in its new place.`, tone: 'info' })
            }
            return
          }
          case 'node':
            await api.moveNode(ws.slug, mapId, m.nodeId, { parentId: m.parentId, ...m.position })
            return
          case 'release':
            await api.moveRelease(ws.slug, mapId, m.releaseId, m.position)
        }
      }
      void run(async () => {
        try {
          await save()
        } catch (e) {
          qc.setQueryData(key, before)
          throw e
        }
      })
    },
    [qc, key, run, toast, ws.slug, mapId],
  )

  const [adding, setAdding] = useState<Adding | null>(null)
  const [prefs, setPrefs] = useViewPrefs(mapId)
  const [depLines, toggleDepLines] = useDepLines()

  const ctx = useMemo<MapCtx | null>(() => {
    if (!query.data) return null
    const { statuses, match, totals } = deriveMap(query.data, filter)
    return {
      ws,
      shared: false,
      mode,
      setMode,
      view: query.data,
      canEdit: atLeast(ws.role, 'editor'),
      statuses,
      totals,
      filter,
      match,
      setFilter,
      prefs,
      setPrefs,
      run,
      selectedStep,
      openStep,
      selectedNode,
      openNode,
      move,
      adding,
      setAdding,
      depLines,
      toggleDepLines,
      files: {
        list: (owner) => api.attachments(ws.slug, query.data.map.id, owner),
        links: (owner) => api.links(ws.slug, query.data.map.id, owner),
        url: (id) => api.attachmentURL(ws.slug, id),
      },
    }
  }, [ws, query.data, filter, setFilter, prefs, setPrefs, mode, setMode, run, selectedStep, openStep, selectedNode, openNode, move, adding, depLines, toggleDepLines])

  if (query.isPending) return <Loading />
  if (!ctx) {
    const notFound = query.error instanceof ApiError && query.error.status === 404
    return (
      <>
        <main className="page">
          <PageHead title={notFound ? 'Not found' : 'Error'} />
          {notFound ? <p className="text-ink-muted mb-6 font-medium">This map doesn't exist or was deleted.</p> : <ErrorAlert error={query.error} />}
          <Link className="btn btn-primary" to={`/w/${ws.slug}/maps`}>
            All maps
          </Link>
        </main>
      </>
    )
  }
  // One side panel at a time: the open step or node, else the activity feed.
  const stepOpen = !!selectedStep && ctx.view.steps.some((s) => s.id === selectedStep)
  const nodeOpen = !stepOpen && !!selectedNode && ctx.view.nodes.some((n) => n.id === selectedNode)
  const activityOpen = !stepOpen && !nodeOpen && search.has('activity')
  const panelOpen = stepOpen || nodeOpen || activityOpen
  const toggleActivity = () =>
    setSearch(
      (s) => {
        const n = new URLSearchParams(s)
        if (activityOpen) n.delete('activity')
        else {
          n.set('activity', '')
          n.delete('step')
          n.delete('node')
        }
        return n
      },
      { replace: true },
    )
  return (
    <Ctx.Provider value={ctx}>
      <div className="map-page">
        <InTopBar where="crumb">
          <span className="sep">›</span>
          <span aria-current="page">{ctx.view.map.name}</span>
        </InTopBar>
        <InTopBar where="tabs">
          <ModeSwitch history={{ open: activityOpen, toggle: toggleActivity }} />
        </InTopBar>
        <MapHeader panelOpen={panelOpen} live={{ users: live.users, state: live.state }} />
        <FilterBar panelOpen={panelOpen} />
        <MapViewport panelOpen={panelOpen}>
          <MapDnd view={ctx.view} onMove={move}>
            <MapCanvas />
          </MapDnd>
        </MapViewport>
      </div>
      {stepOpen && <StepPanel stepId={selectedStep} />}
      {nodeOpen && <NodePanel nodeId={selectedNode} />}
      {activityOpen && <ActivityPanel onClose={toggleActivity} />}
      <Toasts items={toasts} dismiss={dismiss} />
    </Ctx.Provider>
  )
}

const categoryOrder: { category: Category; label: string }[] = [
  { category: 'done', label: 'Done' },
  { category: 'doing', label: 'In progress' },
  { category: 'blocked', label: 'Blocked' },
  { category: 'todo', label: 'To do' },
]

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

/** "8 points" plus how many steps lack an estimate; empty when nothing is estimated yet. */
export function estimated(t: Total, unit: string): string {
  if (t.steps === t.unestimated) return ''
  return t.unestimated ? `${amount(t.hundredths, unit)} (${t.unestimated} unestimated)` : amount(t.hundredths, unit)
}

/** This map's live connection, as an icon; its words are the tooltip. */
function ConnectionStatus({ state }: { state: LiveState }) {
  return (
    <span className={`conn ${state}`} role="status" title={liveLabel[state]}>
      {/* A plug in its socket; offline, pulled out of it. */}
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
        <path d="M5 2.5h14" />
        {state === 'offline' ? (
          <path d="M9 8v3M15 8v3M6.5 11h11v2.5a5.5 5.5 0 0 1-11 0zM12 19v3.5" />
        ) : (
          <path d="M9 2.5v4M15 2.5v4M6.5 6.5h11V9a5.5 5.5 0 0 1-11 0zM12 14.5v8" />
        )}
      </svg>
      <span className="sr-only">{liveLabel[state]}</span>
    </span>
  )
}

/** Whether this map is live, and who is on it now. */
function Presence({ users, state }: { users: PresentUser[]; state: LiveState }) {
  return (
    <div className="presence" aria-label="On this map now">
      <ConnectionStatus state={state} />
      <ul className="flex -space-x-1">
        {users.map((u) => (
          <li key={u.id} title={u.name}>
            <Avatar id={u.id} name={u.name} avatar={u.avatar} size={30} />
            <span className="sr-only">{u.name}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The map or the roadmap, as exported: a caption (shown only while exporting)
 * and the grid. The export menu finds it by its id.
 */
export function MapCanvas() {
  const { mode, view, prefs } = useMap()
  return (
    <div className="map-export" id="map-export">
      <p className="export-caption">
        {view.map.name} · {mode === 'roadmap' ? 'Roadmap' : 'Map'} · {new Date().toLocaleDateString()}
      </p>
      {/* Zoom scales the layout itself, so scroll sizes and pinned rows stay right. Exports are at 100%. */}
      <div className="map-zoom" style={{ zoom: prefs.zoom }}>
        {mode === 'roadmap' ? <Roadmap /> : <MapGrid />}
      </div>
    </div>
  )
}

/**
 * The map's views, as tabs in the top bar: Map or Roadmap (two layouts of the same steps), and
 * History, which opens the map's activity beside either, for signed-in readers.
 */
export function ModeSwitch({ history }: { history?: { open: boolean; toggle: () => void } }) {
  const { mode, setMode } = useMap()
  return (
    <div className="tabs" role="group" aria-label="View">
      {(['map', 'roadmap'] as const).map((m) => (
        <button key={m} type="button" className="tab" aria-pressed={mode === m} onClick={() => setMode(m)}>
          {m === 'map' ? 'Map' : 'Roadmap'}
        </button>
      ))}
      {history && (
        <button type="button" className="tab" aria-pressed={history.open} onClick={history.toggle}>
          History
        </button>
      )}
    </div>
  )
}

/** The map's name and counts. live is the signed-in map's presence and Activity; a shared page offers Refresh instead. */
export function MapHeader(props: {
  panelOpen: boolean
  live?: { users: PresentUser[]; state: LiveState }
  onRefresh?: () => void
}) {
  const { panelOpen, live } = props
  const { ws, view, canEdit, run, mode, totals } = useMap()
  const [sharing, setSharing] = useState(false)
  const [exporting, setExporting] = useState<'idle' | 'busy' | string>('idle')
  const exportAs = async (kind: ExportKind) => {
    const el = document.getElementById('map-export')
    if (!el) return
    setExporting('busy')
    try {
      await exportView(el, exportName(view.map.name, mode, kind), kind)
      setExporting('idle')
    } catch (e) {
      setExporting(e instanceof Error ? e.message : 'Export failed')
    }
  }
  return (
    <section className={`mhead ${panelOpen ? 'with-panel' : ''}`}>
      <div className="min-w-0">
        <div className="mhead-title">
          {/* The title can be a rename button; the heading still reads as the map's name. */}
          <h1 aria-label={view.map.name}>
            <InlineText
              value={view.map.name}
              label="map"
              editable={canEdit}
              maxLength={100}
              onSave={(name) => run(() => api.patchMap(ws.slug, view.map.id, { name }))}
            />
          </h1>
          <Summary />
          <span className="map-progress">
            <Progress total={totals.map} label="Map" />
          </span>
        </div>
      </div>
      <div className="mhead-tools">
        {live && <Presence users={live.users} state={live.state} />}
        {props.onRefresh && (
          <button type="button" className="btn btn-xs btn-ol" onClick={props.onRefresh}>
            Refresh
          </button>
        )}
        {exporting === 'busy' && (
          <span className="text-ink-muted text-xs font-bold" role="status">
            Exporting…
          </span>
        )}
        {exporting !== 'idle' && exporting !== 'busy' && (
          <span className="text-error text-xs font-bold" role="alert">
            Export failed: {exporting}
          </span>
        )}
        <CardMenu label={`map ${view.map.name}`}>
          {(close) => (
            <>
              {live && canEdit && (
                  <MenuItem
                    onClick={() => {
                      close()
                      setSharing(true)
                    }}
                  >
                    Share…
                  </MenuItem>
                )}
              <MenuItem
                onClick={() => {
                  close()
                  void exportAs('png')
                }}
              >
                Export as PNG
              </MenuItem>
              <MenuItem
                onClick={() => {
                  close()
                  void exportAs('pdf')
                }}
              >
                Export as PDF
              </MenuItem>
            </>
          )}
        </CardMenu>
      </div>
      {sharing && <ShareDialog close={() => setSharing(false)} />}
    </section>
  )
}

/**
 * The map's counts in one line under its name; a click opens the status counts
 * and each release's progress. They follow the filter, like the totals on the map.
 */
function Summary() {
  const { view, totals } = useMap()
  const [open, setOpen] = useState(false)
  const count = (level: Level) => view.nodes.filter((n) => n.level === level).length
  const facts = [
    plural(count('objective'), 'objective'),
    plural(count('activity'), 'activity').replace('activitys', 'activities'),
    plural(view.steps.length, 'step'),
  ]
  const releases = bands(view)
  return (
    <span
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        setOpen(false)
        // Back to the button that opened it.
        e.currentTarget.querySelector<HTMLElement>('[aria-expanded]')?.focus()
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button type="button" className="summary-btn" aria-expanded={open} aria-controls="map-summary" onClick={() => setOpen((o) => !o)}>
        {facts.join(' · ')} <span aria-hidden>▾</span>
      </button>
      {open && (
        <div id="map-summary" className="summary-pop" role="group" aria-label="Map summary">
          <div className="summary-status" aria-label="Steps by status">
            {categoryOrder.map((c) => (
              <span key={c.category}>
                <span className={`summary-n ${c.category}`}>{totals.map.byCategory[c.category]}</span>
                {c.label}
              </span>
            ))}
          </div>
          <ul className="summary-releases" aria-label="Progress by release">
            {releases.map((b) => {
              const t = totals.releases.get(b.release?.id ?? '')
              return (
                <li key={b.key}>
                  <span className="truncate">{b.release?.name ?? 'Unscheduled'}</span>
                  {t ? <Progress total={t} label={b.release?.name ?? 'Unscheduled'} /> : <span className="figures">No steps</span>}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </span>
  )
}

const levelLabel: Record<Level, string> = { objective: 'Objective', activity: 'Activity' }

export function MapGrid() {
  const { view, canEdit, prefs, adding, totals } = useMap()
  const bb = useMemo(() => backbone(view, adding), [view, adding])
  const all = useMemo(() => bands(view), [view])
  // A focused release shows alone; a focus on a release that no longer exists shows everything.
  const focused = all.filter((b) => (b.release?.id ?? UNSCHEDULED_BAND) === prefs.focus)
  const bs = focused.length ? focused : all
  const collapsed = (c: Column) => !!c.activity && prefs.collapsedActivities.includes(c.activity.id)
  const byCell = useMemo(() => cells(view), [view])
  const currentRelease = currentReleaseId(all, totals.releases)

  if (bb.columns.length === 0) {
    return (
      <div className="max-w-xl py-10">
        <p className="mb-2 text-xl font-bold">An empty map</p>
        <p className="text-ink-muted mb-6 font-medium">Start the backbone with an objective, then add its activities and the steps under them.</p>
        {canEdit && <StartAdd adding={{ level: 'objective', parentId: null }} label="Add objective" />}
      </div>
    )
  }

  // The last objective, if it has activities; one without has its own Add activity column.
  const lastObjective = bb.objectives.at(-1)?.node
  const addActivityAtEnd = lastObjective && bb.columns.some((c) => c.activity && c.objective?.id === lastObjective.id) ? lastObjective : null
  // One column per backbone column, then a flexible one (see below).
  const widths = bb.columns.map((c) => (collapsed(c) ? '52px' : '184px')).join(' ')
  // The last, flexible column takes up whatever width a release band needs beyond the others (on a
  // narrow map, or with activities collapsed), so bands never stretch the label column.
  const style = { gridTemplateColumns: `${widths} minmax(0, 1fr)` }
  const col = (start: number, span = 1) => ({ gridColumn: `${start + 1} / span ${span}` })

  return (
    <div className="map-grid" style={style}>
      {/* The backbone stays pinned at the top as a long map scrolls; it shares the grid's columns. */}
      <div className="backbone">
      {bb.objectives.map((o) => (
        <div
          key={o.node.id}
          className={`map-obj ${o.node.colour ? 'coloured' : ''} ${canEdit ? 'editable' : ''}`}
          // The full title (and description) on hover, for when the title is scrolled under the row labels.
          title={o.node.description ? `${o.node.title}\n\n${o.node.description}` : o.node.title}
          // As wide as its activities (and the field for a new one while adding).
          style={{ ...col(o.start, o.span), ...nodeStyle(o.node.colour) }}
        >
          <NodeHead node={o.node} />
          {canEdit && <SideAdds node={o.node} />}
        </div>
      ))}
      {/* After the last objective, in the flexible column; hidden while an objective is being typed in. */}
      {canEdit && adding?.level !== 'objective' && (
        <div className="add-objective" style={{ gridColumn: bb.columns.length + 1, gridRow: 1 }} data-export="skip">
          <StartAdd adding={{ level: 'objective', parentId: null }} label="Add objective" />
        </div>
      )}
      {/* Under it, in the activity row: a new activity at the end of the last objective, next to its
          last activity. Hidden while that activity is being typed in. */}
      {canEdit && addActivityAtEnd && !(adding?.level === 'activity' && adding.parentId === addActivityAtEnd.id && !adding.beforeId && !adding.afterId) && (
        <div className="add-objective" style={{ gridColumn: bb.columns.length + 1, gridRow: 2 }} data-export="skip">
          <StartAdd adding={{ level: 'activity', parentId: addActivityAtEnd.id }} label={`Add activity to ${addActivityAtEnd.title}`} short="Add activity" />
        </div>
      )}
      {bb.columns.map((c, i) =>
        c.entry === 'objective' ? (
          <div key={c.key} style={col(i)}>
            <AddEntry />
          </div>
        ) : null,
      )}

      {bb.columns.map((c, i) =>
        c.activity ? (
          <div
            key={c.key}
            className={`map-act ${nodeColour(view, c.activity) ? 'coloured' : ''} ${collapsed(c) ? 'collapsed' : ''} ${canEdit && !collapsed(c) ? 'editable' : ''}`}
            style={{ ...col(i), ...nodeStyle(nodeColour(view, c.activity)) }}
          >
            {collapsed(c) ? <CollapsedActivity node={c.activity} /> : <NodeHead node={c.activity} />}
            {canEdit && !collapsed(c) && <SideAdds node={c.activity} />}
          </div>
        ) : c.objective ? (
          // An objective's first activity, or the one being typed in at this place.
          <Slot key={c.key} style={col(i)} level="activity" parent={c.objective}>
            {c.entry === 'activity' ? (
              <AddEntry />
            ) : (
              canEdit && <StartAdd adding={{ level: 'activity', parentId: c.objective.id }} label={`Add activity to ${c.objective.title}`} short="Add activity" />
            )}
          </Slot>
        ) : (
          <div key={c.key} style={col(i)} />
        ),
      )}
      </div>

      {bs.map((b, i) => (
        <BandRows
          key={b.key}
          band={b}
          index={all.indexOf(b)}
          columns={bb.columns}
          byCell={byCell}
          isLast={!focused.length && i === bs.length - 1}
          current={!!b.release && b.release.id === currentRelease}
          collapsedColumn={collapsed}
        />
      ))}
      <DependencyLines />
    </div>
  )
}

/**
 * A backbone card's content. For editors a click on the title (or F2 on it)
 * renames the card in place; a click elsewhere on the card (or Enter on its
 * title) opens its details, and viewers open them from the title too. The
 * whole card drags, title included (with the pointer, or Space once the title
 * is focused); its ⋯ menu opens its details, renames, recolours, links
 * personas (objectives), collapses (activities) and deletes. Counts of its
 * comments and files open its details too.
 */
function NodeHead({ node }: { node: MapNode }) {
  const { ws, view, canEdit, totals, run, openNode, selectedNode } = useMap()
  const label = `${node.level} ${node.title}`
  const selected = selectedNode === node.id
  const toggle = () => openNode(selected ? null : node.id)
  const total = totals.nodes.get(node.id)
  const sum = total && estimated(total, ws.estimateUnit)
  const [renaming, setRenaming] = useState(false)
  const drag = useDrag(`node:${node.id}`, { kind: 'node', node, label }, !canEdit || renaming)
  const drop = useDrop(`node:${node.id}`, { kind: 'node', node, label })
  const click = useStillClick()
  return (
    // The pointer drags from anywhere on the card; the keyboard handle is the title alone, so the
    // rename and add fields and the menu are not inside a button (whose content is presentational).
    <div
      ref={refs(drag.ref, drop.ref)}
      {...drag.id}
      className={`node-head ${drop.over ? 'drop' : ''} ${drag.dragging ? 'dragging' : ''} ${canEdit ? 'grab-area' : ''}`}
      {...drag.pointer}
      // A click anywhere on the card opens its details, like a step's, except on its own controls.
      onClick={(e) => {
        if (renaming || (e.target as Element).closest('button, a, input, textarea, select, [role="group"]')) return
        toggle()
      }}
    >
      {/* First, so it floats at the right of the title's first line and the title wraps around it. */}
      {!renaming && (
        <CardMenu label={label}>
          {(close) => (
            <NodeMenu node={node} label={label} close={close} rename={() => setRenaming(true)} />
          )}
        </CardMenu>
      )}
      {renaming ? (
        <TextInput
          label={`New name for ${label}`}
          initial={node.title}
          className="title-input"
          onDone={(title) => {
            setRenaming(false)
            if (title && title !== node.title) void run(() => api.patchNode(ws.slug, view.map.id, node.id, { title }))
          }}
        />
      ) : (
        // An objective's personas follow its title on the same line, wrapping below when there is no room.
        <div className={node.level === 'objective' ? 'node-line' : undefined}>
          {/* Click renames (editors) or opens the details; Enter opens them, F2 renames, and Space picks
              the card up to move it. A span, not a
              <button>: a button lays out as its own box, which narrows whole beside the ⋯ menu's float
              (splitting long words) and drops the card's uppercase styling. */}
          <span
            role="button"
            tabIndex={0}
            ref={drag.keysRef}
            {...drag.keys}
            aria-label={label}
            aria-current={selected}
            className={`node-title ${canEdit ? 'grab' : ''}`}
            onClick={(e) => {
              e.stopPropagation()
              toggle()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.target === e.currentTarget) {
                e.preventDefault()
                toggle()
                return
              }
              if (e.key === 'F2' && canEdit && e.target === e.currentTarget) {
                e.preventDefault()
                setRenaming(true)
                return
              }
              ;(drag.keys as { onKeyDown?: React.KeyboardEventHandler }).onKeyDown?.(e)
            }}
          >
            {canEdit ? (
              // The text alone renames; the rest of the title's line opens the details.
              <span
                className="editable-title"
                title="Click to rename"
                onPointerDown={click.onPointerDown}
                onClick={(e) => {
                  e.stopPropagation()
                  if (click.still(e)) setRenaming(true)
                }}
              >
                {node.title}
              </span>
            ) : (
              node.title
            )}
          </span>
          {node.level === 'objective' && <PersonaBadges node={node} />}
        </div>
      )}
      {(sum || node.commentCount > 0 || node.attachmentCount + node.linkCount > 0) && (
        <span className="node-meta">
          {sum && (
            <span className="node-total" aria-label={`Total for ${label}: ${sum}`}>
              {sum}
            </span>
          )}
          {node.commentCount > 0 && (
            <button
              type="button"
              className="node-files"
              title={`${node.commentCount} comment${node.commentCount === 1 ? '' : 's'}`}
              aria-label={`${node.commentCount} comment${node.commentCount === 1 ? '' : 's'} on ${label}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => openNode(node.id)}
            >
              <MessageSquare size={12} strokeWidth={2} aria-hidden />
              {node.commentCount}
            </button>
          )}
          {node.attachmentCount + node.linkCount > 0 && (
            <button
              type="button"
              className="node-files"
              title={attachedLabel(node)}
              aria-label={`${attachedLabel(node)} on ${label}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => openNode(node.id)}
            >
              <Paperclip size={12} strokeWidth={2} aria-hidden />
              {node.attachmentCount + node.linkCount}
            </button>
          )}
        </span>
      )}
    </div>
  )
}

/** A collapsed activity: a narrow strip with its name, and a button to open it out again. */
function CollapsedActivity({ node }: { node: MapNode }) {
  const { prefs, setPrefs } = useMap()
  return (
    <button
      type="button"
      className="collapsed-act"
      aria-label={`Expand activity ${node.title}`}
      title={`Expand ${node.title}`}
      onClick={() => setPrefs({ ...prefs, collapsedActivities: toggled(prefs.collapsedActivities, node.id) })}
    >
      <span>{node.title}</span>
    </button>
  )
}

function NodeMenu(props: { node: MapNode; label: string; close: () => void; rename: () => void }) {
  const { node, label, close } = props
  const { ws, view, run, canEdit, prefs, setPrefs, openNode } = useMap()
  const [panel, setPanel] = useState<'main' | 'colour' | 'personas'>('main')
  if (panel === 'colour') {
    return (
      <ColourChooser
        colour={node.colour}
        label={label}
        defaultLabel={node.level === 'activity' ? 'Objective colour' : 'Default'}
        onPick={(colour) => {
          close()
          if (colour !== node.colour) void run(() => api.patchNode(ws.slug, view.map.id, node.id, { colour }))
        }}
      />
    )
  }
  if (panel === 'personas') {
    return (
      <TagChooser
        noun="persona"
        tags={view.personas}
        selected={node.personaIds}
        onToggle={(id) =>
          run(() =>
            api.patchNode(ws.slug, view.map.id, node.id, {
              personaIds: node.personaIds.includes(id) ? node.personaIds.filter((x) => x !== id) : [...node.personaIds, id],
            }),
          )
        }
        onCreate={(name) =>
          run(async () => {
            const p = await api.createPersona(ws.slug, { name, colour: colourFor(name) })
            await api.patchNode(ws.slug, view.map.id, node.id, { personaIds: [...node.personaIds, p.id] })
          })
        }
      />
    )
  }
  const then = (f: () => void) => () => {
    close()
    f()
  }
  // Collapsing is a personal view setting, so everyone gets it; the rest edits the map.
  const collapse = node.level === 'activity' && (
    <MenuItem onClick={then(() => setPrefs({ ...prefs, collapsedActivities: toggled(prefs.collapsedActivities, node.id) }))}>
      Collapse
    </MenuItem>
  )
  // Everyone can read the details; editors change them there.
  const details = <MenuItem onClick={then(() => openNode(node.id))}>Details</MenuItem>
  if (!canEdit)
    return (
      <>
        {details}
        {collapse}
      </>
    )
  return (
    <>
      {details}
      {collapse}
      <MenuItem onClick={then(props.rename)}>Rename</MenuItem>
      {node.level === 'objective' && <MenuItem onClick={() => setPanel('personas')}>Personas…</MenuItem>}
      <MenuItem onClick={() => setPanel('colour')}>Colour…</MenuItem>
      <MenuItem
        danger
        onClick={then(() =>
          run(() => api.deleteNode(ws.slug, view.map.id, node.id), {
            done: `Deleted ${node.level} “${node.title}”`,
            undo: () => api.restoreNode(ws.slug, view.map.id, node.id),
          }),
        )}
      >
        Delete
      </MenuItem>
    </>
  )
}

/** A card's colour: a swatch, any colour, or its default look (named by defaultLabel). */
function ColourChooser(props: { colour: string | null; label: string; defaultLabel?: string; onPick: (colour: string | null) => void }) {
  const { colour, label, defaultLabel = 'Default', onPick } = props
  return (
    <div className="colour-grid" role="group" aria-label={`Colours for ${label}`}>
      {palette.map((c) => (
        <button
          key={c.hex}
          type="button"
          className="swatch"
          style={{ background: c.hex }}
          aria-label={c.name}
          aria-pressed={colour?.toUpperCase() === c.hex}
          title={c.name}
          onClick={() => onPick(c.hex)}
        />
      ))}
      <label className="swatch custom" title="Any colour">
        {/* React's onChange fires on every move in the picker; the native change event fires once, when it closes. */}
        <input
          type="color"
          aria-label="Any colour"
          defaultValue={(colour ?? neutralSwatch).toLowerCase()}
          ref={(el) => {
            if (el) el.onchange = () => onPick(el.value.toUpperCase())
          }}
        />
      </label>
      <button type="button" className="btn btn-xs btn-ol col-span-full" aria-pressed={!colour} onClick={() => onPick(null)}>
        {defaultLabel}
      </button>
    </div>
  )
}

/**
 * The name field of the objective or activity being added (MapCtx.adding), in
 * the column the grid made for it. Enter saves and keeps the field open for the
 * next one, which goes right after the one just made; Escape or leaving ends it.
 * A new node takes the colour of its left neighbour.
 */
function AddEntry() {
  const { ws, view, run, adding, setAdding } = useMap()
  if (!adding) return null
  const parent = adding.parentId ? view.nodes.find((n) => n.id === adding.parentId) : undefined
  return (
    <TextInput
      label={`New ${adding.level}${parent ? ` in ${parent.title}` : ''}`}
      placeholder={`${levelLabel[adding.level]} name`}
      keepOpen
      onDone={(title) => {
        if (!title) {
          setAdding(null)
          return
        }
        const at = adding
        const colour = inheritedColour(view, at)
        void run(async () => {
          const n = await api.createNode(ws.slug, view.map.id, {
            level: at.level,
            title,
            ...(at.parentId ? { parentId: at.parentId } : {}),
            ...(at.afterId ? { afterId: at.afterId } : at.beforeId ? { beforeId: at.beforeId } : {}),
            ...(colour ? { colour } : {}),
          })
          // Open for the next one after this, unless adding ended (Escape, or a click elsewhere) or
          // moved on while it saved: reopening then would steal focus back into the field.
          setAdding((cur) => (cur === at ? { level: at.level, parentId: at.parentId, afterId: n.id } : cur))
        })
      }}
    />
  )
}

/** A dashed button that starts adding (an empty map's first objective, an objective's first activity). */
function StartAdd({ adding, label, short }: { adding: Adding; label: string; short?: string }) {
  const { setAdding } = useMap()
  return (
    <button type="button" className="add-slot w-full" aria-label={label} onClick={() => setAdding(adding)}>
      <Plus size={14} strokeWidth={2} aria-hidden />
      {short ?? label}
    </button>
  )
}

/**
 * Small + buttons on a backbone card's left and right edges, shown on hover or
 * focus: add a sibling (an objective, or an activity in the same objective)
 * before or after it.
 */
function SideAdds({ node }: { node: MapNode }) {
  const { setAdding } = useMap()
  const add = (where: 'before' | 'after') =>
    setAdding({ level: node.level, parentId: node.parentId, ...(where === 'before' ? { beforeId: node.id } : { afterId: node.id }) })
  return (
    <>
      {(['before', 'after'] as const).map((where) => (
        <button
          key={where}
          type="button"
          className={`side-add ${where}`}
          data-no-drag
          aria-label={`Add ${node.level} ${where} ${node.title}`}
          title={`Add ${node.level} ${where}`}
          onClick={() => add(where)}
        >
          +
        </button>
      ))}
    </>
  )
}

/** An empty column under a node: a place to add, or drop, its first child. */
function Slot(props: { style: CSSProperties; level: Level; parent: MapNode; children: ReactNode }) {
  const drop = useDrop(`slot:${props.level}:${props.parent.id}`, {
    kind: 'slot',
    level: props.level,
    parentId: props.parent.id,
    label: `the empty ${props.level} column of ${props.parent.title}`,
  })
  return (
    <div ref={drop.ref} style={props.style} className={drop.over ? 'drop' : undefined}>
      {props.children}
    </div>
  )
}

function BandRows(props: {
  band: Band
  index: number
  columns: Column[]
  byCell: Map<string, Card[]>
  isLast: boolean
  /** The release being built: the first with steps not yet done. */
  current: boolean
  collapsedColumn: (c: Column) => boolean
}) {
  const { canEdit, totals, prefs } = useMap()
  const { band, columns, byCell } = props
  const name = band.release?.name ?? 'Unscheduled'
  const bandCollapsed = prefs.collapsedReleases.includes(band.release?.id ?? UNSCHEDULED_BAND)
  return (
    <>
      {props.isLast && canEdit && <AddRelease />}
      <BandHeader release={band.release} current={props.current} total={totals.releases.get(band.release?.id ?? '')} />
      {!bandCollapsed && columns.map((c, i) =>
        c.activity ? (
          <Cell
            key={c.key}
            column={i + 1}
            activity={c.activity}
            release={band.release}
            bandName={name}
            narrow={props.collapsedColumn(c)}
            alt={props.index % 2 === 1}
            cards={byCell.get(cellKey(c.activity.id, band.release?.id ?? null)) ?? []}
          />
        ) : (
          <div key={c.key} style={{ gridColumn: i + 1 }} />
        ),
      )}
    </>
  )
}

export function formatDate(d: string): string {
  return new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function BandHeader({ release, current, total }: { release: Release | null; current: boolean; total: Total | undefined }) {
  const { ws, view, canEdit, run, prefs, setPrefs } = useMap()
  const bandId = release?.id ?? UNSCHEDULED_BAND
  const collapsed = prefs.collapsedReleases.includes(bandId)
  const focused = prefs.focus === bandId
  const name = release?.name ?? 'Unscheduled'
  const label = `release ${name}`
  // Unscheduled stays last: a release dropped on it moves to the end of the releases.
  const placeholder = { id: 'unscheduled', name, description: '', targetDate: null, rank: '' }
  const drag = useDrag(`release:${release?.id ?? 'unscheduled'}`, { kind: 'release', release: release ?? placeholder, label }, !canEdit || !release)
  const drop = useDrop(
    `release:${release?.id ?? 'unscheduled'}`,
    release ? { kind: 'release', release, label } : { kind: 'unscheduled', label: 'the end of the releases' },
  )
  const [renaming, setRenaming] = useState(false)
  const movable = release && canEdit && !renaming
  return (
    <div
      ref={refs(drag.ref, drop.ref)}
      {...drag.id}
      className={`band-row ${release ? '' : 'unscheduled'} ${current ? 'current' : ''} ${drop.over ? 'drop' : ''} ${drag.dragging ? 'dragging' : ''}`}
      role="heading"
      aria-level={2}
      aria-label={`Release ${name}`}
      {...(movable ? drag.pointer : {})}
    >
      <button
        type="button"
        className="band-toggle"
        data-no-drag
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
        onClick={() => setPrefs({ ...prefs, collapsedReleases: toggled(prefs.collapsedReleases, bandId) })}
      >
        {collapsed ? <ChevronRight size={16} strokeWidth={2} aria-hidden /> : <ChevronDown size={16} strokeWidth={2} aria-hidden />}
      </button>
      <span className="release-name">
      <span className="label-up kicker">{!release ? 'Not planned' : current ? 'Current release' : 'Release'}</span>
      {release && renaming ? (
        <TextInput
          label={`New name for ${label}`}
          initial={release.name}
          maxLength={100}
          className="title-input band-input"
          onDone={(n) => {
            setRenaming(false)
            if (n && n !== release.name) void run(() => api.patchRelease(ws.slug, view.map.id, release.id, { name: n }))
          }}
        />
      ) : (
        // The band stays a heading; its name takes focus for moving it with the keyboard.
        <span
          className={`n ${movable ? 'grab' : ''}`}
          ref={movable ? drag.keysRef : undefined}
          {...(movable ? { ...drag.keys, 'aria-label': `Move ${label}` } : {})}
        >
          {name}
        </span>
      )}
      </span>
      {release && (
        <span data-no-drag>
          <TargetDate release={release} />
        </span>
      )}
      <span className="r">
        {total ? <Progress total={total} label={name} /> : <span className="figures">No steps</span>}
        <button
          type="button"
          className="btn btn-xs btn-ol"
          data-no-drag
          data-export="skip"
          aria-pressed={focused}
          aria-label={focused ? 'Show all releases' : `Focus ${label}`}
          onClick={() => setPrefs({ ...prefs, focus: focused ? null : bandId })}
        >
          {focused ? 'Show all' : 'Focus'}
        </button>
        {release && canEdit && !renaming && (
          <CardMenu label={label}>
            {(close) => (
              <>
                <MenuItem
                  onClick={() => {
                    close()
                    setRenaming(true)
                  }}
                >
                  Rename
                </MenuItem>
                <MenuItem
                  danger
                  onClick={() => {
                    close()
                    void run(() => api.deleteRelease(ws.slug, view.map.id, release.id), {
                      done: `Deleted release “${release.name}”. Its steps moved to Unscheduled.`,
                    })
                  }}
                >
                  Delete
                </MenuItem>
              </>
            )}
          </CardMenu>
        )}
      </span>
    </div>
  )
}

/** Points (or steps) done, as words and a bar in the done colour. */
/** The current release: the first, in map order, with steps not yet done. */
export function currentReleaseId(bands: { release: Release | null }[], totals: Map<string, Total>): string | undefined {
  return bands.find((b) => {
    const t = b.release && totals.get(b.release.id)
    return t && t.byCategory.done < t.steps
  })?.release?.id
}

export function Progress({ total, label }: { total: Total; label: string }) {
  const { ws } = useMap()
  const p = progress(total, ws.estimateUnit)
  const pct = Math.round(p.share * 100)
  return (
    <>
      <span className="figures">{p.text}</span>
      <span className="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} progress`}>
        <span style={{ width: `${pct}%` }} />
      </span>
    </>
  )
}

function TargetDate({ release }: { release: Release }) {
  const { ws, view, canEdit, run } = useMap()
  const [editing, setEditing] = useState(false)
  const text = release.targetDate ? formatDate(release.targetDate) : 'No date'
  if (!canEdit) return <span className="d">{text}</span>
  if (!editing) {
    return (
      <button type="button" className="date-btn" aria-label={`Target date for ${release.name}: ${text}`} onClick={() => setEditing(true)}>
        {text}
      </button>
    )
  }
  return (
    <input
      type="date"
      autoFocus
      aria-label={`Target date for ${release.name}`}
      defaultValue={release.targetDate ?? ''}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
      onChange={(e) => {
        // Typing fires a change per field; only save a complete date or a cleared one.
        const v = e.target.value
        if (v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v)) {
          run(() => api.patchRelease(ws.slug, view.map.id, release.id, { targetDate: v || null }))
        }
      }}
    />
  )
}

function AddRelease() {
  const { ws, view, run } = useMap()
  const [open, setOpen] = useState(false)
  return (
    <div style={{ gridColumn: '1 / span 2', marginTop: 2 }} data-export="skip">
      {open ? (
        <TextInput
          label="New release name"
          placeholder="Release name"
          onDone={(name) => {
            setOpen(false)
            if (name) run(() => api.createRelease(ws.slug, view.map.id, { name }))
          }}
        />
      ) : (
        <button type="button" className="add-slot add-release w-full" onClick={() => setOpen(true)}>
          <Plus size={14} strokeWidth={2} aria-hidden />
          Add release
        </button>
      )}
    </div>
  )
}

/** narrow: the activity is collapsed, so the cell shows its count and still takes drops. */
/** alt: the cell's lane is one of the alternate, sunken ones. */
export function Cell(props: { column: number; activity: MapNode; release: Release | null; bandName: string; cards: Card[]; narrow: boolean; alt?: boolean }) {
  const { activity, release, bandName, cards } = props
  const { ws, view, canEdit, run, filter, match } = useMap()
  const [adding, setAdding] = useState(false)
  const where = `${activity.title} / ${bandName}`
  const drop = useDrop(`cell:${cellKey(activity.id, release?.id ?? null)}`, {
    kind: 'cell',
    activityId: activity.id,
    releaseId: release?.id ?? null,
    label: `the end of ${where}`,
  })
  return (
    <div
      ref={drop.ref}
      role="group"
      aria-label={`Steps in ${where}`}
      className={`map-cell ${props.alt ? 'alt' : ''} ${drop.over ? 'drop' : ''} ${props.narrow ? 'narrow' : ''}`}
      style={{ gridColumn: props.column }}
    >
      {props.narrow ? (
        <span className="narrow-count" title={`${cards.length} step${cards.length === 1 ? '' : 's'}`}>
          {cards.length || ''}
        </span>
      ) : (
        cards
        .filter((c) => !match || filter.mode === 'highlight' || match.has(c.step.id))
        .map((c) => (
          <StepCard key={c.step.id} card={c} dimmed={!!match && !match.has(c.step.id)} />
        ))
      )}
      {canEdit &&
        !props.narrow &&
        (adding ? (
          <TextInput
            label={`New step in ${where}`}
            placeholder="Step title"
            keepOpen
            onDone={async (title) => {
              if (!title) {
                setAdding(false)
                return
              }
              await run(() => api.createStep(ws.slug, view.map.id, { title, activityId: activity.id, releaseId: release?.id ?? null }))
            }}
          />
        ) : (
          <button type="button" className="add-step" aria-label={`Add step to ${where}`} onClick={() => setAdding(true)}>
            <Plus size={14} strokeWidth={2} aria-hidden />
            Add step
          </button>
        ))}
    </div>
  )
}

export function StatusLabel({ status }: { status: Status | undefined }) {
  return <StatusChip category={status?.category ?? 'todo'} name={status?.name ?? 'No status'} />
}

/** The personas an objective serves, as pills after its title. */
function PersonaBadges({ node }: { node: MapNode }) {
  const { view } = useMap()
  const ps = view.personas.filter((p) => node.personaIds.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name))
  if (ps.length === 0) return null
  return (
    <span className="personas" aria-label={`Personas: ${ps.map((p) => p.name).join(', ')}`}>
      {ps.map((p) => (
        <span key={p.id} className="persona" title={p.description || undefined}>
          <PersonaMark persona={p} size={16} dot={8} />
          {p.name}
        </span>
      ))}
    </span>
  )
}

/** A step's labels as small grey chips, in name order; ids of deleted labels are skipped. */
export function LabelChips({ ids, onRemove }: { ids: string[]; onRemove?: (id: string) => void }) {
  const { view } = useMap()
  const chips = view.labels.filter((l) => ids.includes(l.id)).sort((a, b) => a.name.localeCompare(b.name))
  if (chips.length === 0) return null
  return (
    <span className="chips">
      {chips.map((l) => (
        <span key={l.id} className="tag">
          {l.name}
          {onRemove && (
            <button type="button" className="tag-x" aria-label={`Remove label ${l.name}`} onClick={() => onRemove(l.id)}>
              ✕
            </button>
          )}
        </span>
      ))}
    </span>
  )
}

/** A step card's ⋯ menu, laid out like a backbone card's. */
function StepMenu({ step, label, close }: { step: Step; label: string; close: () => void }) {
  const { ws, view, run } = useMap()
  const [colouring, setColouring] = useState(false)
  if (!colouring) return <MenuItem onClick={() => setColouring(true)}>Colour…</MenuItem>
  return (
    <ColourChooser
      colour={step.colour}
      label={label}
      defaultLabel="Activity colour"
      onPick={(colour) => {
        close()
        if (colour !== step.colour) void run(() => api.patchStep(ws.slug, view.map.id, step.id, { colour }))
      }}
    />
  )
}

/**
 * dimmed: a highlight filter is on and this step does not match. A step takes
 * its activity's colour unless it has its own. The corner holds the dependency
 * mark and, for editors, the ⋯ menu; the title wraps around them. For editors a
 * click on the title (or F2) renames the step in place; a click elsewhere on the
 * card, or Enter, opens it. The whole card drags, title included.
 */
function StepCard({ card, dimmed }: { card: Card; dimmed: boolean }) {
  const { ws, view, canEdit, statuses, selectedStep, openStep, prefs, run } = useMap()
  const { step, placement } = card
  const activity = view.nodes.find((n) => n.id === placement.activityId)
  const colour = step.colour ?? (activity ? nodeColour(view, activity) : null)
  const linked = view.dependencies.some((d) => d.blockerId === step.id || d.blockedId === step.id)
  const elsewhere = view.elsewhere.filter((e) => e.stepId === step.id)
  const status = statuses.get(step.statusId)
  const selected = selectedStep === step.id
  const label = `${step.key} ${step.title}`
  const [renaming, setRenaming] = useState(false)
  const drag = useDrag(`step:${step.id}`, { kind: 'step', stepId: step.id, placement, label }, !canEdit || renaming)
  const drop = useDrop(`step:${step.id}`, { kind: 'step', stepId: step.id, placement, label })
  const click = useStillClick()
  const toggle = () => openStep(selected ? null : step.id)
  // A field can't sit inside a button, so while renaming the card's body is a plain box.
  const Body = renaming ? 'div' : 'button'
  const bodyProps = renaming
    ? {}
    : {
        type: 'button' as const,
        ref: drag.keysRef,
        ...drag.keys,
        'aria-current': selected,
        'aria-label': label,
        onClick: toggle,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'F2' && canEdit && e.target === e.currentTarget) {
            e.preventDefault()
            setRenaming(true)
            return
          }
          ;(drag.keys as { onKeyDown?: React.KeyboardEventHandler }).onKeyDown?.(e)
        },
      }
  const category = status?.category ?? 'todo'
  const assignee = useMembers().find((m) => m.userId === step.assigneeId)
  return (
    <div
      ref={refs(drag.ref, drop.ref)}
      {...drag.id}
      data-step={step.id}
      className={`step-card size-${prefs.size} ${category} ${colour ? 'coloured' : ''} ${linked ? 'linked' : ''} ${drop.over ? 'drop' : ''} ${drag.dragging ? 'dragging' : ''} ${dimmed ? 'dimmed' : ''}`}
      style={nodeStyle(colour)}
      {...drag.pointer}
    >
      {/* Click or Enter opens the step; a click on the title or F2 renames it; Space picks it up to move it. */}
      <Body {...bodyProps} className={`card-open ${canEdit ? 'grab' : ''}`}>
        <span className="step-top">
          <span className="step-key">{step.key}</span>
          {elsewhere.length > 0 && (
            <span className="linked-mark" title={`Also on ${elsewhere.map((e) => e.mapName).join(', ')}`}>
              <Link2 size={12} strokeWidth={2} aria-hidden />
              <span className="sr-only">Also on {elsewhere.map((e) => e.mapName).join(', ')}</span>
            </span>
          )}
          <span className="flex-1" />
          {step.estimate !== null && (
            <Estimate value={formatEstimate(step.estimate)} category={category} title={amount(step.estimate * 100, ws.estimateUnit)} />
          )}
          {/* Room for the corner: the dependency count and the ⋯ menu, buttons of their own. */}
          {(linked || canEdit) && <span className="corner-space" style={{ width: (linked ? 36 : 0) + (canEdit ? 24 : 0) }} aria-hidden />}
        </span>
        {renaming ? (
          <TextInput
            label={`New title for ${label}`}
            initial={step.title}
            className="title-input"
            onDone={(title) => {
              setRenaming(false)
              if (title && title !== step.title) void run(() => api.patchStep(ws.slug, view.map.id, step.id, { title }))
            }}
          />
        ) : (
          <span className="step-title">
            <span
              className={canEdit ? 'editable-title' : undefined}
              title={canEdit ? 'Click to rename' : undefined}
              onPointerDown={click.onPointerDown}
              onClick={(e) => {
                if (!canEdit) return
                e.stopPropagation()
                if (click.still(e)) setRenaming(true)
              }}
            >
              {step.title}
            </span>
          </span>
        )}
        <LabelChips ids={step.labelIds} />
        <span className="step-foot">
          <StatusChip category={category} name={status?.name ?? 'No status'} compact={category === 'todo' || category === 'done'} />
          {step.attachmentCount + step.linkCount > 0 && (
            <Count icon={<Paperclip size={12} strokeWidth={2} aria-hidden />} n={step.attachmentCount + step.linkCount} title={attachedLabel(step)}>
              <span className="sr-only"> {step.linkCount > 0 ? 'files and links' : 'files'}</span>
            </Count>
          )}
          {step.commentCount > 0 && (
            <Count
              icon={<MessageSquare size={12} strokeWidth={2} aria-hidden />}
              n={step.commentCount}
              title={`${step.commentCount} comment${step.commentCount === 1 ? '' : 's'}`}
            />
          )}
          <span className="flex-1" />
          {assignee && (
            <span title={`Assigned to ${assignee.displayName}`}>
              <Avatar id={assignee.userId} name={assignee.displayName} avatar={assignee.avatar} size={20} />
            </span>
          )}
        </span>
      </Body>
      {(linked || canEdit) && (
        <span className="step-corner">
          {linked && <DependencyMark stepId={step.id} stepKey={step.key} />}
          {canEdit && <CardMenu label={label}>{(close) => <StepMenu step={step} label={label} close={close} />}</CardMenu>}
        </span>
      )}
    </div>
  )
}

/** The workspace's members, for names and avatars; none on a shared link, which has no access to them. */
function useMembers() {
  const { ws, shared } = useMap()
  const members = useQuery({ queryKey: ['ws', ws.slug, 'members'], queryFn: () => api.members(ws.slug), enabled: !shared })
  return members.data ?? []
}

/** Everything that happened on the map, newest first. */
function ActivityPanel({ onClose }: { onClose: () => void }) {
  const { ws, view, openStep } = useMap()
  return (
    <aside className="step-panel" aria-label="Map history">
      <div className="panel-top">
        <div className="panel-head">
          <h2 className="panel-title flex-1">History</h2>
          <button type="button" className="iconbtn iconbtn-sm" aria-label="Close history" onClick={onClose}>
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </div>
      <HistoryList
        slug={ws.slug}
        view={view}
        queryKey={[...mapKey(ws.slug, view.map.id), 'history']}
        page={(before) => api.mapHistory(ws.slug, view.map.id, before)}
        label="Map history"
        onStep={openStep}
      />
    </aside>
  )
}
