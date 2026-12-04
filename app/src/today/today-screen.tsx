// Today (Build 6): the screen that opens first. It shows only what
// exists, in this order: new leads, people who wrote to her, notes to
// file, and one quiet line for Build my list. When every part is empty it
// says "Nothing needs you today." The morning email prints this same list.
//
// "Wrote to you" never calls anything unanswered: agents often answer by
// phone. One tap on Done clears a person until they write again.
import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/choice'
import { LeadAlerts } from '@/leads/lead-alerts'
import { wroteDoneFn } from './today.functions'
import { NOTHING_TODAY, TODAY_HEADINGS, cardsLine, clockLine, dayLine, nothingToday, type TodayView } from './today.schema'

const linkButton = 'inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'

export function TodayScreen({ view }: { view: TodayView }) {
  return (
    <div className="flex max-w-2xl flex-col gap-6 px-4 py-8 md:px-12 md:py-12">
      <h1 className="text-3xl font-medium md:text-4xl">Today</h1>

      {nothingToday(view) && (
        <section className="rounded-xl border bg-card px-6 py-10 text-center">
          <p className="text-xl font-medium">{NOTHING_TODAY}</p>
        </section>
      )}

      {view.leads.length > 0 && (
        <section aria-labelledby="today-leads" className="flex flex-col gap-3">
          <h2 id="today-leads" className="text-xl font-medium">
            {TODAY_HEADINGS.leads}
          </h2>
          <LeadAlerts leads={{ alerts: view.leads, waiting: 0, pausedWhy: null, canChange: view.canChange }} />
        </section>
      )}

      {view.wrote.length > 0 && (
        <section aria-labelledby="today-wrote" className="flex flex-col gap-3">
          <h2 id="today-wrote" className="text-xl font-medium">
            {TODAY_HEADINGS.wrote}
          </h2>
          <ul className="flex flex-col gap-3">
            {view.wrote.map((w) => (
              <li key={w.contactId}>
                <Wrote row={w} canChange={view.canChange} timeZone={view.timeZone} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.notes.length > 0 && (
        <section aria-labelledby="today-notes" className="flex flex-col gap-3">
          <h2 id="today-notes" className="text-xl font-medium">
            {TODAY_HEADINGS.notes}
          </h2>
          <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
            <ul className="flex flex-col gap-3">
              {view.notes.map((n) => (
                <li key={n.id} className="break-words">
                  <p>{n.start || 'Your note'}</p>
                  <p className="text-sm text-muted-foreground">
                    {dayLine(n.at, view.timeZone)} at {clockLine(n.at, view.timeZone)}
                  </p>
                </li>
              ))}
            </ul>
            <Link to="/notes" className={`${linkButton} self-start`}>
              Open Notes
            </Link>
          </div>
        </section>
      )}

      {view.cards > 0 && (
        <section aria-labelledby="today-cards" className="flex flex-col gap-1">
          <h2 id="today-cards" className="text-base font-semibold text-muted-foreground">
            {TODAY_HEADINGS.cards}
          </h2>
          <p className="text-sm text-muted-foreground">
            {cardsLine(view.cards)}{' '}
            <Link to="/contacts/build" className="font-semibold text-primary underline underline-offset-2">
              Open Build my list
            </Link>
          </p>
        </section>
      )}
    </div>
  )
}

function Wrote({ row, canChange, timeZone }: { row: TodayView['wrote'][number]; canChange: boolean; timeZone: string }) {
  const router = useRouter()
  const done = useServerFn(wroteDoneFn)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function tapDone() {
    setBusy(true)
    setProblem(null)
    try {
      const told = await done({ data: { contactId: row.contactId } })
      if (!told.ok) setProblem(told.message)
    } catch {
      setProblem('That did not go through. Please try again.')
    }
    setBusy(false)
    await router.invalidate()
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-medium break-words">{row.name}</h3>
        <p className="text-sm text-muted-foreground">Wrote on {dayLine(row.at, timeZone)}</p>
      </div>
      {problem && <Notice>{problem}</Notice>}
      <div className="flex flex-wrap gap-2">
        <Link to="/contacts/$contactId" params={{ contactId: row.contactId }} className={linkButton}>
          Open
        </Link>
        {canChange && (
          <Button variant="outline" disabled={busy} onClick={() => void tapDone()}>
            Done
          </Button>
        )}
      </div>
    </article>
  )
}
