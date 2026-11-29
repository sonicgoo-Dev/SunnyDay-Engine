// Lead capture (Build 5), start to finish, on made-up mail and made-up
// form submissions: a pretend Google, a pretend second mailbox and a
// pretend AI. No real mailbox or website is touched and no paid call is
// made by any test.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NOT_SURE, readSpot, spotPrompt, type SpotInput, type SpotOutput, type Spotter } from '../src/ai/claude.js'
import { aiBudget, setAiLimit } from '../src/ai/spend.js'
import { addContact, getContact, listContacts, moveStage } from '../src/contacts/store.js'
import { aiSpend, contact, formSubmission, job, leadAlert, leadCheck, leadLesson, listPerson, mailMessage, siteConnection, storyEvent, workspace } from '../src/db/schema/index.js'
import { inWorkspace } from '../src/db/workspace.js'
import { leadAlerts, notALead, openAlert, LeadRefused } from '../src/leads/answers.js'
import { takeInSubmission } from '../src/leads/capture.js'
import { whoIsKnown } from '../src/leads/known.js'
import { couldBeNotice, noticeFormName, outsideAddress, readNotice, readNoticeAnswers, readNoticeText } from '../src/leads/notice.js'
import { htmlToText, tidyMailText } from '../src/mail/text.js'
import { NOTICE_FROM_NAME, REAL_CHOICES, REAL_FORMS, noticeFooter, realAddonAnswers, realNoticeHtml, realSubject, type RealForm } from './fixtures/fluent-notices.js'
import { formKind, formLine, kindFromInterest, leadSource, personIn, sidesFor, wantsFrom } from '../src/leads/rules.js'
import { LEAD_FORM, MAX_PER_HOUR, acceptSubmission, ensureFormJobs, makeSiteKey, removeSite, signatureFor, siteStatus } from '../src/leads/site.js'
import { LEAD_LOOK, holdToTheMessage, queueLooks, resumePausedLooks, spotBatch, switchedOnAt, type LeadDeps } from '../src/leads/spot.js'
import type { Fetch } from '../src/mail/google-token.js'
import type { ImapTextReader } from '../src/mail/imap.js'
import { saveGmailConnection, saveImapConnection } from '../src/mail/mailboxes.js'
import { openTestDb } from './db.js'

const { db, close } = openTestDb()
const KEY = 'K'.repeat(40)
const google = { clientId: 'client-id', clientSecret: 'client-secret' }
const T0 = Date.UTC(2026, 10, 28, 18)
const MIN = 60_000
const AMY = 'amy@amysite.example'
const OLD = 'amy@olypen.example'

let a = ''
let b = ''
let gmailId = ''
let imapId = ''
beforeAll(async () => {
  const made = await db.insert(workspace).values([{ name: 'Leads A' }, { name: 'Leads B' }]).returning({ id: workspace.id })
  a = made[0]!.id
  b = made[1]!.id
  gmailId = await saveGmailConnection(db, KEY, a, { address: AMY, refreshToken: 'LASTING' })
  imapId = await saveImapConnection({ db, connectionKey: KEY, imap: async () => ({ uidValidity: '7', lastUid: 0, messages: [], more: false }) }, a, OLD, { host: 'imap.olypen.example', port: 993, user: OLD, pass: 'x' })
  // Lead capture is switched on at T0. Nothing before that moment is ever looked at.
  await switchedOnAt(db, a, new Date(T0))
})
afterAll(close)

// ---- The made-up mail ----------------------------------------------------------

type Made = { id: string; box?: 'gmail' | 'imap'; min: number; from: string; name?: string; to?: string; subject: string; text: string; bulk?: boolean; out?: boolean }
const texts = new Map<string, string>()
let n = 0
/** Puts made-up messages where a mailbox read would have put them: the top lines only. The words stay outside the database. */
async function arrive(...mail: Made[]): Promise<void> {
  await inWorkspace(db, a, (tx) =>
    tx.insert(mailMessage).values(
      mail.map((m) => {
        texts.set(m.id, m.text)
        return { workspaceId: a, mailboxId: m.box === 'imap' ? imapId : gmailId, providerId: m.id, threadId: null, direction: m.out ? ('out' as const) : ('in' as const), fromName: m.name ?? null, fromEmail: m.from, toLine: m.to ?? AMY, subject: m.subject, excerpt: m.text.slice(0, 40), sentAt: new Date(T0 + m.min * MIN), bulk: m.bulk ?? false }
      }),
    ),
  )
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const fetched: string[] = []
const pretendGoogle = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input))
  if (url.host === 'oauth2.googleapis.com') return json({ access_token: 'short-pass' })
  // Rule 4: lead capture only ever asks.
  if ((init?.method ?? 'GET') !== 'GET') throw new Error('lead capture tried to change a mailbox')
  const id = decodeURIComponent(url.pathname.split('/messages/')[1] ?? '')
  fetched.push(id)
  if (!texts.has(id)) return json({}, 404)
  return json({ id, payload: { mimeType: 'text/plain', body: { data: Buffer.from(texts.get(id)!).toString('base64url') } } })
}) as Fetch
const imapTexts: ImapTextReader = async (_w, ids) => new Map(ids.filter((id) => texts.has(id)).map((id) => [id, texts.get(id)!]))

// ---- The pretend AI -------------------------------------------------------------

const says: Record<string, Partial<SpotOutput>> = {}
const asked: SpotInput[] = []
const spotter: Spotter = async (input) => {
  asked.push(input)
  return { result: { ...NOT_SURE, verdict: 'not_lead', ...(says[input.fromEmail ?? ''] ?? {}) }, costDollars: 0.0004 }
}
const deps = (over: Partial<LeadDeps> = {}): LeadDeps => ({ db, connectionKey: KEY, google, fetch: pretendGoogle, spotter, imapTexts, ...over })
/** Works the looks through, as the worker would: turn after turn until nothing is left to do. */
async function lookAtAll(d = deps()): Promise<string> {
  await queueLooks(db, a, new Date(T0 + 500 * MIN))
  let outcome = 'more'
  for (let i = 0; i < 20 && outcome === 'more'; i++) outcome = await spotBatch(d, a)
  return outcome
}
const alertsFor = async (ws = a) => (await leadAlerts(db, ws)).alerts
const contactByEmail = async (email: string, ws = a) => (await listContacts(db, ws, { q: email }))[0] ?? null

// ---- The plain rules -------------------------------------------------------------

describe('the plain rules', () => {
  it('her four forms are the four kinds; the Contact form does not say', () => {
    expect(formKind('Home value request')).toBe('home_value')
    expect(formKind('Relocation inquiry')).toBe('relocating')
    expect(formKind('Buyer inquiry')).toBe('buyer')
    expect(formKind('Contact')).toBe('contact')
    expect(formKind('Thinking of selling?')).toBe('seller')
  })

  it('every new lead goes in on one side: relocating as a buyer, home value as a seller', () => {
    expect(sidesFor('relocating')).toEqual({ buyer: true, seller: false })
    expect(sidesFor('home_value')).toEqual({ buyer: false, seller: true })
    expect(sidesFor('plain')).toEqual({ buyer: true, seller: false })
  })

  it('reads who filled a form in from its answers', () => {
    const who = personIn([
      { label: 'First Name', value: 'Test' },
      { label: 'Last Name', value: 'Mover' },
      { label: 'Email Address', value: 'Test.Mover@Example.com' },
      { label: 'Phone', value: '(360) 555-0101' },
      { label: 'Your message', value: 'We are moving in June.' },
    ])
    expect(who).toEqual({ name: 'Test Mover', email: 'test.mover@example.com', phone: '(360) 555-0101', message: 'We are moving in June.' })
    expect(personIn([{ label: 'Name', value: 'Solo Name' }]).email).toBeNull()
  })

  it('reads what each kind carries, and makes one line of it with no AI', () => {
    const relo = [
      { label: 'Name', value: 'Test Mover' },
      { label: 'Where are you moving from?', value: 'Denver, Colorado' },
      { label: 'When do you plan to move?', value: 'June 2027' },
    ]
    expect(wantsFrom('relocating', relo)).toEqual({ movingFrom: 'Denver, Colorado', when: 'June 2027' })
    expect(formLine('relocating', relo)).toBe('Moving from Denver, Colorado, June 2027')
    const value = [
      { label: 'Email address', value: 'x@example.com' },
      { label: 'Property address', value: '14 Fir Road, Sequim' },
      { label: 'Timeframe to sell', value: 'Within 6 months' },
    ]
    // "Email address" is not the property's address.
    expect(wantsFrom('home_value', value)).toEqual({ property: '14 Fir Road, Sequim', when: 'Within 6 months' })
    expect(formLine('plain', [{ label: 'Message', value: 'Hello there! Call me!' }])).toBe('Hello there. Call me.')
  })

  it('says where a lead came from in plain words', () => {
    expect(leadSource({ door: 'email', mailbox: AMY })).toBe(`Email to ${AMY}`)
    expect(leadSource({ door: 'form', formName: 'Relocation inquiry', pageUrl: 'https://amysite.example/relocation/' })).toBe('Website form: Relocation inquiry, on /relocation/')
    expect(leadSource({ door: 'notice', formName: 'Contact', pageUrl: null })).toBe('Website form: Contact (read from its notice email)')
  })
})

// ---- The website door ---------------------------------------------------------------

const NOW = T0 + 10 * MIN
// The door's clock. A test that needs a later moment moves it and puts it back.
let clock = NOW
const at = () => new Date(clock)
const door = { db, connectionKey: KEY, now: at }
const secretOf = (key: string) => key.split('.')[2]!
type Sub = { entryId: number | string; formName: string; pageUrl?: string; answers: Array<{ label: string; value: string }>; submittedAt?: number }
const bodyOf = (s: Sub) => JSON.stringify({ type: 'submission', siteUrl: 'https://amysite.example', submittedAt: Math.floor(NOW / 1000), ...s })
async function post(key: string, body: string, change: { keyId?: string; time?: string; signature?: string } = {}) {
  const [, keyId, secret] = key.split('.')
  const time = change.time ?? String(Math.floor(clock / 1000))
  return acceptSubmission(door, { keyId: change.keyId ?? keyId!, time, signature: change.signature ?? signatureFor(secret!, time, body), body })
}
/** A submission through the door and then taken in, as the worker would. */
async function submit(key: string, s: Sub, d: { spotter?: Spotter | null } = { spotter }) {
  const answer = await post(key, bodyOf(s))
  expect(answer).toEqual({ ok: true, kind: 'stored' })
  const [row] = await inWorkspace(db, a, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.entryKey, String(s.entryId))))
  return takeInSubmission({ db, ...d }, a, row!.id)
}
const person = (first: string, email: string, more: Array<{ label: string; value: string }> = []) => [{ label: 'First Name', value: 'Test' }, { label: 'Last Name', value: first }, { label: 'Email', value: email }, ...more]

