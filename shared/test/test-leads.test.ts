// The one-time clean-up of "Test" leads after a tester's website add-on is
// tried on their real site (Build 5). It may only ever take away people
// who came in through lead capture from a website form, by their exact
// name, and only a name that starts with "Test".
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addContact, getContact, listContacts } from '../src/contacts/store.js'
import { contactWay, formSubmission, leadAlert, leadLesson, listPerson, listRun, storyEvent, workspace } from '../src/db/schema/index.js'
import { inWorkspace } from '../src/db/workspace.js'
import { notALead } from '../src/leads/answers.js'
import { captureLead, submissionRow, takeInSubmission } from '../src/leads/capture.js'
import { whoIsKnown } from '../src/leads/known.js'
import { removeTestLeads } from '../src/scripts/test-leads.js'
import { openTestDb } from './db.js'

const { db, close } = openTestDb()
let a = ''
let b = ''
beforeAll(async () => {
  const made = await db.insert(workspace).values([{ name: 'Clean A' }, { name: 'Clean B' }]).returning({ id: workspace.id })
  a = made[0]!.id
  b = made[1]!.id
})
afterAll(close)

let n = 0
/** A website form taken in, as the worker would. */
async function form(ws: string, name: string, email: string, formName = 'Buyer inquiry') {
  const row = submissionRow(ws, 'addon', String(++n), { formName, pageUrl: 'https://amysite.example/buy/', submittedAt: new Date(), answers: [{ label: 'Name', value: name }, { label: 'Email', value: email }, { label: 'Message', value: 'Only a test.' }] })
  const [made] = await inWorkspace(db, ws, (tx) => tx.insert(formSubmission).values(row).returning({ id: formSubmission.id }))
  return takeInSubmission({ db, spotter: null }, ws, made!.id)
}
const names = async (ws: string) => (await listContacts(db, ws, { tab: 'leads' })).map((c) => c.fullName).sort()
const count = async (ws: string) => inWorkspace(db, ws, async (tx) => ({ submissions: (await tx.select().from(formSubmission)).length, alerts: (await tx.select().from(leadAlert)).length, ways: (await tx.select().from(contactWay)).length, story: (await tx.select().from(storyEvent)).length }))

