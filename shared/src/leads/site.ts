// The website door (Build 5). The SunnyDay add-on on the agent's WordPress
// site posts each form submission here the moment it happens. SunnyDay
// never calls the site.
//
// The door has no sign-in, so a submission proves itself another way: it
// names its workspace, says when it was sent, and carries a signature of
// the whole message made with the site's private key. A wrong or missing
// proof gets the same plain refusal every time.
//
// The key (a written exception to rule 7, Eric, Nov 28, 2026): it is shown
// once so he can copy it, can be replaced at any time from Settings, and is
// never shown again or written to a log. It is stored sealed.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { and, eq, gte, sql } from 'drizzle-orm'
import { seal, unseal } from '../crypto/seal.js'
import type { Db } from '../db/client.js'
import { formSubmission, siteConnection } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { enqueue } from '../jobs/queue.js'
import { submissionRow } from './capture.js'
import { MAX_SUBMISSION_BYTES, pingInput, submissionInput } from './rules.js'

export const LEAD_FORM = 'lead.form'
/** A submission must arrive within this long of when it says it was signed. */
const CLOCK_SLACK_SECONDS = 300
/** More than this from one site in an hour is not a busy day, it is a fault or a flood. */
export const MAX_PER_HOUR = 120
const KEY_PREFIX = 'sd1'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export class SiteRefused extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SiteRefused'
  }
}

/** What the add-on signs: the moment and the exact message, so neither can be changed on the way. */
export const signatureFor = (secret: string, time: string, body: string) => createHmac('sha256', secret).update(`${time}.${body}`).digest('hex')

/**
 * Makes the site's key, or replaces it (the old one stops working at once).
 * Returns the key ONCE, for her to paste into the add-on. It cannot be read
 * back afterwards: only the sealed secret is kept.
 */
export async function makeSiteKey(db: Db, connectionKey: string, workspaceId: string, byUserId: string | null): Promise<string> {
  if (!connectionKey) throw new SiteRefused('Website connections are not switched on yet.')
  const secret = randomBytes(32).toString('base64url')
  const sealed = seal(connectionKey, workspaceId, secret)
  await inWorkspace(db, workspaceId, (tx) =>
    tx
      .insert(siteConnection)
      .values({ workspaceId, sealed, madeBy: byUserId })
      .onConflictDoUpdate({ target: siteConnection.workspaceId, set: { sealed, madeBy: byUserId, madeAt: sql`now()` } }),
  )
  return `${KEY_PREFIX}.${workspaceId}.${secret}`
}

/** Disconnects the website: the key stops working. Leads already captured stay. */
export async function removeSite(db: Db, workspaceId: string): Promise<void> {
  await inWorkspace(db, workspaceId, (tx) => tx.delete(siteConnection).where(eq(siteConnection.workspaceId, workspaceId)))
}

export type SiteStatus = { connected: boolean; siteUrl: string | null; madeAt: string | null; lastReceivedAt: string | null }

/** What Settings shows. Never the key. */
export async function siteStatus(db: Db, workspaceId: string): Promise<SiteStatus> {
  const [row] = await inWorkspace(db, workspaceId, (tx) => tx.select({ siteUrl: siteConnection.siteUrl, madeAt: siteConnection.madeAt, lastReceivedAt: siteConnection.lastReceivedAt }).from(siteConnection))
  return { connected: Boolean(row), siteUrl: row?.siteUrl ?? null, madeAt: row?.madeAt.toISOString() ?? null, lastReceivedAt: row?.lastReceivedAt?.toISOString() ?? null }
}

export type DoorAnswer =
  | { ok: true; kind: 'ping' }
  | { ok: true; kind: 'stored' | 'had_it' }
  /** refused: the proof was missing or wrong. unreadable: proven, but not a submission SunnyDay understands. busy: too many; try again later. */
  | { ok: false; why: 'refused' | 'unreadable' | 'busy' }

const REFUSED = { ok: false as const, why: 'refused' as const }

/**
 * Whether a request could possibly be proven, judged from its three top
 * lines alone: the right shapes, and a time that is not stale. Asked
 * before the message is read or the database is touched, so a request that
 * cannot be right costs nothing.
 */
