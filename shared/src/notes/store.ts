// Notes (Build 6): saving one, and what the Notes screen reads. A note is
// her words and nothing more. Saving one puts nothing on anyone's page:
// that happens only when she says Yes to a fact (file.ts).
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { authUser, contact, membership, note, noteFact } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { enqueue } from '../jobs/queue.js'
import { notePartLabel, type FactView, type NotePart, type NoteView, type NotesView } from './rules.js'
import type { Relation } from '../contacts/rules.js'

/** The job that hands one note to the Note Sorter. It holds the note's id only, never its words. */
export const NOTE_SORT = 'note.sort'
export const sortJob = (workspaceId: string, noteId: string) => ({ workspaceId, kind: NOTE_SORT, payload: { noteId }, dedupe: noteId })

export class NoteRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NoteRefused'
  }
}

/** Saves a note, marked as waiting, and queues it for the Note Sorter. The agent or a helper may add one. */
export async function saveNote(db: Db, workspaceId: string, input: { text: string; aboutContactId: string | null }, byUserId: string | null): Promise<{ noteId: string }> {
  const noteId = await inWorkspace(db, workspaceId, async (tx) => {
    // An id from a browser is looked up inside the wall before it is stored as a link.
    const about = input.aboutContactId ? (await tx.select({ id: contact.id }).from(contact).where(eq(contact.id, input.aboutContactId)))[0]?.id ?? null : null
    const [made] = await tx.insert(note).values({ workspaceId, text: input.text, byUserId, aboutContactId: about }).returning({ id: note.id })
    return made!.id
  })
  await enqueue(db, sortJob(workspaceId, noteId))
  return { noteId }
}

/** Everything the Notes screen shows: notes waiting to be filed at the top, then filed notes by person, then notes kept on their own. */
export async function notesView(db: Db, workspaceId: string, canFile: boolean): Promise<NotesView> {
  // Who added each note: names from the sign-in list, which sits outside the wall.
  const helpers = await db
    .select({ userId: membership.userId, name: authUser.name })
    .from(membership)
    .innerJoin(authUser, eq(authUser.id, membership.userId))
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.role, 'helper')))
  const helperName = new Map(helpers.map((h) => [h.userId, h.name]))
  return inWorkspace(db, workspaceId, async (tx) => {
    const open = await tx.select().from(note).where(ne(note.state, 'filed')).orderBy(desc(note.createdAt)).limit(100)
    const facts = open.length
      ? await tx
          .select({ id: noteFact.id, noteId: noteFact.noteId, text: noteFact.text, contactId: noteFact.contactId, fullName: contact.fullName, personName: noteFact.personName, part: noteFact.part, value: noteFact.value, relation: noteFact.relation, answer: noteFact.answer })
          .from(noteFact)
          .leftJoin(contact, eq(contact.id, noteFact.contactId))
          .where(inArray(noteFact.noteId, open.map((n) => n.id)))
          .orderBy(asc(noteFact.position))
      : []
    const view = (f: (typeof facts)[number]): FactView => ({
      id: f.id,
      text: f.text,
      contactId: f.contactId,
      personName: f.fullName ?? f.personName,
      part: f.part as NotePart,
      partLabel: notePartLabel(f.part),
      value: f.value,
      relation: f.relation as Relation | null,
      answer: f.answer,
    })
    const waiting: NoteView[] = open.map((n) => ({
      id: n.id,
      text: n.text,
      at: n.createdAt.toISOString(),
      byHelper: n.byUserId ? (helperName.get(n.byUserId) ?? null) : null,
      state: n.state,
      pausedWhy: n.pausedWhy,
      facts: facts.filter((f) => f.noteId === n.id).map(view),
    }))

    const saved = await tx
      .select({ id: noteFact.id, text: noteFact.text, part: noteFact.part, contactId: noteFact.contactId, fullName: contact.fullName, at: noteFact.answeredAt, answer: noteFact.answer })
      .from(noteFact)
      .leftJoin(contact, eq(contact.id, noteFact.contactId))
      .where(inArray(noteFact.answer, ['yes', 'kept']))
      .orderBy(desc(noteFact.answeredAt))
      .limit(500)
    const byPerson: NotesView['byPerson'] = []
    for (const f of saved) {
      if (f.answer !== 'yes' || !f.contactId || !f.fullName) continue
      let group = byPerson.find((g) => g.contactId === f.contactId)
      if (!group) byPerson.push((group = { contactId: f.contactId, name: f.fullName, facts: [] }))
      group.facts.push({ id: f.id, text: f.text, partLabel: notePartLabel(f.part), at: (f.at ?? new Date()).toISOString() })
    }
    byPerson.sort((x, y) => x.name.localeCompare(y.name))
    const onTheirOwn = saved.filter((f) => f.answer === 'kept').map((f) => ({ id: f.id, text: f.text, at: (f.at ?? new Date()).toISOString() }))
    return { waiting, byPerson, onTheirOwn, canFile }
  })
}
