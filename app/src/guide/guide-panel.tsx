// The Help button and the SunnyDay Guide's panel (Build 5b). The panel
// opens over the screen she is on, which stays exactly as it was beneath
// it. She types a how-to question, or speaks it with the keyboard's own
// microphone key (the phone turns it into words; no sound reaches
// SunnyDay). The answer comes as short numbered steps.
//
// The conversation is held here, in this one component's memory, and
// nowhere else: Close clears it, and so does leaving or reloading the
// page. "Take me there" opens a screen and tucks the panel away so she can
// see it; tapping Help again shows the same steps.
//
// The Guide never acts. The only things a button here can do are ask,
// open a screen, and send her own question to support.
import { IconHelp, IconX } from '@tabler/icons-react'
import { useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { askGuideFn, sendToSupportFn } from './guide.functions'
import { MAX_QUESTION, SCREEN_ADDRESS, fixedAnswer, whereIs, type GuideAnswer, type QuestionReason } from './guide.schema'
import { suggestionsFor } from './suggestions'

/** One question and what came back. "sent" is what she did under it. */
type Turn = { id: number; question: string; address: string; answer: GuideAnswer | null; sent: 'no' | 'yes' | QuestionReason | 'failed'; note?: string }

/** The kinds of reply that are an answer to her question, and so are followed by "Did this help?". */
const ANSWERED: ReadonlyArray<GuideAnswer['said']> = ['answer', 'not_available', 'advice']

export function Guide({ pathname }: { pathname: string }) {
  const navigate = useNavigate()
  const ask = useServerFn(askGuideFn)
  const send = useServerFn(sendToSupportFn)
  const [open, setOpen] = useState(false)
  const [talk, setTalk] = useState<Turn[]>([])
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const newest = useRef<HTMLElement>(null)
  const nextId = useRef(1)
  const helpButton = useRef<HTMLButtonElement>(null)
  // Counts conversations. A reply that comes back after Close belongs to a conversation that is gone, and is dropped.
  const conversation = useRef(0)
  // On a phone the panel covers the whole screen, so it is the only thing there. Wider, the page beside it stays in use.
  const [covers, setCovers] = useState(true)
  const where = whereIs(pathname)

  /** Close: the panel goes and the conversation with it. */
  function close() {
    conversation.current++
    setOpen(false)
    setTalk([])
    setTyped('')
    setBusy(false)
    // Back to where she was.
    setTimeout(() => helpButton.current?.focus(), 0)
  }

  useEffect(() => {
    if (!open) return
    setCovers(!window.matchMedia('(min-width: 48rem)').matches)
    // Ready to type on a fresh open. Coming back to read her steps, the phone's keyboard stays down.
    if (talk.length === 0) box.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // The newest question is brought to the top of the panel, so its answer reads from its first step down.
  useEffect(() => {
    if (open) newest.current?.scrollIntoView({ block: 'start' })
  }, [talk.length, open])

  async function put(question: string) {
    const q = question.trim().slice(0, MAX_QUESTION)
    if (!q || busy) return
    const id = nextId.current++
    const mine = conversation.current
    setBusy(true)
    setTyped('')
    setTalk((t) => [...t, { id, question: q, address: pathname, answer: null, sent: 'no' }])
    let answer: GuideAnswer
    try {
      answer = await ask({ data: { question: q, address: pathname } })
    } catch {
      answer = fixedAnswer('trouble')
    }
    if (mine !== conversation.current) return
    setTalk((t) => t.map((turn) => (turn.id === id ? { ...turn, answer } : turn)))
    setBusy(false)
  }

  /** Her own tap, and the only way a question is ever saved: "Send to support", or No under "Did this help?". */
  async function sendToSupport(turn: Turn, reason: QuestionReason) {
    if (!turn.answer) return
    const mark = (sent: Turn['sent'], note?: string) => setTalk((t) => t.map((x) => (x.id === turn.id ? { ...x, sent, ...(note ? { note } : {}) } : x)))
    try {
      const told = await send({ data: { question: turn.question, address: turn.address, reason, said: turn.answer.said } })
      if (told.ok) mark(reason)
      else mark('failed', told.message)
    } catch {
      mark('failed', 'That was not sent. Please try again.')
    }
  }

  /** Yes saves nothing and sends nothing. It only thanks her, here on the screen. */
  const saidYes = (turn: Turn) => setTalk((t) => t.map((x) => (x.id === turn.id ? { ...x, sent: 'yes' } : x)))

  function takeMeThere(to: string) {
    // It opens the screen and does nothing else. The panel is tucked away, with its steps kept, so she can see the screen.
    setOpen(false)
    void navigate({ to })
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    void put(typed)
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          ref={helpButton}
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-10 inline-flex min-h-12 items-center gap-2 rounded-full border border-border bg-card px-5 text-sm font-semibold text-foreground shadow-md hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <IconHelp aria-hidden className="size-5" />
          Help
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-modal={covers}
          aria-labelledby="guide-title"
          className="fixed inset-0 z-30 flex flex-col bg-background md:inset-y-0 md:right-0 md:left-auto md:w-[26rem] md:border-l md:shadow-xl"
        >
          <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-4">
            <h2 id="guide-title" className="text-lg font-medium">
              SunnyDay Guide
            </h2>
            <Button variant="outline" onClick={close}>
              <IconX aria-hidden className="size-5" />
              Close
            </Button>
          </header>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4" aria-live="polite">
            {talk.length === 0 && (
              <div className="flex flex-col gap-4">
                <p>Ask how to do something in SunnyDay, or where something is. The answers come from the SunnyDay help pages.</p>
                <p className="text-sm text-muted-foreground">The Guide cannot see your contacts, your mail or your notes, and it never does anything for you. Nothing you ask is kept unless you choose to send it to support.</p>
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-semibold">Try asking</p>
                  {suggestionsFor(where).map((q) => (
                    <Button key={q} variant="outline" className="h-auto justify-start py-2 text-left" disabled={busy} onClick={() => void put(q)}>
                      {q}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {talk.map((turn, i) => (
              <article key={turn.id} ref={i === talk.length - 1 ? newest : undefined} className="flex scroll-mt-4 flex-col gap-3">
                <p className="max-w-[90%] self-end rounded-xl bg-secondary px-4 py-2 break-words text-secondary-foreground">{turn.question}</p>
                {turn.answer ? <Answer turn={turn} answer={turn.answer} pathname={pathname} onGo={takeMeThere} onYes={saidYes} onSend={sendToSupport} /> :<p className="text-sm text-muted-foreground">Looking in the help pages.</p>}
              </article>
            ))}
          </div>

          <form onSubmit={submit} className="flex shrink-0 flex-col gap-2 border-t bg-card px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <label htmlFor="guide-question" className="text-sm font-semibold">
              Your question
            </label>
            <textarea
              id="guide-question"
              ref={box}
              rows={2}
              maxLength={MAX_QUESTION}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                // Enter asks. Not while the keyboard is still composing a word (other languages, some dictation).
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void put(typed)
                }
              }}
              aria-describedby="guide-question-hint"
              placeholder="How do I…"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <p id="guide-question-hint" className="text-sm text-muted-foreground">
              Type it, or tap the microphone on your keyboard and say it.
            </p>
            <Button type="submit" className="self-start" disabled={busy || !typed.trim()}>
              {busy ? 'Asking' : 'Ask'}
            </Button>
          </form>
        </section>
      )}
    </>
  )
}

/** A line with its **button names** in bold. Built from pieces, never from markup, so nothing in an answer can be more than words. */
function Line({ text }: { text: string }) {
  const parts: ReactNode[] = text.split('**').map((piece, i) => (i % 2 === 1 ? <strong key={i}>{piece}</strong> : piece))
  return <>{parts}</>
}

function Answer({
  turn,
  answer,
  pathname,
  onGo,
  onYes,
  onSend,
}: {
  turn: Turn
  answer: GuideAnswer
  pathname: string
  onGo: (to: string) => void
  onYes: (turn: Turn) => void
  onSend: (turn: Turn, reason: QuestionReason) => Promise<void>
}) {
  const [sending, setSending] = useState(false)
  const to = answer.goTo ? SCREEN_ADDRESS[answer.goTo] : null
  const go = async (reason: QuestionReason) => {
    setSending(true)
    await onSend(turn, reason)
    setSending(false)
  }
  const answered = ANSWERED.includes(answer.said)

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      {answer.intro && (
        <p className="break-words">
          <Line text={answer.intro} />
        </p>
      )}
      {answer.steps.length > 0 && (
        <ol className="flex list-decimal flex-col gap-2 pl-5">
          {answer.steps.map((s, i) => (
            <li key={i} className="break-words">
              <Line text={s} />
            </li>
          ))}
        </ol>
      )}
      {answer.page && <p className="text-sm text-muted-foreground">From the help page “{answer.page.title}”.</p>}
      {to && to !== pathname && answer.goTo && (
        <Button variant="outline" className="self-start" onClick={() => onGo(to)}>
          Take me there
        </Button>
      )}

      <div className="flex flex-col gap-2 border-t pt-3">
        {turn.sent === 'yes' && <p className="text-sm text-muted-foreground">Thank you.</p>}
        {(turn.sent === 'support' || turn.sent === 'not_helpful') && <p className="text-sm text-muted-foreground">Sent. SunnyDay support reads every question, so the help can be made better. There is no reply in the app.</p>}
        {(turn.sent === 'no' || turn.sent === 'failed') &&
          (answered ? (
            <>
              <p className="text-sm font-semibold">Did this help?</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={sending} onClick={() => onYes(turn)}>
                  Yes
                </Button>
                <Button variant="outline" disabled={sending} onClick={() => void go('not_helpful')}>
                  No
                </Button>
              </div>
              <p className="text-sm text-muted-foreground">Tapping No sends this question to SunnyDay support. Nothing else is sent, and nothing is kept if you tap Yes.</p>
            </>
          ) : (
            <>
              <Button variant="outline" className="self-start" disabled={sending} onClick={() => void go('support')}>
                Send to support
              </Button>
              <p className="text-sm text-muted-foreground">This sends your question to SunnyDay support to read. Nothing else is sent.</p>
            </>
          ))}
        {turn.sent === 'failed' && turn.note && <p className="rounded-md bg-warning px-3 py-2 text-sm text-warning-foreground">{turn.note}</p>}
      </div>
    </div>
  )
}
