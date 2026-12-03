// The rules for notes that hold everywhere (Build 6): the parts of a
// person's page a fact can go to, the check that holds the Note Sorter to
// the words of her note, and what the screens send. Plain logic with no
// database, so the screens can use it too (through "@sunnyday/shared/rules").
import { z } from 'zod'
import { emailValue, phoneValue } from '../contacts/input.js'
import { RELATIONS, type Relation } from '../contacts/rules.js'

/**
 * The parts of a page a fact can go to. "words" parts take the fact as a
 * line, added to what is already there and never replacing it. "one" parts
 * hold one thing (a number, a date, a name), which must be given.
 */
export const NOTE_PARTS = [
  { key: 'personal', label: 'Personal notes', holds: 'words' },
  { key: 'family', label: 'Family', holds: 'one' },
  { key: 'birthday', label: 'Birthday', holds: 'one' },
  { key: 'anniversary', label: 'Wedding anniversary', holds: 'one' },
  { key: 'home_purchase', label: 'Home purchase date', holds: 'one' },
  { key: 'phone', label: 'Phone', holds: 'one' },
  { key: 'email', label: 'Email', holds: 'one' },
  { key: 'home_address', label: 'Home address', holds: 'one' },
  { key: 'mailing_address', label: 'Mailing address', holds: 'one' },
  { key: 'buying', label: 'What they want, buying', holds: 'words' },
  { key: 'selling', label: 'What they want, selling', holds: 'words' },
  { key: 'reach', label: 'Best times to reach them', holds: 'words' },
  { key: 'story', label: 'Their story only', holds: 'words' },
] as const
export type NotePart = (typeof NOTE_PARTS)[number]['key']
export const NOTE_PART_KEYS = NOTE_PARTS.map((p) => p.key) as [NotePart, ...NotePart[]]
export const notePartLabel = (key: string) => NOTE_PARTS.find((p) => p.key === key)?.label ?? 'Personal notes'
export const partHoldsOne = (key: string) => NOTE_PARTS.find((p) => p.key === key)?.holds === 'one'
const DATE_PARTS: readonly string[] = ['birthday', 'anniversary', 'home_purchase']
export const isDatePart = (key: string) => DATE_PARTS.includes(key)
/** What the box for a part's one thing is called. */
export function valueLabel(part: string): string {
  if (part === 'family') return 'Their name'
  if (isDatePart(part)) return 'The date'
  if (part === 'phone') return 'The number'
  if (part === 'email') return 'The address'
  return 'The address'
}

export const NOTE_MAX = 5000
export const FACT_MAX = 500
/** At most this many facts are read out of one note. */
export const MAX_FACTS = 12
/** At most this many of her people are named to the Sorter for one note. */
export const MAX_PEOPLE = 30

// ---- Holding the Sorter to her words -------------------------------------------

export type SorterFact = { text: string; person: number | null; personName: string | null; part: string; value: string | null; relation: string | null }
export type HeldFact = { text: string; person: number | null; personName: string | null; part: NotePart; value: string | null; relation: Relation | null }

/**
 * The few joining words the Sorter may add when it turns "The Parkers have
 * a dog" into "Has a dog". None of them can change what a fact means: no
 * "not", no "before" or "after", no "must", and no "his" or "her".
 */
const GLUE = new Set('a an the and of to in on at for with from by as is are was were be been has have had their they it its this that who which s t'.split(' '))
/** Words as they are compared: lower case, numbers without their commas ("450,000" is 450000), apostrophes gone. */
const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}@.]+/gu, ' ')
    .replace(/\.(\s|$)/g, ' ')
    .trim()
const wordsOf = (s: string) => plain(s).split(/\s+/).filter(Boolean)
/** A word without its plural or third-person "s": "Parkers" and "Parker" are one word, and so are "starts" and "start". Nothing more than that. */
const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

/** A calendar date, YYYY-MM-DD, that exists. */
export function realDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1900 || y > 2200) return false
  const t = new Date(Date.UTC(y, mo - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d
}

/**
 * True when the note itself gives this whole date. Either in figures
 * ("3/3/1980", month first), or with the month as a word of its own
 * ("March 3rd 1980", "3 Mar 1980") beside a day and a four-figure year.
 */
function dateIsInTheNote(iso: string, note: string): boolean {
  if (!realDate(iso)) return false
  const [y, mo, d] = iso.split('-').map(Number) as [number, number, number]
  const lower = note.toLowerCase()
  for (const m of lower.matchAll(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/g)) if (Number(m[1]) === mo && Number(m[2]) === d && Number(m[3]) === y) return true
  const month = MONTHS[mo - 1]!
  const monthSaid = new RegExp(`\\b(${month}|${month.slice(0, 3)})\\b`).test(lower)
  const years = [...lower.matchAll(/\b(\d{4})\b/g)].map((m) => Number(m[1]))
  const days = [...lower.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\b/g)].map((m) => Number(m[1]))
  return monthSaid && years.includes(y) && days.includes(d)
}

/** A phone number as its digits, without a leading US "1". */
const phoneDigits = (v: string) => v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')

/** The one thing a part holds, checked for its kind. Null when it is not usable. */
export function cleanValue(part: string, value: string | null | undefined): string | null {
  const v = (value ?? '').replace(/\s+/g, ' ').trim()
  if (!v) return null
  if (part === 'phone') return phoneValue.safeParse(v).success && v.replace(/\D/g, '').length <= 15 ? v : null
  if (part === 'email') {
    const e = emailValue.safeParse(v)
    return e.success ? e.data : null
  }
  if (isDatePart(part)) return realDate(v) ? v : null
  if (part === 'family') return v.length <= 200 ? v : null
  return v.length <= 500 ? v : null
}

