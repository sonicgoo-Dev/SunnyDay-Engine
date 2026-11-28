// The "New lead" alerts at the top of Contacts: the name, the kind, one
// line on what they want and where it came from, with Open and "Not a
// lead". "Not a lead" deletes nothing: the person moves to the closed
// stage of that name and can be brought back from their page.
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/choice'
import { notALeadFn, openLeadFn } from './leads.functions'
import type { AlertView, LeadsView } from './leads.schema'

const emails = (n: number) => (n === 1 ? '1 email is' : `${n} emails are`)

export function LeadAlerts({ leads }: { leads: LeadsView }) {
  if (leads.alerts.length === 0 && leads.waiting === 0) return null
  return (
    <section aria-label="New leads" className="flex flex-col gap-3">
      {leads.alerts.map((a) => (
        <Alert key={a.id} alert={a} canChange={leads.canChange} />
      ))}
      {leads.waiting > 0 && (
        <Notice>
          {leads.pausedWhy === 'limit'
            ? `Looking for new leads in your mail is paused, because this month’s AI spending limit has been reached. ${emails(leads.waiting)} waiting to be looked at. Raise the limit in Settings, or it starts again on the 1st.`
            : `Looking for new leads in your mail is not switched on yet. ${emails(leads.waiting)} waiting to be looked at.`}
        </Notice>
      )}
    </section>
  )
}

function Alert({ alert, canChange }: { alert: AlertView; canChange: boolean }) {
  const router = useRouter()
  const navigate = useNavigate()
  const open = useServerFn(openLeadFn)
  const not = useServerFn(notALeadFn)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function go(what: 'open' | 'not') {
    setBusy(true)
    setProblem(null)
    try {
      const told = await (what === 'open' ? open : not)({ data: { alertId: alert.id } })
      if (!told.ok) setProblem(told.message)
      else if (what === 'open') return void navigate({ to: '/contacts/$contactId', params: { contactId: told.contactId } })
    } catch {
      setProblem('That did not go through. Please try again.')
    }
    setBusy(false)
    await router.invalidate()
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-primary bg-card p-5">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-primary">
          New lead
          {alert.unsure && <span className="font-normal text-muted-foreground"> · Not sure</span>}
        </p>
        <h2 className="text-lg font-medium break-words">{alert.name}</h2>
        <p className="text-sm font-semibold">{alert.kindName}</p>
        {alert.line && <p className="text-base break-words">{alert.line}</p>}
        <p className="text-sm break-words text-muted-foreground">{alert.source}</p>
      </div>
      {problem && <Notice>{problem}</Notice>}
      {canChange ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void go('open')} disabled={busy}>
            Open
          </Button>
          <Button variant="outline" onClick={() => void go('not')} disabled={busy}>
            Not a lead
          </Button>
        </div>
      ) : (
        <Button variant="outline" className="self-start" onClick={() => void navigate({ to: '/contacts/$contactId', params: { contactId: alert.contactId } })}>
          See their page
        </Button>
      )}
    </article>
  )
}
