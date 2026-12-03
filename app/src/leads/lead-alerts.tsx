// The alerts at the top of Contacts. Three kinds (Eric, Nov 28, 2026):
//  - "New lead": the name, the kind, one line and where it came from,
//    with Open and "Not a lead". "Not a lead" deletes nothing: the person
//    moves to the not-active stage of that name and can be brought back.
//  - "Website form from [name]", for someone already in Contacts: Open
//    goes to their existing page. No "Not a lead": she already knows them.
//  - The same for someone with a waiting List Builder card: they have no
//    page yet, so the form's answers are shown here, and Done puts the
//    alert away. Their card stays where it is.
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/choice'
import { notALeadFn, openLeadFn } from './leads.functions'
import type { AlertView, LeadsView } from './leads.schema'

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
            ? 'Looking for new leads in your mail is paused, because this month’s AI spending limit has been reached. Some email is waiting to be looked at. Raise the limit in Settings, or it starts again on the 1st.'
            : 'Looking for new leads in your mail is not switched on yet. Some email is waiting to be looked at.'}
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
      else if (what === 'open' && told.contactId) return void navigate({ to: '/contacts/$contactId', params: { contactId: told.contactId } })
    } catch {
      setProblem('That did not go through. Please try again.')
    }
    setBusy(false)
    await router.invalidate()
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-primary bg-card p-4">
      <div className="flex flex-col gap-1">
        {alert.what === 'new' ? (
          <>
            <p className="text-sm font-semibold text-primary">
              New lead · {alert.kindName}
              {alert.unsure && <span className="font-normal text-muted-foreground"> · Not sure</span>}
            </p>
            <h2 className="text-lg font-medium break-words">{alert.name}</h2>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-primary">{alert.what === 'form_known' ? 'Already in your contacts' : 'Has a card waiting in Build my list'}</p>
            <h2 className="text-lg font-medium break-words">Website form from {alert.name}</h2>
          </>
        )}
        {alert.line && <p className="text-base break-words">{alert.line}</p>}
        <p className="text-sm break-words text-muted-foreground">{alert.source}</p>
      </div>
      {alert.answers.length > 0 && (
        <dl className="flex flex-col gap-2 rounded-lg bg-muted p-3">
          {alert.answers.map((a, i) => (
            <div key={i} className="flex flex-col">
              <dt className="text-sm text-muted-foreground break-words">{a.label}</dt>
              <dd className="text-base break-words whitespace-pre-line">{a.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {problem && <Notice>{problem}</Notice>}
      {canChange ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void go('open')} disabled={busy}>
            {alert.contactId ? 'Open' : 'Done'}
          </Button>
          {alert.what === 'new' && (
            <Button variant="outline" onClick={() => void go('not')} disabled={busy}>
              Not a lead
            </Button>
          )}
        </div>
      ) : alert.contactId === null ? null : (
        <Button variant="outline" className="self-start" onClick={() => void navigate({ to: '/contacts/$contactId', params: { contactId: alert.contactId! } })}>
          See their page
        </Button>
      )}
    </article>
  )
}
