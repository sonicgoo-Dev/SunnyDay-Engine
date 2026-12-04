// What Today reads and changes. Every function takes the workspace from
// the session (handed in by the caller), never from the browser. The list
// is the same one the morning email prints (todayList). Anyone in the
// workspace sees Today; only the agent who owns it taps Done.
import { inWorkspace, learnTimeZone, shownNotes, timeZoneOf, todayList, wroteDone, type TodayView } from '@sunnyday/shared'
import type { Me } from '@/auth/auth.server'
import { getDb } from '@/server/db.server'
import type { Done } from './today.schema'

export async function todayView(me: Me): Promise<TodayView> {
  const db = getDb()
  const [list, timeZone] = await Promise.all([todayList(db, me.workspaceId), inWorkspace(db, me.workspaceId, (tx) => timeZoneOf(tx, me.workspaceId))])
  // The first words of each waiting note are added here, for the screen. The list the morning email prints never holds them.
  return { ...list, notes: await shownNotes(db, me.workspaceId, list.notes), timeZone, canChange: me.role === 'agent' }
}

/** Done on "Wrote to you": clears that person until they write again. Nothing in any mailbox changes. */
export async function done(me: Me, contactId: string): Promise<Done> {
  if (me.role !== 'agent') return { ok: false, message: 'Only the agent who owns this workspace can tap Done.' }
  return (await wroteDone(getDb(), me.workspaceId, contactId)) ? { ok: true } : { ok: false, message: 'That person is no longer in your contacts.' }
}

/** The agent's own device says which time zone she is in. Kept only if none is kept yet; a helper's device is never asked. */
export async function learnZone(me: Me, timeZone: string): Promise<Done> {
  if (me.role === 'agent') await learnTimeZone(getDb(), me.workspaceId, timeZone)
  return { ok: true }
}
