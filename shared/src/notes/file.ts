// Filing a fact (Build 6): her Yes, her No, and "keep as a note on its
// own". This is the only file that writes anything from a note onto a
// person's page, and it does so only on her Yes. Each saved detail keeps
// where it came from ("from your note on" and the date), and the approved
// words join that person's story. A No writes nothing anywhere.
import { and, eq, max, sql } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { contact, contactWay, detailSource, familyMember, household, note, noteFact, storyEvent } from '../db/schema/index.js'
import { inWorkspace, type InWorkspace } from '../db/workspace.js'
import { refreshSearch } from '../contacts/store.js'
import { localNow } from '../today/rules.js'
import { timeZoneOf } from '../today/zone.js'
import { cleanValue, isDatePart, partHoldsOne, type FactYes } from './rules.js'
import { NoteRefused } from './store.js'

const ANSWERED = 'That fact has already been answered.'
const TOO_LONG = 'That part of their page is full. Choose another part, or shorten the words.'

const addLine = (was: string | null | undefined, line: string, joiner = '\n') => (was?.trim() ? `${was.trim()}${joiner}${line}` : line)

/** When every fact of a note has her answer, the note is filed. */
async function settle(tx: InWorkspace, noteId: string): Promise<void> {
  const [left] = await tx.select({ n: sql<number>`count(*)::int` }).from(noteFact).where(and(eq(noteFact.noteId, noteId), eq(noteFact.answer, 'waiting')))
  if ((left?.n ?? 0) === 0) await tx.update(note).set({ state: 'filed', filedAt: new Date(), pausedWhy: null }).where(eq(note.id, noteId))
}

async function waitingFact(tx: InWorkspace, factId: string) {
  // The note is locked first, so two answers to facts of one note take turns: the second sees the first, and the note is filed when the last one lands.
  const [of] = await tx.select({ noteId: noteFact.noteId }).from(noteFact).where(eq(noteFact.id, factId))
  if (!of) throw new NoteRefused(ANSWERED)
  await tx.select({ id: note.id }).from(note).where(eq(note.id, of.noteId)).for('update')
  const [f] = await tx.select().from(noteFact).where(eq(noteFact.id, factId)).for('update')
  if (!f || f.answer !== 'waiting') throw new NoteRefused(ANSWERED)
  return f
}

/**
 * Yes: the fact is saved to this person, in this part of their page. The
 * person and the part are what she sees beside the fact, changed or not.
 * Words are added to what is there, never put in its place.
 */
