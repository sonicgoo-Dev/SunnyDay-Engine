// The one list (Build 6): what needs her today, in the order Today shows
// it. The Today screen and the morning email are both made from what this
// returns, so they can never disagree. The screen alone adds the first
// words of each waiting note (shownNotes). There is no AI in it, so it goes
// on working when the month's AI limit is reached. Mail is only read.
import { and, eq, gte, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { contact, contactWay, leadAlert, mailMessage, mailbox, note, todayDone } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { addressesIn } from '../contacts/store.js'
import { leadAlerts } from '../leads/answers.js'
import { cardsWaiting } from '../list/runs.js'
import { WROTE_DAYS, noteStart, type ShownNote, type TodayList, type WaitingNote, type WroteRow } from './rules.js'

const NOT_A_LEAD = 'Not a lead'

/** What needs her, as of `now`. Only what exists: an empty part is an empty list. */
export async function todayList(db: Db, workspaceId: string, now = new Date()): Promise<TodayList> {
  const { alerts } = await leadAlerts(db, workspaceId)
  return inWorkspace(db, workspaceId, async (tx) => {
    const since = new Date(now.getTime() - WROTE_DAYS * 24 * 60 * 60_000)

    // "Wrote to you": clients and leads only (Eric, Dec 2, 2026). Business contacts are left out for now, and so is
    // anyone put away or answered "Not a lead". A person whose alert still waits is under New leads, not here too.
    const people = await tx
      .select({ id: contact.id, fullName: contact.fullName, buyerStage: contact.buyerStage, sellerStage: contact.sellerStage, address: contactWay.value })
      .from(contact)
      .innerJoin(contactWay, and(eq(contactWay.contactId, contact.id), eq(contactWay.kind, 'email')))
      .where(and(eq(contact.business, false), isNull(contact.putAwayAt)))
    const alerted = new Set((await tx.select({ contactId: leadAlert.contactId }).from(leadAlert).where(and(eq(leadAlert.state, 'waiting'), isNotNull(leadAlert.contactId)))).map((a) => a.contactId))
    const own = new Set((await tx.select({ address: mailbox.address }).from(mailbox)).map((b) => b.address.toLowerCase()))
    // One address may be on two people's pages (a couple sharing one): a message from it counts for both.
    const whose = new Map<string, Array<{ id: string; fullName: string }>>()
    for (const p of people) {
      const stages = [p.buyerStage, p.sellerStage].filter((s): s is string => s !== null)
      if (stages.length > 0 && stages.every((s) => s === NOT_A_LEAD)) continue
      if (alerted.has(p.id) || own.has(p.address.toLowerCase())) continue
      whose.set(p.address.toLowerCase(), [...(whose.get(p.address.toLowerCase()) ?? []), { id: p.id, fullName: p.fullName }])
    }
    const wrote: WroteRow[] = []
    if (whose.size > 0) {
      const addresses = [...whose.keys()]
      const recent = await tx
        .select({ direction: mailMessage.direction, fromEmail: mailMessage.fromEmail, toLine: mailMessage.toLine, sentAt: mailMessage.sentAt })
        .from(mailMessage)
        .where(and(gte(mailMessage.sentAt, since), sql`(${mailMessage.direction} = 'out' or (not ${mailMessage.bulk} and lower(${mailMessage.fromEmail}) in ${addresses}))`))
      const done = new Map((await tx.select().from(todayDone)).map((d) => [d.contactId, d.doneAt.getTime()]))
      const lastIn = new Map<string, number>()
      const lastOut = new Map<string, number>()
      const later = (m: Map<string, number>, id: string, at: number) => m.set(id, Math.max(m.get(id) ?? 0, at))
      for (const m of recent) {
        if (m.sentAt.getTime() > now.getTime()) continue
        if (m.direction === 'in') {
          for (const who of whose.get((m.fromEmail ?? '').toLowerCase()) ?? []) later(lastIn, who.id, m.sentAt.getTime())
        } else {
          for (const a of addressesIn(m.toLine)) for (const who of whose.get(a) ?? []) later(lastOut, who.id, m.sentAt.getTime())
        }
      }
      const names = new Map([...whose.values()].flat().map((w) => [w.id, w.fullName]))
      for (const [id, at] of lastIn) {
        // She wrote back since, or tapped Done since: nothing to show. They return only if they write again.
        if ((lastOut.get(id) ?? 0) > at || (done.get(id) ?? 0) >= at) continue
        wrote.push({ contactId: id, name: names.get(id)!, at: new Date(at).toISOString() })
      }
      wrote.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : x.name.localeCompare(y.name)))
    }

    const notes = await tx.select({ id: note.id, at: note.createdAt }).from(note).where(inArray(note.state, ['sorting', 'asking'])).orderBy(sql`${note.createdAt} desc`).limit(100)
    return { leads: alerts, wrote, notes: notes.map((n) => ({ id: n.id, at: n.at.toISOString() })), cards: await cardsWaiting(tx) }
  })
}

/**
 * The waiting notes with their first words, for Today's screen and for
 * nothing else. The morning email is made from todayList alone, which
 * holds no word of any note. Read inside the wall, so an id from another
 * workspace gets no words.
 */
export async function shownNotes(db: Db, workspaceId: string, waiting: WaitingNote[]): Promise<ShownNote[]> {
  if (waiting.length === 0) return []
  const texts = await inWorkspace(db, workspaceId, (tx) => tx.select({ id: note.id, text: note.text }).from(note).where(inArray(note.id, waiting.map((n) => n.id))))
  const starts = new Map(texts.map((t) => [t.id, noteStart(t.text)]))
  return waiting.map((n) => ({ ...n, start: starts.get(n.id) ?? '' }))
}

/** Done: one tap clears this person from "Wrote to you" for good. They return only if they write again. Nothing in any mailbox changes. */
export async function wroteDone(db: Db, workspaceId: string, contactId: string, now = new Date()): Promise<boolean> {
  return inWorkspace(db, workspaceId, async (tx) => {
    // An id from a browser: looked up inside the wall first.
    const [c] = await tx.select({ id: contact.id }).from(contact).where(eq(contact.id, contactId))
    if (!c) return false
    await tx.insert(todayDone).values({ workspaceId, contactId, doneAt: now }).onConflictDoUpdate({ target: [todayDone.workspaceId, todayDone.contactId], set: { doneAt: now } })
    return true
  })
}
