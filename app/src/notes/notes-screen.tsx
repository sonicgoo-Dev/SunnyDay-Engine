// The Notes screen (Build 6). Notes waiting to be filed are at the top:
// each with the facts the Note Sorter found, and Yes, No and Change beside
// every one. Nothing is saved to a person's page until she says Yes. Below
// are filed notes by person, then notes she kept on their own.
import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Notice, Select, TextArea } from '@/components/ui/choice'
import { Field } from '@/components/ui/field'
import { PersonPicker } from '@/contacts/person-picker'
import { factKeepFn, factNoFn, factYesFn, fileByHandFn } from './notes.functions'
import { FACT_MAX, NOTE_PARTS, WHY_WAITING, clockLine, dateLine, isDatePart, partHoldsOne, valueLabel, type Done, type FactView, type NoteView, type NotesView } from './notes.schema'

const RELATION_NAMES = [
  { value: 'partner', text: 'Partner' },
  { value: 'child', text: 'Child' },
  { value: 'parent', text: 'Parent' },
  { value: 'other', text: 'Other family' },
] as const

export function NotesScreen({ view, timeZone }: { view: NotesView; timeZone: string }) {
  const router = useRouter()
  // A note the Sorter is reading right now: look again every few seconds until its facts are here.
  const reading = view.waiting.some((n) => n.state === 'sorting' && n.pausedWhy === null)
  useEffect(() => {
    if (!reading) return
    const t = setInterval(() => void router.invalidate(), 4000)
    return () => clearInterval(t)
  }, [reading])

  const nothing = view.waiting.length === 0 && view.byPerson.length === 0 && view.onTheirOwn.length === 0
  return (
    <div className="flex max-w-2xl flex-col gap-6 px-4 py-8 md:px-12 md:py-12">
      <h1 className="text-3xl font-medium md:text-4xl">Notes</h1>
      {nothing && (
        <section className="flex flex-col gap-2 rounded-xl border bg-card p-5">
          <h2 className="text-xl font-medium">No notes yet</h2>
          <p className="text-muted-foreground">Tap Note on any screen, then type or say what you want to remember. It will wait here for you to file.</p>
        </section>
      )}

      {view.waiting.length > 0 && (
        <section aria-labelledby="notes-waiting" className="flex flex-col gap-3">
          <h2 id="notes-waiting" className="text-xl font-medium">
            Waiting to be filed
          </h2>
          {!view.canFile && <p className="text-sm text-muted-foreground">Only the agent who owns this workspace says where a note’s facts go.</p>}
          {view.waiting.map((n) => (
            <WaitingNote key={n.id} note={n} canFile={view.canFile} timeZone={timeZone} />
          ))}
        </section>
      )}

      {view.byPerson.length > 0 && (
        <section aria-labelledby="notes-filed" className="flex flex-col gap-3">
          <h2 id="notes-filed" className="text-xl font-medium">
            Filed, by person
          </h2>
          {view.byPerson.map((g) => (
            <article key={g.contactId} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <h3 className="text-lg font-medium break-words">
                <Link to="/contacts/$contactId" params={{ contactId: g.contactId }} className="text-primary underline underline-offset-2">
                  {g.name}
                </Link>
              </h3>
              <ul className="flex flex-col gap-2">
                {g.facts.map((f) => (
                  <li key={f.id} className="flex flex-col">
                    <span className="break-words">{f.text}</span>
                    <span className="text-sm text-muted-foreground">
                      {f.partLabel} · {dateLine(f.at, timeZone)}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      )}

      {view.onTheirOwn.length > 0 && (
        <section aria-labelledby="notes-own" className="flex flex-col gap-3">
          <h2 id="notes-own" className="text-xl font-medium">
            Notes on their own
          </h2>
          <ul className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            {view.onTheirOwn.map((n) => (
              <li key={n.id} className="flex flex-col">
                <span className="break-words">{n.text}</span>
                <span className="text-sm text-muted-foreground">{dateLine(n.at, timeZone)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** Runs one answer, then reloads what the screen shows. A problem comes back as a plain sentence. */
function useAnswer() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function run(work: () => Promise<Done>): Promise<boolean> {
    setBusy(true)
    setProblem(null)
    try {
      const done = await work()
      if (!done.ok) {
        setProblem(done.message)
        return false
      }
      await router.invalidate()
      return true
    } catch {
      setProblem('That did not go through. Please try again.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, problem, run }
}

function WaitingNote({ note, canFile, timeZone }: { note: NoteView; canFile: boolean; timeZone: string }) {
  const byHand = useServerFn(fileByHandFn)
  const { busy, problem, run } = useAnswer()
  const open = note.facts.filter((f) => f.answer === 'waiting')
  const answered = note.facts.filter((f) => f.answer !== 'waiting')
  return (
    <article className="flex flex-col gap-4 rounded-xl border border-primary bg-card p-4">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          {dateLine(note.at, timeZone)} at {clockLine(note.at, timeZone)}
          {note.byHelper && ` · added by ${note.byHelper}`}
        </p>
        <p className="break-words whitespace-pre-line">{note.text}</p>
      </div>

      {note.state === 'sorting' &&
        (note.pausedWhy ? (
          <div className="flex flex-col gap-3">
            <Notice>{WHY_WAITING[note.pausedWhy]}</Notice>
            {canFile && (
              <Button variant="outline" className="self-start" disabled={busy} onClick={() => void run(() => byHand({ data: { noteId: note.id } }))}>
                File it myself
              </Button>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">The Note Sorter is reading it. Its facts will show here in a moment.</p>
        ))}
      {problem && <Notice>{problem}</Notice>}

      {open.length > 0 && (
        <ul className="flex flex-col gap-3">
          {open.map((f) => (
            <li key={f.id}>
              <Fact fact={f} canFile={canFile} />
            </li>
          ))}
        </ul>
      )}
      {answered.length > 0 && (
        <ul className="flex flex-col gap-1 border-t pt-3 text-sm text-muted-foreground">
          {answered.map((f) => (
            <li key={f.id} className="break-words">
              {f.answer === 'yes' ? `Saved to ${f.personName ?? 'their page'}, ${f.partLabel}: ` : f.answer === 'kept' ? 'Kept as a note on its own: ' : 'No, not saved: '}
              {f.text}
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

function Fact({ fact, canFile }: { fact: FactView; canFile: boolean }) {
  const yes = useServerFn(factYesFn)
  const no = useServerFn(factNoFn)
  const keep = useServerFn(factKeepFn)
  const { busy, problem, run } = useAnswer()
  const [changing, setChanging] = useState(false)
  const [person, setPerson] = useState<{ id: string; fullName: string } | null>(fact.contactId && fact.personName ? { id: fact.contactId, fullName: fact.personName } : null)
  const [picking, setPicking] = useState(false)
  const [part, setPart] = useState<string>(fact.part)
  const [text, setText] = useState(fact.text)
  const [value, setValue] = useState(fact.value ?? '')
  const [relation, setRelation] = useState<string>(fact.relation ?? 'child')
  const known = fact.contactId !== null

  /** Yes to exactly what the card shows: the proposal as it stands. */
  const yesAsShown = () => run(() => yes({ data: { factId: fact.id, contactId: fact.contactId!, part: fact.part, text: fact.text, value: fact.value, relation: fact.relation } }))
  /** Yes to what she changed, which is on the screen in the Change boxes. */
  const yesAsChanged = (to: { id: string }) =>
    run(() => yes({ data: { factId: fact.id, contactId: to.id, part: part as 'personal', text, value: partHoldsOne(part) ? value : null, relation: part === 'family' ? (relation as 'child') : null } }))
  /** Cancel: everything she changed is put back, so nothing she cancelled can be saved. */
  function cancel() {
    setPerson(fact.contactId && fact.personName ? { id: fact.contactId, fullName: fact.personName } : null)
    setPicking(false)
    setPart(fact.part)
    setText(fact.text)
    setValue(fact.value ?? '')
    setRelation(fact.relation ?? 'child')
    setChanging(false)
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
      <p className="text-base break-words">{fact.text}</p>
      {!changing && (
        <dl className="flex flex-col gap-1 text-sm">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">About</dt>
            <dd className="font-semibold break-words">{known ? fact.personName : fact.personName ? `${fact.personName}, who is not in your contacts` : 'Nobody chosen yet'}</dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Goes to</dt>
            <dd className="font-semibold break-words">
              {fact.partLabel}
              {fact.value ? `: ${fact.value}` : ''}
            </dd>
          </div>
        </dl>
      )}

      {changing && (
        <div className="flex flex-col gap-3 rounded-md bg-card p-3">
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              <span className="text-muted-foreground">About </span>
              <span className="font-semibold break-words">{person ? person.fullName : 'nobody chosen yet'}</span>
            </p>
            {picking ? (
              <PersonPicker
                id={`fact-person-${fact.id}`}
                label="Pick a different person"
                onPick={(p) => {
                  setPerson(p)
                  setPicking(false)
                }}
              />
            ) : (
              <Button variant="outline" className="self-start" onClick={() => setPicking(true)}>
                {person ? 'Pick a different person' : 'Pick a person'}
              </Button>
            )}
          </div>
          <Select id={`fact-part-${fact.id}`} label="Which part of their page" value={part} onChange={(e) => setPart(e.target.value)}>
            {NOTE_PARTS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </Select>
          {partHoldsOne(part) && <Field id={`fact-value-${fact.id}`} label={valueLabel(part)} type={isDatePart(part) ? 'date' : 'text'} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" />}
          {part === 'family' && (
            <Select id={`fact-relation-${fact.id}`} label="Who they are to this person" value={relation} onChange={(e) => setRelation(e.target.value)}>
              {RELATION_NAMES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.text}
                </option>
              ))}
            </Select>
          )}
          <TextArea id={`fact-text-${fact.id}`} label="The words to save" rows={2} maxLength={FACT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}

      {problem && <Notice>{problem}</Notice>}

      {canFile &&
        (changing ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !person || !text.trim()} onClick={() => person && void yesAsChanged(person)}>
              Yes, save it
            </Button>
            <Button variant="quiet" disabled={busy} onClick={cancel}>
              Cancel
            </Button>
          </div>
        ) : known ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => void yesAsShown()}>
              Yes
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void run(() => no({ data: { factId: fact.id } }))}>
              No
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => setChanging(true)}>
              Change
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <Link
                to="/contacts/new"
                search={{ fact: fact.id }}
                className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                Add a new person
              </Link>
              <Button variant="outline" disabled={busy} onClick={() => void run(() => keep({ data: { factId: fact.id } }))}>
                Keep as a note on its own
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy} onClick={() => void run(() => no({ data: { factId: fact.id } }))}>
                No
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => setChanging(true)}>
                Change
              </Button>
            </div>
          </div>
        ))}
    </div>
  )
}
