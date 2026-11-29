// Making the lead. This is the ONE place lead capture makes a contact, and
// it goes through addContactIn, the same code as Add by hand, so every
// contact rule holds. Where the lead came from is written at this moment
// and never changed (rule 6). The "New lead" alert is made in the same step.
//
// A test reads the code and fails if any other lead-capture file can make
// a contact. Nothing here sends anything or drafts a reply (rule 2).
import { and, eq, ne, sql } from 'drizzle-orm'
import type { Spotter } from '../ai/claude.js'
import { AiPausedError, aiBudget, withAiBudget } from '../ai/spend.js'
import { addInput } from '../contacts/input.js'
import type { FoundBy } from '../contacts/rules.js'
import { addContactIn, refreshSearch } from '../contacts/store.js'
import type { Db } from '../db/client.js'
import { contact, formSubmission, leadAlert, storyEvent, type BuyerWants, type FormAnswer, type LeadDoor, type LeadKind, type SellerWants } from '../db/schema/index.js'
import { inWorkspace, type InWorkspace } from '../db/workspace.js'
import { phoneKey } from '../list/rules.js'
import { whoIsKnown } from './known.js'
import { formKind, formLine, kindFromInterest, personIn, sidesFor, leadSource, tidyLine, wantsFrom } from './rules.js'

export const LEAD_SPOTTER = 'lead_spotter'

export type NewLead = {
  name: string | null
  email: string | null
  phone: string | null
  kind: LeadKind
  line: string
  door: LeadDoor
  source: string
  unsure: boolean
  foundBy: FoundBy
  movingFrom?: string | undefined
  when?: string | undefined
  property?: string | undefined
  towns?: string | undefined
}

/** One take-in at a time per workspace, so two doors bringing the same person at the same moment make one lead. */
export const oneAtATime = (tx: InWorkspace, workspaceId: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lead:${workspaceId}`}))`)

/** Makes the contact (a lead at the stage New) and its alert. The caller has already checked they are not known, inside the same transaction. */
export async function captureLead(tx: InWorkspace, workspaceId: string, lead: NewLead, submissionId: string | null = null): Promise<{ contactId: string; alertId: string }> {
  const email = lead.email?.trim().toLowerCase() || null
  // A name is needed for the page. With none in the message, the address stands in until she corrects it.
  const fullName = (lead.name?.replace(/\s+/g, ' ').trim() || email || lead.phone || 'Name not given').slice(0, 200)
  const base = { business: false as const, fullName, ...sidesFor(lead.kind), foundBy: lead.foundBy, partner: null }
  // The same checks as Add by hand. A phone number or address that does not pass is left off rather than stopping the lead.
  const tries = [{ ...base, phone: lead.phone, email }, { ...base, phone: null, email }, { ...base, phone: null, email: null }]
  const input = tries.map((t) => addInput.safeParse(t)).find((p) => p.success)?.data
  if (!input) throw new Error('a lead could not be made from what was given')
  const { ids } = await addContactIn(tx, workspaceId, input, null, 'lead_capture')
  const contactId = ids[0]!

  const buyerWants: BuyerWants = lead.kind === 'relocating' ? { relocatingFrom: lead.movingFrom, timeframe: lead.when } : lead.kind === 'buyer' || lead.kind === 'plain' ? { timeframe: lead.when, towns: lead.towns } : {}
  const sellerWants: SellerWants = lead.kind === 'home_value' || lead.kind === 'seller' ? { property: lead.property, when: lead.when } : {}
  const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')) as T
  await tx.update(contact).set({ buyerWants: clean(buyerWants), sellerWants: clean(sellerWants) }).where(eq(contact.id, contactId))
  // Rule 6: the source goes into their story beside "added", at this moment.
  await tx.update(storyEvent).set({ body: sql`${storyEvent.body} || ${JSON.stringify({ source: lead.source })}::jsonb` }).where(and(eq(storyEvent.contactId, contactId), eq(storyEvent.kind, 'added')))
  await refreshSearch(tx, [contactId])
  const [alert] = await tx
    .insert(leadAlert)
    .values({ workspaceId, contactId, what: 'new', submissionId, kind: lead.kind, line: tidyLine(lead.line), door: lead.door, source: lead.source, fromEmail: email, unsure: lead.unsure })
    .returning({ id: leadAlert.id })
  return { contactId, alertId: alert!.id }
}

// ---- A website form submission -------------------------------------------------

