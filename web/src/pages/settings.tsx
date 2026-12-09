import { useCallback, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useOutletContext } from 'react-router'
import { api, atLeast, type Membership } from '../api'
import { refreshSession } from '../session'
import { ErrorAlert, Field, Notice } from '../ui'
import { PageHead } from './app'
import { ProjectKeyField } from './project-key'
import { ApiTokens } from './api-tokens'
import { Webhooks } from './webhooks'
import { Jira } from './jira'

/** Workspace name, step key prefix and estimate unit. Admins change them; everyone else reads. */
export function SettingsPage() {
  const ws = useOutletContext<Membership>()
  const qc = useQueryClient()
  const canManage = atLeast(ws.role, 'admin')
  const [name, setName] = useState(ws.name)
  const [keyPrefix, setKeyPrefix] = useState(ws.keyPrefix)
  const [keyOk, setKeyOk] = useState(true)
  const onKey = useCallback((k: string) => setKeyPrefix(k), [])
  const [estimateUnit, setEstimateUnit] = useState(ws.estimateUnit)
  const save = useMutation({
    mutationFn: () => api.updateWorkspace(ws.slug, { name, keyPrefix, estimateUnit }),
    onSuccess: async (updated) => {
      qc.setQueryData(['ws', ws.slug], updated)
      await refreshSession(qc)
    },
  })
  return (
    <>
      <main className="page">
        <PageHead title="Settings" />
        <section className="box" aria-labelledby="workspace-h">
          <h2 id="workspace-h" className="box-title mb-5">
            Workspace
          </h2>
          <ErrorAlert error={save.error} />
          {save.isSuccess && <Notice>Settings saved.</Notice>}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              save.mutate()
            }}
          >
            <fieldset disabled={!canManage}>
              <Field label="Workspace name">
                <input className="input w-full" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <ProjectKeyField
                name={name}
                value={keyPrefix}
                edited
                current={ws.keyPrefix}
                onChange={onKey}
                onAvailability={setKeyOk}
              />
              <p className="field-hint -mt-2 mb-4">Existing steps keep their IDs; new steps use the new key.</p>
              <Field label="Estimate unit" hint="What estimates count, such as points or days.">
                <input
                  className="input w-full"
                  required
                  maxLength={20}
                  value={estimateUnit}
                  onChange={(e) => setEstimateUnit(e.target.value)}
                />
              </Field>
            </fieldset>
            {canManage ? (
              <button className="btn btn-primary mt-2" disabled={save.isPending || !keyOk}>
                Save settings
              </button>
            ) : (
              <p className="text-ink-muted">Only admins change these settings.</p>
            )}
          </form>
        </section>
        {canManage && <ApiTokens ws={ws} />}
        {canManage && <Webhooks ws={ws} />}
        {canManage && <Jira ws={ws} />}
        {ws.role === 'owner' && <DeleteWorkspace ws={ws} />}
      </main>
    </>
  )
}

/** Owners only. Typing the workspace's name confirms; there's no undo. */
function DeleteWorkspace({ ws }: { ws: Membership }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [typed, setTyped] = useState('')
  const remove = useMutation({
    mutationFn: () => api.deleteWorkspace(ws.slug),
    onSuccess: async () => {
      await refreshSession(qc)
      qc.removeQueries({ queryKey: ['ws', ws.slug] })
      navigate('/', { replace: true })
    },
  })
  return (
    <section className="box" aria-labelledby="delete-ws-h">
      <h2 id="delete-ws-h" className="box-title">
        Delete workspace
      </h2>
      <p className="text-ink-muted mt-1 mb-4 text-sm font-medium">
        Deletes {ws.name} and everything in it: its maps, steps, comments, files and history, its members, labels,
        personas and workflows, and its API tokens, webhooks, share links and Jira connection. It can't be undone.
      </p>
      <ErrorAlert error={remove.error} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          remove.mutate()
        }}
      >
        <Field label={`Type ${ws.name} to confirm`}>
          <input className="input w-full" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <button className="btn btn-error mt-2" disabled={remove.isPending || typed.trim() !== ws.name}>
          Delete workspace
        </button>
      </form>
    </section>
  )
}