export async function sayYesToFact(db: Db, workspaceId: string, yes: FactYes, byUserId: string | null): Promise<{ contactId: string }> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const f = await waitingFact(tx, yes.factId)
    const [n] = await tx.select().from(note).where(eq(note.id, f.noteId))
    // The person comes from the browser: looked up inside the wall, which hides everyone else's people.
    const [c] = await tx.select().from(contact).where(eq(contact.id, yes.contactId)).for('update')
    if (!n || !c) throw new NoteRefused('That person is no longer in your contacts. Choose someone else.')
    if (c.putAwayAt !== null) throw new NoteRefused(`${c.fullName} is put away. Bring them back first, or choose someone else.`)
    const first = c.fullName.trim().split(/\s+/)[0] ?? c.fullName
    const now = new Date()
    const value = partHoldsOne(yes.part) ? cleanValue(yes.part, yes.value) : null
    if (partHoldsOne(yes.part) && value === null) {
      throw new NoteRefused(
        yes.part === 'family'
          ? 'Give the family member’s name, or choose another part.'
          : isDatePart(yes.part)
            ? 'That part needs the whole date, with its year. Give the date, or choose Personal notes.'
            : yes.part === 'phone'
              ? 'That does not look like a phone number. Correct it, or choose another part.'
              : yes.part === 'email'
                ? 'That does not look like an email address. Correct it, or choose another part.'
                : 'Give the address, or choose another part.',
      )
    }

    switch (yes.part) {
      case 'personal': {
        const personalNotes = addLine(c.personalNotes, yes.text)
        if (personalNotes.length > 10_000) throw new NoteRefused(TOO_LONG)
        await tx.update(contact).set({ personalNotes, updatedAt: now }).where(eq(contact.id, c.id))
        break
      }
      case 'buying': {
        if (c.business || c.buyerStage === null) throw new NoteRefused(`${first} is not marked as a buyer. Choose another part, such as Personal notes.`)
        const mustHaves = addLine(c.buyerWants.mustHaves, yes.text)
        if (mustHaves.length > 2000) throw new NoteRefused(TOO_LONG)
        await tx.update(contact).set({ buyerWants: { ...c.buyerWants, mustHaves }, updatedAt: now }).where(eq(contact.id, c.id))
        break
      }
      case 'selling': {
        if (c.business || c.sellerStage === null) throw new NoteRefused(`${first} is not marked as a seller. Choose another part, such as Personal notes.`)
        const whatMatters = addLine(c.sellerWants.whatMatters, yes.text)
        if (whatMatters.length > 2000) throw new NoteRefused(TOO_LONG)
        await tx.update(contact).set({ sellerWants: { ...c.sellerWants, whatMatters }, updatedAt: now }).where(eq(contact.id, c.id))
        break
      }
      case 'reach': {
        const bestTimes = addLine(c.bestTimes, yes.text, '; ')
        if (bestTimes.length > 300) throw new NoteRefused(TOO_LONG)
        await tx.update(contact).set({ bestTimes, updatedAt: now }).where(eq(contact.id, c.id))
        break
      }
      case 'family': {
        let home = c.householdId
        if (!home) {
          home = (await tx.insert(household).values({ workspaceId }).returning({ id: household.id }))[0]!.id
          await tx.update(contact).set({ householdId: home }).where(eq(contact.id, c.id))
        }
        await tx.insert(familyMember).values({ workspaceId, householdId: home, name: value!, relation: yes.relation ?? 'other', birthday: null })
        c.householdId = home
        break
      }
      case 'birthday':
        await tx.update(contact).set({ birthday: value, updatedAt: now }).where(eq(contact.id, c.id))
        break
      case 'anniversary':
        await tx.update(contact).set({ weddingAnniversary: value, updatedAt: now }).where(eq(contact.id, c.id))
        break
      case 'home_purchase':
        await tx.update(contact).set({ homePurchaseDate: value, updatedAt: now }).where(eq(contact.id, c.id))
        break
      case 'phone':
      case 'email': {
        const have = await tx.select({ value: contactWay.value }).from(contactWay).where(and(eq(contactWay.contactId, c.id), eq(contactWay.kind, yes.part)))
        const same = (a: string, b: string) => (yes.part === 'phone' ? a.replace(/\D/g, '') === b.replace(/\D/g, '') : a.toLowerCase() === b.toLowerCase())
        if (!have.some((w) => same(w.value, value!))) {
          const [last] = await tx.select({ p: max(contactWay.position) }).from(contactWay).where(eq(contactWay.contactId, c.id))
          await tx.insert(contactWay).values({ workspaceId, contactId: c.id, kind: yes.part, value: value!, label: yes.part === 'phone' ? 'mobile' : 'other', position: (last?.p ?? -1) + 1 })
        }
        break
      }
      case 'home_address':
        await tx.update(contact).set({ homeAddress: value, updatedAt: now }).where(eq(contact.id, c.id))
        break
      case 'mailing_address':
        await tx.update(contact).set({ mailingAddress: value, updatedAt: now }).where(eq(contact.id, c.id))
        break
      case 'story':
        break
    }

    // Where it came from, kept beside the detail: "from your note on Dec 2, 2026" (the day by her own calendar).
    const day = localNow(await timeZoneOf(tx, workspaceId), n.createdAt).day
    // A phone, an email or an address is kept under the name the contact page already looks for.
    const kind = yes.part === 'home_address' || yes.part === 'mailing_address' ? 'address' : yes.part
    await tx.insert(detailSource).values({ workspaceId, contactId: c.id, kind, value: value ?? yes.text, source: { from: 'note', at: day, noteId: n.id } })

    // The note joins their story: the words she approved for this person, and no others. One line per note.
    const [line] = await tx
      .select({ id: storyEvent.id, body: storyEvent.body })
      .from(storyEvent)
      .where(and(eq(storyEvent.contactId, c.id), eq(storyEvent.kind, 'note'), sql`${storyEvent.body}->>'noteId' = ${n.id}`))
      .for('update')
    if (line) await tx.update(storyEvent).set({ body: { ...line.body, text: addLine(line.body.text, yes.text, ' ') } }).where(eq(storyEvent.id, line.id))
    else await tx.insert(storyEvent).values({ workspaceId, contactId: c.id, kind: 'note', body: { text: yes.text, noteId: n.id }, byUserId })

    await tx
      .update(noteFact)
      .set({ answer: 'yes', answeredAt: now, contactId: c.id, personName: null, part: yes.part, text: yes.text, value, relation: yes.part === 'family' ? (yes.relation ?? 'other') : null })
      .where(eq(noteFact.id, f.id))
    await settle(tx, n.id)
    const home = c.householdId ? (await tx.select({ id: contact.id }).from(contact).where(eq(contact.householdId, c.householdId))).map((r) => r.id) : [c.id]
    await refreshSearch(tx, home)
    return { contactId: c.id }
  })
}