export function couldBeProven(req: { keyId: string | null; time: string | null; signature: string | null }, now = new Date()): boolean {
  if (!req.keyId || !req.time || !req.signature) return false
  if (!UUID.test(req.keyId.toLowerCase()) || !/^\d{9,11}$/.test(req.time) || !/^[0-9a-f]{64}$/.test(req.signature)) return false
  return Math.abs(now.getTime() / 1000 - Number(req.time)) <= CLOCK_SLACK_SECONDS
}

/**
 * One request at the door. `keyId` is the workspace the add-on says it
 * belongs to, `time` the moment it signed, `signature` its proof.
 */
export async function acceptSubmission(deps: { db: Db; connectionKey: string; now?: () => Date }, req: { keyId: string | null; time: string | null; signature: string | null; body: string }): Promise<DoorAnswer> {
  const { db, connectionKey } = deps
  const now = deps.now?.() ?? new Date()
  if (!connectionKey || !couldBeProven(req, now) || !req.keyId || !req.time || !req.signature) return REFUSED
  if (Buffer.byteLength(req.body, 'utf8') > MAX_SUBMISSION_BYTES) return REFUSED
  const workspaceId = req.keyId.toLowerCase()

  const [site] = await inWorkspace(db, workspaceId, (tx) => tx.select({ sealed: siteConnection.sealed }).from(siteConnection))
  if (!site) return REFUSED
  let secret: string
  try {
    secret = unseal(connectionKey, workspaceId, site.sealed)
  } catch {
    return REFUSED
  }
  const expected = Buffer.from(signatureFor(secret, req.time, req.body), 'hex')
  const given = Buffer.from(req.signature, 'hex')
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return REFUSED

  // From here on the message is proven to be from her site.
  let json: unknown
  try {
    json = JSON.parse(req.body)
  } catch {
    return { ok: false, why: 'unreadable' }
  }
  const ping = pingInput.safeParse(json)
  if (ping.success) {
    const siteUrl = ping.data.siteUrl
    if (siteUrl) await inWorkspace(db, workspaceId, (tx) => tx.update(siteConnection).set({ siteUrl }))
    return { ok: true, kind: 'ping' }
  }
  const parsed = submissionInput.safeParse(json)
  if (!parsed.success) return { ok: false, why: 'unreadable' }
  const s = parsed.data
  // The site's clock decides when it was filled in, but never a time in the future.
  const submittedAt = new Date(Math.min(s.submittedAt * 1000, now.getTime()))

  const stored = await inWorkspace(db, workspaceId, async (tx) => {
    const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(formSubmission).where(and(eq(formSubmission.door, 'addon'), gte(formSubmission.receivedAt, new Date(now.getTime() - 3_600_000))))
    if (n >= MAX_PER_HOUR) return 'busy' as const
    const made = await tx
      .insert(formSubmission)
      .values(submissionRow(workspaceId, 'addon', s.entryId, { formName: s.formName, pageUrl: s.pageUrl, submittedAt, answers: s.answers }))
      .onConflictDoNothing()
      .returning({ id: formSubmission.id })
    await tx.update(siteConnection).set({ lastReceivedAt: now, ...(s.siteUrl ? { siteUrl: s.siteUrl } : {}) })
    return made[0]?.id ?? null
  })
  if (stored === 'busy') return { ok: false, why: 'busy' }
  // The same entry sent twice (the add-on trying again) is stored once.
  if (stored === null) return { ok: true, kind: 'had_it' }
  // The job holds an id only, never an answer (the job list sits outside the wall).
  await enqueue(db, { workspaceId, kind: LEAD_FORM, payload: { submissionId: stored }, dedupe: stored })
  return { ok: true, kind: 'stored' }
}

/** Submissions that arrived but whose job was lost: handed to the worker again. */
export async function ensureFormJobs(db: Db, workspaceId: string): Promise<number> {
  const waiting = await inWorkspace(db, workspaceId, (tx) => tx.select({ id: formSubmission.id }).from(formSubmission).where(eq(formSubmission.state, 'waiting')).limit(200))
  for (const w of waiting) await enqueue(db, { workspaceId, kind: LEAD_FORM, payload: { submissionId: w.id }, dedupe: w.id })
  return waiting.length
}
