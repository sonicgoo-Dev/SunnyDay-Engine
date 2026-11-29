// The support page: the questions people chose to send from the SunnyDay
// Guide, newest first. Each row shows the question, the screen and the
// date. Only the support sign-in ever gets this far.
import { useEffect, useState } from 'react'
import type { getSupportQuestions } from './support.functions'

type Question = Awaited<ReturnType<typeof getSupportQuestions>>[number]

const WHY: Record<string, string> = { support: 'Tapped “Send to support”', not_helpful: 'Tapped No on “Did this help?”' }
const SAID: Record<string, string> = {
  answer: 'The Guide gave steps',
  no_answer: 'The Guide had no answer',
  not_available: 'The Guide said it is not available yet',
  advice: 'The Guide said it does not give that advice',
  off: 'The Guide was not switched on',
  resting: 'The Guide had used its allowance for the month',
  trouble: 'The Guide could not answer just then',
}

/** A date and time in the reader's own clock, filled in once the page is in the browser. */
function When({ iso }: { iso: string }) {
  const [text, setText] = useState(iso.slice(0, 10))
  useEffect(() => {
    const d = new Date(iso)
    setText(`${d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)
  }, [iso])
  return <time dateTime={iso}>{text}</time>
}

export function SupportScreen({ questions }: { questions: Question[] }) {
  return (
    <div className="flex max-w-3xl flex-col gap-5 px-4 py-8 md:px-12 md:py-12">
      <h1 className="text-3xl font-medium md:text-4xl">Questions sent to support</h1>
      <p className="text-muted-foreground">
        Questions people chose to send from the SunnyDay Guide: they tapped “Send to support”, or No under “Did this help?”. Each one is a help page to write or make better. Only this sign-in can open this page.
      </p>
      {questions.length === 0 ? (
        <p className="rounded-xl border bg-card px-5 py-8 text-center text-muted-foreground">No questions have been sent yet.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {questions.map((q) => (
            <li key={q.id} className="flex flex-col gap-1 px-4 py-3">
              <span className="font-semibold break-words whitespace-pre-line">{q.question}</span>
              <span className="text-sm text-muted-foreground">
                {q.screen} · <When iso={q.at} />
              </span>
              <span className="text-sm text-muted-foreground">
                {WHY[q.reason] ?? q.reason} · {SAID[q.said] ?? q.said}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
