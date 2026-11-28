// Her two answers to a "New lead" alert, and what the screens read.
//
// Open marks the alert seen. "Not a lead" deletes nothing (Eric, Nov 28,
// 2026): the person moves to the closed stage "Not a lead", off the Leads
// tab, kept and recoverable, and the address they wrote from is kept as the
// lesson, so the next message from that sender raises no alert. Lessons
// belong to her workspace alone. Delete for good stays in Build 22.
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { contact, contactWay, leadAlert, leadCheck, leadLesson, storyEvent } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { refreshSearch } from '../contacts/store.js'
import { LEAD_KIND_NAMES, type AlertView } from './rules.js'

export class LeadRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LeadRefused'
  }
}
const GONE = 'That alert has already been answered.'
export const NOT_A_LEAD = 'Not a lead'

/** The alerts still waiting for her, newest first, and whether any emails wait on the AI. */
export async function leadAlerts(db: Db, workspaceId: string): Promise<{ alerts: AlertView[]; waiting: number; pausedWhy: 'limit' | 'not_ready' | null }> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const rows = await tx
      .select({ id: leadAlert.id, contactId: leadAlert.contactId, name: contact.fullName, kind: leadAlert.kind, line: leadAlert.line, source: leadAlert.source, unsure: leadAlert.unsure, at: leadAlert.createdAt })
      .from(leadAlert)
      .innerJoin(contact, eq(contact.id, leadAlert.contactId))
      .where(eq(leadAlert.state, 'waiting'))
      .orderBy(sql`${leadAlert.createdAt} desc`)
      .limit(50)
    const paused = await tx.select({ why: leadCheck.pausedWhy, n: sql<number>`count(*)::int` }).from(leadCheck).where(isNotNull(leadCheck.pausedWhy)).groupBy(leadCheck.pausedWhy)
    const waiting = paused.reduce((sum, p) => sum + p.n, 0)
    return {
      alerts: rows.map((r) => ({ ...r, kindName: LEAD_KIND_NAMES[r.kind], at: r.at.toISOString() })),
      waiting,
      pausedWhy: waiting === 0 ? null : paused.some((p) => p.why === 'limit') ? 'limit' : 'not_ready',
    }
  })
}

/** She opened the lead: the alert has done its work. Returns the contact to show. */
export async function openAlert(db: Db, workspaceId: string, alertId: string): Promise<{ contactId: string }> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const [a] = await tx.select().from(leadAlert).where(eq(leadAlert.id, alertId)).for('update')
    if (!a) throw new LeadRefused(GONE)
    if (a.state === 'waiting') await tx.update(leadAlert).set({ state: 'opened', answeredAt: new Date() }).where(eq(leadAlert.id, a.id))
    return { contactId: a.contactId }
  })
}

/**
 * "Not a lead". Her own tap, so the stage rules allow the close. Nothing
 * is deleted: the person is kept under the closed stage, and can be
 * brought back from their page.
 */
export async function notALead(db: Db, workspaceId: string, alertId: string, byUserId: string | null): Promise<{ contactId: string }> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const [a] = await tx.select().from(leadAlert).where(eq(leadAlert.id, alertId)).for('update')
    if (!a || a.state === 'not_a_lead') throw new LeadRefused(GONE)
    const [c] = await tx.select().from(contact).where(eq(contact.id, a.contactId)).for('update')
    if (!c) throw new LeadRefused(GONE)
    for (const side of ['buyer', 'seller'] as const) {
      const from = side === 'buyer' ? c.buyerStage : c.sellerStage
      if (from === null || from === NOT_A_LEAD) continue
      await tx.update(contact).set(side === 'buyer' ? { buyerStage: NOT_A_LEAD, updatedAt: new Date() } : { sellerStage: NOT_A_LEAD, updatedAt: new Date() }).where(eq(contact.id, c.id))
      await tx.insert(storyEvent).values({ workspaceId, contactId: c.id, kind: 'stage', body: { side, from, to: NOT_A_LEAD }, byUserId })
    }
    // The lesson: the address the lead came from, and any other address on their page.
    const ways = await tx.select({ value: contactWay.value }).from(contactWay).where(and(eq(contactWay.contactId, c.id), eq(contactWay.kind, 'email'))).orderBy(asc(contactWay.position))
    const addresses = [...new Set([a.fromEmail, ...ways.map((w) => w.value)].filter((v): v is string => Boolean(v)).map((v) => v.toLowerCase()))]
    if (addresses.length) await tx.insert(leadLesson).values(addresses.map((address) => ({ workspaceId, address, contactId: c.id }))).onConflictDoNothing()
    await tx.update(leadAlert).set({ state: 'not_a_lead', answeredAt: new Date() }).where(eq(leadAlert.id, a.id))
    await refreshSearch(tx, [c.id])
    return { contactId: c.id }
  })
}
