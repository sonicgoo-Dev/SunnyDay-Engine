// The Lead Spotter (Build 5). New mail from someone not yet known is looked
// at: a real inquiry becomes a lead with a "New lead" alert. Newsletters,
// suppliers, other agents and automatic mail do not.
//
// Rule 4: mail is read, never changed. Rule 2: nothing is sent and no reply
// is drafted here. Rule 8: every AI call goes through withAiBudget; at the
// month's limit the looks pause and say so, and nobody is paid for twice
// (a message's check is removed in the same step that saves its outcome).
// Rule 11: the message text is fetched, shown to the AI once, and dropped.
//
// Only mail that arrived after lead capture was switched on for the
// workspace is ever looked at (Eric, Nov 28, 2026).
import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { NOT_SURE, type SpotInput, type SpotOutput, type Spotter } from '../ai/claude.js'
import { AiPausedError, aiBudget, withAiBudget } from '../ai/spend.js'
import { FOUND_BY_KEYS, type FoundBy } from '../contacts/rules.js'
import { addressesIn } from '../contacts/store.js'
import { unseal } from '../crypto/seal.js'
import type { Db } from '../db/client.js'
import { formSubmission, leadCheck, mailMessage, mailbox, setting, siteConnection } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { enqueue } from '../jobs/queue.js'
import { looksAutomated, phoneKey } from '../list/rules.js'
import { messageText, paceAs } from '../mail/gmail.js'
import { GoogleBusy, accessTokenFrom, type Fetch, type GoogleClient } from '../mail/google-token.js'
import { imapWayIn, readImapTexts, type ImapTextReader } from '../mail/imap.js'
import { LEAD_SPOTTER, captureLead, oneAtATime, submissionRow, takeInSubmission } from './capture.js'
import { whoIsKnown } from './known.js'
import { couldBeNotice, fromTheSite, noticeSubject, outsideAddress, readNotice } from './notice.js'
import { leadSource, tidyLine } from './rules.js'

export const LEAD_LOOK = 'lead.look'
const SINCE = 'lead_capture_since'
/** Checks looked through in one turn, and the most of them the AI is asked about, so every workspace keeps its fair turn. */
const PER_TURN = 25
const AI_PER_TURN = 5
const TURN_MS = 100_000
/** A message whose words could not be fetched waits this long for another try before it is judged on its top lines alone. */
const WAIT_FOR_WORDS_MS = 30 * 60_000
/** A notice is read further than an ordinary message: a form can have many questions. */
const NOTICE_CHARS = 6000

export type LeadDeps = { db: Db; connectionKey: string; google: GoogleClient; fetch: Fetch; spotter: Spotter | null; imapTexts?: ImapTextReader; now?: () => Date }

/** The moment lead capture was switched on for this workspace. Written the first time, and never moved. */
export async function switchedOnAt(db: Db, workspaceId: string, now = new Date()): Promise<Date> {
  return inWorkspace(db, workspaceId, async (tx) => {
    await tx.insert(setting).values({ workspaceId, name: SINCE, value: now.toISOString() }).onConflictDoNothing()
    const [row] = await tx.select({ value: setting.value }).from(setting).where(and(eq(setting.workspaceId, workspaceId), eq(setting.name, SINCE)))
    return new Date(row!.value)
  })
}

/**
 * Hands the Spotter every message that arrived since switch-on and has not
 * been handed over yet. Each message is handed over once. Returns how many
 * now wait. Incoming mail, and mail from one of her own addresses to
 * herself (how a site may send a form's notice).
 */
