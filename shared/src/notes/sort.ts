// The Note Sorter's turn (Build 6). One note at a time: the people it
// seems to mention are found by code (who.ts), the Sorter is asked once,
// its answer is held to her words (holdToTheNote), and the facts are put
// beside the note for her Yes, No or Change. Nothing here writes to a
// person's page. Rule 8: the call goes through withAiBudget; at the limit
// the note waits, is not lost, and is never paid for twice.
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { AiPausedError, aiBudget, withAiBudget } from '../ai/spend.js'
import type { SortOutput, Sorter } from '../ai/claude.js'
import type { Db } from '../db/client.js'
import { note, noteFact, type NotePause } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { enqueue } from '../jobs/queue.js'
import { localNow } from '../today/rules.js'
import { timeZoneOf } from '../today/zone.js'
import { NOTE_PARTS, holdToTheNote, type HeldFact } from './rules.js'
import { NoteRefused, sortJob } from './store.js'
import { whoIsIn, type NotePerson } from './who.js'

/** The name its spending is kept under. It counts against her monthly AI limit. */
export const NOTE_SORTER = 'note_sorter'

export type NoteDeps = {
  db: Db
  /** Null when no key is set: the AI is not switched on. */
  sorter: Sorter | null
  /** NOTE_SORTER=on in the host's settings. Off: notes are saved and wait. */
  on: boolean
}

/** Why the Sorter cannot run just now, or null when it can. */
async function cannotSort(deps: NoteDeps, workspaceId: string): Promise<NotePause | null> {
  if (!deps.on) return 'off'
  if (!deps.sorter) return 'not_ready'
  return (await aiBudget(deps.db, workspaceId)).paused ? 'limit' : null
}

async function putFacts(db: Db, workspaceId: string, noteId: string, held: HeldFact[], people: NotePerson[]): Promise<boolean> {
  return inWorkspace(db, workspaceId, async (tx) => {
    // Sorted or filed by hand meanwhile: nothing to save, and nothing is put there twice.
    const [still] = await tx.select({ id: note.id }).from(note).where(and(eq(note.id, noteId), eq(note.state, 'sorting'))).for('update')
    if (!still) return false
    await tx.insert(noteFact).values(
      held.map((f, position) => ({
        workspaceId,
        noteId,
        position,
        text: f.text,
        contactId: people.find((p) => p.n === f.person)?.contactId ?? null,
        personName: f.personName,
        part: f.part,
        value: f.value,
        relation: f.relation,
      })),
    )
    await tx.update(note).set({ state: 'asking', pausedWhy: null }).where(eq(note.id, noteId))
    return true
  })
}

export type SortOutcome = 'sorted' | 'paused' | 'gone'

/** Sorts one note. "paused" when the Sorter cannot run just now: the note keeps waiting and says why. */
export async function sortNote(deps: NoteDeps, workspaceId: string, noteId: string): Promise<SortOutcome> {
  const { db } = deps
  const start = await inWorkspace(db, workspaceId, async (tx) => {
    const [n] = await tx.select().from(note).where(and(eq(note.id, noteId), eq(note.state, 'sorting')))
    if (!n) return null
    return { n, who: await whoIsIn(tx, n.text, n.aboutContactId), zone: await timeZoneOf(tx, workspaceId) }
  })
  if (!start) return 'gone'
  const pause = (why: NotePause) => inWorkspace(db, workspaceId, (tx) => tx.update(note).set({ pausedWhy: why }).where(and(eq(note.id, noteId), eq(note.state, 'sorting')))).then(() => 'paused' as const)
  const why = await cannotSort(deps, workspaceId)
  if (why) return pause(why)

  const { people, text } = start.who
  // The note may hold her private name for someone, in a way code cannot be sure of: it is not shown to the AI. She places it by hand.
  if (start.who.keepFromAi) {
    const [whole] = holdToTheNote([], text, [])
    return (await putFacts(db, workspaceId, noteId, [{ ...whole!, person: people.find((p) => p.contactId === start.who.clear)?.n ?? null }], people)) ? 'sorted' : 'gone'
  }
  let out: SortOutput
  try {
    out = await withAiBudget(db, workspaceId, NOTE_SORTER, () =>
      deps.sorter!({
        note: text,
        today: localNow(start.zone, start.n.createdAt).day,
        people: people.map(({ contactId: _contactId, ...p }) => p),
        parts: NOTE_PARTS.map((p) => ({ key: p.key, label: p.label })),
      }),
    )
  } catch (err) {
    if (err instanceof AiPausedError) return pause('limit')
    throw err
  }
  const held = holdToTheNote(out.facts, text, people.map((p) => p.n))
  // Placed by hand: the one person the note plainly names, or whose page she was on, is still offered as a first guess.
  const clear = people.find((p) => p.contactId === start.who.clear)
  const wholeNote = held.length === 1 && held[0]!.part === 'story' && held[0]!.person === null && held[0]!.text === holdToTheNote([], text, [])[0]!.text
  if (wholeNote && clear) held[0]!.person = clear.n
  return (await putFacts(db, workspaceId, noteId, held, people)) ? 'sorted' : 'gone'
}

/**
 * "File it myself": her own tap on a note the Sorter has not reached (it
 * is paused, or not switched on). The whole note becomes one fact for her
 * to place. No AI, no cost.
 */
export async function fileByHand(db: Db, workspaceId: string, noteId: string): Promise<void> {
  const start = await inWorkspace(db, workspaceId, async (tx) => {
    const [n] = await tx.select().from(note).where(eq(note.id, noteId))
    if (!n || n.state !== 'sorting') return null
    return { n, who: await whoIsIn(tx, n.text, n.aboutContactId) }
  })
  if (!start) throw new NoteRefused('That note has already been sorted.')
  const { people, text } = start.who
  const [whole] = holdToTheNote([], text, [])
  await putFacts(db, workspaceId, noteId, [{ ...whole!, person: people.find((p) => p.contactId === start.who.clear)?.n ?? null }], people)
}

/** Housekeeping: a note whose job was lost is queued again, and paused notes start again once the Sorter can run. Returns how many were started. */
export async function resumeNotes(deps: NoteDeps, workspaceId: string): Promise<number> {
  const waiting = await inWorkspace(deps.db, workspaceId, (tx) => tx.select({ id: note.id, pausedWhy: note.pausedWhy }).from(note).where(eq(note.state, 'sorting')))
  if (waiting.length === 0) return 0
  if (await cannotSort(deps, workspaceId)) {
    // Not paused yet (just added, or its job was lost): its own job says why it waits.
    for (const n of waiting.filter((w) => w.pausedWhy === null)) await enqueue(deps.db, sortJob(workspaceId, n.id))
    return 0
  }
  await inWorkspace(deps.db, workspaceId, (tx) => tx.update(note).set({ pausedWhy: null }).where(and(eq(note.state, 'sorting'), isNotNull(note.pausedWhy))))
  for (const n of waiting) await enqueue(deps.db, sortJob(workspaceId, n.id))
  return waiting.length
}

/** How many notes wait for the Sorter with no reason given: for tests and the worker's log. */
export const notesInLine = (db: Db, workspaceId: string) => inWorkspace(db, workspaceId, (tx) => tx.select({ id: note.id }).from(note).where(and(eq(note.state, 'sorting'), isNull(note.pausedWhy)))).then((r) => r.length)
