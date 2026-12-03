// What Settings reads and changes. Every function takes the workspace from
// the session (handed in by the caller), never from the browser.
import {
  ImapSignInRefused,
  ImapUnreachable,
  aiBudget,
  disconnectMailbox,
  imapWayIn,
  listMailboxes,
  makeSiteKey,
  morningView,
  saveMorning,
  removeSite,
  saveImapConnection,
  setAiLimit,
  siteStatus,
  type MorningChoice,
} from '@sunnyday/shared'
import type { Me } from '@/auth/auth.server'
import { getDb, getSettings } from '@/server/db.server'
import type { Done, KeyMade, SettingsView } from './settings.schema'

const AGENT_ONLY = { ok: false as const, message: 'Only the agent who owns this workspace can change this.' }
const NOT_READY: Done = { ok: false, message: 'Mail connections are not switched on yet.' }

export async function settingsView(me: Me): Promise<SettingsView> {
  const db = getDb()
  const [boxes, budget, site, morning] = await Promise.all([listMailboxes(db, me.workspaceId), aiBudget(db, me.workspaceId), siteStatus(db, me.workspaceId), morningView(db, me.workspaceId)])
  return {
    canChange: me.role === 'agent',
    mailReady: getSettings().CONNECTION_KEY !== '',
    mailboxes: boxes.map((b) => ({ ...b, lastReadAt: b.lastReadAt?.toISOString() ?? null })),
    ai: { limitDollars: budget.limitCents / 100, spentDollars: Math.round(budget.spentCents) / 100, paused: budget.paused },
    site,
    // Where it goes is shown to the agent alone: it is her own sign-in address.
    morning: { ...morning, to: me.role === 'agent' ? morning.to : null },
  }
}

/**
 * Makes the add-on key, or replaces it. A written exception to rule 7
 * (Eric, Nov 28, 2026): the key is shown once so he can copy it, can be
 * replaced at any time from Settings, and is never shown again or written
 * to a log. Only the agent who owns the workspace can do this.
 */
export async function makeWebsiteKey(me: Me): Promise<KeyMade> {
  if (me.role !== 'agent') return AGENT_ONLY
  const connectionKey = getSettings().CONNECTION_KEY
  if (!connectionKey) return { ok: false, message: 'Website connections are not switched on yet.' }
  return { ok: true, key: await makeSiteKey(getDb(), connectionKey, me.workspaceId, me.userId) }
}

export async function disconnectWebsite(me: Me): Promise<Done> {
  if (me.role !== 'agent') return AGENT_ONLY
  await removeSite(getDb(), me.workspaceId)
  return { ok: true }
}

export async function changeAiLimit(me: Me, dollars: number): Promise<Done> {
  if (me.role !== 'agent') return AGENT_ONLY
  await setAiLimit(getDb(), me.workspaceId, dollars * 100)
  return { ok: true }
}

export async function connectSecondMailbox(me: Me, input: { address: string; password: string; server: string }): Promise<Done> {
  if (me.role !== 'agent') return AGENT_ONLY
  const key = getSettings().CONNECTION_KEY
  if (!key) return NOT_READY
  const wayIn = imapWayIn.safeParse({ host: input.server, port: 993, user: input.address, pass: input.password })
  if (!wayIn.success) return { ok: false, message: 'That mail server name does not look right. It usually reads like imap.example.com.' }
  const boxes = await listMailboxes(getDb(), me.workspaceId)
  if (boxes.some((b) => b.role === 'main' && b.address === input.address)) return { ok: false, message: 'That address is already connected as your main mailbox.' }
  try {
    await saveImapConnection({ db: getDb(), connectionKey: key }, me.workspaceId, input.address, wayIn.data)
    return { ok: true }
  } catch (err) {
    if (err instanceof ImapSignInRefused) return { ok: false, message: 'The mail server did not accept that address and password. Check both and try again.' }
    if (err instanceof ImapUnreachable) return { ok: false, message: 'SunnyDay could not reach that mail server. Check the server name.' }
    throw err
  }
}

export async function disconnect(me: Me, mailboxId: string): Promise<Done> {
  if (me.role !== 'agent') return AGENT_ONLY
  const gone = await disconnectMailbox({ db: getDb(), connectionKey: getSettings().CONNECTION_KEY, fetch }, me.workspaceId, mailboxId)
  return gone ? { ok: true } : { ok: false, message: 'That mailbox is no longer connected.' }
}

/** The morning email's time, days and switch (Build 6). Only the agent changes them. Nothing is sent from here. */
export async function changeMorning(me: Me, next: MorningChoice & { timeZone: string }): Promise<Done> {
  if (me.role !== 'agent') return AGENT_ONLY
  await saveMorning(getDb(), me.workspaceId, next)
  return { ok: true }
}