export async function queueLooks(db: Db, workspaceId: string, now = new Date()): Promise<number> {
  const since = await switchedOnAt(db, workspaceId, now)
  const waiting = await inWorkspace(db, workspaceId, async (tx) => {
    const fresh = await tx
      .select({ id: mailMessage.id, direction: mailMessage.direction, fromEmail: mailMessage.fromEmail, toLine: mailMessage.toLine, subject: mailMessage.subject })
      .from(mailMessage)
      .where(and(eq(mailMessage.leadSeen, false), gte(mailMessage.sentAt, since)))
      .orderBy(asc(mailMessage.sentAt))
      .limit(500)
      .for('update')
    if (fresh.length) {
      // What came in; and what her own mailbox files as sent but may be a form's notice: sent to herself, or with a notice's subject.
      // (Her site may send notices through her own account.) Anything of hers that is not a notice is dropped at the look, unread.
      const toLook = fresh.filter((m) => m.direction === 'in' || (m.fromEmail !== null && ((addressesIn(m.toLine) as string[]).includes(m.fromEmail.toLowerCase()) || noticeSubject(m.subject, []))))
      if (toLook.length) await tx.insert(leadCheck).values(toLook.map((m) => ({ workspaceId, mailMessageId: m.id }))).onConflictDoNothing()
      await tx.update(mailMessage).set({ leadSeen: true }).where(inArray(mailMessage.id, fresh.map((m) => m.id)))
    }
    const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(leadCheck).where(isNull(leadCheck.pausedWhy))
    return n
  })
  if (waiting > 0) await enqueue(db, { workspaceId, kind: LEAD_LOOK, dedupe: 'look' })
  return waiting
}

/**
 * What the AI said, held to what the message actually contains. A phone
 * number, a place, a date or an address that is not in the text it was
 * shown is dropped, so a made-up detail never reaches her screen.
 */
/** A web address, an email address or a long number: the things a line must not carry unless the message itself does. */
const CARRIED = /(https?:\/\/\S+|www\.\S+|[^\s@]+@[^\s@]+\.[a-z]{2,}|\+?\d[\d\s().-]{6,}\d)/gi

export function holdToTheMessage(out: SpotOutput, input: SpotInput): { verdict: SpotOutput['verdict']; kind: SpotOutput['kind']; name: string | null; line: string; phone: string | null; movingFrom?: string; when?: string; property?: string; foundBy: FoundBy } {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9@]+/g, ' ').trim()
  const words = ` ${plain(`${input.fromName ?? ''}\n${input.subject}\n${input.text}`)} `
  const said = (v: string | null | undefined, max = 200): string | null => {
    const t = v?.replace(/\s+/g, ' ').trim().slice(0, max)
    return t && plain(t) && words.includes(` ${plain(t)} `) ? t : null
  }
  const digits = input.text.replace(/\D/g, '')
  const phone = out.phone && phoneKey(out.phone).length >= 7 && digits.includes(phoneKey(out.phone)) ? out.phone.trim().slice(0, 40) : null
  const movingFrom = said(out.movingFrom)
  const when = said(out.when)
  const property = said(out.property)
  return {
    verdict: out.verdict,
    kind: out.kind,
    name: said(out.name) ?? input.fromName,
    // The one line is the AI's own words, so it cannot be matched word for word. But it may not carry an address,
    // a link or a long number that the message does not: a crafted email cannot plant one on her screen.
    line: (out.line.match(CARRIED) ?? []).every((c) => (/@|[a-z]/i.test(c) ? `${input.subject}\n${input.text}`.toLowerCase().includes(c.toLowerCase().replace(/[.,;:]+$/, '')) : digits.includes(c.replace(/\D/g, '')))) ? tidyLine(out.line) : '',
    phone,
    ...(movingFrom ? { movingFrom } : {}),
    ...(when ? { when } : {}),
    ...(property ? { property } : {}),
    foundBy: out.foundBy && (FOUND_BY_KEYS as readonly string[]).includes(out.foundBy) ? out.foundBy : 'unknown',
  }
}

type Line = { /** Set for a notice from the site that could not be read as a form: its words, shown to the Lead Spotter once and never kept. */ unreadNotice?: string; checkId: string; id: string; mailboxId: string; providerId: string; fromName: string | null; fromEmail: string | null; subject: string | null; excerpt: string | null; sentAt: Date; bulk: boolean; createdAt: Date }

