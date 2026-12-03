// One pass of the worker against a pretend mail server: jobs are done in
// fair turns, a read is planned again, and a failure never stops the rest.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { eq, ne } from 'drizzle-orm'
import {
  GoogleBusy,
  ImapSignInRefused,
  LEAD_FORM,
  LEAD_LOOK,
  MORNING_EMAIL,
  NOT_SURE,
  UNSURE,
  acceptSubmission,
  addInvite,
  authUser,
  contact,
  leadAlerts,
  leadCheck,
  makeSiteKey,
  membership,
  morningRounds,
  morningView,
  notesView,
  saveNote,
  signatureFor,
  enqueue,
  inWorkspace,
  job,
  listMailboxes,
  listPerson,
  listStatus,
  openDb,
  runMigrations,
  saveImapConnection,
  startYear,
  workspace,
  type ImapReader,
  type ImapTextReader,
  type ImapWindowReader,
  type MailOut,
  type MailSender,
  type Sorter,
  type Spotter,
  type Thinker,
  type WorkerSettings,
} from '@sunnyday/shared'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { keepHouse, morningDeps, workDueJobs } from '../src/run.js'

const URL = process.env.TEST_DATABASE_URL ?? 'postgres://sunnyday_owner:dev@localhost:5432/sunnyday_test'
const { db, close } = openDb(URL, 4)
const KEY = 'w'.repeat(40)
const settings: WorkerSettings = { DATABASE_URL: URL, SENTRY_DSN: '', CONNECTION_KEY: KEY, SIGNIN_GOOGLE_CLIENT_ID: 'id', SIGNIN_GOOGLE_CLIENT_SECRET: 'secret', ANTHROPIC_API_KEY: '', LEAD_CAPTURE: '', NOTE_SORTER: '', MORNING_EMAIL: '', SES_REGION: '', SES_CONFIGURATION_SET: '', SES_ACCESS_KEY_ID: '', SES_SECRET_ACCESS_KEY: '', MORNING_EMAIL_FROM: '', APP_URL: '' }
const wayIn = { host: 'imap.example.com', port: 993 as const, user: 'x@example.com', pass: 'good' }

let behave: 'fine' | 'broken' | 'locked_out' | 'busy' = 'fine'
const imap: ImapReader = async (_w, cursor, opts) => {
  // This pretend server keeps no sent folder.
  if (opts.folder === 'sent') return { uidValidity: '', lastUid: 0, more: false, messages: [] }
  if (behave === 'broken') throw new Error('the mail server hung up')
  if (behave === 'busy') throw new GoogleBusy('reading the mailbox', 403, 'userRateLimitExceeded')
  if (behave === 'locked_out') throw new ImapSignInRefused()
  const next = (cursor.lastUid ?? 0) + 1
  return {
    uidValidity: '1',
    lastUid: next,
    more: false,
    messages: [{ providerId: `1:${next}`, threadId: null, direction: 'in', fromName: null, fromEmail: 'a@example.com', toLine: null, subject: 'Hello', excerpt: null, sentAt: new Date() }],
  }
}
const deps = { db, settings, fetch, imap }
let a = ''
let b = ''

beforeAll(async () => {
  await runMigrations(db)
  await db.delete(job)
  const made = await db.insert(workspace).values([{ name: 'Worker A' }, { name: 'Worker B' }]).returning({ id: workspace.id })
  a = made[0]!.id
  b = made[1]!.id
})
afterAll(close)