/**
 * The Note Sorter only proposes, and only from her words. A fact stands
 * when every word in it with a meaning of its own is a word of her note,
 * its person is one it was shown, and its part is on the list. A phone, an
 * address, a date or a name must be in the note itself. If any fact fails,
 * nothing of the Sorter's is kept: she gets the whole note as one fact to
 * place by hand, never a guess.
 */
export function holdToTheNote(facts: SorterFact[], note: string, shown: number[]): HeldFact[] {
  const byHand: HeldFact[] = [{ text: note.replace(/\s+/g, ' ').trim().slice(0, FACT_MAX), person: null, personName: null, part: 'story', value: null, relation: null }]
  const noteWords = new Set(wordsOf(note).flatMap((w) => [w, stem(w)]))
  // A word of hers, or its plural. A number is hers only as a whole number: 45000 is not in "450,000".
  const hers = (w: string) => (/^\d+$/.test(w) ? noteWords.has(w) : noteWords.has(w) || noteWords.has(stem(w)))
  const inNote = (s: string) => wordsOf(s).length > 0 && wordsOf(s).every(hers)
  // Each phone number in the note, and each email address, whole.
  const notePhones = [...note.matchAll(/\+?\d[\d\s().-]{5,}\d/g)].map((m) => phoneDigits(m[0]))
  const noteEmails = new Set([...note.toLowerCase().matchAll(/[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+/g)].map((m) => m[0].replace(/[.]+$/, '')))
  const held: HeldFact[] = []
  for (const f of facts.slice(0, MAX_FACTS)) {
    const text = f.text.replace(/\s+/g, ' ').replace(/!+/g, '.').trim()
    if (!text || text.length > FACT_MAX) return byHand
    // Every word that carries meaning must be hers.
    for (const w of wordsOf(text)) if (!GLUE.has(w) && !hers(w)) return byHand
    const person = f.person !== null && shown.includes(f.person) ? f.person : null
    const personName = person === null && f.personName && inNote(f.personName) ? f.personName.replace(/\s+/g, ' ').trim().slice(0, 200) : null
    let part: NotePart = (NOTE_PART_KEYS as readonly string[]).includes(f.part) ? (f.part as NotePart) : 'personal'
    let value = partHoldsOne(part) ? cleanValue(part, f.value) : null
    if (value !== null) {
      const ok = part === 'phone' ? notePhones.includes(phoneDigits(value)) : part === 'email' ? noteEmails.has(value) : isDatePart(part) ? dateIsInTheNote(value, note) : inNote(value)
      if (!ok) value = null
    }
    // A part that holds one thing, with that thing missing or not in her words: the fact is kept as plain words instead.
    if (partHoldsOne(part) && value === null) part = 'personal'
    const relation = part === 'family' && (RELATIONS as readonly string[]).includes(f.relation ?? '') ? (f.relation as Relation) : part === 'family' ? 'other' : null
    held.push({ text, person, personName, part, value, relation })
  }
  return held.length ? held : byHand
}

// ---- What the screens send -------------------------------------------------------

const id = z.string().uuid()
export const newNoteInput = z.object({
  text: z.string().trim().min(1, 'Write or say a few words first.').max(NOTE_MAX, 'That note is too long. Split it in two.'),
  /** The person whose page she is on, if any. */
  aboutContactId: id.nullish().transform((v) => v ?? null),
})
export const noteRef = z.object({ noteId: id })
export const factRef = z.object({ factId: id })
/** Yes to a fact: as proposed, or with what she changed (another person, another part, other words). */
export const factYes = z.object({
  factId: id,
  contactId: id,
  part: z.enum(NOTE_PART_KEYS),
  text: z.string().trim().min(1, 'A few words are needed.').max(FACT_MAX, 'That is longer than SunnyDay can keep. Shorten it a little.'),
  value: z.string().trim().max(500).nullish().transform((v) => (v ? v : null)),
  relation: z.enum(RELATIONS).nullish().transform((v) => v ?? null),
})
export type FactYes = z.output<typeof factYes>

// ---- What the screens get ---------------------------------------------------------

export type FactView = {
  id: string
  text: string
  contactId: string | null
  /** The person's full name; or the name as her note says it, when it is nobody she knows. */
  personName: string | null
  part: NotePart
  partLabel: string
  value: string | null
  relation: Relation | null
  answer: 'waiting' | 'yes' | 'no' | 'kept'
}
export type NoteView = {
  id: string
  text: string
  at: string
  /** Who added it, when it was not the agent herself. */
  byHelper: string | null
  state: 'sorting' | 'asking' | 'filed'
  pausedWhy: 'limit' | 'not_ready' | 'off' | null
  facts: FactView[]
}
export type NotesView = {
  /** Waiting to be filed, newest first. */
  waiting: NoteView[]
  /** Filed, by person: each person once, with the facts saved to them, newest first. */
  byPerson: Array<{ contactId: string; name: string; facts: Array<{ id: string; text: string; partLabel: string; at: string }> }>
  /** Kept as notes on their own, about nobody. */
  onTheirOwn: Array<{ id: string; text: string; at: string }>
  /** Only the agent says Yes, No or Change. A helper can add a note and look. */
  canFile: boolean
}

/** What the Notes screen says when a note waits for the Sorter and it cannot run. */
export const WHY_WAITING: Record<'limit' | 'not_ready' | 'off', string> = {
  limit: 'This month’s AI spending limit has been reached, so the Note Sorter is paused. Your note is safe and will be sorted when the limit allows. You can raise the limit in Settings, or file it yourself now.',
  not_ready: 'The Note Sorter is not switched on yet. Your note is safe. You can file it yourself now.',
  off: 'The Note Sorter is not switched on yet. Your note is safe. You can file it yourself now.',
}
