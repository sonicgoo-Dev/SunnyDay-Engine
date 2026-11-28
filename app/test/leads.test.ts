// Lead capture at the app's door (Build 5): only the agent who owns the
// workspace answers an alert or makes the website key; a helper can look.
// And the website door itself, as a real request would meet it.
import { createHmac } from 'node:crypto'
import { addInvite, contact, formSubmission, inWorkspace, leadAlert, membership, signatureFor, siteConnection, takeInSubmission } from '@sunnyday/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TEST_DATABASE_URL } from './global-setup'

const SECRET = 'h'.repeat(40)
const KEY = 'd'.repeat(40)
Object.assign(process.env, {
  DATABASE_URL: TEST_DATABASE_URL,
  APP_URL: 'https://app.example.com',
  SIGNIN_SECRET: SECRET,
  SIGNIN_GOOGLE_CLIENT_ID: 'client-id',
  SIGNIN_GOOGLE_CLIENT_SECRET: 'client-secret',
  CONNECTION_KEY: KEY,
  FIRST_INVITES: '',
  SENTRY_DSN: '',
})

const { getSignIn, signedIn } = await import('@/auth/auth.server')
const { closeServer, getDb, setReady } = await import('@/server/db.server')
const leads = await import('@/leads/leads.server')
const { forgetRefusals, receiveForm } = await import('@/leads/door.server')
const settings = await import('@/settings/settings.server')

setReady(true)
const db = getDb()
afterAll(closeServer)

async function person(email: string) {
  await addInvite(db, email)
  const a = (await getSignIn().$context).internalAdapter
  const user = await a.createUser({ email, name: email.split('@')[0]!, emailVerified: true }, { method: 'test' })
  const { token } = await a.createSession(user.id)
  const cookie = `__Secure-sunnyday.session_token=${encodeURIComponent(`${token}.${createHmac('sha256', SECRET).update(token).digest('base64')}`)}`
  return { cookie, me: (await signedIn(new Headers({ cookie })))! }
}

let agent: Awaited<ReturnType<typeof person>>
let helper: Awaited<ReturnType<typeof person>>
let other: Awaited<ReturnType<typeof person>>
let key = ''

/** A request as the add-on would send it. */
function request(body: string, change: { key?: string; time?: string; signature?: string; method?: string } = {}) {
  const [, keyId, secret] = (change.key ?? key).split('.')
  const time = change.time ?? String(Math.floor(Date.now() / 1000))
  return new Request('https://app.example.com/api/forms/fluent', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sunnyday-key': keyId!, 'x-sunnyday-time': time, 'x-sunnyday-signature': change.signature ?? signatureFor(secret!, time, body) },
    body,
  })
}
const submission = (entryId: number, email: string) => JSON.stringify({ type: 'submission', entryId, formName: 'Buyer inquiry', pageUrl: 'https://amysite.example/buy/', siteUrl: 'https://amysite.example', submittedAt: Math.floor(Date.now() / 1000), answers: [{ label: 'Name', value: 'Test Door' }, { label: 'Email', value: email }, { label: 'Message', value: 'DOORWORD please call' }] })

beforeAll(async () => {
  agent = await person('leads-agent@example.com')
  other = await person('leads-other@example.com')
  helper = await person('leads-helper@example.com')
  // The helper works in the agent's workspace, as a helper.
  await db.update(membership).set({ workspaceId: agent.me.workspaceId, role: 'helper' }).where(eq(membership.userId, helper.me.userId))
  helper.me = (await signedIn(new Headers({ cookie: helper.cookie })))!
})

describe('the add-on key in Settings', () => {
  it('only the agent who owns the workspace can make it, replace it or disconnect the site', async () => {
    expect(helper.me).toMatchObject({ workspaceId: agent.me.workspaceId, role: 'helper' })
    expect(await settings.makeWebsiteKey(helper.me)).toMatchObject({ ok: false })
    expect(await settings.disconnectWebsite(helper.me)).toMatchObject({ ok: false })
    const made = await settings.makeWebsiteKey(agent.me)
    expect(made.ok).toBe(true)
    key = made.ok ? made.key : ''
    expect(key.split('.')[1]).toBe(agent.me.workspaceId)
  })

  it('is shown once: nothing Settings reads afterwards holds it, for her or for a helper', async () => {
    const secret = key.split('.')[2]!
    for (const me of [agent.me, helper.me]) {
      const view = await settings.settingsView(me)
      expect(view.site).toMatchObject({ connected: true, lastReceivedAt: null })
      expect(JSON.stringify(view)).not.toContain(secret)
    }
    expect((await settings.settingsView(other.me)).site.connected).toBe(false)
  })
})