/** The words of some messages, fetched once and never stored. One that cannot be fetched is simply absent. */
async function textsOf(deps: LeadDeps, workspaceId: string, boxes: Array<typeof mailbox.$inferSelect>, wanted: Line[], max = 2000): Promise<Map<string, string>> {
  const texts = new Map<string, string>()
  for (const box of boxes) {
    const ofBox = wanted.filter((l) => l.mailboxId === box.id)
    if (ofBox.length === 0) continue
    try {
      if (box.kind === 'gmail') {
        const accessToken = await accessTokenFrom(deps.fetch, deps.google, unseal(deps.connectionKey, workspaceId, box.sealed))
        paceAs(accessToken, box.id)
        for (const l of ofBox) {
          const text = await messageText(deps.fetch, accessToken, l.providerId, max).catch((err: unknown) => {
            // Google asking SunnyDay to slow down: the whole turn waits and is tried again, with nobody paid for.
            if (err instanceof GoogleBusy) throw err
            return ''
          })
          if (text) texts.set(l.id, text)
        }
      } else {
        const read = deps.imapTexts ?? readImapTexts
        const got = await read(imapWayIn.parse(JSON.parse(unseal(deps.connectionKey, workspaceId, box.sealed))), ofBox.map((l) => l.providerId), max)
        for (const l of ofBox) if (got.get(l.providerId)) texts.set(l.id, got.get(l.providerId)!)
      }
    } catch (err) {
      if (err instanceof GoogleBusy) throw err
      // The mailbox could not be opened just now: those messages are judged by subject and excerpt.
    }
  }
  return texts
}

export type SpotOutcome = 'more' | 'done' | 'paused'

/**
 * Looks at the next few waiting messages. "more" while some remain, "done"
 * when none do, "paused" when what remains needs the AI and the month's
 * limit is reached or the AI is not switched on.
 */