/** The add-on and the notice email may both bring one submission. Within this long of each other, from the same person on the same form, they are one. */
const SAME_SUBMISSION_MS = 20 * 60_000
/** Copies of one notice may reach her mailboxes hours apart (a slow forward). Within a day, the same notice is one. */
const SAME_NOTICE_MS = 24 * 3_600_000

export type TakeIn = 'lead' | 'joined' | 'card' | 'duplicate' | 'gone'


/**
 * Takes in one stored submission. The same submission arriving by both
 * doors is kept once. Then (Eric, Nov 28, 2026):
 *  - someone new: a new lead, with a "New lead" alert;
 *  - someone already in Contacts: no second contact and no change of
 *    stage; the answers join their page and their story, and an alert
 *    says "Website form from [name]" and opens their existing page;
 *  - someone with a waiting List Builder card: the card stays where it
 *    is, and an alert shows the form's answers straight away.
 *
 * A general Contact form says what the person wants by its "I'm
 * interested in" answer. When a form has no such question, its message is
 * shown to the Lead Spotter for the kind and the one line. With no AI, or
 * at the month's limit, it is a plain lead at once: a real person never
 * waits on the AI.
 */
export async function takeInSubmission(deps: { db: Db; spotter?: Spotter | null }, workspaceId: string, submissionId: string): Promise<TakeIn> {
  const { db } = deps
  const first = await inWorkspace(db, workspaceId, async (tx) => {
    const [s] = await tx.select().from(formSubmission).where(eq(formSubmission.id, submissionId))
    if (!s || s.state !== 'waiting') return null
    return { s, known: await whoIsKnown(tx, { email: s.personEmail, phone: s.personPhone, name: s.personName }, { lessons: false }) }
  })
  if (!first) return 'gone'
  const { s } = first
  const byName = formKind(s.formName)
  const saidSo = byName === 'contact' ? kindFromInterest(s.answers) : null
  let kind: LeadKind = byName === 'contact' ? (saidSo ?? 'plain') : byName
  let line = formLine(kind, s.answers)
  let unsure = false
  const message = personIn(s.answers).message
  if (byName === 'contact' && saidSo === null && !first.known && message && deps.spotter && !(await aiBudget(db, workspaceId)).paused) {
    try {
      const out = await withAiBudget(db, workspaceId, LEAD_SPOTTER, () => deps.spotter!({ door: 'form', fromName: s.personName, fromEmail: s.personEmail, subject: s.formName, text: message.slice(0, 2000) }))
      // Someone who filled in her form is shown whatever the AI thinks: at most it is marked "Not sure".
      kind = out.kind
      unsure = out.verdict !== 'lead'
      line = tidyLine(out.line) || line
    } catch (err) {
      if (!(err instanceof AiPausedError)) throw err
    }
  }
  return inWorkspace(db, workspaceId, async (tx) => {
    await oneAtATime(tx, workspaceId)
    const [now] = await tx.select().from(formSubmission).where(eq(formSubmission.id, submissionId)).for('update')
    if (!now || now.state !== 'waiting') return 'gone'
    if (await sameAsAnother(tx, now)) {
      // The other door brought it first. This copy goes: the submission is kept once.
      await tx.delete(formSubmission).where(eq(formSubmission.id, now.id))
      return 'duplicate'
    }
    // The add-on is proven to be her site, so its forms always count. A notice is only an email, so the lesson list applies to it.
    const known = await whoIsKnown(tx, { email: now.personEmail, phone: now.personPhone, name: now.personName }, { lessons: now.door === 'notice' })
    const source = leadSource({ door: now.door === 'notice' ? 'notice' : 'form', formName: now.formName, pageUrl: now.pageUrl })
    const door: LeadDoor = now.door === 'notice' ? 'notice' : 'form'
    if (known?.how === 'contact') {
      // No second contact, and their stage is not touched: the answers join their page and their story, and she is told.
      await tx.update(formSubmission).set({ state: 'done', contactId: known.contactId }).where(eq(formSubmission.id, now.id))
      await tx.insert(storyEvent).values({ workspaceId, contactId: known.contactId, kind: 'form', body: { text: now.formName, source } })
      await tx.insert(leadAlert).values({ workspaceId, contactId: known.contactId, what: 'form_known', submissionId: now.id, kind, line: tidyLine(line), door, source, fromEmail: now.personEmail, unsure: false })
      return 'joined'
    }
    if (known?.how === 'lesson') {
      await tx.delete(formSubmission).where(eq(formSubmission.id, now.id))
      return 'gone'
    }
    if (known?.how === 'card') {
      // Their List Builder card stays where it is. The alert shows the form's answers straight away;
      // they also show on the person's page once she says Yes to the card.
      await tx.update(formSubmission).set({ state: 'done' }).where(eq(formSubmission.id, now.id))
      await tx.insert(leadAlert).values({ workspaceId, contactId: null, what: 'form_card', submissionId: now.id, personName: (now.personName ?? now.personEmail ?? 'Someone').slice(0, 200), kind, line: tidyLine(line), door, source, fromEmail: now.personEmail, unsure: false })
      return 'card'
    }
    const wants = wantsFrom(kind, now.answers)
    const { contactId } = await captureLead(tx, workspaceId, { name: now.personName, email: now.personEmail, phone: now.personPhone, kind, line, door, source, unsure, foundBy: 'website', ...wants }, now.id)
    await tx.update(formSubmission).set({ state: 'done', contactId }).where(eq(formSubmission.id, now.id))
    return 'lead'
  })
}

