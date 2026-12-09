import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { LogOut, SmilePlus } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import { api, ApiError, type Membership } from '../api'
import { refreshSession, useMe, useSession } from '../session'
import { Avatar, ErrorAlert, Field, HelpLink, Loading, Logo, ThemeToggle } from '../ui'
import { menuKeys } from '../map/CardMenu'
import { ProjectKeyField } from './project-key'
import { SearchPalette } from './search'
import { AvatarChooser } from './avatar-chooser'

/** Gate for every signed-in screen: sends visitors to setup or sign-in. */
export function RequireAuth() {
  const me = useMe()
  const location = useLocation()
  const setup = useQuery({ queryKey: ['setup'], queryFn: api.setup, enabled: me.data === null })

  if (me.isPending) return <Loading />
  if (me.isError) return <ErrorAlert error={me.error} />
  if (me.data === null) {
    if (setup.isPending) return <Loading />
    if (setup.data?.needsBootstrap) return <Navigate to="/setup" replace />
    const next = location.pathname + location.search
    return <Navigate to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} replace />
  }
  return <Outlet />
}

function UserMenu() {
  const { user } = useSession()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [choosing, setChoosing] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const signOut = async () => {
    await api.logout()
    qc.clear()
    await refreshSession(qc)
    navigate('/login', { replace: true })
  }
  return (
    <div
      className="relative"
      onKeyDown={(e) => open && menuKeys(e, () => setOpen(false), button.current)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={button}
        type="button"
        className="iconbtn"
        aria-label={`Account: ${user.displayName}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Avatar id={user.id} name={user.displayName} avatar={user.avatar} size={28} />
      </button>
      {open && (
        <div className="menu-pop w-64">
          <div className="px-2.5 pt-1.5 pb-2">
            <p className="font-semibold">{user.displayName}</p>
            <p className="text-ink-muted text-[13px] break-all">{user.email}</p>
          </div>
          <div className="menu-sep" />
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false)
              setChoosing(true)
            }}
          >
            <SmilePlus size={16} strokeWidth={1.75} aria-hidden className="text-ink-muted" />
            Avatar…
          </button>
          <button type="button" className="menu-item" onClick={signOut}>
            <LogOut size={16} strokeWidth={1.75} aria-hidden className="text-ink-muted" />
            Sign out
          </button>
        </div>
      )}
      {choosing && (
        <AvatarChooser
          title="Your avatar"
          preview={<Avatar id={user.id} name={user.displayName} avatar={user.avatar} size={40} />}
          current={user.avatar}
          clearLabel="Use initials"
          save={api.putMyAvatar}
          upload={api.uploadMyAvatar}
          close={() => {
            setChoosing(false)
            button.current?.focus()
          }}
        />
      )}
    </div>
  )
}

interface Slots {
  crumb: HTMLElement | null
  tabs: HTMLElement | null
}
const TopBarSlots = createContext<Slots>({ crumb: null, tabs: null })

/** Puts its children in the top bar: at the end of the breadcrumb, or where the tabs go. */
export function InTopBar({ where, children }: { where: keyof Slots; children: ReactNode }) {
  const slot = useContext(TopBarSlots)[where]
  return slot ? createPortal(children, slot) : null
}

const sections = [
  ['maps', 'Maps'],
  ['members', 'Members'],
  ['workflows', 'Workflows'],
  ['personas', 'Personas'],
  ['labels', 'Labels'],
  ['settings', 'Settings'],
] as const

/**
 * The top bar and page for signed-in screens. Inside a workspace the bar shows its name and
 * sections; on a map, the map fills the slot after the name with its own name and views.
 */
export function AppShell() {
  const { slug, mapId } = useParams()
  const { workspaces } = useSession()
  const current = slug ? workspaces.find((w) => w.slug === slug) : undefined
  const [crumb, setCrumb] = useState<HTMLElement | null>(null)
  const [tabs, setTabs] = useState<HTMLElement | null>(null)
  const slots = useMemo(() => ({ crumb, tabs }), [crumb, tabs])
  return (
    <TopBarSlots.Provider value={slots}>
      <header className="topbar">
        <Logo />
        {current && (
          <div className="crumbs">
            {mapId ? (
              <Link to={`/w/${current.slug}/maps`}>{current.name}</Link>
            ) : (
              <span aria-current="page">{current.name}</span>
            )}
            <span ref={setCrumb} className="contents" />
          </div>
        )}
        {current && !mapId && (
          <nav className="tabs" aria-label="Workspace">
            {sections.map(([path, label]) => (
              <NavLink key={path} to={`/w/${current.slug}/${path}`} className="tab">
                {label}
              </NavLink>
            ))}
          </nav>
        )}
        <span ref={setTabs} className="contents" />
        <div className="flex-1" />
        {current && <SearchPalette slug={current.slug} />}
        <div className="flex items-center gap-1">
          <HelpLink />
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>
      <Outlet />
    </TopBarSlots.Provider>
  )
}

/** A page's title on the canvas, with the page's actions or facts to its right. */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <h1 className="flex-1">{title}</h1>
      {children}
    </div>
  )
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

export function WorkspacesPage() {
  const { workspaces } = useSession()
  return (
    <>
      <main className="page">
        <PageHead title="Workspaces" />
        <section className="box" aria-labelledby="ws-list">
          <h2 id="ws-list" className="box-title mb-4">
            Your workspaces
          </h2>
          {workspaces.length === 0 ? (
            <p className="text-ink-muted font-medium">
              You're not in any workspace yet. Create one, or ask an admin to invite you to theirs.
            </p>
          ) : (
            <ul className="rows" aria-label="Workspaces">
              {workspaces.map((w) => (
                <WorkspaceRow key={w.id} w={w} />
              ))}
            </ul>
          )}
        </section>
        <CreateWorkspace />
      </main>
    </>
  )
}

function WorkspaceRow({ w }: { w: Membership }) {
  return (
    <li>
      <div className="min-w-0 flex-1">
        <Link to={`/w/${w.slug}/maps`} className="block truncate text-[15px] font-semibold hover:underline">
          {w.name}
        </Link>
        <span className="text-ink-muted text-sm font-medium">/{w.slug}</span>
      </div>
      <span className="label-up">{w.role}</span>
      <Link to={`/w/${w.slug}/maps`} className="btn btn-sm btn-ol" aria-label={`Open ${w.name}`}>
        Open
      </Link>
    </li>
  )
}

function CreateWorkspace() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [key, setKey] = useState('')
  const [keyEdited, setKeyEdited] = useState(false)
  const [keyOk, setKeyOk] = useState(false)
  const onKey = useCallback((k: string, edited: boolean) => {
    setKey(k)
    if (edited) setKeyEdited(true)
  }, [])
  const create = useMutation({
    mutationFn: () => api.createWorkspace({ name, slug, keyPrefix: key }),
    onSuccess: async (w) => {
      await refreshSession(qc)
      navigate(`/w/${w.slug}/maps`)
    },
  })
  return (
    <section aria-labelledby="ws-create" className="box self-start">
      <h2 id="ws-create" className="box-title mb-5">
        New workspace
      </h2>
      <ErrorAlert error={create.error} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate()
        }}
      >
        <Field label="Workspace name">
          <input
            className="input w-full"
            required
            maxLength={100}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              if (!slugEdited) setSlug(slugify(e.target.value))
            }}
          />
        </Field>
        <Field label="URL slug" hint="Lowercase letters, digits and dashes.">
          <input
            className="input w-full"
            required
            pattern="[a-z0-9](?:[a-z0-9\-]{0,38}[a-z0-9])?"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value)
              setSlugEdited(true)
            }}
          />
        </Field>
        <ProjectKeyField name={name} value={key} edited={keyEdited} onChange={onKey} onAvailability={setKeyOk} />
        <button className="btn btn-primary mt-2 w-full" disabled={create.isPending || !keyOk}>
          Create workspace
        </button>
      </form>
    </section>
  )
}

/** Loads the workspace for /w/:slug; non-members get the same "not found" the API gives. */
export function WorkspaceRoute() {
  const { slug = '' } = useParams()
  const ws = useQuery({ queryKey: ['ws', slug], queryFn: () => api.workspace(slug), retry: false })
  if (ws.isPending) return <Loading />
  if (ws.isError) {
    const notFound = ws.error instanceof ApiError && ws.error.status === 404
    return (
      <>
        <main className="page">
          <PageHead title={notFound ? 'Not found' : 'Error'} />
          {notFound ? (
            <p className="text-ink-muted mb-6 font-medium">This workspace doesn't exist, or you're not a member.</p>
          ) : (
            <ErrorAlert error={ws.error} />
          )}
          <Link className="btn btn-primary" to="/">
            Your workspaces
          </Link>
        </main>
      </>
    )
  }
  return <Outlet context={ws.data} />
}