/** No: the fact is saved nowhere. Only her answer is kept, so the note can be marked filed. */
export async function sayNoToFact(db: Db, workspaceId: string, factId: string): Promise<void> {
  await inWorkspace(db, workspaceId, async (tx) => {
    const f = await waitingFact(tx, factId)
    await tx.update(noteFact).set({ answer: 'no', answeredAt: new Date(), contactId: null }).where(eq(noteFact.id, f.id))
    await settle(tx, f.noteId)
  })
}

/** "Keep as a note on its own": about nobody she knows. It stays on the Notes screen and goes on nobody's page. */
export async function keepOnItsOwn(db: Db, workspaceId: string, factId: string): Promise<void> {
  await inWorkspace(db, workspaceId, async (tx) => {
    const f = await waitingFact(tx, factId)
    await tx.update(noteFact).set({ answer: 'kept', answeredAt: new Date(), contactId: null }).where(eq(noteFact.id, f.id))
    await settle(tx, f.noteId)
  })
}

/**
 * "Add a new person": she has just added them by hand (so how they found
 * her was asked, rule 6), and the fact goes to them as it was proposed. If
 * that part does not fit the person she added, it is kept in Personal notes.
 */
export async function fileToNewPerson(db: Db, workspaceId: string, factId: string, contactId: string, byUserId: string | null): Promise<{ contactId: string }> {
  const f = await inWorkspace(db, workspaceId, (tx) => tx.select().from(noteFact).where(eq(noteFact.id, factId)).then((r) => r[0]))
  if (!f || f.answer !== 'waiting') throw new NoteRefused(ANSWERED)
  const yes = { factId, contactId, text: f.text }
  try {
    return await sayYesToFact(db, workspaceId, { ...yes, part: f.part as FactYes['part'], value: f.value, relation: f.relation as FactYes['relation'] }, byUserId)
  } catch (err) {
    if (!(err instanceof NoteRefused) || f.part === 'personal') throw err
    return sayYesToFact(db, workspaceId, { ...yes, part: 'personal', value: null, relation: null }, byUserId)
  }
}

/** The name a waiting fact gives for someone who is not in her contacts, for the Add screen. Read on the server, so her words never travel in a web address. */
export async function factPersonName(db: Db, workspaceId: string, factId: string): Promise<string | null> {
  const [f] = await inWorkspace(db, workspaceId, (tx) => tx.select({ personName: noteFact.personName, answer: noteFact.answer }).from(noteFact).where(eq(noteFact.id, factId)))
  return f && f.answer === 'waiting' ? f.personName : null
}