describe('removing the test leads', () => {
  it('without the yes it only counts, and changes nothing', async () => {
    expect(await form(a, 'Test Buyer', 'test.buyer@example.com')).toBe('lead')
    expect(await form(a, 'Test Seller', 'test.seller@example.com', 'Home value request')).toBe('lead')
    const before = await count(a)
    expect(await removeTestLeads(db, a, ['Test Buyer', 'Test Seller', 'Test Nobody'], false)).toEqual({ people: 2, submissions: 2, notFound: ['Test Nobody'], removed: false })
    expect(await names(a)).toEqual(['Test Buyer', 'Test Seller'])
    expect(await count(a)).toEqual(before)
  })

  it('with the yes it takes away those people and everything of theirs: ways, story, alerts and the forms they filled in', async () => {
    // A second form from the same person joined their page: it goes too.
    expect(await form(a, 'Test Buyer', 'test.buyer@example.com', 'Contact')).toBe('joined')
    expect(await removeTestLeads(db, a, ['Test Buyer', 'Test Seller'], true)).toEqual({ people: 2, submissions: 3, notFound: [], removed: true })
    expect(await names(a)).toEqual([])
    expect(await count(a)).toEqual({ submissions: 0, alerts: 0, ways: 0, story: 0 })
    // Run again: nothing is left to find.
    expect(await removeTestLeads(db, a, ['Test Buyer', 'Test Seller'], true)).toEqual({ people: 0, submissions: 0, notFound: ['Test Buyer', 'Test Seller'], removed: false })
  })

  it('never touches someone she added herself, whatever their name', async () => {
    await addContact(db, a, { business: false, fullName: 'Test Buyer', buyer: true, seller: false, phone: null, email: 'real.person@example.com', foundBy: 'referral', partner: null } as never, null)
    expect(await removeTestLeads(db, a, ['Test Buyer'], true)).toMatchObject({ people: 0, removed: false })
    expect(await names(a)).toEqual(['Test Buyer'])
  })

  it('never touches a real lead, or a lead of the same name in another workspace', async () => {
    expect(await form(a, 'Dana Rivers', 'dana@example.com')).toBe('lead')
    expect(await form(a, 'Test Both', 'test.both@example.com')).toBe('lead')
    expect(await form(b, 'Test Both', 'test.both@example.com')).toBe('lead')
    expect(await removeTestLeads(db, a, ['Test Both'], true)).toMatchObject({ people: 1, submissions: 1, removed: true })
    expect(await names(a)).toEqual(['Dana Rivers', 'Test Buyer'])
    expect(await names(b)).toEqual(['Test Both'])
    expect((await inWorkspace(db, a, (tx) => tx.select().from(formSubmission).where(eq(formSubmission.personEmail, 'dana@example.com')))).length).toBe(1)
  })

  it('never touches a "Test" person she added herself who later filled in a form, or a lead from an email with a form later', async () => {
    // She added "Test Buyer" by hand above; now that person fills in a form: it joins their page.
    expect(await form(a, 'Test Buyer', 'real.person@example.com')).toBe('joined')
    expect(await removeTestLeads(db, a, ['Test Buyer'], true)).toMatchObject({ people: 0, removed: false })
    // A lead made from an email, who then fills in a form.
    const { contactId } = await inWorkspace(db, a, (tx) => captureLead(tx, a, { name: 'Test Mailer', email: 'test.mailer@example.com', phone: null, kind: 'buyer', line: '', door: 'email', source: 'Email', unsure: false, foundBy: 'unknown' }))
    expect(await form(a, 'Test Mailer', 'test.mailer@example.com')).toBe('joined')
    expect(await removeTestLeads(db, a, ['Test Mailer'], true)).toMatchObject({ people: 0, notFound: ['Test Mailer'], removed: false })
    expect((await getContact(db, a, contactId))?.fullName).toBe('Test Mailer')
  })

  it('leaves alone a test lead since linked to a List Builder card, and takes the lesson of one answered "Not a lead"', async () => {
    expect(await form(a, 'Test Linked', 'test.linked@example.com')).toBe('lead')
    expect(await form(a, 'Test Lesson', 'test.lesson@example.com')).toBe('lead')
    const page = await listContacts(db, a, { tab: 'leads' })
    const linked = page.find((c) => c.fullName === 'Test Linked')!.id
    const lesson = page.find((c) => c.fullName === 'Test Lesson')!.id
    const [run] = await inWorkspace(db, a, (tx) => tx.insert(listRun).values({ workspaceId: a, year: 2026, fromAt: new Date(Date.UTC(2026, 0, 1)), toAt: new Date(Date.UTC(2027, 0, 1)) }).returning({ id: listRun.id }))
    await inWorkspace(db, a, (tx) => tx.insert(listPerson).values({ workspaceId: a, runId: run!.id, name: 'Test Linked', emails: ['test.linked@example.com'], state: 'yes', contactId: linked }))
    await inWorkspace(db, a, (tx) => tx.insert(leadLesson).values({ workspaceId: a, address: 'test.lesson@example.com', contactId: lesson }))
    expect(await removeTestLeads(db, a, ['Test Linked', 'Test Lesson'], true)).toEqual({ people: 1, submissions: 1, notFound: ['Test Linked'], removed: true })
    expect((await getContact(db, a, linked))?.fullName).toBe('Test Linked')
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadLesson))).toHaveLength(0)
  })

  it('a test lead made from an email goes only when asked for by that door, with the lesson "Not a lead" left', async () => {
    const { contactId, alertId } = await inWorkspace(db, a, (tx) => captureLead(tx, a, { name: 'Test Stranger', email: 'test.stranger@example.com', phone: null, kind: 'buyer', line: 'Looking to buy', door: 'email', source: 'Email to amy@amysite.example', unsure: false, foundBy: 'unknown' }))
    await notALead(db, a, alertId, null)
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadLesson).where(eq(leadLesson.address, 'test.stranger@example.com')))).toHaveLength(1)
    // Asked for as a website lead: not found, nothing changed.
    expect(await removeTestLeads(db, a, ['Test Stranger'], true)).toMatchObject({ people: 0, notFound: ['Test Stranger'], removed: false })
    // Asked for as an email lead: counted, then removed with the lesson.
    expect(await removeTestLeads(db, a, ['Test Stranger'], false, 'email')).toEqual({ people: 1, submissions: 0, notFound: [], removed: false })
    expect(await removeTestLeads(db, a, ['Test Stranger'], true, 'email')).toEqual({ people: 1, submissions: 0, notFound: [], removed: true })
    expect(await getContact(db, a, contactId)).toBeNull()
    expect(await inWorkspace(db, a, (tx) => tx.select().from(leadLesson).where(eq(leadLesson.address, 'test.stranger@example.com')))).toHaveLength(0)
    expect(await inWorkspace(db, a, (tx) => whoIsKnown(tx, { email: 'test.stranger@example.com' }))).toBeNull()
    // By the email door a website lead is not found.
    expect(await form(a, 'Test Formonly', 'test.formonly@example.com')).toBe('lead')
    expect(await removeTestLeads(db, a, ['Test Formonly'], true, 'email')).toMatchObject({ people: 0, removed: false })
  })

  it('refuses any name that does not start with "Test "', async () => {
    await expect(removeTestLeads(db, a, ['Dana Rivers'], true)).rejects.toThrow(/Test/)
    await expect(removeTestLeads(db, a, ['Test Both', 'Tester'], true)).rejects.toThrow(/Test/)
    await expect(removeTestLeads(db, a, [], true)).rejects.toThrow()
    expect(await names(a)).toContain('Dana Rivers')
  })
})
