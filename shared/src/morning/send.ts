// System mail (Build 6): the morning email. This is the one file that
// hands mail to Amazon SES, and it is SunnyDay writing to the agent
// herself (the sentence beside rule 3). It can go to one address only:
// the sign-in address of the agent who owns the workspace, looked up here
// (agentAddress) and never handed in. Nothing here can write to a client.
// No mailbox is read or changed. The region, the keys and the sender's
// address come from the host's settings alone (rules 7 and 10).
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2'
import { and, eq, gte, ne } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { morningSent, setting, workspace } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { enqueue } from '../jobs/queue.js'
import { todayList } from '../today/list.js'
import { LATE_MINUTES, localNow, morningDue, nothingToday } from '../today/rules.js'
import { putSetting, timeZoneOf } from '../today/zone.js'
import { morningLetter } from './letter.js'
import { READY, agentAddress, morningChoice } from './settings.js'

export type MailOut = { from: string; to: string; subject: string; text: string; html: string; settingsUrl: string }
export type MailSender = (mail: MailOut) => Promise<void>

export type SesSettings = { SES_REGION: string; SES_ACCESS_KEY_ID: string; SES_SECRET_ACCESS_KEY: string; SES_CONFIGURATION_SET: string }

/** The real sender: Amazon SES, in the region the settings name, through SunnyDay's own configuration set. */
export function sesSender(s: SesSettings): MailSender {
  const client = new SESv2Client({ region: s.SES_REGION, credentials: { accessKeyId: s.SES_ACCESS_KEY_ID, secretAccessKey: s.SES_SECRET_ACCESS_KEY }, maxAttempts: 2 })
  return async (mail) => {
    await client.send(
      new SendEmailCommand({
        FromEmailAddress: mail.from,
        Destination: { ToAddresses: [mail.to] },
        ConfigurationSetName: s.SES_CONFIGURATION_SET,
        Content: {
          Simple: {
            Subject: { Data: mail.subject, Charset: 'UTF-8' },
            Body: { Text: { Data: mail.text, Charset: 'UTF-8' }, Html: { Data: mail.html, Charset: 'UTF-8' } },
            Headers: [{ Name: 'List-Unsubscribe', Value: `<${mail.settingsUrl}>` }],
          },
        },
      }),
    )
  }
}

export type MorningDeps = {
  db: Db
  /** Null when the sender is not set up in the host's settings. */
  sender: MailSender | null
  /** MORNING_EMAIL=on in the host's settings. */
  on: boolean
  /**
   * MORNING_EMAIL_ONLY_TO: who may be sent a morning email. One sign-in address (only that agent, for testing),
   * the word "everyone", or empty, which means nobody. It is never where an email is sent; it only decides
   * whether a workspace's own agent may be sent hers.
   */
  onlyTo: string
  /** "SunnyDay <today@sunnydaycrm.com>" */
  from: string
  appUrl: string
}

export const MORNING_EMAIL = 'morning.email'
export const EVERYONE = 'everyone'
/** Nothing is sent unless the settings say who to, in so many words: an empty MORNING_EMAIL_ONLY_TO is "nobody". */
const ready = (deps: MorningDeps) => deps.on && deps.sender !== null && deps.from !== '' && deps.appUrl !== '' && deps.onlyTo.trim() !== ''
const limited = (deps: MorningDeps) => deps.onlyTo.trim().toLowerCase() !== EVERYONE
/** May this workspace's agent be sent hers? Everyone, when the settings say "everyone"; otherwise only the one named sign-in address. */
const mayGo = (deps: MorningDeps, agent: string | null) => deps.onlyTo.trim() !== '' && (!limited(deps) || (agent !== null && agent.trim().toLowerCase() === deps.onlyTo.trim().toLowerCase()))

/** For the worker's start-up line: who the settings let the morning email go to, in plain words. Names no address. */
export async function whoMorningGoesTo(deps: MorningDeps): Promise<string> {
  if (!deps.on || deps.sender === null || deps.from === '' || deps.appUrl === '') return 'The morning email is switched off (MORNING_EMAIL is not "on", or the sender is not set up). Nothing is sent.'
  if (deps.onlyTo.trim() === '') return 'The morning email is switched on but goes to NOBODY: MORNING_EMAIL_ONLY_TO is empty. Give it one sign-in address to test, or the word everyone.'
  if (!limited(deps)) return 'The morning email is switched on for EVERYONE (MORNING_EMAIL_ONLY_TO is "everyone").'
  const all = await deps.db.select({ id: workspace.id }).from(workspace)
  let matches = 0
  for (const w of all) if (mayGo(deps, await agentAddress(deps.db, w.id))) matches++
  return matches === 1
    ? 'TESTING: the morning email is limited to one sign-in address (MORNING_EMAIL_ONLY_TO), and that address is an agent here. Nobody else is sent one.'
    : `TESTING: the morning email is limited to one sign-in address (MORNING_EMAIL_ONLY_TO), but that address is the sign-in of ${matches === 0 ? 'NO agent here, so nobody is sent anything. Check the spelling, and that they have signed in once' : 'more than one agent'}.`
}

/**
 * The once-a-minute round: for each workspace, is her morning email due
 * right now, by her own clock? If so, one job is queued for that day. Also
 * tells each workspace's Settings screen whether the sender is ready.
 * Returns how many were queued.
 */