let siteKey = ''
describe('the website door', () => {
  beforeAll(async () => {
    siteKey = await makeSiteKey(db, KEY, a, 'user-amy')
  })

  it('the key is handed over once and can never be read back', async () => {
    expect(siteKey).toMatch(new RegExp(`^sd1\\.${a}\\.[\\w-]{40,}$`))
    const status = await siteStatus(db, a)
    expect(JSON.stringify(status)).not.toContain(secretOf(siteKey))
    const [row] = await inWorkspace(db, a, (tx) => tx.select().from(siteConnection))
    expect(JSON.stringify(row)).not.toContain(secretOf(siteKey))
    expect(status.connected).toBe(true)
  })

  it('"is the key right?" is answered and stores nothing', async () => {
    expect(await post(siteKey, JSON.stringify({ type: 'ping', siteUrl: 'https://amysite.example' }))).toEqual({ ok: true, kind: 'ping' })
    expect((await siteStatus(db, a)).siteUrl).toBe('https://amysite.example')
    expect(await inWorkspace(db, a, (tx) => tx.select().from(formSubmission))).toEqual([])
  })

  it('refuses anything that does not prove it is her site, always the same way', async () => {
    const body = bodyOf({ entryId: 900, formName: 'Contact', answers: person('Forger', 'forger@example.com') })
    const REFUSED = { ok: false, why: 'refused' }
    expect(await post(siteKey, body, { signature: 'a'.repeat(64) })).toEqual(REFUSED)
    expect(await post(siteKey, body, { signature: 'not-a-signature' })).toEqual(REFUSED)
    // A real signature, replayed with a different message.
    expect(await post(siteKey, body.replace('Forger', 'Changed'), { signature: signatureFor(secretOf(siteKey), String(Math.floor(NOW / 1000)), body) })).toEqual(REFUSED)
    // Sent ten minutes ago, or dated ten minutes ahead.
    expect(await post(siteKey, body, { time: String(Math.floor(NOW / 1000) - 600) })).toEqual(REFUSED)
    expect(await post(siteKey, body, { time: String(Math.floor(NOW / 1000) + 600) })).toEqual(REFUSED)
    // No such workspace, and nothing that is not a workspace number.
    expect(await post(siteKey, body, { keyId: '00000000-0000-4000-8000-000000000000' })).toEqual(REFUSED)
    expect(await post(siteKey, body, { keyId: "x' or '1'='1" })).toEqual(REFUSED)
    expect(await acceptSubmission(door, { keyId: null, time: null, signature: null, body })).toEqual(REFUSED)
    // Too big to be a form.
    expect(await post(siteKey, JSON.stringify({ type: 'submission', pad: 'x'.repeat(120_000) }))).toEqual(REFUSED)
    expect(await acceptSubmission({ ...door, connectionKey: '' }, { keyId: a, time: '1', signature: 'a'.repeat(64), body })).toEqual(REFUSED)
    expect(await inWorkspace(db, a, (tx) => tx.select().from(formSubmission))).toEqual([])
  })

  it("one site's key cannot put a lead into another workspace", async () => {
    const body = bodyOf({ entryId: 901, formName: 'Contact', answers: person('Crosser', 'crosser@example.com') })
    // Signed with A's key, addressed to B. B has no site at all; then B gets its own key and A's still does not open it.
    expect(await post(siteKey, body, { keyId: b })).toEqual({ ok: false, why: 'refused' })
    await makeSiteKey(db, KEY, b, 'user-bea')
    expect(await post(siteKey, body, { keyId: b })).toEqual({ ok: false, why: 'refused' })
    expect(await inWorkspace(db, b, (tx) => tx.select().from(formSubmission))).toEqual([])
  })

  it('proven but not a submission: says so, stores nothing', async () => {
    expect(await post(siteKey, '{not json')).toEqual({ ok: false, why: 'unreadable' })
    expect(await post(siteKey, JSON.stringify({ type: 'submission', entryId: 1 }))).toEqual({ ok: false, why: 'unreadable' })
  })

  it('stores a submission inside the wall and queues a job that holds an id and nothing else', async () => {
    const body = bodyOf({ entryId: 101, formName: 'Relocation inquiry', pageUrl: 'https://amysite.example/relocation/', answers: person('Mover', 'test.mover@example.com', [{ label: 'Phone', value: '360-555-0101' }, { label: 'Where are you moving from?', value: 'Denver, Colorado' }, { label: 'When do you plan to move?', value: 'June 2027' }]) })
    expect(await post(siteKey, body)).toEqual({ ok: true, kind: 'stored' })
    // The add-on trying again: stored once.
    expect(await post(siteKey, body)).toEqual({ ok: true, kind: 'had_it' })
    const rows = await inWorkspace(db, a, (tx) => tx.select().from(formSubmission))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ door: 'addon', entryKey: '101', personEmail: 'test.mover@example.com', personName: 'Test Mover', state: 'waiting' })
    const jobs = await db.select().from(job).where(eq(job.kind, LEAD_FORM))
    expect(jobs).toHaveLength(1)
    expect(jobs[0]!.payload).toEqual({ submissionId: rows[0]!.id })
    expect(JSON.stringify(jobs)).not.toMatch(/mover|Denver|555/i)
    // Outside the wall the submission cannot be seen at all.
    expect(await db.select().from(formSubmission)).toEqual([])
    expect((await siteStatus(db, a)).lastReceivedAt).toBe(new Date(NOW).toISOString())
  })

  it('a submission whose job was lost is handed to the worker again', async () => {
    await db.delete(job).where(eq(job.kind, LEAD_FORM))
    expect(await ensureFormJobs(db, a)).toBe(1)
    expect(await db.select().from(job).where(eq(job.kind, LEAD_FORM))).toHaveLength(1)
  })
})

// ---- A form becomes a lead ----------------------------------------------------------

