// The Note button's panel (Build 6). It opens over the screen she is on,
// which stays as it was beneath it. She types a note, or speaks it with
// the keyboard's own microphone key: the phone turns speech into words,
// so no sound ever reaches SunnyDay. "Save note" keeps her words on the
// Notes screen, marked as waiting. Nothing goes onto anyone's page here.
import { IconX } from '@tabler/icons-react'
import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/choice'
import { saveNoteFn } from './notes.functions'
import { NOTE_MAX } from './notes.schema'

const PERSON_PAGE = /^\/contacts\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i

export function NotePanel({ pathname, onClose }: { pathname: string; onClose: () => void }) {
  const router = useRouter()
  const save = useServerFn(saveNoteFn)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // On a person's page, that person is offered as the first guess for who the note is about.
  const about = PERSON_PAGE.exec(pathname)?.[1] ?? null

  useEffect(() => {
    box.current?.focus()
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || busy) return
    setBusy(true)
    setProblem(null)
    try {
      const done = await save({ data: { text, aboutContactId: about } })
      if (!done.ok) setProblem(done.message)
      else {
        setSaved(true)
        setText('')
        await router.invalidate()
      }
    } catch {
      setProblem('That did not save. Your words are still here. Please try again.')
    }
    setBusy(false)
  }

  return (
    <section role="dialog" aria-modal="true" aria-labelledby="note-title" className="fixed inset-0 z-30 flex flex-col bg-background md:inset-y-0 md:right-0 md:left-auto md:w-[26rem] md:border-l md:shadow-xl">
      <header className="flex h-14 shrink-0 items-center justify-between border-b bg-card px-4">
        <h2 id="note-title" className="text-lg font-medium">
          Note
        </h2>
        <Button variant="outline" onClick={onClose}>
          <IconX aria-hidden className="size-5" />
          Close
        </Button>
      </header>

      {saved ? (
        <div className="flex flex-col gap-4 px-4 py-4">
          <Notice good>Saved. Your note is on the Notes screen, waiting to be filed. Nothing is on anyone’s page until you say Yes there.</Notice>
          <div className="flex flex-wrap gap-2">
            <Link to="/notes" onClick={onClose} className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              Go to Notes
            </Link>
            <Button variant="outline" onClick={() => setSaved(false)}>
              Add another note
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-4">
          <label htmlFor="note-text" className="text-sm font-semibold">
            Your note
          </label>
          <textarea
            id="note-text"
            ref={box}
            rows={6}
            maxLength={NOTE_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby="note-hint"
            placeholder="The Parkers have a golden retriever named Biscuit"
            className="w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
          <p id="note-hint" className="text-sm text-muted-foreground">
            Type it, or tap the microphone on your keyboard and say it. Only your words are kept, never the sound.
          </p>
          {problem && <Notice>{problem}</Notice>}
          <Button type="submit" className="self-start" disabled={busy || !text.trim()}>
            {busy ? 'Saving' : 'Save note'}
          </Button>
        </form>
      )}
    </section>
  )
}