describe('the worker', () => {
  it('reads each connected mailbox, then plans the next read a few minutes on', async () => {
    const boxA = await saveImapConnection({ db, connectionKey: KEY, imap }, a, 'a@example.com', wayIn)
    await saveImapConnection({ db, connectionKey: KEY, imap }, b, 'b@example.com', wayIn)
    expect(await workDueJobs(deps)).toEqual({ done: 2, failed: 0, waited: 0 })
    expect((await listMailboxes(db, a))[0]!.lastReadAt).toBeInstanceOf(Date)
    const next = await db.select().from(job).where(eq(job.status, 'queued'))
    expect(next).toHaveLength(2)
    expect(next.every((j) => j.runAt.getTime() > Date.now() + 4 * 60_000)).toBe(true)
    expect(next.find((j) => j.workspaceId === a)!.payload).toEqual({ mailboxId: boxA })
    // Nothing is due yet, so a second pass does nothing.
    expect(await workDueJobs(deps)).toEqual({ done: 0, failed: 0, waited: 0 })
  })

  it('a mailbox that fails is tried again later, and the other workspace is still served', async () => {
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    behave = 'broken'
    const lines: string[] = []
    expect(await workDueJobs({ ...deps, log: (l) => lines.push(l) })).toEqual({ done: 0, failed: 2, waited: 0 })
    expect(lines.join('\n')).toMatch(/will be tried again/)
    // The log names the kind of failure, never an address or a subject.
    expect(lines.join('\n')).not.toMatch(/@example\.com|Hello/)
    const waiting = await db.select().from(job).where(eq(job.status, 'queued'))
    expect(waiting).toHaveLength(2)
    behave = 'fine'
  })

  it('a mailbox that keeps failing says so in Settings, keeps being tried, and recovers', async () => {
    behave = 'broken'
    // Five tries in all (one was used by the test above), then it is given up on.
    for (let i = 0; i < 4; i++) {
      await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
      await workDueJobs(deps)
    }
    const [box] = await listMailboxes(db, a)
    expect(box).toMatchObject({ status: 'connected', lastProblem: 'SunnyDay has not been able to read this mailbox lately. It keeps trying every hour.' })
    // Given up on, but a fresh read is waiting an hour on: the mailbox is never dropped for good.
    const waiting = await db.select().from(job).where(eq(job.status, 'queued'))
    expect(waiting).toHaveLength(2)
    expect(waiting.every((j) => j.runAt.getTime() > Date.now() + 50 * 60_000)).toBe(true)
    behave = 'fine'
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    await workDueJobs(deps)
    expect((await listMailboxes(db, a))[0]!.lastProblem).toBeNull()
  })

  it('"slow down" from Google is a wait, never a failure: however often it happens, the mailbox is not given up on', async () => {
    behave = 'busy'
    const lines: string[] = []
    for (let i = 0; i < 8; i++) {
      await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
      expect(await workDueJobs({ ...deps, log: (l) => lines.push(l) })).toEqual({ done: 0, failed: 0, waited: 2 })
    }
    const waiting = await db.select().from(job).where(eq(job.status, 'queued'))
    expect(waiting).toHaveLength(2)
    // Not one try was counted, and each waits about five minutes.
    expect(waiting.every((j) => j.attempts === 0)).toBe(true)
    expect(waiting.every((j) => j.runAt.getTime() > Date.now() + 4 * 60_000 && j.runAt.getTime() < Date.now() + 6 * 60_000)).toBe(true)
    expect((await listMailboxes(db, a))[0]).toMatchObject({ status: 'connected', lastProblem: null })
    expect(lines[0]).toMatch(/Google asked SunnyDay to slow down; waiting 5 minutes.*reason userRateLimitExceeded/)
    // It keeps count of the waits, and after two hours of them it is a failure like any other, so it is seen.
    expect(waiting.every((j) => j.payload.waits === 8)).toBe(true)
    await db.update(job).set({ runAt: new Date(), payload: { ...waiting[0]!.payload, waits: 24 } }).where(eq(job.id, waiting[0]!.id))
    expect(await workDueJobs(deps)).toEqual({ done: 0, failed: 1, waited: 0 })
    behave = 'fine'
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    await workDueJobs(deps)
  })

  it('a mailbox whose password stopped working is marked, and not read again until reconnected', async () => {
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    behave = 'locked_out'
    expect(await workDueJobs(deps)).toEqual({ done: 2, failed: 0, waited: 0 })
    expect((await listMailboxes(db, a))[0]).toMatchObject({ status: 'needs_reconnect' })
    expect(await db.select().from(job).where(eq(job.status, 'queued'))).toHaveLength(0)
    behave = 'fine'
  })

  it('housekeeping gives a connected mailbox its read back if the job was lost', async () => {
    await saveImapConnection({ db, connectionKey: KEY, imap }, a, 'a@example.com', wayIn)
    await db.delete(job)
    await keepHouse(deps)
    // The test database also holds workspaces made by other test files; only ours are looked at.
    const queued = (await db.select().from(job).where(eq(job.status, 'queued'))).filter((j) => [a, b].includes(j.workspaceId))
    expect(queued.map((j) => j.workspaceId)).toEqual([a])
    await db.delete(job).where(ne(job.workspaceId, a))
  })

  it('without the key it refuses to read rather than guess', async () => {
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    expect(await workDueJobs({ ...deps, settings: { ...settings, CONNECTION_KEY: '' } })).toEqual({ done: 0, failed: 1, waited: 0 })
  })

  it('an unknown kind of job is refused, not ignored', async () => {
    await db.delete(job)
    await enqueue(db, { workspaceId: a, kind: 'no.such.thing' })
    expect(await workDueJobs(deps)).toEqual({ done: 0, failed: 1, waited: 0 })
  })
})

