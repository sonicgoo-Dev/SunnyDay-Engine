// A form's notice email: the safety net for when the website add-on is
// down. The same submission the add-on would have sent is read from the
// notice the form plugin emails to the agent.
//
// Read with care, because a notice makes a lead without the Lead Spotter's
// look: only text laid out as a form's questions and answers counts, with
// an "Email" (or "Phone") question among them. Her own notes to herself,
// and her own replies, are never read as a form.
//
// Matched to the real notices of the first tester's four forms (Fluent
// Forms 6.2.17, wording given by Eric on Nov 28, 2026; kept as fixtures in
// shared/test/fixtures/fluent-notices.ts). A notice there is: an opening
// sentence, then Fluent Forms' own table of every answer (one row for the
// question, the next for the answer; a question left empty is left out),
// then "Sent from:" and the page's address. Its subject reads
// 'Relocation inquiry from Pat Buyer (on "Relocating to Sequim")'. It is
// sent by the website, with the visitor in the table: the lead is always
// the visitor, never the sender.
import type { FormAnswer } from '../db/schema/index.js'
import { personIn } from './rules.js'

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.toLowerCase().replace(/^www\./, '') : null
  } catch {
    return null
  }
}

/** True when an address is at the site's own domain: where a form plugin usually sends from. */
export function fromTheSite(fromEmail: string | null, siteUrl: string | null): boolean {
  const from = (fromEmail ?? '').toLowerCase()
  const host = hostOf(siteUrl)
  return from !== '' && host !== null && (from.endsWith(`@${host}`) || from.endsWith(`.${host}`))
}

const NOTICE_WORDS = /\b(form|submission|inquiry|enquiry|request)\b/
/** How her forms end every notice's subject: (on "the page's title"). */
const ON_A_PAGE = /\(on ["“].*["”]\)\s*$/

/** A subject that could be a form's notice: it names a known form or a submission, and is not a reply or a forward. */
export function noticeSubject(subject: string | null, formNames: string[], fromSite = false): boolean {
  const s = (subject ?? '').toLowerCase()
  if (/^\s*(re|fwd?|aw|tr)\s*:/.test(s)) return false
  if (formNames.some((f) => f.length >= 3 && s.includes(f.toLowerCase())) || NOTICE_WORDS.test(s)) return true
  // The looser signs count freely only for mail from the site itself. From one of her own addresses (her site may send
  // through her account) the subject must have a notice's whole shape, so a note of hers is not taken for one.
  return fromSite ? ON_A_PAGE.test(s) || /^\s*website message\b/.test(s) : /^.{3,80}\sfrom\s.+\(on ["“].*["”]\)\s*$/.test(s)
}

/**
 * Whether a message could be a form's notice, judged from its top lines
 * alone: it comes from the site's own domain or from one of her own
 * addresses, and its subject could be a notice's.
 */
export function couldBeNotice(m: { fromEmail: string | null; subject: string | null }, site: { siteUrl: string | null; ownAddresses: string[]; formNames: string[] }): boolean {
  const from = (m.fromEmail ?? '').toLowerCase()
  if (!from) return false
  const own = site.ownAddresses.includes(from)
  if (!fromTheSite(from, site.siteUrl) && !own) return false
  return noticeSubject(m.subject, site.formNames, !own)
}

/**
 * The form a notice is about: a form already known whose name is in the
 * subject; else what the subject says before "from [name]" ("Relocation
 * inquiry", "Website message"); else the subject itself.
 */
