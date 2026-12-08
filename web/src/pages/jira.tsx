import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type JiraCheck, type JiraFieldIds, type JiraFieldRef, type JiraSettings, type Membership } from '../api'
import { ConfirmButton, ErrorAlert } from '../ui'
import { ago } from '../map/history'

const roles: [keyof JiraFieldIds, string][] = [
  ['epicName', 'Epic Name'],
  ['parentLink', 'Parent Link'],
  ['storyPoints', 'Story Points'],
]

const noOverrides: JiraFieldIds = {
  epicName: '',
  parentLink: '',
  storyPoints: '',
}

/**
 * Admins connect the workspace to Jira Data Center with a service account's
 * personal access token. Saving tests the connection; the token is kept
 * encrypted on the server and never shown again.
 */
export function Jira({ ws }: { ws: Membership }) {
  const qc = useQueryClient()
  const key = ['ws', ws.slug, 'jira']
  const settings = useQuery({
    queryKey: key,
    queryFn: () => api.jira(ws.slug),
  })
  const conn = settings.data?.connection ?? null
  const [baseUrl, setBaseUrl] = useState('')
  const [token, setToken] = useState('')
  const [overrides, setOverrides] = useState<JiraFieldIds>(noOverrides)
  useEffect(() => {
    setBaseUrl(conn?.baseUrl ?? '')
    setOverrides(conn?.fieldOverrides ?? noOverrides)
  }, [conn?.baseUrl, conn?.fieldOverrides])
  const done = (s: JiraSettings) => {
    qc.setQueryData(key, s)
    setToken('')
  }
  const save = useMutation({
    mutationFn: () =>
      api.putJira(ws.slug, {
        baseUrl: baseUrl.trim(),
        fieldOverrides: overrides,
        ...(token.trim() ? { token: token.trim() } : {}),
      }),
    onSuccess: done,
  })
  const test = useMutation({
    mutationFn: () => api.testJira(ws.slug),
    onSuccess: done,
  })
  const remove = useMutation({
    mutationFn: () => api.deleteJira(ws.slug),
    onSuccess: () => {
      setToken('')
      void qc.invalidateQueries({ queryKey: key })
    },
  })
  // A saved token only goes to the URL it was saved for.
  const needsToken = !conn || conn.baseUrl !== baseUrl.trim().replace(/\/+$/, '')

  return (
    <section className="mt-12" aria-labelledby="jira">
      <h2 id="jira" className="up text-xl">
        Jira
      </h2>
      <p className="text-ink-muted mt-1 mb-4 text-sm font-medium">
        Connect this workspace to Jira Data Center, so maps can sync activities to Initiatives and steps to Epics. Use a personal access
        token of a service account that can create issues in the projects you'll sync with.
      </p>
      {settings.data && !settings.data.available ? (
        <p className="jira-off text-sm font-medium">
          This server can't keep a Jira token yet. Whoever runs Oh My Story needs to set <code>OMS_JIRA_ENCRYPTION_KEY</code>.
        </p>
      ) : (
        settings.data && (
          <>
            <ErrorAlert error={save.error ?? test.error ?? remove.error} />
            <form
              className="flex flex-col gap-3"
              aria-label="Jira connection"
              onSubmit={(e) => {
                e.preventDefault()
                save.mutate()
              }}
            >
              <label>
                <span className="label-up mb-1 block">Jira URL</span>
                <input
                  className="input input-sm w-full"
                  type="url"
                  required
                  placeholder="https://jira.example.com"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </label>
              <label>
                <span className="label-up mb-1 block">Personal access token</span>
                <input
                  className="input input-sm w-full font-mono"
                  type="password"
                  autoComplete="off"
                  required={needsToken}
                  placeholder={needsToken ? '' : 'Saved. Enter a new one to replace it.'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
              </label>
              <details className="jira-overrides">
                <summary className="label-up cursor-pointer">Field overrides</summary>
                <p className="text-ink-muted my-2 text-[13px] font-medium">
                  The fields are found by type when the connection is tested. Enter a custom field id, such as{' '}
                  <code>customfield_10102</code>, only to use a different one.
                </p>
                {roles.map(([role, label]) => (
                  <label key={role} className="mb-2 flex items-center gap-3">
                    <span className="w-28 text-[13px] font-semibold">{label}</span>
                    <input
                      className="input input-sm flex-1 font-mono"
                      aria-label={`${label} field id`}
                      pattern="customfield_[0-9]+"
                      placeholder={
                        conn?.lastCheck?.fields?.[role]?.overridden === false ? conn.lastCheck.fields[role].id : 'Found automatically'
                      }
                      value={overrides[role]}
                      onChange={(e) =>
                        setOverrides({
                          ...overrides,
                          [role]: e.target.value.trim(),
                        })
                      }
                    />
                  </label>
                ))}
              </details>
              <div>
                <button className="btn btn-sm btn-primary" disabled={save.isPending || !baseUrl.trim() || (needsToken && !token.trim())}>
                  {save.isPending ? 'Testing…' : conn ? 'Save and test' : 'Connect'}
                </button>
              </div>
            </form>
            {conn && (
              <div className="jira-status mt-5" role="region" aria-label="Jira connection status">
                {conn.lastCheck ? <CheckResult check={conn.lastCheck} /> : <p className="text-sm font-medium">Not tested yet.</p>}
                <p className="text-ink-muted mt-2 text-[12px] font-medium">
                  {conn.lastCheck && <>Tested {ago(conn.lastCheck.checkedAt)} · </>}
                  Saved {conn.updatedByName ? `by ${conn.updatedByName} ` : ''}
                  {ago(conn.updatedAt)}
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" className="btn btn-sm btn-ol" disabled={test.isPending} onClick={() => test.mutate()}>
                    {test.isPending ? 'Testing…' : 'Test connection'}
                  </button>
                  <ConfirmButton
                    label="Disconnect"
                    confirm="Confirm disconnect"
                    name="Jira"
                    busy={remove.isPending}
                    onConfirm={() => remove.mutate()}
                  />
                </div>
              </div>
            )}
          </>
        )
      )}
    </section>
  )
}

function CheckResult({ check }: { check: JiraCheck }) {
  if (!check.ok) {
    return (
      <p className="jira-failed text-sm font-semibold">
        <span className="hook-status failed">Not connected</span> {check.error.charAt(0).toUpperCase() + check.error.slice(1)}
      </p>
    )
  }
  return (
    <>
      <p className="text-sm font-semibold">
        <span className="hook-status sent">Connected</span> to {check.server?.serverTitle} ({check.server?.version}) as{' '}
        {check.user?.displayName}
        {check.user?.emailAddress && ` (${check.user.emailAddress})`}
      </p>
      <dl className="jira-fields mt-2">
        {roles.map(([role, label]) => (
          <FieldRow key={role} label={label} field={check.fields?.[role] ?? null} />
        ))}
        <dt>Issue types</dt>
        <dd>
          Initiative {check.issueTypes?.initiative ? '✓' : '✗'} · Epic {check.issueTypes?.epic ? '✓' : '✗'}
        </dd>
      </dl>
      {check.warnings.length > 0 && (
        <ul className="jira-warnings mt-2" aria-label="Jira warnings">
          {check.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </>
  )
}

function FieldRow({ label, field }: { label: string; field: JiraFieldRef | null }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {field ? (
          <>
            <code>{field.id}</code>
            {field.name && field.name !== label && ` "${field.name}"`}
            {field.overridden && <span className="text-ink-muted"> · override</span>}
          </>
        ) : (
          <span className="text-ink-muted">not found</span>
        )}
      </dd>
    </>
  )
}