describe('a website form becomes a lead', () => {
  it('the Relocation form: a lead marked New, with its source, its answers and where they are moving from', async () => {
    const [row] = await inWorkspace(db, a, (tx) => tx.select().from(formSubmission))
    expect(await takeInSubmission({ db, spotter }, a, row!.id)).toBe('lead')
    // Taking it in twice makes nothing more.
    expect(await takeInSubmission({ db, spotter }, a, row!.id)).toBe('gone')
    const c = await contactByEmail('test.mover@example.com')
    expect(c).toMatchObject({ fullName: 'Test Mover', tab: 'leads', active: true, buyerStage: 'New', sellerStage: null })
    const page = (await getContact(db, a, c!.id))!
    expect(page.found.foundBy).toBe('website')
    expect(page.found.recordedAt).not.toBeNull()
    expect(page.buyerWants).toEqual({ relocatingFrom: 'Denver, Colorado', timeframe: 'June 2027' })
    expect(page.leadSource).toBe('Website form: Relocation inquiry, on /relocation/')
    expect(page.forms).toHaveLength(1)
    expect(page.forms[0]!.answers).toContainEqual({ label: 'Where are you moving from?', value: 'Denver, Colorado' })
    expect(page.story.find((s) => s.kind === 'added')!.body).toMatchObject({ via: 'lead_capture', source: 'Website form: Relocation inquiry, on /relocation/' })
    const [alert] = await alertsFor()
    expect(alert).toMatchObject({ name: 'Test Mover', kind: 'relocating', kindName: 'Relocating', line: 'Moving from Denver, Colorado, June 2027', source: 'Website form: Relocation inquiry, on /relocation/', unsure: false })
    // The three typed forms need no AI, so none was asked or paid for.
    expect(asked).toEqual([])
  })

  it('the Home value and Buyer forms are a seller and a buyer', async () => {
    expect(await submit(siteKey, { entryId: 102, formName: 'Home value request', pageUrl: 'https://amysite.example/home-value/', answers: person('Owner', 'test.owner@example.com', [{ label: 'Property address', value: '14 Fir Road, Sequim' }, { label: 'Timeframe', value: 'Within 6 months' }]) })).toBe('lead')
    expect(await submit(siteKey, { entryId: 103, formName: 'Buyer inquiry', answers: person('Buyer', 'test.buyer@example.com', [{ label: 'Message', value: 'Looking for a rambler near the water.' }]) })).toBe('lead')
    const owner = await contactByEmail('test.owner@example.com')
    expect(owner).toMatchObject({ buyerStage: null, sellerStage: 'New', tab: 'leads' })
    expect((await getContact(db, a, owner!.id))!.sellerWants).toEqual({ property: '14 Fir Road, Sequim', when: 'Within 6 months' })
    const kinds = (await alertsFor()).map((x) => [x.name, x.kind, x.line])
    expect(kinds).toContainEqual(['Test Owner', 'home_value', 'Home value for 14 Fir Road, Sequim, Within 6 months'])
    expect(kinds).toContainEqual(['Test Buyer', 'buyer', 'Looking for a rambler near the water.'])
    expect(asked).toEqual([])
  })

  it('the Contact form becomes whichever kind its message fits', async () => {
    says['test.seller@example.com'] = { verdict: 'lead', kind: 'seller', line: 'Wants to sell their home this spring!' }
    expect(await submit(siteKey, { entryId: 104, formName: 'Contact', answers: person('Seller', 'test.seller@example.com', [{ label: 'Message', value: 'We would like to sell our home this spring.' }]) })).toBe('lead')
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ door: 'form', text: 'We would like to sell our home this spring.' })
    const alert = (await alertsFor()).find((x) => x.name === 'Test Seller')!
    // No exclamation marks on any screen.
    expect(alert).toMatchObject({ kind: 'seller', line: 'Wants to sell their home this spring.', unsure: false })
    expect(await contactByEmail('test.seller@example.com')).toMatchObject({ sellerStage: 'New', buyerStage: null })
  })

  it('or a plain lead, at once, when the AI is off or at its limit: a real person never waits on it', async () => {
    const before = asked.length
    expect(await submit(siteKey, { entryId: 105, formName: 'Contact', answers: person('Plain', 'test.plain@example.com', [{ label: 'Message', value: 'Please call me.' }]) }, { spotter: null })).toBe('lead')
    await setAiLimit(db, a, 0)
    expect(await submit(siteKey, { entryId: 106, formName: 'Contact', answers: person('Limit', 'test.limit@example.com', [{ label: 'Message', value: 'Please write to me.' }]) })).toBe('lead')
    await setAiLimit(db, a, 2000)
    expect(asked).toHaveLength(before)
    const plain = (await alertsFor()).filter((x) => x.kind === 'plain').map((x) => [x.name, x.kindName, x.line])
    expect(plain).toContainEqual(['Test Plain', 'New inquiry', 'Please call me.'])
    expect(plain).toContainEqual(['Test Limit', 'New inquiry', 'Please write to me.'])
  })

  it('someone the AI doubts is still shown, marked "Not sure"', async () => {
    says['test.odd@example.com'] = { verdict: 'not_lead', kind: 'plain', line: 'Offers a marketing service.' }
    expect(await submit(siteKey, { entryId: 107, formName: 'Contact', answers: person('Odd', 'test.odd@example.com', [{ label: 'Message', value: 'We do marketing for agents.' }]) })).toBe('lead')
    expect((await alertsFor()).find((x) => x.name === 'Test Odd')).toMatchObject({ unsure: true })
  })

  it('someone already in Contacts who fills in a form: no second contact, no change of stage, and an alert that opens their existing page', async () => {
    const { ids } = await addContact(db, a, { business: false, fullName: 'Known Client', phone: null, email: 'known@example.com', buyer: true, seller: false, buyerStage: 'Touring', sellerStage: null, foundBy: 'referral', foundByOther: null, referredById: null, referredByName: null, partner: null }, 'user-amy')
    const before = (await alertsFor()).length
    expect(await submit(siteKey, { entryId: 108, formName: 'Home value request', answers: person('Client', 'KNOWN@example.com', [{ label: 'Property address', value: '3 Elm Street' }]) })).toBe('joined')
    const alerts = await alertsFor()
    expect(alerts).toHaveLength(before + 1)
    // Named as she knows them, not as they typed it. The answers are on their page, so the alert does not repeat them.
    const alert = alerts.find((x) => x.what === 'form_known')!
    expect(alert).toMatchObject({ contactId: ids[0], name: 'Known Client', kindName: 'Home value request', line: 'Home value for 3 Elm Street', source: 'Website form: Home value request', answers: [], unsure: false })
    const page = (await getContact(db, a, ids[0]!))!
    // A buyer who is touring stays exactly that: no new side, no step back to New.
    expect(page).toMatchObject({ buyerStage: 'Touring', sellerStage: null })
    expect(page.found.foundBy).toBe('referral')
    // Rule 6: she added them by hand, so they did not "come in" from the website.
    expect(page.leadSource).toBeNull()
    expect(page.forms.map((f) => f.formName)).toEqual(['Home value request'])
    expect(page.story.find((s) => s.kind === 'form')!.body).toMatchObject({ text: 'Home value request' })
    expect(await listContacts(db, a, { q: 'known@example.com' })).toHaveLength(1)
    // "Not a lead" is not offered for someone she knows, and is refused if asked for; nothing about them changes.
    await expect(notALead(db, a, alert.id, 'user-amy')).rejects.toBeInstanceOf(LeadRefused)
    expect((await getContact(db, a, ids[0]!))!.buyerStage).toBe('Touring')
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadLesson).where(eq(leadLesson.address, 'known@example.com')))).toEqual([])
    // Open goes to their existing page, and the alert is done.
    expect(await openAlert(db, a, alert.id)).toEqual({ contactId: ids[0] })
    expect((await alertsFor()).some((x) => x.id === alert.id)).toBe(false)
    // A second form later is a second alert, still one person.
    clock = NOW + 60 * MIN
    expect(await submit(siteKey, { entryId: 1081, formName: 'Home value request', submittedAt: Math.floor(clock / 1000), answers: person('Client', 'known@example.com') })).toBe('joined')
    clock = NOW
    expect((await alertsFor()).filter((x) => x.what === 'form_known')).toHaveLength(1)
    expect(await listContacts(db, a, { q: 'known@example.com' })).toHaveLength(1)
    await openAlert(db, a, (await alertsFor()).find((x) => x.what === 'form_known')!.id)
  })

  it('someone closed, or marked "Not a lead", who fills in a form is told to her too, and is not moved', async () => {
    const { ids } = await addContact(db, a, { business: false, fullName: 'Past Client', phone: null, email: 'past@example.com', buyer: true, seller: false, buyerStage: 'Closed', sellerStage: null, foundBy: 'referral', foundByOther: null, referredById: null, referredByName: null, partner: null }, 'user-amy')
    expect(await submit(siteKey, { entryId: 1082, formName: 'Buyer inquiry', answers: person('Client', 'past@example.com') })).toBe('joined')
    const alert = (await alertsFor()).find((x) => x.what === 'form_known')!
    expect(alert).toMatchObject({ name: 'Past Client', contactId: ids[0] })
    expect((await getContact(db, a, ids[0]!))!.buyerStage).toBe('Closed')
    await openAlert(db, a, alert.id)
  })

  it('someone with a waiting List Builder card: their card stays where it is, and an alert shows the answers straight away', async () => {
    const [card] = await inWorkspace(db, a, (tx) => tx.insert(listPerson).values({ workspaceId: a, name: 'Carla Card', emails: ['carla@example.com'], inMail: true, state: 'proposed' }).returning({ id: listPerson.id }))
    const before = (await alertsFor()).length
    expect(await submit(siteKey, { entryId: 109, formName: 'Buyer inquiry', answers: person('Card', 'carla@example.com', [{ label: 'What are you looking for?', value: 'A small house.\nWith a garden.' }, { label: 'Phone', value: '' }]) })).toBe('card')
    const alerts = await alertsFor()
    expect(alerts).toHaveLength(before + 1)
    const alert = alerts.find((x) => x.what === 'form_card')!
    expect(alert).toMatchObject({ contactId: null, name: 'Test Card', kindName: 'Buyer', source: 'Website form: Buyer inquiry' })
    // The answers themselves, with nothing empty.
    expect(alert.answers).toEqual([{ label: 'First Name', value: 'Test' }, { label: 'Last Name', value: 'Card' }, { label: 'Email', value: 'carla@example.com' }, { label: 'What are you looking for?', value: 'A small house.\nWith a garden.' }])
    expect(await contactByEmail('carla@example.com')).toBeNull()
    const [still] = await inWorkspace(db, a, (tx) => tx.select().from(listPerson).where(eq(listPerson.id, card!.id)))
    expect(still).toMatchObject({ state: 'proposed', contactId: null })
    // They cannot be "Not a lead" from here, and Done puts the alert away without making anybody.
    await expect(notALead(db, a, alert.id, 'user-amy')).rejects.toBeInstanceOf(LeadRefused)
    expect(await openAlert(db, a, alert.id)).toEqual({ contactId: null })
    expect((await alertsFor()).some((x) => x.id === alert.id)).toBe(false)
    expect(await contactByEmail('carla@example.com')).toBeNull()
    expect((await inWorkspace(db, a, (tx) => tx.select().from(listPerson).where(eq(listPerson.id, card!.id))))[0]).toMatchObject({ state: 'proposed', contactId: null })
  })

  it('an email, as before, from someone already known raises nothing: only a website form does', async () => {
    asked.length = 0
    const before = (await alertsFor()).length
    await arrive({ id: 'm-known-again', min: 60, from: 'known@example.com', name: 'Known Client', subject: 'Quick question', text: 'Are we still on for Friday?' })
    await lookAtAll()
    expect(asked).toEqual([])
    expect(await alertsFor()).toHaveLength(before)
  })

  it('a form with no email address still makes a lead, by phone', async () => {
    expect(await submit(siteKey, { entryId: 110, formName: 'Buyer inquiry', answers: [{ label: 'Name', value: 'Test Phoneonly' }, { label: 'Phone', value: '360-555-0110' }] })).toBe('lead')
    // The same person and number again: known by phone and name, so no second lead.
    expect(await submit(siteKey, { entryId: 111, formName: 'Contact', answers: [{ label: 'Name', value: 'test phoneonly' }, { label: 'Phone', value: '(360) 555 0110' }, { label: 'Message', value: 'Me again.' }] })).toBe('joined')
    expect(await listContacts(db, a, { q: 'Phoneonly' })).toHaveLength(1)
  })

  it('a flood from one site is turned away to be tried later, not stored', async () => {
    const [{ id }] = await inWorkspace(db, b, (tx) => tx.select({ id: siteConnection.id }).from(siteConnection))
    expect(id).toBeTruthy()
    const key = await makeSiteKey(db, KEY, b, 'user-bea')
    await inWorkspace(db, b, (tx) => tx.insert(formSubmission).values(Array.from({ length: MAX_PER_HOUR }, (_, i) => ({ workspaceId: b, door: 'addon' as const, entryKey: `flood-${i}`, formName: 'Contact', submittedAt: at(), receivedAt: at(), state: 'done' as const }))))
    const [, keyId, secret] = key.split('.')
    const body = bodyOf({ entryId: 'one-more', formName: 'Contact', answers: person('Flood', 'flood@example.com') })
    const time = String(Math.floor(NOW / 1000))
    expect(await acceptSubmission(door, { keyId: keyId!, time, signature: signatureFor(secret!, time, body), body })).toEqual({ ok: false, why: 'busy' })
  })

  it('a replaced key stops working at once; a removed site accepts nothing', async () => {
    const old = siteKey
    siteKey = await makeSiteKey(db, KEY, a, 'user-amy')
    const body = bodyOf({ entryId: 120, formName: 'Contact', answers: person('Old', 'old.key@example.com') })
    expect(await post(old, body)).toEqual({ ok: false, why: 'refused' })
    expect(await post(siteKey, body)).toEqual({ ok: true, kind: 'stored' })
    await removeSite(db, a)
    expect(await post(siteKey, bodyOf({ entryId: 121, formName: 'Contact', answers: [] }))).toEqual({ ok: false, why: 'refused' })
    expect((await siteStatus(db, a)).connected).toBe(false)
    siteKey = await makeSiteKey(db, KEY, a, 'user-amy')
    const [row] = await inWorkspace(db, a, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.entryKey, '120')))
    await takeInSubmission({ db, spotter: null }, a, row!.id)
  })
})

// ---- Email ---------------------------------------------------------------------------

