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
import { REAL_FORMS, realAddonAnswers } from './fixtures/fluent-notices.js'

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
type Ran = {
  without_key: Post[]
  before_choosing: { posts: number; guess: number[]; says_none_yet: boolean }
  choice: { good: boolean; saved: number[] }
  not_chosen: number
  real_form: Post[]
  stale_page: Post[]
  asked_fluent_forms_for: string[][]
  spam: Post[]
  down: { posts: Post[]; tries_for_the_next_visitor: number; waiting: number; retry_planned: boolean; status: string }
  retry: { posts: Post[]; waiting_bodies: string[]; status: string }
  posts_in_a_visitors_request_with_one_waiting: number
  refused: { waiting: number; status: string }
  clock: string
  fault_reached_the_form: boolean
  old_let_go: boolean
  after_many_tries: string[]
  long: { post: Post; longest_answer_in_utf16_units: number; title_length: number }
  huge: { sent: number; bytes: number }
  bad_paste: { good: boolean; key_unchanged: boolean }
  not_an_admin: { answer: unknown; key_unchanged: boolean }
  check: { good: boolean; body: string }
  forget: { key_gone: boolean; waiting: number }
  page_shows_key: boolean
}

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
    expect(post).toMatchObject({ url: 'https://app.sunnydaycrm.com/api/forms/fluent', sslverify: true, timeout: 3 })
    // Nothing of how the page or the form works travels: no token, no honeypot, no password, no other plugin's field.
    expect(post!.body).not.toMatch(/nonce|a-token-from|checkme|recaptcha|load_time|never-sent|embded|referer|apbct|another-plugins/)
    expect(post!.body).not.toContain('<b>')
    // SunnyDay's real door accepts what the add-on signed.
    expect(await deliver(post!)).toEqual({ ok: true, kind: 'stored' })
    const [row] = await inWorkspace(db, ws, (tx) => tx.select().from(formSubmission))
    expect(row!.entryKey).toMatch(/^41-[0-9a-f]{10}$/)
    expect(await takeInSubmission({ db, spotter: null }, ws, row!.id)).toBe('lead')
    const [c] = await listContacts(db, ws, { q: 'test.mover@example.com' })
    expect(c).toMatchObject({ fullName: 'Test Mover', tab: 'leads', buyerStage: 'New' })
    const page = (await getContact(db, ws, c!.id))!
    expect(page.leadSource).toBe('Website form: Relocation inquiry, on /relocation/')
    expect(page.forms[0]!.answers).toContainEqual({ label: 'Current address', value: '5 Oak St, Denver, CO' })
    expect((await leadAlerts(db, ws)).alerts[0]).toMatchObject({ name: 'Test Mover', kindName: 'Relocating' })
  })

  it("the questions arrive in the form's own words, not Fluent Forms' inner names, so SunnyDay reads them rightly", async () => {
    const answers = (JSON.parse(ran.stale_page[0]!.body) as { answers: Array<{ label: string; value: string }> }).answers
    // The field names were "input_text", "dropdown" and "description".
    expect(answers).toContainEqual({ label: 'Where are you moving from?', value: 'Denver, Colorado' })
    expect(answers).toContainEqual({ label: 'When do you plan to move?', value: 'June 2027' })
    expect(answers).toContainEqual({ label: 'Message', value: 'We are moving in June & need 3 beds.' })
    expect(answers).toContainEqual({ label: 'Name', value: 'Test Mover' })
    expect(answers).toContainEqual({ label: 'Interested in', value: 'Video tours, Schools' })
    const [c] = await listContacts(db, ws, { q: 'test.mover@example.com' })
    expect((await getContact(db, ws, c!.id))!.buyerWants).toEqual({ relocatingFrom: 'Denver, Colorado', timeframe: 'June 2027' })
    expect((await leadAlerts(db, ws)).alerts[0]!.line).toBe('Moving from Denver, Colorado, June 2027')
    // Asked of Fluent Forms exactly as it asks itself, so its own remembered copy is shared and never narrowed.
    expect(ran.asked_fluent_forms_for.every((w) => JSON.stringify(w) === '["admin_label","raw"]')).toBe(true)
  })

  it('only the forms chosen on its settings page are sent; until a choice is saved, none are', () => {
    // A key but no choice yet: nothing goes. The page's first guess leaves out the demo form and the newsletter sign-up.
    expect(ran.before_choosing).toEqual({ posts: 0, guess: [3, 4, 5, 6], says_none_yet: true })
    expect(ran.choice).toEqual({ good: true, saved: [3, 4, 5, 6] })
    expect(ran.not_chosen).toBe(0)
  })

  it('her real Relocation inquiry form arrives with its real questions, and SunnyDay reads it rightly', async () => {
    const [post] = ran.real_form
    const sent = JSON.parse(post!.body) as { formName: string; answers: Array<{ label: string; value: string }> }
    // Exactly what its notice email reads back to (shared/test/fixtures/fluent-notices.ts). The empty phone is left out.
    expect(sent.answers).toEqual(realAddonAnswers(REAL_FORMS.relocation, { full_name: 'Test Realmover', email: 'test.realmover@example.com', moving_from: 'Denver, Colorado', timeline: 'June 2027', message: 'Two of us\nand a dog.' }))
    expect(sent.formName).toBe(REAL_FORMS.relocation.title)
    expect(await deliver(post!)).toEqual({ ok: true, kind: 'stored' })
    const [row] = await inWorkspace(db, ws, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.personEmail, 'test.realmover@example.com')))
    expect(await takeInSubmission({ db, spotter: null }, ws, row!.id)).toBe('lead')
    const [c] = await listContacts(db, ws, { q: 'test.realmover@example.com' })
    expect((await getContact(db, ws, c!.id))!.buyerWants).toEqual({ relocatingFrom: 'Denver, Colorado', timeframe: 'June 2027' })
  })

  it('a changed message, or the same signature on other words, is refused', async () => {
    const [post] = ran.stale_page
    expect(await deliver({ ...post!, body: post!.body.replace('Test', 'Fake') })).toEqual({ ok: false, why: 'refused' })
  })

  it("what the site's own spam check marked as spam is never sent", () => {
    expect(ran.spam).toEqual([])
  })

  it('with SunnyDay down, a visitor is never kept waiting: one short try, then none for the next visitors, and nothing is lost', async () => {
    expect(ran.down).toMatchObject({ tries_for_the_next_visitor: 0, waiting: 2, retry_planned: true, status: 'unreachable' })
    expect(ran.down.posts).toHaveLength(1)
    expect(ran.down.posts[0]!.timeout).toBe(3)
    // Back up: the site's own timer sends both that were kept, and what joined the list meanwhile is not written over.
    expect(ran.retry.posts).toHaveLength(2)
    expect(ran.retry).toMatchObject({ waiting_bodies: ['{"joined":"meanwhile"}'], status: 'ok' })
    expect(ran.retry.posts[0]!.body).toBe(ran.down.posts[0]!.body)
    expect(await deliver(ran.retry.posts[0]!)).toEqual({ ok: true, kind: 'stored' })
    expect(await deliver(ran.retry.posts[1]!)).toEqual({ ok: true, kind: 'stored' })
    // Had the first try arrived after all, the second is not a second lead.
    expect(await deliver(ran.down.posts[0]!)).toEqual({ ok: true, kind: 'had_it' })
    // A visitor's own request sends their own form and never works through the waiting list.
    expect(ran.posts_in_a_visitors_request_with_one_waiting).toBe(1)
  })

  it('says what is wrong: a key not accepted, or a wrong clock; lets go after a day; and one stuck message does not hold up the rest', () => {
    expect(ran.refused).toEqual({ waiting: 1, status: 'refused' })
    expect(ran.clock).toBe('clock')
    expect(ran.fault_reached_the_form).toBe(false)
    expect(ran.old_let_go).toBe(true)
    expect(ran.after_many_tries).toEqual(['{"behind":1}'])
  })

  it('a very long answer is shortened to what SunnyDay accepts, not lost', async () => {
    expect(ran.long.longest_answer_in_utf16_units).toBeLessThanOrEqual(4000)
    expect(ran.long.title_length).toBeLessThanOrEqual(200)
    expect(await deliver(ran.long.post)).toEqual({ ok: true, kind: 'stored' })
    expect(ran.huge).toMatchObject({ sent: 1 })
    expect(ran.huge.bytes).toBeLessThan(100_000)
  })

  it('its settings page: a slip of the paste keeps the working key, only an administrator may act, and a saved key is never shown', () => {
    expect(ran.bad_paste).toEqual({ good: false, key_unchanged: true })
    expect(ran.not_an_admin).toEqual({ answer: null, key_unchanged: true })
    expect(ran.check).toEqual({ good: true, body: '{"type":"ping","siteUrl":"https:\\/\\/amysite.example"}' })
    expect(ran.forget).toEqual({ key_gone: true, waiting: 0 })
    expect(ran.page_shows_key).toBe(false)
  })
})

describe.skipIf(hasPhp)('the add-on, run for real', () => {
  it.skip('PHP is not installed on this computer, so the add-on itself was not run', () => {})
})
