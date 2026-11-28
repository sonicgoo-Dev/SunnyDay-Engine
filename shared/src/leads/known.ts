// Who is already known. One function, used by all three doors (email, the
// website add-on, a form's notice email), so the doors can never disagree
// about whether someone is a new lead.
//
// Known means: already in Contacts (put away or closed included), or
// holding a waiting List Builder card (Eric, Nov 28, 2026: their card stays
// where it is), or on the "Not a lead" lesson list. What is done about a
// known person is the caller's business: an email raises nothing; a website
// form raises an alert (capture.ts).
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { contact, contactWay, leadAlert, leadLesson, listPerson } from '../db/schema/index.js'
import type { InWorkspace } from '../db/workspace.js'
import { phoneKey } from '../list/rules.js'

export type Known = { how: 'contact'; contactId: string } | { how: 'card' } | { how: 'lesson' } | null

/** Two names are the same when the letters are, however they are spaced, cased or punctuated. */
const sameName = (a: string | null, b: string | null) => {
  const plain = (n: string | null) => (n ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  return plain(a) !== '' && plain(a) === plain(b)
}

/**
 * Matched with the same care as List Builder's linking: by a whole email
 * address; or by a phone number only when the name is the same too (a
 * couple on one home phone stay two people). The lesson list is asked
 * only by address.
 */
export async function whoIsKnown(tx: InWorkspace, who: { email: string | null; phone?: string | null; name?: string | null }, opts: { lessons?: boolean } = {}): Promise<Known> {
  const email = who.email?.trim().toLowerCase() || null
  if (email) {
    const [way] = await tx.select({ contactId: contactWay.contactId }).from(contactWay).where(and(eq(contactWay.kind, 'email'), eq(contactWay.value, email))).limit(1)
    if (way) return { how: 'contact', contactId: way.contactId }
    // An address the Contacts page could not keep (an unusual one) is still remembered on the alert it made: no second lead.
    const [made] = await tx.select({ contactId: leadAlert.contactId }).from(leadAlert).where(and(eq(leadAlert.fromEmail, email), isNotNull(leadAlert.contactId))).limit(1)
    if (made?.contactId) return { how: 'contact', contactId: made.contactId }
  }
  const key = who.phone ? phoneKey(who.phone) : ''
  if (key.length >= 7 && who.name) {
    const same = await tx
      .select({ contactId: contactWay.contactId, fullName: contact.fullName, value: contactWay.value })
      .from(contactWay)
      .innerJoin(contact, eq(contact.id, contactWay.contactId))
      .where(and(eq(contactWay.kind, 'phone'), sql`regexp_replace(${contactWay.value}, '\\D', '', 'g') like ${`%${key}`}`))
      .limit(50)
    const hit = same.find((s) => phoneKey(s.value) === key && sameName(s.fullName, who.name ?? null))
    if (hit) return { how: 'contact', contactId: hit.contactId }
  }
  if (email) {
    const waiting = and(isNull(listPerson.contactId), or(eq(listPerson.state, 'proposed'), and(eq(listPerson.state, 'new'), eq(listPerson.bucket, 'person'))), sql`${listPerson.emails} @> ${JSON.stringify([email])}::jsonb`)
    const [card] = await tx.select({ id: listPerson.id }).from(listPerson).where(waiting).limit(1)
    if (card) return { how: 'card' }
    if (opts.lessons !== false) {
      const [lesson] = await tx.select({ id: leadLesson.id }).from(leadLesson).where(eq(leadLesson.address, email)).limit(1)
      if (lesson) return { how: 'lesson' }
    }
  }
  return null
}