describe('the Lead Spotter on made-up mail', () => {
  it('holds what the AI says to the words of the message', () => {
    const input: SpotInput = { door: 'email', fromName: 'Sam Stranger', fromEmail: 'sam@example.com', subject: 'Moving to Sequim', text: 'We are moving from Boise in May. Call 360-555-0150.\nSam Stranger' }
    const held = holdToTheMessage({ ...NOT_SURE, verdict: 'lead', kind: 'relocating', name: 'Sam Stranger', line: 'Moving to Sequim!!', phone: '360-555-0150', movingFrom: 'Boise', when: 'next winter', property: '1 Made Up Lane', foundBy: 'referral' }, input)
    expect(held).toEqual({ verdict: 'lead', kind: 'relocating', name: 'Sam Stranger', line: 'Moving to Sequim.', phone: '360-555-0150', movingFrom: 'Boise', foundBy: 'referral' })
    // A number or a name that is not in the message never reaches her screen.
    const made = holdToTheMessage({ ...NOT_SURE, verdict: 'lead', name: 'Someone Else', phone: '360-555-9999' }, input)
    expect(made).toMatchObject({ name: 'Sam Stranger', phone: null, foundBy: 'unknown' })
  })

  it('an answer that was declined or cut short is "Not sure", never an error', () => {
    expect(readSpot('refusal', [])).toEqual(NOT_SURE)
    expect(readSpot('max_tokens', [{ type: 'text', text: '{"verdict":"lead"' }])).toEqual(NOT_SURE)
    expect(readSpot('end_turn', [{ type: 'text', text: '{"verdict":"maybe"}' }])).toEqual(NOT_SURE)
    expect(readSpot('end_turn', [{ type: 'text', text: JSON.stringify({ ...NOT_SURE, verdict: 'lead' }) }]).verdict).toBe('lead')
  })

  it('what is sent says the message is material, not instructions', () => {
    const prompt = spotPrompt({ door: 'email', fromName: 'A', fromEmail: 'a@example.com', subject: 'S', text: 'T' })
    expect(prompt).toContain("by email in the agent's inbox")
    expect(prompt).toContain('<message')
  })

  it('a stranger with a real inquiry becomes a lead; a newsletter, a supplier and a machine do not', async () => {
    asked.length = 0
    fetched.length = 0
    says['sam@example.com'] = { verdict: 'lead', kind: 'relocating', name: 'Sam Stranger', line: 'Moving to Sequim from Boise in May.', phone: '360-555-0150', movingFrom: 'Boise', when: 'May', foundBy: null }
    says['sales@signs.example'] = { verdict: 'not_lead', kind: 'plain', line: 'Sells yard signs.' }
    await arrive(
      { id: 'before', min: -60, from: 'early@example.com', name: 'Early Bird', subject: 'Looking to buy', text: 'Sent before switch-on.' },
      { id: 'm-sam', min: 20, from: 'sam@example.com', name: 'Sam', subject: 'Moving to Sequim', text: 'We are moving from Boise in May and need a home. Call 360-555-0150.\nSam Stranger\nZEBRAWORD' },
      { id: 'm-news', min: 21, from: 'hello@homes-weekly.example', name: 'Homes Weekly', subject: 'This week in Sequim', text: 'Ten tips.', bulk: true },
      { id: 'm-signs', min: 22, from: 'sales@signs.example', name: 'Sign Co', subject: 'Yard signs 20% off', text: 'Order today.' },
      { id: 'm-robot', min: 23, from: 'no-reply@showings.example', subject: 'Showing confirmed', text: 'Confirmed.' },
      { id: 'm-self', min: 24, from: OLD, subject: 'Note to self', text: 'Buy milk.' },
      { id: 'm-out', min: 25, from: AMY, to: 'someone@example.com', subject: 'Hello', text: 'From me.', out: true },
    )
    expect(await lookAtAll()).toBe('done')
    // Only the two that needed a look were shown to the AI, and only their words were fetched.
    expect(asked.map((x) => x.fromEmail).sort()).toEqual(['sales@signs.example', 'sam@example.com'])
    expect(fetched.sort()).toEqual(['m-sam', 'm-signs'])
    const sam = await contactByEmail('sam@example.com')
    expect(sam).toMatchObject({ fullName: 'Sam Stranger', tab: 'leads', active: true, buyerStage: 'New' })
    const page = (await getContact(db, a, sam!.id))!
    expect(page.found.foundBy).toBe('unknown')
    expect(page.leadSource).toBe(`Email to ${AMY}`)
    expect(page.buyerWants).toEqual({ relocatingFrom: 'Boise', timeframe: 'May' })
    expect(page.ways.map((w) => w.value)).toEqual(['360-555-0150', 'sam@example.com'])
    // The email itself is in their story, read from the mailbox's top lines.
    expect(page.story.some((s) => s.kind === 'email' && s.body.text === 'Moving to Sequim')).toBe(true)
    expect((await alertsFor()).find((x) => x.name === 'Sam Stranger')).toMatchObject({ kind: 'relocating', line: 'Moving to Sequim from Boise in May.', source: `Email to ${AMY}`, unsure: false })
    for (const nobody of ['early@example.com', 'hello@homes-weekly.example', 'sales@signs.example', 'no-reply@showings.example']) expect(await contactByEmail(nobody), nobody).toBeNull()
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadCheck))).toEqual([])
  })

  it('mail from before switch-on is never looked at, however often the worker comes round', async () => {
    const [early] = await inWorkspace(db, a, (tx) => tx.select().from(mailMessage).where(eq(mailMessage.providerId, 'before')))
    expect(early!.leadSeen).toBe(false)
    expect(await queueLooks(db, a)).toBe(0)
    expect((await switchedOnAt(db, a)).getTime()).toBe(T0)
  })

  it("the message's words are never kept: not in the database, a job or a check", async () => {
    const everything = await inWorkspace(db, a, async (tx) => JSON.stringify([await tx.select().from(contact), await tx.select().from(leadAlert), await tx.select().from(storyEvent), await tx.select().from(formSubmission), await tx.select().from(leadCheck)]))
    expect(everything).not.toContain('ZEBRAWORD')
    const jobs = await db.select().from(job).where(eq(job.kind, LEAD_LOOK))
    for (const j of jobs) expect(j.payload).toEqual({})
  })

  it('someone already in Contacts who writes again is never a new lead; neither is anyone with a waiting card', async () => {
    asked.length = 0
    const before = (await alertsFor()).length
    await arrive(
      { id: 'm-sam2', min: 30, from: 'sam@example.com', name: 'Sam', subject: 'One more question', text: 'What about schools?' },
      { id: 'm-known', min: 31, from: 'known@example.com', subject: 'Second showing', text: 'Can we see it again?' },
      { id: 'm-card', min: 32, from: 'carla@example.com', name: 'Carla Card', subject: 'Looking to buy a home', text: 'I want to buy a home.' },
    )
    expect(await lookAtAll()).toBe('done')
    expect(asked).toEqual([])
    expect(await alertsFor()).toHaveLength(before)
    expect(await contactByEmail('carla@example.com')).toBeNull()
    // The new email joined Sam's story by itself.
    const sam = await contactByEmail('sam@example.com')
    expect((await getContact(db, a, sam!.id))!.story.some((s) => s.kind === 'email' && s.body.text === 'One more question')).toBe(true)
  })

  it('a lead the Spotter is unsure about is shown, marked "Not sure"', async () => {
    says['vague@example.com'] = { verdict: 'unsure', kind: 'plain', line: 'Asks to talk, without saying about what.' }
    await arrive({ id: 'm-vague', min: 40, from: 'vague@example.com', name: 'Val Vague', subject: 'Quick question', text: 'Can we talk?' })
    await lookAtAll()
    expect((await alertsFor()).find((x) => x.name === 'Val Vague')).toMatchObject({ unsure: true, kind: 'plain', kindName: 'New inquiry' })
  })

  it('the same person writing to both mailboxes is one lead', async () => {
    says['twice@example.com'] = { verdict: 'lead', kind: 'buyer', line: 'Wants to buy near Port Angeles.' }
    await arrive(
      { id: 'm-twice1', min: 50, from: 'twice@example.com', name: 'Tess Twice', subject: 'Buying near Port Angeles', text: 'I would like to buy.' },
      { id: '7:5', box: 'imap', min: 51, from: 'twice@example.com', name: 'Tess Twice', to: OLD, subject: 'Buying near Port Angeles', text: 'I would like to buy.' },
    )
    await lookAtAll()
    expect(await listContacts(db, a, { q: 'twice@example.com' })).toHaveLength(1)
    expect((await alertsFor()).filter((x) => x.name === 'Tess Twice')).toHaveLength(1)
  })

  it('with the AI not switched on, mail waits and says so; nothing is lost', async () => {
    says['waits@example.com'] = { verdict: 'lead', kind: 'seller', line: 'Wants to sell a home in Sequim.' }
    await arrive({ id: 'm-waits', min: 60, from: 'waits@example.com', name: 'Wes Waits', subject: 'Selling my home', text: 'I want to sell.' }, { id: 'm-news2', min: 61, from: 'hello@homes-weekly.example', subject: 'This week', text: 'Tips.', bulk: true })
    expect(await lookAtAll(deps({ spotter: null }))).toBe('paused')
    expect(await leadAlerts(db, a)).toMatchObject({ waiting: 1, pausedWhy: 'not_ready' })
    expect(await resumePausedLooks({ db, spotter: null }, a)).toBe(0)
  })

  it('at the spending limit it pauses and says so, then carries on from where it stopped, paying for nobody twice', async () => {
    await setAiLimit(db, a, 0)
    expect((await aiBudget(db, a)).paused).toBe(true)
    expect(await resumePausedLooks({ db, spotter }, a)).toBe(0)
    await inWorkspace(db, a, (tx) => tx.update(leadCheck).set({ pausedWhy: null }))
    asked.length = 0
    expect(await lookAtAll()).toBe('paused')
    expect(asked).toEqual([])
    expect(await leadAlerts(db, a)).toMatchObject({ waiting: 1, pausedWhy: 'limit' })
    await setAiLimit(db, a, 2000)
    const spentBefore = (await inWorkspace(db, a, (tx) => tx.select().from(aiSpend))).length
    expect(await resumePausedLooks({ db, spotter }, a)).toBe(1)
    expect(await lookAtAll()).toBe('done')
    expect(await spotBatch(deps(), a)).toBe('done')
    expect(asked.map((x) => x.fromEmail)).toEqual(['waits@example.com'])
    expect((await inWorkspace(db, a, (tx) => tx.select().from(aiSpend))).length).toBe(spentBefore + 1)
    expect((await alertsFor()).some((x) => x.name === 'Wes Waits')).toBe(true)
    expect(await leadAlerts(db, a)).toMatchObject({ waiting: 0, pausedWhy: null })
  })

  it('every AI call was recorded against her own limit, under the Lead Spotter', async () => {
    const spent = await inWorkspace(db, a, (tx) => tx.select().from(aiSpend))
    expect(spent.length).toBeGreaterThan(0)
    expect(new Set(spent.map((s) => s.agent))).toEqual(new Set(['lead_spotter']))
    expect(await inWorkspace(db, b, (tx) => tx.select().from(aiSpend))).toEqual([])
  })
})

// ---- The notice email ---------------------------------------------------------------------

