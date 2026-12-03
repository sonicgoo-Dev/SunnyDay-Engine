// The words of the morning email (Build 6). It is given the one Today
// list and prints it, in Today's order, with a link into the app. It is
// given nothing else, and of the list it prints names, the kind of lead and
// days only: no note's words, no mail text, not the line on what a lead
// wants, and no name but the full names the list carries. So a private name for someone has no way
// in. The subject holds counts only.
import { LEAD_KIND_NAMES } from '../leads/rules.js'
import { NOTHING_TODAY, TODAY_HEADINGS, cardsLine, clockLine, dayLine, morningSubject, nothingToday, type TodayList } from '../today/rules.js'

export type Letter = { subject: string; text: string; html: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The lines under each heading, exactly as the email prints them. Today's screen shows the same people in the same order. */
export function letterParts(list: TodayList, timeZone: string): Array<{ heading: string; lines: string[] }> {
  const parts: Array<{ heading: string; lines: string[] }> = []
  if (list.leads.length) {
    parts.push({
      heading: TODAY_HEADINGS.leads,
      // The name and the kind of lead, and no more: the one line on what they want can hold their own words, and stays in the app.
      lines: list.leads.map((a) => (a.what === 'new' ? `${a.name}: ${LEAD_KIND_NAMES[a.kind]}${a.unsure ? ' (not sure)' : ''}` : `Website form from ${a.name}`)),
    })
  }
  if (list.wrote.length) parts.push({ heading: TODAY_HEADINGS.wrote, lines: list.wrote.map((w) => `${w.name}, on ${dayLine(w.at, timeZone)}`) })
  if (list.notes.length) parts.push({ heading: TODAY_HEADINGS.notes, lines: list.notes.map((n) => `Your note from ${dayLine(n.at, timeZone)} at ${clockLine(n.at, timeZone)}`) })
  if (list.cards) parts.push({ heading: TODAY_HEADINGS.cards, lines: [cardsLine(list.cards)] })
  return parts
}

export function morningLetter(list: TodayList, opts: { appUrl: string; timeZone: string }): Letter {
  const parts = letterParts(list, opts.timeZone)
  const quiet = nothingToday(list)
  const foot = 'This email comes on the mornings you chose. To change the time or the days, or to switch it off, open Settings in SunnyDay. Nobody reads replies to this address: for help, tap Help in SunnyDay.'
  const text = [
    'Good morning.',
    '',
    ...(quiet ? [NOTHING_TODAY, ''] : parts.flatMap((p) => [p.heading, ...p.lines.map((l) => `- ${l}`), ''])),
    `Open SunnyDay: ${opts.appUrl}/`,
    '',
    foot,
    `Settings: ${opts.appUrl}/settings`,
  ].join('\n')
  const html = [
    '<div style="font-family: -apple-system, Segoe UI, Helvetica, Arial, sans-serif; font-size: 16px; line-height: 1.5; color: #1f2933; max-width: 34em;">',
    '<p>Good morning.</p>',
    ...(quiet ? [`<p>${esc(NOTHING_TODAY)}</p>`] : parts.map((p) => `<p style="margin-bottom: 4px;"><strong>${esc(p.heading)}</strong></p><ul style="margin-top: 0; padding-left: 20px;">${p.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`)),
    `<p><a href="${esc(opts.appUrl)}/">Open SunnyDay</a></p>`,
    `<p style="font-size: 13px; color: #52606d;">${esc(foot)} <a href="${esc(opts.appUrl)}/settings">Settings</a></p>`,
    '</div>',
  ].join('\n')
  return { subject: morningSubject(list), text, html }
}
