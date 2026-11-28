// A form's notice email: the safety net for when the website add-on is
// down. The same submission the add-on would have sent is read from the
// notice the form plugin emails to the agent.
//
// Read with care, because a notice makes a lead without the Lead Spotter's
// look: only text laid out as a form's questions and answers counts, with
// an "Email" (or "Phone") question among them. Her own notes to herself,
// and her own replies, are never read as a form.
//
// Built on made-up notices. The exact wording of a real one is confirmed
// with Eric's go-ahead before this is relied on.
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

/** A subject that could be a form's notice: it names a known form or a submission, and is not a reply or a forward. */
export function noticeSubject(subject: string | null, formNames: string[]): boolean {
  const s = (subject ?? '').toLowerCase()
  if (/^\s*(re|fwd?|aw|tr)\s*:/.test(s)) return false
  return formNames.some((f) => f.length >= 3 && s.includes(f.toLowerCase())) || NOTICE_WORDS.test(s)
}

/**
 * Whether a message could be a form's notice, judged from its top lines
 * alone: it comes from the site's own domain or from one of her own
 * addresses, and its subject could be a notice's.
 */
export function couldBeNotice(m: { fromEmail: string | null; subject: string | null }, site: { siteUrl: string | null; ownAddresses: string[]; formNames: string[] }): boolean {
  const from = (m.fromEmail ?? '').toLowerCase()
  if (!from) return false
  if (!fromTheSite(from, site.siteUrl) && !site.ownAddresses.includes(from)) return false
  return noticeSubject(m.subject, site.formNames)
}

/** The form a notice is about: a form already known whose name is in the subject, else the subject itself. */
export function noticeFormName(subject: string | null, formNames: string[]): string {
  const s = subject ?? ''
  const known = [...formNames].sort((a, b) => b.length - a.length).find((f) => f.length >= 3 && s.toLowerCase().includes(f.toLowerCase()))
  return known ?? (s.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Website form')
}

const EMAIL = /^[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+\.[a-z]{2,}$/i
const digits = (s: string) => s.replace(/\D/g, '')
/** A question a contact form asks, with the kind of answer it should have: this is what makes text a form and not a note. */
const isReachAnswer = (a: FormAnswer) => (/e-?mail/i.test(a.label) && EMAIL.test(a.value.trim())) || (/phone|mobile|cell|tel\b/i.test(a.label) && digits(a.value).length >= 7 && digits(a.value).length <= 15)

/**
 * The answers in a notice's text, or none. Two layouts are understood:
 * "Question: answer" on one line, and a question on one line with its
 * answer on the next (how the form plugin lays out its table once the
 * markup is gone). A heading line or two above the answers is allowed for.
 * Either way the result must hold a real "Email" or "Phone" question,
 * else it is not a form and nothing is returned.
 */
export function readNoticeAnswers(text: string): FormAnswer[] {
  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 240)
  const tries: FormAnswer[][] = []
  const colon: FormAnswer[] = []
  for (const l of lines) {
    const c = /^([^:]{1,80}):\s+(\S.*)$/.exec(l)
    if (c) colon.push({ label: c[1]!.trim(), value: c[2]!.trim().slice(0, 4000) })
  }
  tries.push(colon)
  // Pairs of lines, starting at the first, second or third line.
  for (const skip of [0, 1, 2]) {
    const pairs: FormAnswer[] = []
    for (let i = skip; i + 1 < lines.length; i += 2) pairs.push({ label: lines[i]!.replace(/:$/, '').slice(0, 200), value: lines[i + 1]!.slice(0, 4000) })
    tries.push(pairs)
  }
  const good = tries.filter((t) => t.length >= 2 && t.some(isReachAnswer))
  // The reading that finds the most real contact answers is the right one.
  good.sort((a, b) => b.filter(isReachAnswer).length - a.filter(isReachAnswer).length)
  return (good[0] ?? []).slice(0, 80)
}

/**
 * A notice read as a submission, or null when it is not one: it must be
 * laid out as a form's answers and give a way to reach someone who is not
 * her.
 */
export function readNotice(m: { subject: string | null; text: string }, site: { ownAddresses: string[]; formNames: string[] }): { formName: string; answers: FormAnswer[] } | null {
  const answers = readNoticeAnswers(m.text)
  if (answers.length < 2) return null
  const who = personIn(answers)
  if (!who.email && !who.phone) return null
  if (who.email && site.ownAddresses.includes(who.email)) return null
  return { formName: noticeFormName(m.subject, site.formNames), answers }
}

/** The first address in some text that is neither hers nor the site's own: who a notice that could not be read is probably about. */
export function outsideAddress(text: string, site: { siteUrl: string | null; ownAddresses: string[] }): string | null {
  const found = text.toLowerCase().match(/[^\s<>,;:"()[\]]+@[^\s<>,;:"()[\]]+\.[a-z]{2,}/g) ?? []
  return found.map((a) => a.replace(/[.]+$/, '')).find((a) => !site.ownAddresses.includes(a) && !fromTheSite(a, site.siteUrl)) ?? null
}