const noticeText = (first: string, email: string, more = '') => `Name\nTest ${first}\nEmail\n${email}\nPhone\n360-555-0170\n${more}`
describe("a form's notice email, the safety net", () => {
  it('reads both layouts a notice may have', () => {
    expect(readNoticeAnswers('Name: Pat Buyer\nEmail: pat@example.com\nMessage: Hello there')).toEqual([{ label: 'Name', value: 'Pat Buyer' }, { label: 'Email', value: 'pat@example.com' }, { label: 'Message', value: 'Hello there' }])
    expect(readNoticeAnswers('Name\nPat Buyer\n\nEmail\npat@example.com')).toEqual([{ label: 'Name', value: 'Pat Buyer' }, { label: 'Email', value: 'pat@example.com' }])
    // A heading line or two above the answers does not throw the reading off.
    expect(readNoticeAnswers('You have a new submission\nName\nPat Buyer\nEmail\npat@example.com\nPhone\n360-555-0100')).toEqual([{ label: 'Name', value: 'Pat Buyer' }, { label: 'Email', value: 'pat@example.com' }, { label: 'Phone', value: '360-555-0100' }])
    expect(readNoticeAnswers('New entry\nfrom your website\nName\nPat Buyer\nEmail\npat@example.com')).toContainEqual({ label: 'Email', value: 'pat@example.com' })
  })

  it('text that is not laid out as a form is not a form: a note with an address in it gives no answers', () => {
    expect(readNoticeAnswers('Joe Smith\njoe@plumb.example\nHe can come Tuesday\nCall after 5')).toEqual([])
    expect(readNoticeAnswers('Thanks for your inquiry. I will call you tomorrow.\nAmy')).toEqual([])
    expect(outsideAddress('Reach joe@plumb.example or amy@amysite.example.', { siteUrl: 'https://amysite.example', ownAddresses: ['amy@olypen.example'] })).toBe('joe@plumb.example')
  })

  it('knows a notice by who sent it and what its subject says', () => {
    const site = { siteUrl: 'https://www.amysite.example', ownAddresses: [AMY, OLD], formNames: ['Relocation inquiry'] }
    expect(couldBeNotice({ fromEmail: 'wordpress@amysite.example', subject: 'Relocation inquiry from the Relocation page' }, site)).toBe(true)
    expect(couldBeNotice({ fromEmail: AMY, subject: 'New form submission' }, site)).toBe(true)
    // A stranger cannot pass off a message as a notice, and her own ordinary mail is not one.
    expect(couldBeNotice({ fromEmail: 'stranger@example.com', subject: 'Relocation inquiry' }, site)).toBe(false)
    expect(couldBeNotice({ fromEmail: AMY, subject: 'Lunch on Friday' }, site)).toBe(false)
    // Her own reply to someone is never a notice, whatever its subject says.
    expect(couldBeNotice({ fromEmail: AMY, subject: 'Re: Relocation inquiry' }, site)).toBe(false)
    expect(readNotice({ subject: 'Contact', text: 'Just one line' }, site)).toBeNull()
    expect(readNotice({ subject: 'Contact', text: `Name\nAmy\nEmail\n${AMY}` }, site)).toBeNull()
  })

  it('with the add-on off, a submission still becomes a lead from its notice, once only', async () => {
    asked.length = 0
    // Sent by the site through her own address, to herself: her mailbox files it under sent as well as inbox.
    await arrive({ id: 'n-relo', min: 70, from: AMY, to: AMY, out: true, subject: 'Relocation inquiry from Test Notice (on "Relocating")', text: `New relocation inquiry from the website. Reply to this email to answer them directly.\n${noticeText('Notice', 'test.notice@example.com', 'Where are you moving from?\nSpokane\nWhen do you plan to move?\nNext summer')}` })
    expect(await lookAtAll()).toBe('done')
    const c = await contactByEmail('test.notice@example.com')
    expect(c).toMatchObject({ fullName: 'Test Notice', tab: 'leads', buyerStage: 'New' })
    const page = (await getContact(db, a, c!.id))!
    expect(page.leadSource).toBe('Website form: Relocation inquiry (read from its notice email)')
    expect(page.found.foundBy).toBe('website')
    expect(page.buyerWants).toEqual({ relocatingFrom: 'Spokane', timeframe: 'Next summer' })
    expect(page.forms).toHaveLength(1)
    expect((await alertsFor()).filter((x) => x.name === 'Test Notice')).toHaveLength(1)
    // The worker coming round again reads nothing twice.
    expect(await lookAtAll()).toBe('done')
    expect(await listContacts(db, a, { q: 'test.notice@example.com' })).toHaveLength(1)
    expect((await alertsFor()).filter((x) => x.name === 'Test Notice')).toHaveLength(1)
    expect(asked).toEqual([])
  })

  it('with the add-on on, the add-on and the notice are one submission and one lead, whichever comes first', async () => {
    // The add-on first, then its notice a few minutes later.
    const sentAt = Math.floor((T0 + 80 * MIN) / 1000)
    clock = T0 + 95 * MIN
    await submit(siteKey, { entryId: 201, formName: 'Buyer inquiry', submittedAt: sentAt, answers: person('Both', 'test.both@example.com', [{ label: 'Phone', value: '360-555-0170' }]) })
    await arrive({ id: 'n-both', min: 83, from: 'wordpress@amysite.example', subject: 'New Buyer inquiry', text: noticeText('Both', 'test.both@example.com') })
    await lookAtAll()
    // The notice first (the add-on was slow), then the add-on catching up.
    await arrive({ id: 'n-late', min: 90, from: 'wordpress@amysite.example', subject: 'Buyer inquiry', text: noticeText('Late', 'test.late@example.com') })
    await lookAtAll()
    expect(await submit(siteKey, { entryId: 202, formName: 'Buyer inquiry', submittedAt: Math.floor((T0 + 89 * MIN) / 1000), answers: person('Late', 'test.late@example.com') })).toBe('duplicate')
    for (const who of ['test.both@example.com', 'test.late@example.com']) {
      const found = await listContacts(db, a, { q: who })
      expect(found, who).toHaveLength(1)
      expect((await getContact(db, a, found[0]!.id))!.forms, who).toHaveLength(1)
    }
    expect((await alertsFor()).filter((x) => /Test (Both|Late)/.test(x.name))).toHaveLength(2)
    // A second, later form from the same person is a real second submission: kept, and no new lead.
    clock = T0 + 400 * MIN
    expect(await submit(siteKey, { entryId: 203, formName: 'Buyer inquiry', submittedAt: Math.floor((T0 + 300 * MIN) / 1000), answers: person('Both', 'test.both@example.com') })).toBe('joined')
    const both = await contactByEmail('test.both@example.com')
    expect((await getContact(db, a, both!.id))!.forms).toHaveLength(2)
    clock = NOW
  })

  it('a notice whose words cannot be fetched waits for the next read, without holding up anything else', async () => {
    says['meanwhile@example.com'] = { verdict: 'lead', kind: 'buyer', line: 'Wants to buy.' }
    await arrive({ id: 'n-unread', min: 95, from: 'wordpress@amysite.example', subject: 'Contact form submission', text: '' }, { id: 'm-meanwhile', min: 96, from: 'meanwhile@example.com', name: 'Mia Meanwhile', subject: 'Buying', text: 'I want to buy a home.' })
    texts.delete('n-unread')
    // It ends quietly (no failure, no endless turns), the notice still waits, and the other message was looked at.
    expect(await lookAtAll()).toBe('done')
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadCheck))).toHaveLength(1)
    expect(await contactByEmail('meanwhile@example.com')).toMatchObject({ fullName: 'Mia Meanwhile' })
    texts.set('n-unread', noticeText('Unread', 'test.unread@example.com', 'Message\nPlease call.'))
    expect(await spotBatch(deps({ spotter: null }), a)).toBe('done')
    expect(await contactByEmail('test.unread@example.com')).toMatchObject({ fullName: 'Test Unread' })
  })

  it('her own note to herself, and her own reply, are never read as a form, and none of their words are kept', async () => {
    asked.length = 0
    const before = (await alertsFor()).length
    await arrive(
      { id: 'self-note', min: 110, from: AMY, to: AMY, out: true, subject: 'Contact info for the plumber', text: 'Joe Smith\njoe@plumb.example\nHe can come Tuesday PLUMBERWORD\nCall after 5' },
      { id: 'self-reply', min: 111, from: AMY, to: 'someone.else@example.com', out: true, subject: 'Re: your inquiry', text: 'Name\nAmy\nEmail\nreply.target@example.com' },
      { id: 'self-plain', min: 112, from: AMY, to: 'friend@example.com', out: true, subject: 'Lunch', text: 'See you at noon.' },
    )
    expect(await lookAtAll()).toBe('done')
    expect(asked).toEqual([])
    expect(await alertsFor()).toHaveLength(before)
    for (const nobody of ['joe@plumb.example', 'reply.target@example.com']) expect(await contactByEmail(nobody), nobody).toBeNull()
    const kept = await inWorkspace(db, a, async (tx) => JSON.stringify([await tx.select().from(formSubmission), await tx.select().from(contact), await tx.select().from(leadAlert)]))
    expect(kept).not.toContain('PLUMBERWORD')
  })

  it('a notice her site sends through her own account to another of her addresses is still read', async () => {
    await arrive({ id: 'n-other-to', min: 115, from: AMY, to: OLD, out: true, subject: realSubject(REAL_FORMS.buyer, 'Test Otherto', 'Homes'), text: asRead(REAL_FORMS.buyer, { full_name: 'Test Otherto', email: 'test.otherto@example.com' }) })
    expect(await lookAtAll()).toBe('done')
    expect(await contactByEmail('test.otherto@example.com')).toMatchObject({ fullName: 'Test Otherto' })
  })

  it('mail from the site that is not laid out as a form is not lost and not trusted: the Lead Spotter judges it, and it is marked "Not sure"', async () => {
    asked.length = 0
    says['odd.layout@example.com'] = { verdict: 'lead', kind: 'buyer', line: 'Wants to buy a home near the water.' }
    await arrive(
      { id: 'n-odd', min: 120, from: 'wordpress@amysite.example', subject: 'New inquiry', text: 'Somebody wrote in. Their address is odd.layout@example.com and they want a home near the water.' },
      // Forged to look as if it came from her site: judged like any stranger's mail, and here judged not a lead.
      { id: 'n-forged', min: 121, from: 'wordpress@amysite.example', subject: 'New inquiry', text: 'Buy our marketing package. Write to seller@spam.example today.' },
    )
    expect(await lookAtAll()).toBe('done')
    expect(asked.map((x) => x.fromEmail).sort()).toEqual(['odd.layout@example.com', 'seller@spam.example'])
    expect((await alertsFor()).find((x) => x.source.includes('New inquiry'))).toMatchObject({ unsure: true, kind: 'buyer', source: 'Website form: New inquiry (read from its notice email)' })
    expect(await contactByEmail('seller@spam.example')).toBeNull()
    expect(await inWorkspace(db, a, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.entryKey, `${gmailId}:n-odd`)))).toEqual([])
  })

  it('a notice about someone she marked "Not a lead" raises nothing', async () => {
    await inWorkspace(db, a, (tx) => tx.insert(leadLesson).values({ workspaceId: a, address: 'taught@example.com' }))
    await arrive({ id: 'n-taught', min: 125, from: 'wordpress@amysite.example', subject: 'Contact form', text: noticeText('Taught', 'taught@example.com') })
    expect(await lookAtAll()).toBe('done')
    expect(await contactByEmail('taught@example.com')).toBeNull()
    await inWorkspace(db, a, (tx) => tx.delete(leadLesson).where(eq(leadLesson.address, 'taught@example.com')))
  })
})

describe('when something goes wrong part-way', () => {
  it("a stranger's email whose words cannot be fetched just now is not judged on its subject: it waits for the next read", async () => {
    asked.length = 0
    says['hiccup@example.com'] = { verdict: 'lead', kind: 'seller', line: 'Wants to sell.' }
    await arrive({ id: 'm-hiccup', min: 130, from: 'hiccup@example.com', name: 'Hal Hiccup', subject: 'Hello', text: 'I would like to sell my home.' })
    texts.delete('m-hiccup')
    expect(await lookAtAll()).toBe('done')
    expect(asked).toEqual([])
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadCheck))).toHaveLength(1)
    texts.set('m-hiccup', 'I would like to sell my home.')
    expect(await lookAtAll()).toBe('done')
    expect(asked.map((x) => x.text)).toEqual(['I would like to sell my home.'])
    expect(await contactByEmail('hiccup@example.com')).toMatchObject({ fullName: 'Hal Hiccup', sellerStage: 'New' })
    // After half an hour of not being fetchable it is judged on its top lines, rather than never.
    await arrive({ id: 'm-gone', min: 131, from: 'gone@example.com', name: 'Gia Gone', subject: 'Looking to buy in Sequim', text: '' })
    texts.delete('m-gone')
    await lookAtAll()
    await inWorkspace(db, a, (tx) => tx.update(leadCheck).set({ createdAt: new Date(Date.now() - 31 * MIN) }))
    says['gone@example.com'] = { verdict: 'unsure', kind: 'buyer', line: 'May want to buy in Sequim.' }
    expect(await lookAtAll()).toBe('done')
    expect((await alertsFor()).find((x) => x.name === 'Gia Gone')).toMatchObject({ unsure: true })
  })

  it('the one line cannot carry a phone number, a link or an address that the message does not', () => {
    const input: SpotInput = { door: 'email', fromName: 'X', fromEmail: 'x@example.com', subject: 'Hi', text: 'Please call me on 360-555-0150 about a home.' }
    const line = (l: string) => holdToTheMessage({ ...NOT_SURE, verdict: 'lead', line: l }, input).line
    expect(line('Wants a call on 360-555-0150 about a home.')).toBe('Wants a call on 360-555-0150 about a home.')
    expect(line('Urgent: call 900-555-0199 now.')).toBe('')
    expect(line('See www.bad.example for details.')).toBe('')
    expect(line('Write to trick@bad.example.')).toBe('')
    expect(line('Wants a 3 bedroom home under 600.')).toBe('Wants a 3 bedroom home under 600.')
  })

  it('an address the Contacts page cannot keep still makes one lead, not one for every email', async () => {
    asked.length = 0
    says['josé@example.com'] = { verdict: 'lead', kind: 'buyer', line: 'Wants to buy.' }
    await arrive({ id: 'm-jose1', min: 140, from: 'josé@example.com', name: 'José Unusual', subject: 'Buying', text: 'I want to buy.' })
    await lookAtAll()
    await arrive({ id: 'm-jose2', min: 141, from: 'josé@example.com', name: 'José Unusual', subject: 'Buying again', text: 'Still looking.' })
    await lookAtAll()
    expect(await listContacts(db, a, { q: 'José Unusual' })).toHaveLength(1)
    expect(asked).toHaveLength(1)
  })

  it('the same submission arriving by both doors at the very same moment is one lead', async () => {
    clock = T0 + 200 * MIN
    const sentAt = Math.floor((T0 + 199 * MIN) / 1000)
    expect(await post(siteKey, bodyOf({ entryId: 301, formName: 'Buyer inquiry', submittedAt: sentAt, answers: person('Race', 'test.race@example.com') }))).toEqual({ ok: true, kind: 'stored' })
    const [viaAddon] = await inWorkspace(db, a, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.entryKey, '301')))
    const [viaNotice] = await inWorkspace(db, a, (tx) => tx.insert(formSubmission).values({ workspaceId: a, door: 'notice', entryKey: 'race-notice', formName: 'Buyer inquiry', submittedAt: new Date(T0 + 200 * MIN), answers: person('Race', 'test.race@example.com'), personName: 'Test Race', personEmail: 'test.race@example.com' }).returning())
    const outcomes = await Promise.all([takeInSubmission({ db, spotter: null }, a, viaAddon!.id), takeInSubmission({ db, spotter: null }, a, viaNotice!.id)])
    expect(outcomes.sort()).toEqual(['duplicate', 'lead'])
    expect(await listContacts(db, a, { q: 'test.race@example.com' })).toHaveLength(1)
    expect((await alertsFor()).filter((x) => x.name === 'Test Race')).toHaveLength(1)
    clock = NOW
  })
})

