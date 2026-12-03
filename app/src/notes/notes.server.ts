// What the Note button and the Notes screen read and change. Every
// function takes the workspace from the session (handed in by the
// caller), never from the browser. Anyone in the workspace may add a note
// and see the Notes screen; only the agent who owns it says where a fact
// goes (Eric's decision 7).
import { NoteRefused, factPersonName, fileByHand, fileToNewPerson, inWorkspace, keepOnItsOwn, notesView, saveNote, sayNoToFact, sayYesToFact, timeZoneOf, type FactYes, type NotesView } from '@sunnyday/shared'
import type { Me } from '@/auth/auth.server'
import { getDb } from '@/server/db.server'
import type { Done } from './notes.schema'

const AGENT_ONLY = { ok: false as const, message: 'Only the agent who owns this workspace can file a note.' }

/** The Notes screen, with her own time zone so every date on it is read by her calendar. */
export async function notesPage(me: Me): Promise<NotesView & { timeZone: string }> {
  const db = getDb()
  const [view, timeZone] = await Promise.all([notesView(db, me.workspaceId, me.role === 'agent'), inWorkspace(db, me.workspaceId, (tx) => timeZoneOf(tx, me.workspaceId))])
  return { ...view, timeZone }
}

/** Save note: the agent or a helper. Her words are kept, marked as waiting; nothing goes on anyone's page. */
export async function addNote(me: Me, input: { text: string; aboutContactId: string | null }): Promise<Done> {
  await saveNote(getDb(), me.workspaceId, input, me.userId)
  return { ok: true }
}

async function filing(me: Me, work: () => Promise<unknown>): Promise<Done> {
  if (me.role !== 'agent') return AGENT_ONLY
  try {
    await work()
    return { ok: true }
  } catch (err) {
    if (err instanceof NoteRefused) return { ok: false, message: err.message }
    throw err
  }
}

export const yes = (me: Me, fact: FactYes) => filing(me, () => sayYesToFact(getDb(), me.workspaceId, fact, me.userId))
export const no = (me: Me, factId: string) => filing(me, () => sayNoToFact(getDb(), me.workspaceId, factId))
export const keep = (me: Me, factId: string) => filing(me, () => keepOnItsOwn(getDb(), me.workspaceId, factId))
export const byHand = (me: Me, noteId: string) => filing(me, () => fileByHand(getDb(), me.workspaceId, noteId))
export const toNewPerson = (me: Me, factId: string, contactId: string) => filing(me, () => fileToNewPerson(getDb(), me.workspaceId, factId, contactId, me.userId))

/** The name a waiting fact gives for someone not in her contacts, to fill in on the Add screen. The agent's alone. */
export const newPersonName = async (me: Me, factId: string): Promise<string | null> => (me.role === 'agent' ? factPersonName(getDb(), me.workspaceId, factId) : null)