describe('the worker and List Builder', () => {
  let c = ''
  const SECRET_WORDS = 'We may list the house in spring'
  const imapWindow: ImapWindowReader = async (_w, w) => {
    if (w.folder === 'sent') return { lastUid: w.afterUid, more: false, messages: [] }
    const uids = [1, 2, 3].filter((u) => u > w.afterUid).slice(0, 2)
    return {
      lastUid: uids.at(-1) ?? w.afterUid,
      more: uids.length === 2 && uids.at(-1) !== 3,
      messages: uids.map((uid) => ({
        bulk: uid === 3,
        summary: { providerId: `1:${uid}`, threadId: null, direction: 'in' as const, fromName: uid === 3 ? 'A Newsletter' : 'Quinn Old', fromEmail: uid === 3 ? 'news@example.org' : 'quinn@example.com', toLine: 'c@example.com', subject: 'Hello', excerpt: null, sentAt: new Date(Date.now() - uid * 86_400_000) },
      })),
    }
  }
  const imapTexts: ImapTextReader = async (_w, ids) => new Map(ids.map((id) => [id, SECRET_WORDS]))
  let aiWorks = true
  const asked: string[] = []
  const thinker: Thinker = async (input) => {
    if (!aiWorks) throw Object.assign(new Error(`could not process: ${input.messages[0]?.text}`), { status: 529 })
    asked.push(input.addresses[0] ?? '')
    return { result: { ...UNSURE, kind: 'lead', side: 'seller', sure: 'high', why: 'Thinking of selling.' }, costDollars: 0.001 }
  }
  const untilQuiet = async (d: Parameters<typeof workDueJobs>[0]) => {
    for (let i = 0; i < 20; i++) {
      const r = await workDueJobs(d)
      if (r.done + r.failed === 0) return
    }
  }

  beforeAll(async () => {
    await db.delete(job)
    c = (await db.insert(workspace).values({ name: 'Worker C' }).returning({ id: workspace.id }))[0]!.id
    await saveImapConnection({ db, connectionKey: KEY, imap }, c, 'c@example.com', wayIn)
    await db.delete(job)
  })

  it('with no AI key it reads and sorts a year, then waits and says so; nothing is a contact', async () => {
    await startYear(db, c, null)
    await untilQuiet({ ...deps, imapWindow, imapTexts, thinker: null })
    const status = await listStatus(db, c)
    expect(status.run).toMatchObject({ year: 1, status: 'paused', pausedWhy: 'not_ready', messagesRead: 3, toLook: 1, looked: 0 })
    expect(status.notContacts).toBe(1)
    expect(await db.select().from(job).where(eq(job.status, 'queued'))).toHaveLength(0)
  })

  it('once the AI is switched on, housekeeping carries the year on to ready', async () => {
    await keepHouse({ ...deps, imapWindow, imapTexts, thinker })
    await db.delete(job).where(ne(job.workspaceId, c))
    aiWorks = false
    const lines: string[] = []
    await workDueJobs({ ...deps, imapWindow, imapTexts, thinker, log: (l) => lines.push(l) })
    // The AI failing is logged as a kind of failure only: never a word of anyone's mail.
    expect(lines.join('\n')).toMatch(/the AI did not answer \(status 529\)/)
    expect(lines.join('\n')).not.toContain('list the house')
    expect(JSON.stringify(await db.select().from(job))).not.toContain('list the house')
    aiWorks = true
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    await untilQuiet({ ...deps, imapWindow, imapTexts, thinker })
    expect(asked).toEqual(['quinn@example.com'])
    expect(await listStatus(db, c)).toMatchObject({ cards: 1, run: { status: 'ready', looked: 1 } })
    // The worker can read, sort and propose. It cannot make a contact: only her answer does.
    expect(await inWorkspace(db, c, (tx) => tx.select().from(contact))).toEqual([])
    expect(await inWorkspace(db, c, (tx) => tx.select({ state: listPerson.state }).from(listPerson).where(eq(listPerson.state, 'yes')))).toEqual([])
  })

  it('holds no way to answer for her', () => {
    const run = readFileSync(fileURLToPath(new globalThis.URL('../src/run.ts', import.meta.url)), 'utf8') + readFileSync(fileURLToPath(new globalThis.URL('../src/index.ts', import.meta.url)), 'utf8')
    expect(run).not.toMatch(/sayYes|yesToAll|addTicked|keepDetails|addContact|pullOut|sayNo/)
  })
})