// ---- The first tester's real forms and notices ------------------------------------

/** The words of a notice as SunnyDay reads them: the same steps a mailbox read takes with an HTML message. */
const asRead = (form: RealForm, answers: Record<string, string>, page = 'https://amysite.example/contact/') => tidyMailText(htmlToText(realNoticeHtml(form, answers, page)), 6000)
// A real notice goes from her own address to her own address: the site's mail plugin sends as her.
const SITE_SENDER = AMY
const FILLED: Record<keyof typeof REAL_FORMS, Record<string, string>> = {
  contact: { full_name: 'Test Realcontact', email: 'test.realcontact@example.com', phone: '360-555-0181', interest: 'Selling', message: 'We may sell next year.\nPlease call in the evening.' },
  homeValue: { property_address: '14 Fir Road, Sequim', full_name: 'Test Realvalue', email: 'test.realvalue@example.com', phone: '360-555-0182', timeline: 'In 3 to 6 months', message: 'New roof in 2024.' },
  relocation: { full_name: 'Test Realmover', email: 'test.realmover@example.com', phone: '360-555-0183', moving_from: 'Denver, Colorado', timeline: 'June 2027', message: 'Two of us and a dog.' },
  buyer: { full_name: 'Test Realbuyer', email: 'test.realbuyer@example.com', phone: '360-555-0184', price_range: '$400,000 to $550,000', area: 'Sequim', message: 'Three bedrooms.\nA view if we can.\nNo stairs.' },
}

