// The WordPress add-on run for real (its own PHP, on a stand-in WordPress)
// and what it posts handed to SunnyDay's real door. Proves the two ends
// agree: the add-on's signature is the one the door checks, and what it
// sends becomes the lead it should.
//
// Needs PHP on this computer; without it these are skipped and say so.
// app/test/addon.test.ts holds the add-on's promises by reading its code,
// PHP or not.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { getContact, listContacts } from '../src/contacts/store.js'
import { formSubmission, workspace } from '../src/db/schema/index.js'
import { inWorkspace } from '../src/db/workspace.js'
import { leadAlerts } from '../src/leads/answers.js'
import { takeInSubmission } from '../src/leads/capture.js'
import { acceptSubmission, makeSiteKey } from '../src/leads/site.js'
import { openTestDb } from './db.js'

const HARNESS = fileURLToPath(new URL('../../wordpress/test/harness.php', import.meta.url))
const hasPhp = (() => {
  try {
    execFileSync('php', ['-v'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

type Post = { url: string; headers: Record<string, string>; body: string; timeout: number; sslverify: boolean }
type Ran = { without_key: Post[]; stale_page: Post[]; down: { posts: Post[]; waiting: number; retry_planned: boolean; status: string }; retry: { posts: Post[]; waiting: number; retry_planned: boolean; status: string }; refused: { waiting: number; status: string }; fault_reached_the_form: boolean; old_let_go: boolean }

const { db, close } = openTestDb()
const KEY = 'A'.repeat(40)
let ws = ''
let ran: Ran
afterAll(close)

describe.skipIf(!hasPhp)('the add-on, run for real against SunnyDay\'s door', () => {
  beforeAll(async () => {
    ws = (await db.insert(workspace).values({ name: 'Add-on' }).returning({ id: workspace.id }))[0]!.id
    const key = await makeSiteKey(db, KEY, ws, null)
    // The key goes to the add-on as it would on a real site: nowhere else.
    ran = JSON.parse(execFileSync('php', [HARNESS, key], { encoding: 'utf8' })) as Ran
  })
  const deliver = (p: Post) => acceptSubmission({ db, connectionKey: KEY }, { keyId: p.headers['X-SunnyDay-Key'] ?? null, time: p.headers['X-SunnyDay-Time'] ?? null, signature: p.headers['X-SunnyDay-Signature'] ?? null, body: p.body })

  it('sends nothing until a key is saved', () => {
    expect(ran.without_key).toEqual([])
  })

  it('a form filled in on a days-old cached copy of its page is sent all the same, with only the answers', async () => {
    const [post] = ran.stale_page
    expect(post).toMatchObject({ url: 'https://app.sunnydaycrm.com/api/forms/fluent', sslverify: true })
    // Nothing of how the page or the form works travels: no token, no honeypot, no password.
    expect(post!.body).not.toMatch(/nonce|a-token-from|checkme|recaptcha|load_time|never-sent|embded|referer/)
    expect(post!.body).not.toContain('<b>')
    // SunnyDay's real door accepts what the add-on signed.
    expect(await deliver(post!)).toEqual({ ok: true, kind: 'stored' })
    const [row] = await inWorkspace(db, ws, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.entryKey, '41')))
    expect(await takeInSubmission({ db, spotter: null }, ws, row!.id)).toBe('lead')
    const [c] = await listContacts(db, ws, { q: 'test.mover@example.com' })
    expect(c).toMatchObject({ fullName: 'Test Mover', tab: 'leads', buyerStage: 'New' })
    const page = (await getContact(db, ws, c!.id))!
    expect(page.buyerWants).toEqual({ relocatingFrom: 'Denver, Colorado', timeframe: 'June 2027' })
    expect(page.leadSource).toBe('Website form: Relocation inquiry, on /relocation/')
    expect(page.forms[0]!.answers).toContainEqual({ label: 'Address 1', value: '5 Oak St, Denver, CO' })
    expect((await leadAlerts(db, ws)).alerts[0]).toMatchObject({ name: 'Test Mover', kindName: 'Relocating' })
  })

  it('a changed message, or the same signature on other words, is refused', async () => {
    const [post] = ran.stale_page
    expect(await deliver({ ...post!, body: post!.body.replace('Test', 'Fake') })).toEqual({ ok: false, why: 'refused' })
  })

  it('with SunnyDay down it keeps the submission and tries again; when it is back, the same message arrives once', async () => {
    expect(ran.down).toMatchObject({ waiting: 1, retry_planned: true, status: 'unreachable' })
    expect(ran.retry).toMatchObject({ waiting: 0, retry_planned: false, status: 'ok' })
    expect(ran.retry.posts[0]!.body).toBe(ran.down.posts[0]!.body)
    expect(await deliver(ran.retry.posts[0]!)).toEqual({ ok: true, kind: 'stored' })
    // Had the first try arrived after all, the second is not a second lead.
    expect(await deliver(ran.down.posts[0]!)).toEqual({ ok: true, kind: 'had_it' })
  })

  it('says so when the key is not accepted, never lets its own fault reach the form, and lets go after a day', () => {
    expect(ran.refused).toEqual({ waiting: 1, status: 'refused' })
    expect(ran.fault_reached_the_form).toBe(false)
    expect(ran.old_let_go).toBe(true)
  })
})

describe.skipIf(hasPhp)('the add-on, run for real', () => {
  it.skip('PHP is not installed on this computer, so the add-on itself was not run', () => {})
})
