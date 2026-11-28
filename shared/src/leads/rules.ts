// Lead capture's plain rules (Build 5): the kinds of lead, which website
// form is which kind, the words of an alert, and the checks for what the
// website add-on sends. Browser-safe: no database here, ever.
import { z } from 'zod'
// Types only: nothing of the database reaches the browser through this line.
import type { AlertWhat, FormAnswer, LeadDoor, LeadKind } from '../db/schema/ws.js'

/** What an alert calls each kind. A plain lead is one whose message fits none of the four. */
export const LEAD_KIND_NAMES: Record<LeadKind, string> = {
  buyer: 'Buyer',
  seller: 'Seller',
  relocating: 'Relocating',
  home_value: 'Home value request',
  plain: 'New inquiry',
}

/**
 * The side a new lead goes in on, always at the stage New. Relocating is a
 * buyer moving from elsewhere; a home-value request is a seller. A plain
 * lead goes in as a buyer until she says otherwise.
 */
export function sidesFor(kind: LeadKind): { buyer: boolean; seller: boolean } {
  const seller = kind === 'seller' || kind === 'home_value'
  return { buyer: !seller, seller }
}

/**
 * Which kind a website form is, by its name. Her four: Contact, Home value
 * request, Relocation inquiry, Buyer inquiry. "contact" means the form does
 * not say: the message decides, or it is a plain lead.
 */
export function formKind(formName: string): LeadKind | 'contact' {
  const n = formName.toLowerCase()
  if (/home\s*valu|valuation|what.?s my home worth|worth/.test(n)) return 'home_value'
  if (/relocat|moving to/.test(n)) return 'relocating'
  if (/buy/.test(n)) return 'buyer'
  if (/sell|listing/.test(n)) return 'seller'
  return 'contact'
}

/**
 * A general contact form often asks what the person is interested in
 * ("Buying", "Selling", "Relocating", "Something else"). That answer says
 * the kind of lead, with no AI needed. Null when the form does not ask, or
 * the answer is none of these words.
 */
export function kindFromInterest(answers: FormAnswer[]): LeadKind | null {
  const said = answers.find((a) => /interested in|i am looking to|i want to|how can (i|we) help|reason for/i.test(a.label) && a.value !== '')?.value.toLowerCase()
  // A choice is a few words. A sentence typed into a box with such a label is a message, not a choice.
  if (said === undefined || said.length > 40 || said.includes('\n')) return null
  if (/relocat|moving/.test(said)) return 'relocating'
  if (/home value|worth/.test(said)) return 'home_value'
  if (/sell/.test(said)) return 'seller'
  if (/buy/.test(said)) return 'buyer'
  // "Something else", or anything not understood: a plain lead, said by the person themselves.
  return 'plain'
}

/** "/relocation/guide" from a page's full address; null when there is none worth showing. */
export function pagePath(pageUrl: string | null | undefined): string | null {
  if (!pageUrl) return null
  try {
    const u = new URL(pageUrl)
    return u.pathname === '/' ? 'the home page' : u.pathname.slice(0, 120)
  } catch {
    return null
  }
}

/** Rule 6, in plain words: where a lead came from. Written once, at capture. */
export function leadSource(s: { door: LeadDoor; mailbox?: string | null; formName?: string | null; pageUrl?: string | null }): string {
  if (s.door === 'email') return s.mailbox ? `Email to ${s.mailbox}` : 'Email'
  const page = pagePath(s.pageUrl)
  const form = `Website form: ${s.formName ?? 'a form'}${page ? `, on ${page}` : ''}`
  return s.door === 'notice' ? `${form} (read from its notice email)` : form
}

// ---- What the add-on sends ---------------------------------------------------

/** The most one submission may hold. Anything larger is refused at the door. */
export const MAX_SUBMISSION_BYTES = 100_000
export const MAX_ANSWERS = 80

const answer = z.object({
  label: z.string().trim().min(1).max(200),
  value: z.string().trim().max(4000),
})

/** One website form submission, as the add-on posts it. */
export const submissionInput = z.object({
  type: z.literal('submission'),
  entryId: z.union([z.string().min(1).max(64), z.number().int().nonnegative()]).transform(String),
  formName: z.string().trim().min(1).max(200),
  pageUrl: z.string().trim().max(2000).nullish().transform((v) => v || null),
  siteUrl: z.string().trim().max(500).nullish().transform((v) => v || null),
  // Seconds since 1970, by the site's clock.
  submittedAt: z.number().int().positive(),
  answers: z.array(answer).max(MAX_ANSWERS),
})
export type SubmissionInput = z.output<typeof submissionInput>
/** "Is the key right?", asked from the add-on's settings page. Nothing is stored. */
export const pingInput = z.object({ type: z.literal('ping'), siteUrl: z.string().trim().max(500).nullish() })