export async function spotBatch(deps: LeadDeps, workspaceId: string): Promise<SpotOutcome> {
  const { db } = deps
  const began = Date.now()
  const start = await inWorkspace(db, workspaceId, async (tx) => {
    const lines: Line[] = await tx
      .select({ checkId: leadCheck.id, id: mailMessage.id, mailboxId: mailMessage.mailboxId, providerId: mailMessage.providerId, fromName: mailMessage.fromName, fromEmail: mailMessage.fromEmail, subject: mailMessage.subject, excerpt: mailMessage.excerpt, sentAt: mailMessage.sentAt, bulk: mailMessage.bulk, createdAt: leadCheck.createdAt })
      .from(leadCheck)
      .innerJoin(mailMessage, eq(mailMessage.id, leadCheck.mailMessageId))
      .where(isNull(leadCheck.pausedWhy))
      .orderBy(asc(leadCheck.createdAt), asc(leadCheck.id))
      .limit(PER_TURN)
    const boxes = await tx.select().from(mailbox).where(eq(mailbox.status, 'connected'))
    const [site] = await tx.select({ siteUrl: siteConnection.siteUrl }).from(siteConnection)
    // What this site's forms are called and ask, learned from what the add-on has already sent: it steadies the reading of a notice.
    const forms = site ? await tx.select({ formName: formSubmission.formName, answers: formSubmission.answers }).from(formSubmission).where(eq(formSubmission.door, 'addon')).orderBy(desc(formSubmission.receivedAt)).limit(40) : []
    return { lines, boxes, site: site ?? null, formNames: [...new Set(forms.map((f) => f.formName))], knownQuestions: [...new Set(forms.flatMap((f) => f.answers.map((a) => a.label)))] }
  })
  if (start.lines.length === 0) return 'done'
  const own = start.boxes.map((b) => b.address.toLowerCase())
  const boxAddress = new Map(start.boxes.map((b) => [b.id, b.address]))
  const drop = (checkIds: string[]) => (checkIds.length ? inWorkspace(db, workspaceId, (tx) => tx.delete(leadCheck).where(inArray(leadCheck.id, checkIds))) : Promise.resolve())

  // First, everything that needs no AI and costs nothing.
  const gone: string[] = []
  const notices: Line[] = []
  const toAsk: Line[] = []
  for (const l of start.lines) {
    const from = l.fromEmail?.toLowerCase() ?? null
    if (!from) gone.push(l.checkId)
    else if (start.site && couldBeNotice(l, { siteUrl: start.site.siteUrl, ownAddresses: own, formNames: start.formNames })) notices.push(l)
    // Her own addresses, mailings and machines are never leads.
    else if (own.includes(from) || l.bulk || looksAutomated(from)) gone.push(l.checkId)
    else if (await inWorkspace(db, workspaceId, (tx) => whoIsKnown(tx, { email: from }))) gone.push(l.checkId)
    else toAsk.push(l)
  }
  await drop(gone)

  const canAsk = deps.spotter ? ((await aiBudget(db, workspaceId)).paused ? ('limit' as const) : null) : ('not_ready' as const)
  const noticeTexts = await textsOf(deps, workspaceId, start.boxes, notices, NOTICE_CHARS)
  /** Checks left for a later turn because their words could not be fetched just now. They never hold up the rest. */
  let left = 0

  // A form's notice: the same submission the add-on would have sent, taken in the same way.
  for (const l of notices) {
    const text = noticeTexts.get(l.id)
    if (!text) {
      // Tried again when the mailbox is next read; after a day it is let go.
      if (Date.now() - l.createdAt.getTime() > 86_400_000) await drop([l.checkId])
      else left++
      continue
    }
    const notice = readNotice({ subject: l.subject, text, fromOwn: own.includes((l.fromEmail ?? '').toLowerCase()) }, { siteUrl: start.site?.siteUrl ?? null, ownAddresses: own, formNames: start.formNames, knownQuestions: start.knownQuestions })
    if (notice) {
      const row = submissionRow(workspaceId, 'notice', `${l.mailboxId}:${l.providerId}`, { formName: notice.formName, pageUrl: notice.pageUrl, submittedAt: l.sentAt, answers: notice.answers })
      const made = await inWorkspace(db, workspaceId, async (tx) => {
        const got = await tx.insert(formSubmission).values(row).onConflictDoNothing().returning({ id: formSubmission.id })
        await tx.delete(leadCheck).where(eq(leadCheck.id, l.checkId))
        return got[0]?.id ?? null
      })
      if (made) await takeInSubmission({ db, spotter: deps.spotter }, workspaceId, made)
      continue
    }
    // Not laid out as a form. From one of her own addresses it is her own mail: left alone
    // (her own address is often at her site's domain, so this is asked first).
    // From the site itself it may be a notice in a layout not understood: rather than lose it, the Lead Spotter
    // looks at it like any message, about whoever it names. Nothing of its text is kept.
    const about = !own.includes((l.fromEmail ?? '').toLowerCase()) && fromTheSite(l.fromEmail, start.site?.siteUrl ?? null) ? outsideAddress(text, { siteUrl: start.site?.siteUrl ?? null, ownAddresses: own }) : null
    if (!about || (await inWorkspace(db, workspaceId, (tx) => whoIsKnown(tx, { email: about })))) await drop([l.checkId])
    else toAsk.push({ ...l, fromEmail: about, fromName: null, unreadNotice: text.slice(0, 2000) })
  }

  const asking = canAsk === null ? toAsk.slice(0, AI_PER_TURN) : []
  const texts = await textsOf(deps, workspaceId, start.boxes, asking.filter((l) => l.unreadNotice === undefined))
  if (canAsk !== null && toAsk.length) {
    await inWorkspace(db, workspaceId, (tx) => tx.update(leadCheck).set({ pausedWhy: canAsk }).where(inArray(leadCheck.id, toAsk.map((l) => l.checkId))))
  }
  for (const l of asking) {
    if (Date.now() - began > TURN_MS) return 'more'
    const words = l.unreadNotice ?? texts.get(l.id)
    // The words could not be fetched just now (the mail server hiccuped). A real inquiry is not judged on its subject alone:
    // it waits for the next read. Only after half an hour of that is it judged on its top lines, rather than never.
    if (words === undefined && Date.now() - l.createdAt.getTime() < WAIT_FOR_WORDS_MS) {
      left++
      continue
    }
    const input: SpotInput = { door: 'email', fromName: l.fromName, fromEmail: l.fromEmail, subject: l.subject ?? '', text: words ?? l.excerpt ?? '' }
    let out: SpotOutput
    try {
      // Nothing to read: no call and no cost; it is shown marked "Not sure" rather than lost.
      out = input.text === '' && input.subject === '' ? NOT_SURE : await withAiBudget(db, workspaceId, LEAD_SPOTTER, () => deps.spotter!(input))
    } catch (err) {
      if (!(err instanceof AiPausedError)) throw err
      await inWorkspace(db, workspaceId, (tx) => tx.update(leadCheck).set({ pausedWhy: 'limit' }).where(inArray(leadCheck.id, toAsk.map((x) => x.checkId))))
      return 'paused'
    }
    const held = holdToTheMessage(out, input)
    await inWorkspace(db, workspaceId, async (tx) => {
      await oneAtATime(tx, workspaceId)
      // Looked at by another turn meanwhile: nothing to save.
      const [still] = await tx.select({ id: leadCheck.id }).from(leadCheck).where(eq(leadCheck.id, l.checkId)).for('update')
      if (!still) return
      await tx.delete(leadCheck).where(eq(leadCheck.id, l.checkId))
      if (held.verdict === 'not_lead') return
      // The same person may have written to both mailboxes, or filled in a form meanwhile: one lead, not two.
      if (await whoIsKnown(tx, { email: l.fromEmail })) return
      const { verdict: _verdict, ...lead } = held
      const notice = l.unreadNotice !== undefined
      await captureLead(tx, workspaceId, {
        ...lead,
        email: l.fromEmail,
        door: notice ? 'notice' : 'email',
        source: notice ? leadSource({ door: 'notice', formName: l.subject, pageUrl: null }) : leadSource({ door: 'email', mailbox: boxAddress.get(l.mailboxId) ?? null }),
        // A notice that could not be read as a form is always shown as "Not sure".
        unsure: notice || held.verdict === 'unsure',
        ...(notice ? { foundBy: 'website' as const } : {}),
      })
    })
  }
  // What is left for a later turn does not count as "more": the next mailbox read, a few minutes on, brings it round again.
  const [{ n } = { n: 0 }] = await inWorkspace(db, workspaceId, (tx) => tx.select({ n: sql<number>`count(*)::int` }).from(leadCheck).where(isNull(leadCheck.pausedWhy)))
  if (n > left) return 'more'
  return canAsk !== null && toAsk.length ? 'paused' : 'done'
}

/** Paused looks start again by themselves once the limit allows (a raised limit, or the 1st) or the AI is switched on. */
export async function resumePausedLooks(deps: Pick<LeadDeps, 'db' | 'spotter'>, workspaceId: string): Promise<number> {
  if (!deps.spotter || (await aiBudget(deps.db, workspaceId)).paused) return 0
  const freed = await inWorkspace(deps.db, workspaceId, (tx) => tx.update(leadCheck).set({ pausedWhy: null }).where(or(eq(leadCheck.pausedWhy, 'limit'), eq(leadCheck.pausedWhy, 'not_ready'))).returning({ id: leadCheck.id }))
  if (freed.length) await enqueue(deps.db, { workspaceId, kind: LEAD_LOOK, dedupe: 'look' })
  return freed.length
}
