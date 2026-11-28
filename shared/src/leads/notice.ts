// A form's notice email: the safety net for when the website add-on is
// down. The same submission the add-on would have sent is read from the
// notice the form plugin emails to the agent.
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

/**
 * Whether a message could be a form's notice, judged from its top lines
 * alone: it comes from the site's own domain or from one of her own
 * addresses, and its subject names a form or a submission.
 */
export function couldBeNotice(m: { fromEmail: string | null; subject: string | null }, site: { siteUrl: string | null; ownAddresses: string[]; formNames: string[] }): boolean {
  const from = (m.fromEmail ?? '').toLowerCase()
  if (!from) return false
  const host = hostOf(site.siteUrl)
  const fromSite = host !== null && (from.endsWith(`@${host}`) || from.endsWith(`.${host}`))
  if (!fromSite && !site.ownAddresses.includes(from)) return false
  const subject = (m.subject ?? '').toLowerCase()
  return site.formNames.some((f) => f.length >= 3 && subject.includes(f.toLowerCase())) || /\b(form|submission|inquiry|enquiry|request)\b/.test(subject)
}

/** The form a notice is about: a form already known whose name is in the subject, else the subject itself. */
export function noticeFormName(subject: string | null, formNames: string[]): string {
  const s = subject ?? ''
  const known = [...formNames].sort((a, b) => b.length - a.length).find((f) => f.length >= 3 && s.toLowerCase().includes(f.toLowerCase()))
  return known ?? (s.replace(/^\s*(re|fwd?):\s*/i, '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Website form')
}

/**
 * The answers in a notice's text. Two layouts are understood: "Question:
 * answer" on one line, and a question on one line with its answer on the
 * next (how the form plugin lays out its table once the markup is gone).
 */
export function readNoticeAnswers(text: string): FormAnswer[] {
  const lines = text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 200)
  const colon = lines.map((l) => /^([^:]{1,80}):\s+(\S.*)$/.exec(l))
  const answers: FormAnswer[] = []
  if (colon.filter(Boolean).length >= 2) {
    for (const c of colon) if (c) answers.push({ label: c[1]!.trim(), value: c[2]!.trim().slice(0, 4000) })
  } else {
    for (let i = 0; i + 1 < lines.length; i += 2) answers.push({ label: lines[i]!.replace(/:$/, '').slice(0, 200), value: lines[i + 1]!.slice(0, 4000) })
  }
  return answers.slice(0, 80)
}

/**
 * A notice read as a submission, or null when it is not one after all: it
 * must give at least two answers and a way to reach someone who is not her.
 */
export function readNotice(m: { subject: string | null; text: string }, site: { ownAddresses: string[]; formNames: string[] }): { formName: string; answers: FormAnswer[] } | null {
  const answers = readNoticeAnswers(m.text)
  if (answers.length < 2) return null
  const who = personIn(answers)
  if (!who.email && !who.phone) return null
  if (who.email && site.ownAddresses.includes(who.email)) return null
  return { formName: noticeFormName(m.subject, site.formNames), answers }
}