/**
 * True when this same submission has already been brought: by the other
 * door, or by a second copy of its notice. A notice goes from her own
 * address to her own address, so her mailbox may hold it twice (in the
 * inbox and among sent mail), and her second mailbox may hold it too.
 * Two notices with the very same answers, minutes apart, are one.
 */
async function sameAsAnother(tx: InWorkspace, s: typeof formSubmission.$inferSelect): Promise<boolean> {
  const all = await tx
    .select({ id: formSubmission.id, door: formSubmission.door, answers: formSubmission.answers, formName: formSubmission.formName, personEmail: formSubmission.personEmail, personPhone: formSubmission.personPhone, submittedAt: formSubmission.submittedAt })
    .from(formSubmission)
    .where(and(ne(formSubmission.id, s.id), eq(formSubmission.state, 'done'), sql`${formSubmission.submittedAt} between ${new Date(s.submittedAt.getTime() - SAME_NOTICE_MS)} and ${new Date(s.submittedAt.getTime() + SAME_NOTICE_MS)}`))
  const plain = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  // Another copy of the same notice: the same form, from the same person, saying the same thing. (Compared by the
  // person and their message as well as the whole answers, so two copies read a little differently are still one.)
  const said = (answers: FormAnswer[]) => plain(personIn(answers).message ?? '')
  const sameNotice = (o: (typeof all)[number]) =>
    o.door === 'notice' && o.formName === s.formName && (JSON.stringify(o.answers) === JSON.stringify(s.answers) || (s.personEmail !== null && o.personEmail === s.personEmail && said(o.answers) !== '' && said(o.answers) === said(s.answers)))
  if (s.door === 'notice' && all.some(sameNotice)) return true
  const others = all.filter((o) => o.door !== s.door && Math.abs(o.submittedAt.getTime() - s.submittedAt.getTime()) <= SAME_SUBMISSION_MS)
  return others.some((o) => {
    const samePerson = (s.personEmail && o.personEmail === s.personEmail) || (!s.personEmail && !o.personEmail && s.personPhone && o.personPhone && phoneKey(o.personPhone) === phoneKey(s.personPhone))
    // The two doors may name one form differently (the form is called "Contact"; its notice says "Website message").
    // So: the same kind of form, or one name inside the other. A different kind of form is a different submission.
    const a = plain(o.formName)
    const b = plain(s.formName)
    // Two general forms are the same only when each is plainly "the contact form" by name.
    const general = /^(website )?(contact|message|contact (form|us|me)|get in touch)$/
    const kind = formKind(o.formName)
    const sameForm = a.includes(b) || b.includes(a) || (kind === formKind(s.formName) && (kind !== 'contact' || (general.test(a) && general.test(b))))
    return Boolean(samePerson) && sameForm
  })
}

/** The answers as stored: who filled it in, read from the answers themselves. */
export function submissionRow(workspaceId: string, door: 'addon' | 'notice', entryKey: string, s: { formName: string; pageUrl: string | null; submittedAt: Date; answers: FormAnswer[] }) {
  const who = personIn(s.answers)
  return { workspaceId, door, entryKey, formName: s.formName, pageUrl: s.pageUrl, submittedAt: s.submittedAt, answers: s.answers, personName: who.name?.slice(0, 200) ?? null, personEmail: who.email?.slice(0, 320) ?? null, personPhone: who.phone?.slice(0, 40) ?? null }
}