// ---- Lead capture (Build 5) ------------------------------------------------------

describe('the worker and lead capture', () => {
  let d = ''
  const asked: string[] = []
  const spotter: Spotter = async (input) => {
    asked.push(input.fromEmail ?? '')
    return { result: { ...NOT_SURE, verdict: 'lead', kind: 'buyer', line: 'Wants to buy a home in Sequim.' }, costDollars: 0.0003 }
  }
  let uid = 0
  // One new message from a stranger on every read, sent a moment before it is read (as real mail is).
  // Dated at the very instant of the read, a message could tie with the moment of switch-on, and the test would pass or fail by luck.
  const strangers: ImapReader = async (_w, _cursor, opts) => {
    if (opts.folder === 'sent' || opts.cap === 0) return { uidValidity: opts.folder === 'sent' ? '' : '1', lastUid: uid, more: false, messages: [] }
    uid++
    return { uidValidity: '1', lastUid: uid, more: false, messages: [{ providerId: `1:${uid}`, threadId: null, direction: 'in', fromName: `Stranger ${uid}`, fromEmail: `stranger${uid}@example.com`, toLine: 'd@example.com', subject: 'Looking to buy', excerpt: null, sentAt: new Date(Date.now() - 20), bulk: false }] }
  }
  const texts: ImapTextReader = async (_w, ids) => new Map(ids.map((id) => [id, 'We would like to buy a home in Sequim. SECRETWORD']))
  const on = { ...settings, LEAD_CAPTURE: 'on' as const }
  const untilQuiet = async (w: Parameters<typeof workDueJobs>[0]) => {
    for (let i = 0; i < 20; i++) {
      const r = await workDueJobs(w)
      if (r.done + r.failed === 0) return
    }
  }

  beforeAll(async () => {
    await db.delete(job)
    d = (await db.insert(workspace).values({ name: 'Worker D' }).returning({ id: workspace.id }))[0]!.id
    await saveImapConnection({ db, connectionKey: KEY, imap: strangers }, d, 'd@example.com', wayIn)
  })

  it('switched off, a mailbox is read as before and nothing is looked at', async () => {
    await workDueJobs({ ...deps, imap: strangers, imapTexts: texts, spotter })
    expect(await db.select().from(job).where(eq(job.kind, LEAD_LOOK))).toEqual([])
    expect(await inWorkspace(db, d, (tx) => tx.select().from(leadCheck))).toEqual([])
    expect(asked).toEqual([])
  })

  it('switched on, only mail arriving from then on is looked at, and a real inquiry becomes a lead', async () => {
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    const lines: string[] = []
    // The first pass with the switch on is the moment of switch-on. What was read before it, and in it, came earlier: never looked at.
    await untilQuiet({ ...deps, settings: on, imap: strangers, imapTexts: texts, spotter, log: (l) => lines.push(l) })
    expect(asked).toEqual([])
    // Real mail is sent a little before it is read. Here that is 20 thousandths of a second, so the next read must come later than that.
    await new Promise((r) => setTimeout(r, 60))
    await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
    await untilQuiet({ ...deps, settings: on, imap: strangers, imapTexts: texts, spotter, log: (l) => lines.push(l) })
    expect(asked).toEqual(['stranger3@example.com'])
    const { alerts } = await leadAlerts(db, d)
    expect(alerts.map((x) => [x.name, x.kindName, x.source])).toEqual([['Stranger 3', 'Buyer', 'Email to d@example.com']])
    // Not a word of the message in a job or a log.
    expect(JSON.stringify(await db.select().from(job))).not.toMatch(/SECRETWORD|stranger3|Looking to buy/)
    expect(lines.join('\n')).not.toMatch(/SECRETWORD|stranger3/)
  })

  it('takes in a website form the moment its job comes round, switched on or off', async () => {
    const key = await makeSiteKey(db, KEY, d, null)
    const [, keyId, secret] = key.split('.')
    const body = JSON.stringify({ type: 'submission', entryId: 7, formName: 'Home value request', pageUrl: 'https://example.com/home-value/', siteUrl: 'https://example.com', submittedAt: Math.floor(Date.now() / 1000), answers: [{ label: 'Name', value: 'Test Owner' }, { label: 'Email', value: 'test.owner@example.com' }, { label: 'Property address', value: '14 Fir Road' }] })
    const time = String(Math.floor(Date.now() / 1000))
    expect(await acceptSubmission({ db, connectionKey: KEY }, { keyId: keyId!, time, signature: signatureFor(secret!, time, body), body })).toEqual({ ok: true, kind: 'stored' })
    const [queued] = await db.select().from(job).where(eq(job.kind, LEAD_FORM))
    expect(Object.keys(queued!.payload)).toEqual(['submissionId'])
    await workDueJobs({ ...deps, spotter: null })
    const { alerts } = await leadAlerts(db, d)
    expect(alerts.map((x) => [x.name, x.kindName, x.source])).toContainEqual(['Test Owner', 'Home value request', 'Website form: Home value request, on /home-value/'])
  })

  it('the worker holds no way to answer an alert for her, and sends nothing to anyone but her (the morning email, Build 6)', () => {
    const run = readFileSync(fileURLToPath(new globalThis.URL('../src/run.ts', import.meta.url)), 'utf8') + readFileSync(fileURLToPath(new globalThis.URL('../src/index.ts', import.meta.url)), 'utf8')
    expect(run).not.toMatch(/notALead|openAlert|makeSiteKey|removeSite|\.send\(|drafts?\b/)
    // Build 6: only she says Yes or No to a fact, and only she taps Done. The worker has no way to.
    expect(run).not.toMatch(/sayYesToFact|sayNoToFact|keepOnItsOwn|fileByHand|wroteDone|saveMorning/)
    // The one thing it sends is the morning email, through the one function that can only write to the agent herself.
    expect(run.match(/sendMorningEmail\(/g)).toHaveLength(1)
  })
})

// ---- Build 6: the Note Sorter and the morning email ------------------------------

describe('notes and the morning email, as the worker meets them', () => {
  let e = ''
  const HER = `worker-e-${Date.now()}@example.com`
  const asked: string[] = []
  const sorter: Sorter = async (input) => {
    asked.push(input.note)
    return { result: { facts: [{ text: 'Likes fly fishing', person: null, personName: null, part: 'personal', value: null, relation: null }] }, costDollars: 0.001 }
  }
  const sent: MailOut[] = []
  const sender: MailSender = async (mail) => void sent.push(mail)
  const sesOn = { ...settings, MORNING_EMAIL: 'on' as const, MORNING_EMAIL_ONLY_TO: 'everyone', MORNING_EMAIL_FROM: 'SunnyDay <today@sunnydaycrm.example>', APP_URL: 'https://app.example.com' }

  beforeAll(async () => {
    await db.delete(job)
    e = (await db.insert(workspace).values({ name: 'Worker E' }).returning({ id: workspace.id }))[0]!.id
    // This database is not emptied between runs, so the made-up agent is new each time.
    await addInvite(db, HER)
    await db.insert(authUser).values({ id: `worker-${e}`, name: 'E', email: HER, emailVerified: true })
    await db.insert(membership).values({ workspaceId: e, userId: `worker-${e}`, role: 'agent' })
  })

  it('WITH NOTE_SORTER NOT SWITCHED ON, a note is saved and waits: the AI is not asked', async () => {
    await saveNote(db, e, { text: 'SECRETNOTE likes fly fishing', aboutContactId: null }, null)
    const lines: string[] = []
    expect(await workDueJobs({ ...deps, sorter, log: (l) => lines.push(l) })).toMatchObject({ done: 1, failed: 0 })
    expect(asked).toEqual([])
    expect((await notesView(db, e, true)).waiting[0]).toMatchObject({ state: 'sorting', pausedWhy: 'off' })
    // It needs no mailbox key, and not a word of the note is in a job or a log.
    expect(JSON.stringify(await db.select().from(job))).not.toContain('SECRETNOTE')
    expect(lines.join('\n')).not.toContain('SECRETNOTE')
  })

  it('switched on, housekeeping starts the waiting note again and its facts are put beside it for her', async () => {
    const on = { ...deps, sorter, settings: { ...settings, NOTE_SORTER: 'on' as const, CONNECTION_KEY: '' } }
    await keepHouse(on)
    // Housekeeping looks after every workspace; only this one's jobs are followed here. No mailbox key is needed for a note.
    await db.delete(job).where(ne(job.workspaceId, e))
    expect(await workDueJobs(on)).toMatchObject({ done: 1, failed: 0 })
    expect(asked).toEqual(['SECRETNOTE likes fly fishing'])
    const [n] = (await notesView(db, e, true)).waiting
    expect(n).toMatchObject({ state: 'asking', pausedWhy: null })
    expect(n!.facts.map((f) => [f.text, f.answer])).toEqual([['Likes fly fishing', 'waiting']])
  })

  it('when the AI fails, the note is tried again later and the log holds none of its words', async () => {
    const id = (await saveNote(db, e, { text: 'SECRETNOTE two', aboutContactId: null }, null)).noteId
    const lines: string[] = []
    const failing: Sorter = async () => {
      throw new Error('the request said: SECRETNOTE two')
    }
    expect(await workDueJobs({ ...deps, sorter: failing, settings: { ...settings, NOTE_SORTER: 'on' }, log: (l) => lines.push(l) })).toMatchObject({ failed: 1 })
    expect(lines.join('\n')).toMatch(/will be tried again/)
    expect(lines.join('\n')).not.toContain('SECRETNOTE')
    expect(JSON.stringify(await db.select().from(job))).not.toContain('SECRETNOTE')
    expect((await notesView(db, e, true)).waiting.find((x) => x.id === id)!.state).toBe('sorting')
    await db.delete(job)
  })

  it('WITH MORNING_EMAIL NOT SWITCHED ON, no morning email is queued or sent, whatever the hour', async () => {
    for (let h = 0; h < 24; h++) expect(await morningRounds(morningDeps({ ...deps, sender }), new Date(Date.UTC(2026, 11, 2, h)))).toBe(0)
    expect(sent).toEqual([])
    expect((await morningView(db, e)).ready).toBe(false)
  })

  it('switched on, her 7:00 AM becomes one job, and the worker sends it to her and only her', async () => {
    // The worker's clock reads 7:01 AM Pacific on Dec 2, 2026.
    const on = { ...deps, sender, settings: sesOn, now: () => new Date('2026-12-02T15:01:00Z') }
    expect(await morningRounds(morningDeps(on), new Date('2026-12-02T15:00:00Z'))).toBeGreaterThanOrEqual(1)
    const mine = (await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => j.workspaceId === e)
    expect(mine.map((j) => j.payload)).toEqual([{ day: '2026-12-02' }])
    await db.delete(job).where(ne(job.workspaceId, e))
    expect(await workDueJobs(on)).toMatchObject({ done: 1, failed: 0 })
    expect(sent.map((m) => m.to)).toEqual([HER])
    expect(sent[0]!.subject).toBe('Today in SunnyDay: 2 notes to file')
    expect(sent[0]!.text).not.toContain('SECRETNOTE')
    expect((await morningView(db, e)).ready).toBe(true)
  })

  it('a morning email whose job waited all morning (the worker was down) is not sent in the afternoon: the day is skipped, and it is not a failure', async () => {
    const before = sent.length
    await enqueue(db, { workspaceId: e, kind: MORNING_EMAIL, payload: { day: '2026-12-01' }, dedupe: '2026-12-01' })
    // 1:00 PM Pacific on Dec 1: six hours after her time.
    expect(await workDueJobs({ ...deps, sender, settings: sesOn, now: () => new Date('2026-12-01T21:00:00Z') })).toMatchObject({ done: 1, failed: 0 })
    expect(sent).toHaveLength(before)
    expect((await morningView(db, e)).lastFailed).toBe(false)
  })

  it('the worker hands MORNING_EMAIL_ONLY_TO on, so while testing one sign-in address alone is sent to', async () => {
    expect(morningDeps({ ...deps, settings: { ...sesOn, MORNING_EMAIL_ONLY_TO: 'eric@example.com' } }).onlyTo).toBe('eric@example.com')
    expect(morningDeps({ ...deps, settings: sesOn }).onlyTo).toBe('everyone')
    // Switched on with nothing said about who: nothing is queued and nothing is sent.
    const nobody = { ...deps, sender, settings: { ...sesOn, MORNING_EMAIL_ONLY_TO: '' }, now: () => new Date('2026-12-07T15:01:00Z') }
    const before = sent.length
    expect(await morningRounds(morningDeps(nobody), new Date('2026-12-07T15:01:00Z'))).toBe(0)
    expect(sent).toHaveLength(before)
  })

  it('the sender is made only when all four Amazon settings are there, SunnyDay’s own configuration set among them', () => {
    const index = readFileSync(fileURLToPath(new globalThis.URL('../src/index.ts', import.meta.url)), 'utf8')
    expect(index).toContain('settings.SES_REGION && settings.SES_CONFIGURATION_SET && settings.SES_ACCESS_KEY_ID && settings.SES_SECRET_ACCESS_KEY ? sesSender(settings) : null')
  })

  it('a morning email Amazon keeps refusing is given up on after five tries, and Settings says so', async () => {
    const refusing: MailSender = async () => {
      throw Object.assign(new Error(`Email address is not verified: ${HER}`), { name: 'MessageRejected' })
    }
    const on = { ...deps, sender: refusing, settings: sesOn, now: () => new Date('2026-12-03T15:01:00Z') }
    await enqueue(db, { workspaceId: e, kind: MORNING_EMAIL, payload: { day: '2026-12-03' }, dedupe: '2026-12-03' })
    const lines: string[] = []
    for (let i = 0; i < 5; i++) {
      await db.update(job).set({ runAt: new Date() }).where(eq(job.status, 'queued'))
      await workDueJobs({ ...on, log: (l) => lines.push(l) })
    }
    expect(lines.join('\n')).toMatch(/given up after five tries/)
    // The log names the kind of failure, never her address.
    expect(lines.join('\n')).not.toContain(HER)
    expect((await morningView(db, e)).lastFailed).toBe(true)
  })
})