const EMAIL = /[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+\.[a-z]{2,}/i
const digitsOf = (s: string) => s.replace(/\D/g, '')

/**
 * Who filled the form in, read from its answers: the name, the email
 * address, the phone number and the message. Any may be missing.
 */
export function personIn(answers: FormAnswer[]): { name: string | null; email: string | null; phone: string | null; message: string | null } {
  const by = (re: RegExp, ok: (v: string) => boolean = (v) => v !== '') => answers.find((a) => re.test(a.label) && ok(a.value))?.value ?? null
  const email = (by(/e-?mail/i, (v) => EMAIL.test(v)) ?? answers.find((a) => EMAIL.test(a.value) && a.value.length < 200)?.value ?? '').match(EMAIL)?.[0]?.toLowerCase() ?? null
  const phone = by(/phone|mobile|cell|tel\b|number/i, (v) => digitsOf(v).length >= 7 && digitsOf(v).length <= 15 && v.length < 40)
  const first = by(/first\s*name/i)
  const last = by(/last\s*name/i)
  const name = (first || last ? [first, last].filter(Boolean).join(' ') : by(/^(your\s+|full\s+)?names?$/i) ?? by(/name/i, (v) => v !== '' && !EMAIL.test(v) && v.length < 120))?.replace(/\s+/g, ' ').trim() || null
  const message = by(/message|comment|question|tell us|details|how can|anything|should know|looking for|notes?/i)
  return { name, email, phone, message }
}

const short = (v: string | null | undefined, max = 300) => v?.replace(/\s+/g, ' ').trim().slice(0, max) || undefined

/** The answers a kind of lead carries, read from the form by what each question is called. */
export function wantsFrom(kind: LeadKind, answers: FormAnswer[]): { movingFrom?: string | undefined; when?: string | undefined; property?: string | undefined; towns?: string | undefined } {
  const by = (re: RegExp, not?: RegExp) => short(answers.find((a) => re.test(a.label) && !(not && not.test(a.label)) && a.value !== '')?.value)
  const when = by(/when|time\s*-?frame|timeline|how soon|move date|start date|planning to/i)
  if (kind === 'relocating') return { movingFrom: by(/(moving|relocating|coming|move)\s+from|where .*from|current (city|location|state|town)|from where/i), when }
  if (kind === 'home_value' || kind === 'seller') return { property: by(/address|property|home location|street/i, /e-?mail/i), when }
  // A buyer's form may ask where they are looking ("Where are you looking?"). Not "What are you looking for?", which is their message.
  const towns = by(/where are you looking|which (area|town)|preferred (area|town|location)|^(area|town|city)s?$/i)
  return { when, towns: towns && /^not sure/i.test(towns) ? undefined : towns }
}

/** One line on what they want, made from a form's own answers. No AI needed. */
export function formLine(kind: LeadKind, answers: FormAnswer[]): string {
  const w = wantsFrom(kind, answers)
  const message = short(personIn(answers).message, 140)
  const parts =
    kind === 'relocating'
      ? [w.movingFrom && `Moving from ${w.movingFrom}`, w.when]
      : kind === 'home_value'
        ? [w.property && `Home value for ${w.property}`, w.when]
        : kind === 'seller'
          ? [w.property && `Selling ${w.property}`, w.when]
          : [w.towns && `Looking in ${w.towns}`, w.when]
  const made = parts.filter(Boolean).join(', ')
  // A buyer's or a plain lead's own words say more than a place name does.
  return tidyLine((kind === 'buyer' || kind === 'plain' ? message || made : made || message) || '')
}

/** One line for a screen: one line, no exclamation marks, not too long. */
export const tidyLine = (s: string) => s.replace(/\s+/g, ' ').replace(/!+/g, '.').trim().slice(0, 200)

// ---- The alert, as the screens get it ----------------------------------------

export type AlertView = {
  id: string
  /** new: a new lead. form_known: a website form from someone already in Contacts. form_card: one from someone with a waiting List Builder card. */
  what: AlertWhat
  /** Null only for form_card: they are not a contact yet. */
  contactId: string | null
  /** For form_card: the form's answers, shown straight away. Empty otherwise (they are on the person's page). */
  answers: FormAnswer[]
  name: string
  kind: LeadKind
  kindName: string
  line: string
  source: string
  unsure: boolean
  at: string
}

export type LeadsView = {
  alerts: AlertView[]
  /** Emails waiting for a look because the month's AI limit was reached, or the AI is not switched on. */
  waiting: number
  pausedWhy: 'limit' | 'not_ready' | null
  canChange: boolean
}

export const alertRef = z.object({ alertId: z.string().uuid() })