export function noticeFormName(subject: string | null, formNames: string[]): string {
  const s = subject ?? ''
  const said = /^\s*(.{3,80}?)\s+from\s+.+/i.exec(s)?.[1]?.trim()
  const known = [...formNames].sort((a, b) => b.length - a.length).find((f) => f.length >= 3 && s.toLowerCase().includes(f.toLowerCase()))
  // Her notices say the form first ('Buyer inquiry from Pat (on "Homes")'); the page's title after it may name another form.
  if (said && ON_A_PAGE.test(s)) return formNames.find((f) => f.toLowerCase() === said.toLowerCase()) ?? said
  return known ?? (s.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Website form')
}

const EMAIL = /^[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+\.[a-z]{2,}$/i
const digits = (s: string) => s.replace(/\D/g, '')
/** A question a contact form asks, with the kind of answer it should have: this is what makes text a form and not a note. */
const isReachAnswer = (a: FormAnswer) => (/e-?mail/i.test(a.label) && EMAIL.test(a.value.trim())) || (/phone|mobile|cell|tel\b/i.test(a.label) && digits(a.value).length >= 7 && digits(a.value).length <= 15)

/** Questions nearly every contact form asks. A line that is exactly one of these is a question, not an answer. */
const USUAL_QUESTIONS = ['name', 'full name', 'first name', 'last name', 'email', 'email address', 'e-mail', 'phone', 'phone number', 'message']
/** A question answered in the person's own words, which may run over several lines. */
const OWN_WORDS = /message|comment|anything|should know|looking for|tell (us|me)|details|notes?/i

const linesOf = (text: string) => text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 240)

/**
 * A question on one line and its answer on the next, steadied by the
 * questions that are known (the usual ones, and the ones this site's forms
 * have already sent through the add-on). Whatever comes before the first
 * known question is the opening sentence, and perhaps a question or two
 * the form asks first. An answer in the person's own words keeps all its
 * lines.
 */
function byKnownQuestions(lines: string[], known: Set<string>): FormAnswer[] {
  const isKnown = (l: string | undefined) => l !== undefined && known.has(l.replace(/:$/, '').toLowerCase())
  let i = lines.findIndex((l) => isKnown(l))
  if (i < 0) return []
  const answers: FormAnswer[] = []
  // A question is asked once. The same word again, inside somebody's message, is part of the message.
  const asked = new Set<string>()
  const opens = (l: string | undefined) => isKnown(l) && !asked.has(l!.replace(/:$/, '').toLowerCase())
  // A form may ask something before the first known question (her Home value form asks the property's address first).
  // Working back from that question: pairs of lines are a question and its answer, until a line that reads as a sentence.
  for (let j = i - 2; j >= 0; j -= 2) {
    const label = lines[j]!
    if (label.length > 80 || /[.!]$/.test(label)) break
    answers.unshift({ label: label.replace(/:$/, ''), value: lines[j + 1]!.slice(0, 4000) })
  }
  while (i < lines.length) {
    const label = lines[i]!.replace(/:$/, '').slice(0, 200)
    asked.add(label.toLowerCase())
    let next = i + 1
    while (next < lines.length && !opens(lines[next])) next++
    const between = lines.slice(i + 1, next)
    if (between.length === 0) {
      i = next
      continue
    }
    if (OWN_WORDS.test(label) || between.length === 1) answers.push({ label, value: between.join('\n').slice(0, 4000) })
    else {
      // This question's answer, then questions not known yet, each with its answer. A last question keeps whatever lines are left.
      answers.push({ label, value: between[0]!.slice(0, 4000) })
      for (let j = 1; j < between.length; j += 2) {
        const rest = between.slice(j + 1)
        if (rest.length === 0) answers[answers.length - 1]!.value += `\n${between[j]}`
        else if (j + 3 >= between.length || OWN_WORDS.test(between[j]!)) {
          answers.push({ label: between[j]!.replace(/:$/, '').slice(0, 200), value: rest.join('\n').slice(0, 4000) })
          break
        } else answers.push({ label: between[j]!.replace(/:$/, '').slice(0, 200), value: between[j + 1]!.slice(0, 4000) })
      }
    }
    i = next
  }
  return answers
}

/**
 * The answers in a notice's text, and the page it says it was sent from.
 * Understood: Fluent Forms' table (a question on one line, its answer on
 * the next), and "Question: answer" on one line. Either way the result
 * must hold a real "Email" or "Phone" question, else it is not a form and
 * nothing is returned.
 */
export function readNoticeAnswers(text: string, knownQuestions: string[] = []): FormAnswer[] {
  return readNoticeText(text, knownQuestions).answers
}

export function readNoticeText(text: string, knownQuestions: string[] = []): { answers: FormAnswer[]; pageUrl: string | null } {
  let pageUrl: string | null = null
  const lines = linesOf(text).filter((l) => {
    const sent = /^sent from:?\s*(https?:\/\/\S+)?$/i.exec(l)
    if (!sent) return true
    pageUrl = sent[1]?.slice(0, 2000) ?? pageUrl
    return false
  })
  // The table's own layout, when it reads as a form, is the answer. Lines inside a visitor's message that look like
  // "Email: ..." are then never taken for the form's answers.
  const steadied = byKnownQuestions(lines, new Set([...USUAL_QUESTIONS, ...knownQuestions.map((q) => q.toLowerCase())]))
  if (steadied.length >= 2 && steadied.some(isReachAnswer)) return { answers: steadied.slice(0, 80), pageUrl }
  const tries: FormAnswer[][] = []
  const colon: FormAnswer[] = []
  for (const l of lines) {
    const c = /^([^:]{1,80}):\s+(\S.*)$/.exec(l)
    if (c) colon.push({ label: c[1]!.trim(), value: c[2]!.trim().slice(0, 4000) })
  }
  tries.push(colon)
  // Plain pairs of lines, starting at the first, second or third line.
  for (const skip of [0, 1, 2]) {
    const pairs: FormAnswer[] = []
    for (let i = skip; i + 1 < lines.length; i += 2) pairs.push({ label: lines[i]!.replace(/:$/, '').slice(0, 200), value: lines[i + 1]!.slice(0, 4000) })
    tries.push(pairs)
  }
  const good = tries.filter((t) => t.length >= 2 && t.some(isReachAnswer))
  // The reading that finds the most real contact answers is the right one.
  good.sort((a, b) => b.filter(isReachAnswer).length - a.filter(isReachAnswer).length)
  return { answers: (good[0] ?? []).slice(0, 80), pageUrl }
}

/**
 * A notice read as a submission, or null when it is not one: it must be
 * laid out as a form's answers and give a way to reach someone who is not
 * her.
 */
export function readNotice(m: { subject: string | null; text: string }, site: { ownAddresses: string[]; formNames: string[]; knownQuestions?: string[] }): { formName: string; answers: FormAnswer[]; pageUrl: string | null } | null {
  const { answers, pageUrl } = readNoticeText(m.text, site.knownQuestions ?? [])
  if (answers.length < 2) return null
  const who = personIn(answers)
  if (!who.email && !who.phone) return null
  if (who.email && site.ownAddresses.includes(who.email)) return null
  return { formName: noticeFormName(m.subject, site.formNames), answers, pageUrl }
}

/** The first address in some text that is neither hers nor the site's own: who a notice that could not be read is probably about. */
export function outsideAddress(text: string, site: { siteUrl: string | null; ownAddresses: string[] }): string | null {
  const found = text.toLowerCase().match(/[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+\.[a-z]{2,}/g) ?? []
  return found.map((a) => a.replace(/[.]+$/, '')).find((a) => !site.ownAddresses.includes(a) && !fromTheSite(a, site.siteUrl)) ?? null
}