describe('the website door, as a request meets it', () => {
  beforeAll(() => forgetRefusals())
  it('a signed submission is accepted and says only "ok"', async () => {
    const res = await receiveForm(request(submission(1, 'test.door@example.com')))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect(res.headers.get('cache-control')).toBe('no-store')
    const rows = await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(formSubmission))
    expect(rows).toHaveLength(1)
    await takeInSubmission({ db, spotter: null }, agent.me.workspaceId, rows[0]!.id)
  })

  it('anything unproven gets the same plain refusal, which gives nothing away', async () => {
    const body = submission(2, 'test.forged@example.com')
    const answers = await Promise.all([
      receiveForm(request(body, { signature: 'f'.repeat(64) })),
      receiveForm(request(body, { time: String(Math.floor(Date.now() / 1000) - 3600) })),
      receiveForm(request(body, { key: `sd1.${other.me.workspaceId}.${key.split('.')[2]}` })),
      receiveForm(request(body, { key: `sd1.not-a-workspace.${key.split('.')[2]}` })),
      receiveForm(new Request('https://app.example.com/api/forms/fluent', { method: 'POST', body })),
    ])
    for (const res of answers) {
      expect(res.status).toBe(401)
      expect(await res.text()).toBe('{"ok":false}')
    }
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(formSubmission))).toHaveLength(1)
    expect(await inWorkspace(db, other.me.workspaceId, (tx) => tx.select().from(formSubmission))).toEqual([])
  })

  it('proven but unreadable, or too large to be a form, says so, so the add-on does not try it for ever', async () => {
    expect((await receiveForm(request('{"type":"something else"}'))).status).toBe(422)
    expect((await receiveForm(request(JSON.stringify({ type: 'submission', pad: 'x'.repeat(150_000) })))).status).toBe(422)
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(formSubmission))).toHaveLength(1)
  })

  it('a flood of unproven tries is turned away without the message being read, and the real site is let in again a minute on', async () => {
    forgetRefusals()
    const body = submission(50, 'test.flood@example.com')
    for (let i = 0; i < 20; i++) expect((await receiveForm(request(body, { signature: 'e'.repeat(64) }))).status).toBe(401)
    // Past the limit even a rightly signed message for that workspace is refused, unread, for the rest of the minute.
    const unread = request(body)
    expect((await receiveForm(unread)).status).toBe(401)
    expect(unread.bodyUsed).toBe(false)
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(formSubmission))).toHaveLength(1)
    forgetRefusals()
    expect((await receiveForm(request(JSON.stringify({ type: 'ping' })))).status).toBe(200)
  })

  it('after she makes a new key, the old one opens nothing', async () => {
    const old = key
    const made = await settings.makeWebsiteKey(agent.me)
    key = made.ok ? made.key : ''
    expect((await receiveForm(request(submission(3, 'test.oldkey@example.com'), { key: old }))).status).toBe(401)
    expect((await receiveForm(request(JSON.stringify({ type: 'ping' })))).status).toBe(200)
  })
})

describe('answering a "New lead" alert', () => {
  it('everyone in the workspace sees the alert; another workspace sees nothing', async () => {
    const mine = await leads.leadsView(agent.me)
    expect(mine.alerts.map((a) => [a.name, a.kindName, a.source])).toEqual([['Test Door', 'Buyer', 'Website form: Buyer inquiry, on /buy/']])
    expect(mine.canChange).toBe(true)
    expect(await leads.leadsView(helper.me)).toMatchObject({ canChange: false, alerts: [{ name: 'Test Door' }] })
    expect((await leads.leadsView(other.me)).alerts).toEqual([])
  })

  it('a helper cannot answer for her, and nobody answers from another workspace', async () => {
    const [alert] = (await leads.leadsView(agent.me)).alerts
    expect(await leads.notLead(helper.me, alert!.id)).toMatchObject({ ok: false })
    expect(await leads.open(helper.me, alert!.id)).toMatchObject({ ok: false })
    expect(await leads.notLead(other.me, alert!.id)).toMatchObject({ ok: false })
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select({ state: leadAlert.state }).from(leadAlert))).toEqual([{ state: 'waiting' }])
  })

  it('her "Not a lead" closes the person and deletes nobody', async () => {
    const [alert] = (await leads.leadsView(agent.me)).alerts
    expect(await leads.notLead(agent.me, alert!.id)).toEqual({ ok: true, contactId: alert!.contactId })
    expect((await leads.leadsView(agent.me)).alerts).toEqual([])
    const people = await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select({ fullName: contact.fullName, buyerStage: contact.buyerStage, putAwayAt: contact.putAwayAt }).from(contact))
    expect(people).toEqual([{ fullName: 'Test Door', buyerStage: 'Not a lead', putAwayAt: null }])
    // Answered twice (two taps): a plain sentence, not a fault.
    expect(await leads.notLead(agent.me, alert!.id)).toMatchObject({ ok: false, message: 'That alert has already been answered.' })
  })

  it('disconnecting the website keeps every lead and stops the door', async () => {
    expect(await settings.disconnectWebsite(agent.me)).toEqual({ ok: true })
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(siteConnection))).toEqual([])
    expect((await receiveForm(request(submission(4, 'test.after@example.com')))).status).toBe(401)
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(contact))).toHaveLength(1)
  })
})