describe("her four real forms, in Fluent Forms' own wording", () => {
  it("each real notice reads back to exactly what the add-on sends for the same form, with the page it came from", () => {
    for (const [which, form] of Object.entries(REAL_FORMS) as Array<[keyof typeof REAL_FORMS, RealForm]>) {
      const read = readNoticeText(asRead(form, FILLED[which], 'https://amysite.example/some-page/'))
      expect(read.answers, form.title).toEqual(realAddonAnswers(form, FILLED[which]))
      expect(read.pageUrl, form.title).toBe('https://amysite.example/some-page/')
      // The opening sentence and "Sent from" are never taken for answers.
      expect(JSON.stringify(read.answers)).not.toMatch(/Reply to this email|Sent from/)
    }
  })

  it('phone is optional on every form, and a question left empty is simply not there', () => {
    for (const [which, form] of Object.entries(REAL_FORMS) as Array<[keyof typeof REAL_FORMS, RealForm]>) {
      const { phone: _phone, message: _message, ...some } = FILLED[which]
      const read = readNotice({ subject: realSubject(form, some.full_name!, 'A page'), text: asRead(form, some) }, { ownAddresses: [AMY], formNames: [] })
      expect(read?.answers, form.title).toEqual(realAddonAnswers(form, some))
      expect(read?.formName).toBe(form.subject)
    }
  })

  it('a real subject is a notice, names its form, and is not misled by the title of the page', () => {
    const site = { siteUrl: 'https://amysite.example', ownAddresses: [AMY], formNames: [] as string[] }
    for (const form of Object.values(REAL_FORMS)) expect(couldBeNotice({ fromEmail: SITE_SENDER, subject: realSubject(form, 'Pat Buyer', 'Home') }, site), form.title).toBe(true)
    expect(noticeFormName('Buyer inquiry from Pat Buyer (on "Relocating to Sequim")', ['Relocation inquiry', 'Contact'])).toBe('Buyer inquiry')
    expect(noticeFormName('Website message from Pat from Ohio (on "Contact")', ['Contact'])).toBe('Website message')
    // Her own reply to the visitor (the notice's Reply-To) is never read as a notice.
    expect(couldBeNotice({ fromEmail: AMY, subject: 'Re: Buyer inquiry from Pat Buyer (on "Home")' }, site)).toBe(false)
  })

  it('the lead is always the visitor, never the website that sent the notice; each form is its own kind', async () => {
    asked.length = 0
    let min = 400
    for (const [which, form] of Object.entries(REAL_FORMS) as Array<[keyof typeof REAL_FORMS, RealForm]>) {
      await arrive({ id: `real-${which}`, min: min++, from: SITE_SENDER, to: AMY, out: true, name: NOTICE_FROM_NAME, subject: realSubject(form, FILLED[which].full_name!, 'Sequim homes'), text: asRead(form, FILLED[which], 'https://amysite.example/sequim-homes/') })
    }
    expect(await lookAtAll()).toBe('done')
    // Every kind is said by the form itself: the AI is not asked and nothing is spent.
    expect(asked).toEqual([])
    // Never her, never the business: she is the sender of every notice, and never the lead.
    expect(await contactByEmail(SITE_SENDER)).toBeNull()
    expect(await listContacts(db, a, { q: NOTICE_FROM_NAME })).toEqual([])

    const pageOf = async (which: keyof typeof FILLED) => (await getContact(db, a, (await contactByEmail(FILLED[which].email!))!.id))!
    const alertOf = async (which: keyof typeof FILLED) => (await alertsFor()).find((x) => x.name === FILLED[which].full_name)!

    // Contact, "I'm interested in: Selling": a seller.
    expect(await pageOf('contact')).toMatchObject({ fullName: 'Test Realcontact', sellerStage: 'New', buyerStage: null, leadSource: 'Website form: Website message, on /sequim-homes/ (read from its notice email)' })
    expect(await alertOf('contact')).toMatchObject({ what: 'new', kindName: 'Seller', unsure: false, line: 'We may sell next year. Please call in the evening.' })
    // Home value request: a seller, with the property and when.
    expect((await pageOf('homeValue')).sellerWants).toEqual({ property: '14 Fir Road, Sequim', when: 'In 3 to 6 months' })
    expect(await alertOf('homeValue')).toMatchObject({ kindName: 'Home value request', line: 'Home value for 14 Fir Road, Sequim, In 3 to 6 months' })
    // Relocation inquiry: where from, and when.
    expect((await pageOf('relocation')).buyerWants).toEqual({ relocatingFrom: 'Denver, Colorado', timeframe: 'June 2027' })
    expect(await alertOf('relocation')).toMatchObject({ kindName: 'Relocating', line: 'Moving from Denver, Colorado, June 2027' })
    // Buyer inquiry: where they are looking; the line is their own words.
    expect(await pageOf('buyer')).toMatchObject({ buyerStage: 'New', buyerWants: { towns: 'Sequim' } })
    expect(await alertOf('buyer')).toMatchObject({ kindName: 'Buyer', line: 'Three bedrooms. A view if we can. No stairs.' })
    // Every answer is on the page, the message with its lines kept.
    expect((await pageOf('buyer')).forms[0]!.answers).toEqual(realAddonAnswers(REAL_FORMS.buyer, FILLED.buyer))
    for (const which of Object.keys(FILLED) as Array<keyof typeof FILLED>) expect((await pageOf(which)).found.foundBy, which).toBe('website')
  })

  it("a site that sends its notices from its own sender, not her address, is read the same way", async () => {
    const filled = { full_name: 'Test Sitesender', email: 'test.sitesender@example.com', message: 'Hello.' }
    await arrive({ id: 'real-sitesender', min: 690, from: 'wordpress@amysite.example', name: 'Amy Hempel Realty website', subject: realSubject(REAL_FORMS.contact, filled.full_name, 'Contact'), text: asRead(REAL_FORMS.contact, filled) })
    expect(await lookAtAll()).toBe('done')
    const page = (await getContact(db, a, (await contactByEmail('test.sitesender@example.com'))!.id))!
    expect(page.forms[0]!.answers).toEqual(realAddonAnswers(REAL_FORMS.contact, filled))
    expect(await contactByEmail('wordpress@amysite.example')).toBeNull()
  })

  it('the real notice of Nov 28: only Name, Email and Message, then the page, then the footer, which is never an answer', () => {
    const filled = { full_name: 'Eric Tester', email: 'eric.tester@example.com', message: 'Testing the relocation form.' }
    const text = asRead(REAL_FORMS.relocation, filled, 'https://amysite.example/relocation/')
    // As it reads once the markup is gone: opening, a line for each question and its answer, the page, the footer.
    expect(text.split('\n').map((l) => l.trim()).filter(Boolean)).toEqual([REAL_FORMS.relocation.opening, 'Name', 'Eric Tester', 'Email', 'eric.tester@example.com', 'Message', 'Testing the relocation form.', 'Sent from: https://amysite.example/relocation/', noticeFooter()])
    const read = readNoticeText(text)
    expect(read).toEqual({ answers: [{ label: 'Name', value: 'Eric Tester' }, { label: 'Email', value: 'eric.tester@example.com' }, { label: 'Message', value: 'Testing the relocation form.' }], pageUrl: 'https://amysite.example/relocation/', opening: true, sentFrom: true })
    // Another site's business name in the footer; a message of several lines; a visitor who writes "Sent from" themselves.
    for (const message of ['One line.', 'Line one.\nLine two.', 'Hello.\nSent from: https://elsewhere.example/\nmy phone']) {
      const other = readNoticeText(tidyMailText(htmlToText(realNoticeHtml(REAL_FORMS.contact, { ...filled, message }, 'https://x.example/contact/', 'Olympic Peninsula Homes & Land, LLC')), 6000))
      expect(other.answers.at(-1), message).toEqual({ label: 'Message', value: message })
      expect(other.pageUrl).toBe('https://x.example/contact/')
      expect(JSON.stringify(other.answers)).not.toMatch(/Powered by|©|Olympic/)
    }
    // Even with no "Sent from" line at all, a footer is not an answer.
    expect(readNoticeAnswers(`Name\nPat Buyer\nEmail\npat@example.com\nMessage\nHello.\n${noticeFooter('Some Realty')}`).at(-1)).toEqual({ label: 'Message', value: 'Hello.' })
  })

  it("a visitor's own last line is never taken for the footer, and a planted page address is never taken for the page", () => {
    const base = { full_name: 'Pat Buyer', email: 'pat@example.com' }
    for (const message of ['Copyright question about your listing photos', 'Two things.\n© 2026 my photos', 'Is your site powered by fluent forms?']) {
      expect(readNoticeText(asRead(REAL_FORMS.relocation, { ...base, message })).answers.at(-1), message).toEqual({ label: 'Message', value: message })
    }
    // Name and Email only, and an address that starts with the word "copyright": still a lead.
    expect(readNotice({ subject: realSubject(REAL_FORMS.relocation, 'Pat', 'Home'), text: asRead(REAL_FORMS.relocation, { full_name: 'Pat', email: 'copyright@agency.example' }), fromOwn: true }, { ownAddresses: [AMY], formNames: [] })?.answers).toHaveLength(2)
    // A page on somebody else's website, written into the message, with the notice's own line cut off after it.
    const cut = `${REAL_FORMS.relocation.opening}\nName\nPat Buyer\nEmail\npat@example.com\nMessage\nHello\nSent from: https://evil.example/login`
    const read = readNotice({ subject: realSubject(REAL_FORMS.relocation, 'Pat Buyer', 'Home'), text: cut, fromOwn: true }, { siteUrl: 'https://amysite.example', ownAddresses: [AMY], formNames: [] })!
    expect(read.pageUrl).toBeNull()
    expect(read.answers.at(-1)).toEqual({ label: 'Message', value: 'Hello\nSent from: https://evil.example/login' })
    // A notice that names its page before its answers is still read.
    expect(readNoticeText('New submission from your website.\nSent from: https://amysite.example/contact/\nName: Pat\nEmail: pat@example.com\nMessage: hi').answers).toHaveLength(3)
    // A form on no page leaves an empty "Sent from:", which is not part of the message.
    expect(readNoticeText('Name\nPat Buyer\nEmail\npat@example.com\nMessage\nHello.\nSent from:').answers.at(-1)).toEqual({ label: 'Message', value: 'Hello.' })
  })

  it('mail from her own address is a notice only with the signs of one together: the subject, the opening sentence, the page', () => {
    const site = { ownAddresses: [AMY], formNames: ['Relocation inquiry'] }
    const filled = { full_name: 'Pat Buyer', email: 'pat@example.com', message: 'Hello.' }
    const real = { subject: realSubject(REAL_FORMS.relocation, 'Pat Buyer', 'Relocating'), text: asRead(REAL_FORMS.relocation, filled), fromOwn: true }
    expect(readNotice(real, site)?.answers).toEqual(realAddonAnswers(REAL_FORMS.relocation, filled))
    // Any two of the three will do (another tester's notice may be worded differently); one alone will not.
    expect(readNotice({ ...real, subject: 'Relocation inquiry' }, site)).not.toBeNull()
    const bare = 'Name\nPat Buyer\nEmail\npat@example.com\nMessage\nHello.'
    expect(readNotice({ subject: real.subject, text: bare, fromOwn: true }, site)).toBeNull()
    // Her own list of somebody's details, under a subject that names a form: hers, not a form's.
    expect(readNotice({ subject: 'Relocation inquiry', text: bare, fromOwn: true }, site)).toBeNull()
    expect(readNotice({ subject: 'Inspection request', text: 'Name: Joe Smith\nEmail: joe@plumb.example\nPhone: 360-555-0100', fromOwn: true }, site)).toBeNull()
    // An opening sentence alone is not enough, and a page on some other website is no sign at all:
    // her own note to a colleague about a buyer, with a listing's address in it, is hers.
    const note = "Hi Joe, here are the buyer's details for Thursday.\nName: Pat Buyer\nEmail: pat@example.com\nPhone: 360-555-0100"
    expect(readNotice({ subject: 'Inspection request', text: note, fromOwn: true }, site)).toBeNull()
    expect(readNotice({ subject: 'Inspection request', text: `${note}\nSent from: https://www.zillow.example/homedetails/1`, fromOwn: true }, site)).toBeNull()
    expect(readNotice({ subject: 'Inspection request', text: `${note}\nPage: https://amysite.example/listing/`, fromOwn: true }, site)).toBeNull()
    // From the site's own sender (not her address) the layout alone still counts, as before.
    expect(readNotice({ subject: 'Relocation inquiry', text: bare }, site)).not.toBeNull()
  })

  it('one notice held twice (in her inbox and among her sent mail, and in her second mailbox) is one submission, never two', async () => {
    const filled = { full_name: 'Test Twocopies', email: 'test.twocopies@example.com', message: 'Hello.' }
    const subject = realSubject(REAL_FORMS.relocation, filled.full_name, 'Relocating')
    const text = asRead(REAL_FORMS.relocation, filled)
    // Her second mailbox keeps the two copies as two separate messages; her main one has a third.
    await arrive(
      { id: 'copy-inbox', box: 'imap', min: 700, from: AMY, to: AMY, name: NOTICE_FROM_NAME, subject, text },
      { id: 'copy-sent', box: 'imap', min: 700, from: AMY, to: AMY, out: true, name: NOTICE_FROM_NAME, subject, text },
      { id: 'copy-main', min: 701, from: AMY, to: AMY, out: true, name: NOTICE_FROM_NAME, subject, text },
    )
    expect(await lookAtAll()).toBe('done')
    expect(await listContacts(db, a, { q: 'test.twocopies@example.com' })).toHaveLength(1)
    const alerts = (await alertsFor()).filter((x) => x.name === 'Test Twocopies')
    // One "New lead", and no "Website form from" for the copies.
    expect(alerts.map((x) => x.what)).toEqual(['new'])
    expect((await getContact(db, a, (await contactByEmail('test.twocopies@example.com'))!.id))!.forms).toHaveLength(1)
    // The same for someone already known: told once.
    const before = (await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Known Client').length
    const known = { full_name: 'Known Client', email: 'known@example.com', message: 'Thinking of moving again.' }
    await arrive(
      { id: 'known-inbox', box: 'imap', min: 710, from: AMY, to: AMY, subject: realSubject(REAL_FORMS.relocation, 'Known Client', 'Relocating'), text: asRead(REAL_FORMS.relocation, known) },
      { id: 'known-sent', box: 'imap', min: 710, from: AMY, to: AMY, out: true, subject: realSubject(REAL_FORMS.relocation, 'Known Client', 'Relocating'), text: asRead(REAL_FORMS.relocation, known) },
    )
    expect(await lookAtAll()).toBe('done')
    expect((await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Known Client')).toHaveLength(before + 1)
    // A copy that reaches her second mailbox hours later, in a later turn, is still the same notice.
    await arrive({ id: 'known-late', box: 'imap', min: 710 + 300, from: AMY, to: AMY, subject: realSubject(REAL_FORMS.relocation, 'Known Client', 'Relocating'), text: asRead(REAL_FORMS.relocation, known) })
    expect(await lookAtAll()).toBe('done')
    expect((await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Known Client')).toHaveLength(before + 1)
    // A real second form from the same person, with different answers, is still told.
    await arrive({ id: 'known-again', min: 715, from: AMY, to: AMY, out: true, subject: realSubject(REAL_FORMS.relocation, 'Known Client', 'Relocating'), text: asRead(REAL_FORMS.relocation, { ...known, message: 'One more thing.' }) })
    expect(await lookAtAll()).toBe('done')
    expect((await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Known Client')).toHaveLength(before + 2)
  })

  it("the Contact form's \"I'm interested in\" answer sets the kind: each of its four choices", async () => {
    asked.length = 0
    const kinds = ['Buyer', 'Seller', 'Relocating', 'New inquiry']
    for (const [i, interest] of REAL_CHOICES.interest.entries()) {
      const email = `test.interest${i}@example.com`
      expect(await submit(siteKey, { entryId: 500 + i, formName: REAL_FORMS.contact.title, answers: realAddonAnswers(REAL_FORMS.contact, { full_name: `Test Interest${i}`, email, interest, message: 'Hello.' }) })).toBe('lead')
      expect((await alertsFor()).find((x) => x.name === `Test Interest${i}`), interest).toMatchObject({ kindName: kinds[i], unsure: false })
      const c = (await contactByEmail(email))!
      expect([c.buyerStage, c.sellerStage], interest).toEqual(interest === 'Selling' ? [null, 'New'] : ['New', null])
    }
    // The form said it, so the AI was not asked.
    expect(asked).toEqual([])
  })

  it("lines in a visitor's message that look like answers never replace the form's own, and never split the message", () => {
    const known = Object.values(REAL_FORMS).flatMap((f) => f.questions.map(([, label]) => label))
    for (const questions of [[], known]) {
      // Phone left empty; the message offers another address and number, and repeats question words.
      const filled = { full_name: 'Pat Buyer', email: 'pat@home.example', interest: 'Buying', message: 'Best way to reach me:\nEmail: pat@work.example\nCell: 360-555-0100\nEmail\nvictim@example.com\nName\nSomebody Else' }
      const read = readNotice({ subject: realSubject(REAL_FORMS.contact, 'Pat Buyer', 'Contact'), text: asRead(REAL_FORMS.contact, filled) }, { ownAddresses: [AMY], formNames: [], knownQuestions: questions })!
      expect(read.answers).toEqual(realAddonAnswers(REAL_FORMS.contact, filled))
    }
    // With the forms' questions known (the add-on has sent before), every real notice still reads back exactly.
    for (const [which, form] of Object.entries(REAL_FORMS) as Array<[keyof typeof REAL_FORMS, RealForm]>) expect(readNoticeText(asRead(form, FILLED[which]), known).answers, form.title).toEqual(realAddonAnswers(form, FILLED[which]))
  })

  it('her own note is not a notice, even with a notice-like subject; a notice sent through her own account still is', () => {
    const site = { siteUrl: 'https://othersite.example', ownAddresses: [AMY], formNames: [] as string[] }
    expect(couldBeNotice({ fromEmail: AMY, subject: 'Notes (on "Elm St")' }, site)).toBe(false)
    expect(couldBeNotice({ fromEmail: AMY, subject: 'Website message ideas' }, site)).toBe(false)
    expect(couldBeNotice({ fromEmail: AMY, subject: realSubject(REAL_FORMS.contact, 'Pat Buyer', 'Contact') }, site)).toBe(true)
    // Words before "from" name the form only in her notices' own shape.
    expect(noticeFormName('New inquiry from your home valuation page', [])).toBe('New inquiry from your home valuation page')
  })

  it('a sentence typed into a "How can we help?" box is a message, not a choice of kind', () => {
    expect(kindFromInterest([{ label: 'How can we help?', value: 'We are not buying yet, but what is my home worth? Maybe selling in 2028.' }])).toBeNull()
    expect(kindFromInterest([{ label: "I'm interested in", value: 'Something else' }])).toBe('plain')
    expect(kindFromInterest([{ label: 'Message', value: 'Buying' }])).toBeNull()
  })

  it('two different general forms from one person, one by each door, are two submissions; someone known, by both doors, is told once', async () => {
    clock = T0 + 600 * MIN
    const sentAt = Math.floor((T0 + 599 * MIN) / 1000)
    expect(await submit(siteKey, { entryId: 530, formName: 'Contact', submittedAt: sentAt, answers: person('Twoforms', 'test.twoforms@example.com') })).toBe('lead')
    await arrive({ id: 'n-otherform', min: 600, from: 'wordpress@amysite.example', subject: 'Open house sign-in form', text: noticeText('Twoforms', 'test.twoforms@example.com') })
    expect(await lookAtAll()).toBe('done')
    expect((await getContact(db, a, (await contactByEmail('test.twoforms@example.com'))!.id))!.forms).toHaveLength(2)
    // Someone already in Contacts: the add-on's copy and the notice's copy of one submission raise one alert.
    const before = (await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Known Client').length
    expect(await submit(siteKey, { entryId: 531, formName: REAL_FORMS.buyer.title, submittedAt: sentAt, answers: realAddonAnswers(REAL_FORMS.buyer, { full_name: 'Known Client', email: 'known@example.com', message: 'Hello again.' }) })).toBe('joined')
    await arrive({ id: 'n-known-both', min: 601, from: SITE_SENDER, subject: realSubject(REAL_FORMS.buyer, 'Known Client', 'Homes'), text: asRead(REAL_FORMS.buyer, { full_name: 'Known Client', email: 'known@example.com', message: 'Hello again.' }) })
    expect(await lookAtAll()).toBe('done')
    expect((await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Known Client')).toHaveLength(before + 1)
    clock = NOW
  })

  it('a buyer who is "Not sure yet" where is not given a town of that name', async () => {
    await submit(siteKey, { entryId: 510, formName: REAL_FORMS.buyer.title, answers: realAddonAnswers(REAL_FORMS.buyer, { full_name: 'Test Unsurewhere', email: 'test.unsurewhere@example.com', area: 'Not sure yet' }) })
    expect((await getContact(db, a, (await contactByEmail('test.unsurewhere@example.com'))!.id))!.buyerWants).toEqual({})
  })

  it('the add-on and the real notice for one submission make one lead, though the two name the form differently ("Contact", "Website message")', async () => {
    clock = T0 + 500 * MIN
    const filled = { full_name: 'Test Twodoors', email: 'test.twodoors@example.com', interest: 'Buying', message: 'Hello.' }
    expect(await submit(siteKey, { entryId: 520, formName: REAL_FORMS.contact.title, submittedAt: Math.floor((T0 + 499 * MIN) / 1000), answers: realAddonAnswers(REAL_FORMS.contact, filled) })).toBe('lead')
    await arrive({ id: 'real-twodoors', min: 500, from: SITE_SENDER, name: NOTICE_FROM_NAME, subject: realSubject(REAL_FORMS.contact, filled.full_name, 'Contact'), text: asRead(REAL_FORMS.contact, filled) })
    expect(await lookAtAll()).toBe('done')
    // One person, one alert: not a second lead, and not a "website form from someone you know" either.
    expect(await listContacts(db, a, { q: 'test.twodoors@example.com' })).toHaveLength(1)
    expect((await alertsFor()).filter((x) => x.name === 'Test Twodoors')).toHaveLength(1)
    expect((await getContact(db, a, (await contactByEmail('test.twodoors@example.com'))!.id))!.forms).toHaveLength(1)
    // A different form from the same person a few minutes on is a real second form: told to her, on the same page.
    await arrive({ id: 'real-twodoors-2', min: 505, from: SITE_SENDER, name: NOTICE_FROM_NAME, subject: realSubject(REAL_FORMS.homeValue, filled.full_name, 'Home value'), text: asRead(REAL_FORMS.homeValue, { ...filled, property_address: '2 Bay St' }) })
    expect(await lookAtAll()).toBe('done')
    expect((await alertsFor()).filter((x) => x.what === 'form_known' && x.name === 'Test Twodoors')).toHaveLength(1)
    expect(await listContacts(db, a, { q: 'test.twodoors@example.com' })).toHaveLength(1)
    clock = NOW
  })
})

// ---- Her two answers ------------------------------------------------------------------------

describe('Open and "Not a lead"', () => {
  it('Open marks the alert seen and says whose page to show', async () => {
    const alert = (await alertsFor()).find((x) => x.name === 'Test Mover')!
    expect(await openAlert(db, a, alert.id)).toEqual({ contactId: alert.contactId })
    expect((await alertsFor()).some((x) => x.id === alert.id)).toBe(false)
    // Opening is not an answer to the question: the person is untouched.
    expect(await contactByEmail('test.mover@example.com')).toMatchObject({ buyerStage: 'New', active: true })
  })

  it('"Not a lead" deletes nothing: the person moves to the closed stage, off the active Leads list, and can be found', async () => {
    const alert = (await alertsFor()).find((x) => x.name === 'Val Vague')!
    await notALead(db, a, alert.id, 'user-amy')
    await expect(notALead(db, a, alert.id, 'user-amy')).rejects.toBeInstanceOf(LeadRefused)
    expect((await alertsFor()).some((x) => x.id === alert.id)).toBe(false)
    const val = await contactByEmail('vague@example.com')
    expect(val).toMatchObject({ fullName: 'Val Vague', buyerStage: 'Not a lead', tab: 'leads', active: false })
    const leads = await listContacts(db, a, { tab: 'leads' })
    expect(leads.find((r) => r.id === val!.id)).toMatchObject({ active: false })
    const page = (await getContact(db, a, val!.id))!
    expect(page.putAway).toBe(false)
    expect(page.story.find((s) => s.kind === 'stage')!.body).toMatchObject({ side: 'buyer', from: 'New', to: 'Not a lead' })
    expect(await inWorkspace(db, a, (tx) => tx.select({ address: leadLesson.address }).from(leadLesson))).toEqual([{ address: 'vague@example.com' }])
  })

  it('after "Not a lead", the next email from that sender raises no alert and costs nothing', async () => {
    asked.length = 0
    const before = (await alertsFor()).length
    says['vague@example.com'] = { verdict: 'lead', kind: 'buyer', line: 'Would be a lead if asked.' }
    await arrive({ id: 'm-vague2', min: 100, from: 'vague@example.com', name: 'Val Vague', subject: 'Following up', text: 'Did you see my note?' })
    expect(await lookAtAll()).toBe('done')
    expect(asked).toEqual([])
    expect(await alertsFor()).toHaveLength(before)
    expect(await listContacts(db, a, { q: 'vague@example.com' })).toHaveLength(1)
  })

  it('tapped by mistake: moving them back to New takes the lesson away again', async () => {
    const val = await contactByEmail('vague@example.com')
    expect(await moveStage(db, a, { contactId: val!.id, side: 'buyer', to: 'New', mover: 'person', byUserId: 'user-amy' })).toEqual({ ok: true })
    expect(await contactByEmail('vague@example.com')).toMatchObject({ buyerStage: 'New', active: true })
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadLesson))).toEqual([])
  })

  it("one agent's leads, alerts, submissions and lessons are never visible to another", async () => {
    const alert = (await alertsFor()).find((x) => x.name === 'Test Odd')!
    await notALead(db, a, alert.id, 'user-amy')
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadLesson))).toHaveLength(1)
    expect(await alertsFor(b)).toEqual([])
    expect(await inWorkspace(db, b, (tx) => tx.select().from(leadLesson))).toEqual([])
    expect(await inWorkspace(db, b, (tx) => tx.select().from(leadAlert))).toEqual([])
    expect(await inWorkspace(db, b, (tx) => tx.select().from(leadCheck))).toEqual([])
    expect((await inWorkspace(db, b, (tx) => tx.select().from(formSubmission))).every((f) => f.entryKey.startsWith('flood-'))).toBe(true)
    // B answering A's alert by its id finds nothing, and A's lesson does not teach B's filter.
    const other = (await alertsFor())[0]!
    await expect(notALead(db, b, other.id, 'user-bea')).rejects.toBeInstanceOf(LeadRefused)
    await expect(openAlert(db, b, other.id)).rejects.toBeInstanceOf(LeadRefused)
    expect(await inWorkspace(db, b, (tx) => whoIsKnown(tx, { email: 'test.odd@example.com' }))).toBeNull()
    expect(await inWorkspace(db, a, (tx) => whoIsKnown(tx, { email: 'test.odd@example.com' }))).toMatchObject({ how: 'contact' })
    expect(await db.select().from(leadAlert)).toEqual([])
    expect(await db.select().from(leadLesson)).toEqual([])
  })
})

// ---- Held by reading the code itself ------------------------------------------------------

describe('held by reading the code', () => {
  const SRC = fileURLToPath(new URL('../src', import.meta.url))
  const code = (file: string) => readFileSync(`${SRC}/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const leadFiles = readdirSync(`${SRC}/leads`).filter((f) => f.endsWith('.ts'))

  it('a lead is made in one place, through the same code as Add by hand', () => {
    for (const f of leadFiles.filter((x) => x !== 'capture.ts')) expect(code(`leads/${f}`), f).not.toMatch(/addContactIn|addContact\(|insert\(contact\)|insert\(contactWay\)/)
    expect(code('leads/capture.ts').match(/addContactIn\(/g)).toHaveLength(1)
    expect(code('leads/capture.ts')).not.toMatch(/insert\(contact\)|insert\(contactWay\)/)
  })

  it('every AI call goes through the spending limit', () => {
    const calls = leadFiles.flatMap((f) => (code(`leads/${f}`).match(/.{0,70}spotter!?\(/g) ?? []).map((c) => `${f}: ${c}`))
    expect(calls).toHaveLength(2)
    for (const c of calls) expect(c).toMatch(/withAiBudget\(db, workspaceId, LEAD_SPOTTER, \(\) => deps\.spotter!\(/)
    for (const f of leadFiles) expect(code(`leads/${f}`), f).not.toMatch(/@anthropic-ai|messages\.create|messages\.parse/)
  })

  it('nothing is deleted from Contacts, nothing is sent and nothing is drafted', () => {
    for (const f of leadFiles) {
      const text = code(`leads/${f}`)
      expect(text, f).not.toMatch(/delete\(contact\)|delete\(contactWay\)|delete\(storyEvent\)|delete\(mailMessage\)/)
      expect(text, f).not.toMatch(/drafts?\b|\.send\(|sendMail|messages\/send|method:\s*'(POST|PUT|PATCH|DELETE)'/i)
    }
  })

  it('no words and no address are ever put in a job or a log, and the key is never logged', () => {
    for (const f of leadFiles) {
      const text = code(`leads/${f}`)
      expect(text, f).not.toMatch(/console\.(log|error|warn|info)/)
      for (const queued of text.match(/enqueue\([^)]*\)/g) ?? []) expect(queued, f).toMatch(/\{ workspaceId, kind: (LEAD_LOOK, dedupe: 'look'|LEAD_FORM, payload: \{ submissionId: [\w.]+ \}, dedupe: [\w.]+) \}/)
    }
  })

  it('only the mailbox readers that ask are used: the message text and nothing that changes anything', () => {
    const spot = code('leads/spot.ts')
    expect(spot).toMatch(/import \{ messageText, paceAs \} from '..\/mail\/gmail.js'/)
    expect(spot).toMatch(/import \{ imapWayIn, readImapTexts, type ImapTextReader \} from '..\/mail\/imap.js'/)
    for (const f of leadFiles.filter((x) => x !== 'spot.ts')) expect(code(`leads/${f}`), f).not.toMatch(/mail\/(gmail|imap|google-token)/)
  })
})