export async function morningRounds(deps: MorningDeps, now = new Date()): Promise<number> {
  const all = await deps.db.select({ id: workspace.id }).from(workspace)
  let queued = 0
  for (const w of all) {
    // Ready for this workspace: the sender is set up and, while testing, this is the one workspace that may be sent to.
    const on = ready(deps) && mayGo(deps, limited(deps) ? await agentAddress(deps.db, w.id) : null)
    const day = await inWorkspace(deps.db, w.id, async (tx) => {
      // Settings is told whether the sender is ready. Written only when it changes, not every minute.
      const [was] = await tx.select({ value: setting.value }).from(setting).where(and(eq(setting.workspaceId, w.id), eq(setting.name, READY)))
      if (was?.value !== (on ? 'yes' : 'no')) await putSetting(tx, w.id, READY, on ? 'yes' : 'no')
      if (!on) return null
      const zone = await timeZoneOf(tx, w.id)
      // Any day near today that is settled: sent, skipped or given up on. A day handed back after the sender
      // refused ("sending") is not settled, so if its job was lost it is queued again; a job already waiting is never doubled.
      const sent = await tx.select({ day: morningSent.day }).from(morningSent).where(and(ne(morningSent.outcome, 'sending'), gte(morningSent.day, localNow(zone, new Date(now.getTime() - 2 * 24 * 60 * 60_000)).day)))
      return morningDue(await morningChoice(tx, w.id), zone, now, sent.map((s) => s.day))
    })
    if (!day) continue
    await enqueue(deps.db, { workspaceId: w.id, kind: MORNING_EMAIL, payload: { day }, dedupe: day })
    queued++
  }
  return queued
}

export type MorningOutcome = 'sent' | 'already' | 'off' | 'nobody' | 'too_late'

/**
 * Sends one workspace's morning email for one day: the same list Today
 * shows, to the agent's own sign-in address and nowhere else. A quiet
 * morning still sends "Nothing needs you today." A day is sent once.
 */
export async function sendMorningEmail(deps: MorningDeps, workspaceId: string, day: string, now = new Date()): Promise<MorningOutcome> {
  if (!ready(deps)) return 'off'
  const to = await agentAddress(deps.db, workspaceId)
  if (!to) return 'nobody'
  // While testing, anyone but the one named sign-in address gets nothing, whatever job was queued.
  if (!mayGo(deps, to)) return 'off'
  const mine = and(eq(morningSent.workspaceId, workspaceId), eq(morningSent.day, day))
  const start = await inWorkspace(deps.db, workspaceId, async (tx) => {
    const zone = await timeZoneOf(tx, workspaceId)
    const choice = await morningChoice(tx, workspaceId)
    // Switched off, or the day unticked, since the job was queued: nothing is sent.
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay()
    if (!choice.on || !choice.days[weekday]) return 'off' as const
    const fresh = (await tx.insert(morningSent).values({ workspaceId, day }).onConflictDoNothing().returning({ day: morningSent.day })).length > 0
    const [row] = await tx.select().from(morningSent).where(mine).for('update')
    // "sending" means free to try: new, or handed back after the sender refused. Anything else is settled, or another run has it.
    if (row?.outcome !== 'sending') return 'already' as const
    // The job waited too long (the worker was down): a morning email in the afternoon helps nobody. The day is skipped.
    // If it is late because the sender kept refusing, that is a failure, and Settings says so.
    const here = localNow(zone, now)
    const [h, min] = choice.time.split(':').map(Number) as [number, number]
    if (here.day !== day || here.minutes >= h * 60 + min + LATE_MINUTES) {
      await tx.update(morningSent).set({ outcome: fresh ? 'skipped' : 'failed', at: new Date() }).where(mine)
      return 'too_late' as const
    }
    // The day is taken HERE, under the lock, before anything is read or handed over: of two runs for one day, only
    // one gets past this line. And if the worker stops after it, the day is never sent a second time.
    await tx.update(morningSent).set({ outcome: 'sent', at: new Date() }).where(mine)
    return { zone }
  })
  if (start === 'off' || start === 'already' || start === 'too_late') return start
  try {
    const list = await todayList(deps.db, workspaceId, now)
    const letter = morningLetter(list, { appUrl: deps.appUrl, timeZone: start.zone })
    await inWorkspace(deps.db, workspaceId, (tx) => tx.update(morningSent).set({ quiet: nothingToday(list) }).where(mine))
    await deps.sender!({ from: deps.from, to, ...letter, settingsUrl: `${deps.appUrl}/settings` })
  } catch (err) {
    // The sender said no (or the list could not be read): the day is handed back, to be tried again.
    await inWorkspace(deps.db, workspaceId, (tx) => tx.update(morningSent).set({ outcome: 'sending' }).where(and(mine, eq(morningSent.outcome, 'sent'))))
    throw err
  }
  return 'sent'
}

/** Given up on after five tries: the day is marked, so it is not tried for ever and Settings can say so. */
export async function morningGaveUp(db: Db, workspaceId: string, day: string): Promise<void> {
  await inWorkspace(db, workspaceId, (tx) => tx.insert(morningSent).values({ workspaceId, day, outcome: 'failed' }).onConflictDoUpdate({ target: [morningSent.workspaceId, morningSent.day], set: { outcome: 'failed' } }))
}
