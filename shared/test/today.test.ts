// Today and the morning email (Build 6), on made-up people, made-up mail
// and a pretend sender. No real mailbox is read and no real email leaves.
// What is proven here: Today and the email are one list; a quiet morning
// still sends; an unticked day sends nothing; every day unticked is
// switched off; the email leaves at her chosen time by her own clock,
// through both clock changes; Done clears a person until they write
// again; system mail can go only to the agent's own sign-in address; and
// one agent's Today and morning email are never another's.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setAiLimit } from '../src/ai/spend.js'
import { addInput, partInput } from '../src/contacts/input.js'
import { addContact, moveStage, putAway, saveContactPart } from '../src/contacts/store.js'
import { addInvite, removeInvite } from '../src/db/directory.js'
import { authUser, job, leadAlert, listPerson, mailMessage, membership, morningSent, workspace } from '../src/db/schema/index.js'
import { inWorkspace } from '../src/db/workspace.js'
import { captureLead } from '../src/leads/capture.js'
import { saveGmailConnection } from '../src/mail/mailboxes.js'
import { letterParts, morningLetter } from '../src/morning/letter.js'
import { MORNING_EMAIL, morningGaveUp, morningRounds, sendMorningEmail, whoMorningGoesTo, type MailOut, type MorningDeps } from '../src/morning/send.js'
import { agentAddress, morningView, saveMorning } from '../src/morning/settings.js'
import { saveNote } from '../src/notes/store.js'
import { shownNotes, todayList, wroteDone } from '../src/today/list.js'
import { DEFAULT_MORNING, NOTE_START_LETTERS, NOTHING_TODAY, NO_DAYS, localNow, morningDue, morningInput, morningIsOn, morningSubject, nothingToday, noteStart, settleMorning, timeLabel, type MorningChoice, type TodayList } from '../src/today/rules.js'
import { learnTimeZone } from '../src/today/zone.js'
import { openTestDb } from './db.js'

const { db, close } = openTestDb()
afterAll(close)

const KEY = 'K'.repeat(40)
const AMY = 'amy@amysite.example'
const HOUR = 60 * 60_000
const DAY = 24 * HOUR
/** A Wednesday morning in Port Angeles: Dec 2, 2026, 7:00 AM Pacific. */
const NOW = new Date('2026-12-02T15:00:00Z')

let a = ''
let b = ''
let quiet = ''
let box = ''
let tom = ''
let ann = ''
let lender = ''
let away = ''
let notLead = ''
const person = (fullName: string, email: string | null, more: Record<string, unknown> = {}) => addInput.parse({ business: false, fullName, email, buyer: true, seller: false, foundBy: 'unknown', ...more })

async function member(ws: string, email: string, role: 'agent' | 'helper') {
  await addInvite(db, email)
  const id = `user-${email}`
  await db.insert(authUser).values({ id, name: email.split('@')[0]!, email, emailVerified: true })
  await db.insert(membership).values({ workspaceId: ws, userId: id, role })
}

let n = 0
type Made = { from?: string; to?: string; out?: boolean; ago: number; bulk?: boolean; subject?: string }
const arrive = (ws: string, mailboxId: string, ...mail: Made[]) =>
  inWorkspace(db, ws, (tx) =>
    tx.insert(mailMessage).values(
      mail.map((m) => ({ workspaceId: ws, mailboxId, providerId: `m${++n}`, direction: m.out ? ('out' as const) : ('in' as const), fromEmail: m.out ? AMY : m.from!, toLine: m.out ? m.to! : AMY, subject: m.subject ?? 'Hello', excerpt: 'SECRET WORDS OF THE MESSAGE', sentAt: new Date(NOW.getTime() - m.ago), bulk: m.bulk ?? false })),
    ),
  )

beforeAll(async () => {
  const made = await db.insert(workspace).values([{ name: 'Today A' }, { name: 'Today B' }, { name: 'Today quiet' }]).returning({ id: workspace.id })
  a = made[0]!.id
  b = made[1]!.id
  quiet = made[2]!.id
  await member(a, 'agent-a@example.com', 'agent')
  await member(a, 'helper-a@example.com', 'helper')
  await member(b, 'agent-b@example.com', 'agent')
  await member(quiet, 'agent-quiet@example.com', 'agent')
  box = await saveGmailConnection(db, KEY, a, { address: AMY, refreshToken: 'LASTING' })
  const parkers = await addContact(db, a, person('Tom Parker', 'tom@parker.example', { partner: { fullName: 'Ann Parker', email: 'ann@parker.example' } }), null)
  tom = parkers.ids[0]!
  ann = parkers.ids[1]!
  await saveContactPart(db, a, tom, partInput.parse({ part: 'names', fullName: 'Tom Parker', goesBy: null, nickname: 'Tomcat' }), null)
  lender = (await addContact(db, a, addInput.parse({ business: true, fullName: 'Dana Li', email: 'dana@lender.example', businessRole: 'lender' }), null)).ids[0]!
  away = (await addContact(db, a, person('Put Away', 'away@example.com'), null)).ids[0]!
  await putAway(db, a, away, null)
  notLead = (await addContact(db, a, person('Sales Pitch', 'pitch@example.com'), null)).ids[0]!
  await moveStage(db, a, { contactId: notLead, side: 'buyer', to: 'Not a lead', mover: 'person', byUserId: null })
  await learnTimeZone(db, a, 'America/Los_Angeles')
  await learnTimeZone(db, b, 'America/New_York')
})

describe('her own clock', () => {
  it('reads the day, the weekday and the time where she is', () => {
    expect(localNow('America/Los_Angeles', NOW)).toEqual({ day: '2026-12-02', weekday: 3, minutes: 7 * 60 })
    expect(localNow('America/New_York', NOW)).toEqual({ day: '2026-12-02', weekday: 3, minutes: 10 * 60 })
    // Late evening at home is already tomorrow by the world's clock: the day is still hers.
    expect(localNow('America/Los_Angeles', new Date('2026-12-03T05:30:00Z'))).toEqual({ day: '2026-12-02', weekday: 3, minutes: 21 * 60 + 30 })
    expect(localNow('America/Los_Angeles', new Date('2026-12-02T08:05:00Z')).minutes).toBe(5)
  })
  it('says a time the way she reads it', () => {
    expect([timeLabel('07:00'), timeLabel('00:15'), timeLabel('12:00'), timeLabel('18:45')]).toEqual(['7:00 AM', '12:15 AM', '12:00 PM', '6:45 PM'])
  })
})

describe('her choices for the morning email', () => {
  const all = [true, true, true, true, true, true, true]
  const none = [false, false, false, false, false, false, false]

  it('start at 7:00 AM, every day, switched on (Eric’s decisions 1 and 2)', () => {
    expect(DEFAULT_MORNING).toEqual({ on: true, time: '07:00', days: all })
  })

  it('EVERY DAY UNTICKED SHOWS AS SWITCHED OFF, and says so in plain words', () => {
    expect(morningIsOn({ on: true, time: '07:00', days: none })).toBe(false)
    // Unticking the last day turns the switch off.
    expect(settleMorning({ on: true, time: '07:00', days: none }, DEFAULT_MORNING)).toEqual({ on: false, time: '07:00', days: none })
    expect(NO_DAYS).toBe('No days are ticked, so the morning email is switched off.')
    expect(NO_DAYS).not.toMatch(/!/)
  })

  it('switching it on again with no day ticked ticks all seven; with a day ticked, her days are kept', () => {
    const off: MorningChoice = { on: false, time: '06:30', days: none }
    expect(settleMorning({ ...off, on: true }, off)).toEqual({ on: true, time: '06:30', days: all })
    const weekdays = [false, true, true, true, true, true, false]
    expect(settleMorning({ on: true, time: '06:30', days: weekdays }, off)).toEqual({ on: true, time: '06:30', days: weekdays })
  })

  it('the time is on the quarter hour, the days are seven, the zone is a real one', () => {
    const ok = { on: true, time: '06:45', days: all, timeZone: 'America/Los_Angeles' }
    expect(morningInput.safeParse(ok).success).toBe(true)
    for (const bad of [{ time: '06:50' }, { time: '7:00' }, { time: '24:00' }, { days: [true] }, { timeZone: 'Mars/Olympus' }, { timeZone: 'nonsense' }]) expect(morningInput.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false)
  })

  it('is kept per workspace, and what is kept is what she sees', async () => {
    expect(await morningView(db, a)).toMatchObject({ ...DEFAULT_MORNING, timeZone: 'America/Los_Angeles', to: 'agent-a@example.com', lastFailed: false })
    await saveMorning(db, b, { on: true, time: '06:15', days: [false, true, true, true, true, true, false], timeZone: 'America/New_York' })
    expect(await morningView(db, b)).toMatchObject({ on: true, time: '06:15', days: [false, true, true, true, true, true, false], timeZone: 'America/New_York', to: 'agent-b@example.com' })
    expect(await morningView(db, a)).toMatchObject(DEFAULT_MORNING)
    // Every day unticked is kept as switched off.
    expect(await saveMorning(db, b, { on: true, time: '06:15', days: none, timeZone: 'America/New_York' })).toMatchObject({ on: false })
    expect(morningIsOn(await morningView(db, b))).toBe(false)
    await saveMorning(db, b, { on: true, time: '06:15', days: [false, true, true, true, true, true, false], timeZone: 'America/New_York' })
  })

  it('her time zone is learned once from her device and then changed only in Settings', async () => {
    await learnTimeZone(db, a, 'Pacific/Honolulu')
    expect((await morningView(db, a)).timeZone).toBe('America/Los_Angeles')
    await learnTimeZone(db, quiet, 'not a zone')
    expect((await morningView(db, quiet)).timeZone).toBe('America/Los_Angeles')
  })
})

describe('WHEN IT IS DUE: her chosen time, in her own time zone', () => {
  const seven = DEFAULT_MORNING
  const LA = 'America/Los_Angeles'
  const at = (iso: string) => new Date(iso)

  it('not before her time, at her time, and not a second email afterwards', () => {
    expect(morningDue(seven, LA, at('2026-12-02T14:59:00Z'))).toBeNull()
    expect(morningDue(seven, LA, at('2026-12-02T15:00:00Z'))).toBe('2026-12-02')
    expect(morningDue(seven, LA, at('2026-12-02T15:01:00Z'), ['2026-12-02'])).toBeNull()
  })

  it('the same moment is a different time for an agent in another zone', () => {
    // 7:00 in New York is 4:00 in Port Angeles.
    const moment = at('2026-12-02T12:00:00Z')
    expect(morningDue(seven, 'America/New_York', moment)).toBe('2026-12-02')
    expect(morningDue(seven, LA, moment)).toBeNull()
  })

  it('A DAY LEFT UNTICKED SENDS NOTHING, all day long', () => {
    // Dec 2, 2026 is a Wednesday.
    const noWednesday: MorningChoice = { on: true, time: '07:00', days: [true, true, true, false, true, true, true] }
    for (let h = 0; h < 24; h++) expect(morningDue(noWednesday, LA, new Date(NOW.getTime() - 7 * HOUR + h * HOUR)), `hour ${h}`).toBeNull()
    expect(morningDue(noWednesday, LA, new Date(NOW.getTime() + DAY))).toBe('2026-12-03')
  })

  it('switched off, or with no day ticked, it is never due', () => {
    expect(morningDue({ ...seven, on: false }, LA, NOW)).toBeNull()
    expect(morningDue({ on: true, time: '07:00', days: [false, false, false, false, false, false, false] }, LA, NOW)).toBeNull()
  })

  it('if the worker was down at her time it still goes when it is back, up to three hours late; later, the day is skipped', () => {
    expect(morningDue(seven, LA, at('2026-12-02T17:59:00Z'))).toBe('2026-12-02')
    expect(morningDue(seven, LA, at('2026-12-02T18:00:00Z'))).toBeNull()
  })

  it('ACROSS THE SPRING CLOCK CHANGE (Mar 14, 2027): 7:00 AM is 7:00 AM by her clock the day before, the day itself and the day after', () => {
    // Pacific time is 8 hours behind the world's clock until the change, 7 after.
    expect(morningDue(seven, LA, at('2027-03-13T15:00:00Z'))).toBe('2027-03-13')
    expect(morningDue(seven, LA, at('2027-03-14T13:59:00Z'))).toBeNull()
    expect(morningDue(seven, LA, at('2027-03-14T14:00:00Z'))).toBe('2027-03-14')
    expect(morningDue(seven, LA, at('2027-03-15T13:59:00Z'))).toBeNull()
    expect(morningDue(seven, LA, at('2027-03-15T14:00:00Z'))).toBe('2027-03-15')
  })

  it('a time inside the hour that does not exist that night goes out when her clock jumps past it', () => {
    const halfPastTwo: MorningChoice = { ...seven, time: '02:30' }
    // 1:59 AM, then her clock reads 3:00 AM.
    expect(morningDue(halfPastTwo, LA, at('2027-03-14T09:59:00Z'))).toBeNull()
    expect(morningDue(halfPastTwo, LA, at('2027-03-14T10:00:00Z'))).toBe('2027-03-14')
  })

  it('ACROSS THE AUTUMN CLOCK CHANGE (Nov 7, 2027): 7:00 AM by her clock each day, and the hour that comes twice sends once', () => {
    expect(morningDue(seven, LA, at('2027-11-06T14:00:00Z'))).toBe('2027-11-06')
    expect(morningDue(seven, LA, at('2027-11-07T14:00:00Z'))).toBeNull()
    expect(morningDue(seven, LA, at('2027-11-07T15:00:00Z'))).toBe('2027-11-07')
    expect(morningDue(seven, LA, at('2027-11-08T15:00:00Z'))).toBe('2027-11-08')
    const halfPastOne: MorningChoice = { ...seven, time: '01:30' }
    // 1:30 AM comes twice that night. The first sends; the second finds the day already has its email.
    expect(morningDue(halfPastOne, LA, at('2027-11-07T08:30:00Z'))).toBe('2027-11-07')
    expect(morningDue(halfPastOne, LA, at('2027-11-07T09:30:00Z'), ['2027-11-07'])).toBeNull()
  })

  it('Arizona, where the clocks never change, is 7:00 AM all year', () => {
    expect(morningDue(seven, 'America/Phoenix', at('2027-03-14T14:00:00Z'))).toBe('2027-03-14')
    expect(morningDue(seven, 'America/Phoenix', at('2027-07-01T14:00:00Z'))).toBe('2027-07-01')
  })
})

describe('TODAY: only what exists, in order', () => {
  it('with nothing at all, every part is empty and Today says "Nothing needs you today."', async () => {
    const list = await todayList(db, quiet, NOW)
    expect(list).toEqual({ leads: [], wrote: [], notes: [], cards: 0 })
    expect(nothingToday(list)).toBe(true)
    expect(NOTHING_TODAY).toBe('Nothing needs you today.')
  })

  it('WROTE TO YOU: clients and leads who emailed in the last 7 days, newest first', async () => {
    await arrive(
      a,
      box,
      { from: 'tom@parker.example', ago: 2 * DAY },
      { from: 'ann@parker.example', ago: 3 * HOUR },
      // Older than seven days: not shown.
      { from: 'ann@parker.example', ago: 8 * DAY },
      // A business contact: left out for now (Eric, Dec 2, 2026).
      { from: 'dana@lender.example', ago: HOUR },
      // Put away, and answered "Not a lead": not shown.
      { from: 'away@example.com', ago: HOUR },
      { from: 'pitch@example.com', ago: HOUR },
      // Not in Contacts at all.
      { from: 'stranger@example.com', ago: HOUR },
    )
    const { wrote } = await todayList(db, a, NOW)
    expect(wrote.map((w) => w.name)).toEqual(['Ann Parker', 'Tom Parker'])
    expect(wrote[0]).toEqual({ contactId: ann, name: 'Ann Parker', at: new Date(NOW.getTime() - 3 * HOUR).toISOString() })
    expect(wrote.map((w) => w.contactId)).not.toContain(lender)
  })

  it('an address on two people’s pages (a couple sharing one) counts for both of them', async () => {
    const pair = await addContact(db, a, person('Sam Shared', 'shared@example.com', { partner: { fullName: 'Pat Shared', email: 'shared@example.com' } }), null)
    await arrive(a, box, { from: 'shared@example.com', ago: 4 * DAY })
    expect((await todayList(db, a, NOW)).wrote.filter((w) => pair.ids.includes(w.contactId)).map((w) => w.name).sort()).toEqual(['Pat Shared', 'Sam Shared'])
    for (const id of pair.ids) await wroteDone(db, a, id, NOW)
  })

  it('a mailing from their address never counts', async () => {
    const news = (await addContact(db, a, person('News Sender', 'news@example.com'), null)).ids[0]!
    await arrive(a, box, { from: 'news@example.com', ago: HOUR, bulk: true })
    expect((await todayList(db, a, NOW)).wrote.map((w) => w.contactId)).not.toContain(news)
  })

  it('a written reply from her since clears them; a reply written BEFORE their last message does not', async () => {
    await arrive(a, box, { out: true, to: 'Tom Parker <tom@parker.example>', ago: DAY })
    expect((await todayList(db, a, NOW)).wrote.map((w) => w.name)).toEqual(['Ann Parker'])
    await arrive(a, box, { from: 'tom@parker.example', ago: 2 * HOUR })
    expect((await todayList(db, a, NOW)).wrote.map((w) => w.name)).toEqual(['Tom Parker', 'Ann Parker'])
  })

  it('DONE clears that person for good, and they return only if they write again', async () => {
    expect(await wroteDone(db, a, tom, NOW)).toBe(true)
    expect((await todayList(db, a, NOW)).wrote.map((w) => w.name)).toEqual(['Ann Parker'])
    // The next day, nothing new from Tom: still cleared.
    expect((await todayList(db, a, new Date(NOW.getTime() + DAY))).wrote.map((w) => w.name)).toEqual(['Ann Parker'])
    // He writes again an hour after Done: he is back.
    await arrive(a, box, { from: 'tom@parker.example', ago: -HOUR })
    expect((await todayList(db, a, new Date(NOW.getTime() + 2 * HOUR))).wrote.map((w) => w.name)).toEqual(['Tom Parker', 'Ann Parker'])
    await wroteDone(db, a, tom, new Date(NOW.getTime() + 2 * HOUR))
  })

  it('Done changes nothing in any mailbox, and a person from another workspace cannot be marked', async () => {
    const before = await inWorkspace(db, a, (tx) => tx.select().from(mailMessage))
    await wroteDone(db, a, ann, new Date(NOW.getTime() - 9 * DAY))
    expect(await inWorkspace(db, a, (tx) => tx.select().from(mailMessage))).toEqual(before)
    expect(await wroteDone(db, b, ann, NOW)).toBe(false)
  })

  it('NEW LEADS come first, with a waiting note and the Build my list count after, and a new lead is not shown twice', async () => {
    await inWorkspace(db, a, (tx) => captureLead(tx, a, { kind: 'buyer', name: 'Jane Roe', line: 'Wants to see homes in Sequim this spring.', phone: null, email: 'jane@roe.example', door: 'email', source: 'Email to amy@amysite.example', unsure: false, foundBy: 'unknown' }))
    await arrive(a, box, { from: 'jane@roe.example', ago: HOUR })
    await saveNote(db, a, { text: 'Tomcat wants a bigger garage', aboutContactId: null }, null)
    await inWorkspace(db, a, (tx) => tx.insert(listPerson).values([{ workspaceId: a, emails: ['x@example.com'], name: 'Card One', state: 'proposed', bucket: 'person' }, { workspaceId: a, emails: ['y@example.com'], name: 'Card Two', state: 'proposed', bucket: 'person' }]))
    const list = await todayList(db, a, new Date(NOW.getTime() + 2 * HOUR))
    expect(Object.keys(list)).toEqual(['leads', 'wrote', 'notes', 'cards'])
    expect(list.leads.map((l) => [l.name, l.kindName, l.what])).toEqual([['Jane Roe', 'Buyer', 'new']])
    expect(list.wrote.map((w) => w.name)).toEqual(['Ann Parker'])
    expect(list.notes).toHaveLength(1)
    expect(list.cards).toBe(2)
  })

  it('THE SCREEN GETS THE FIRST WORDS OF EACH WAITING NOTE; THE MORNING EMAIL IS NEVER GIVEN THEM (Eric, Dec 3, 2026)', async () => {
    const list = await todayList(db, a, new Date(NOW.getTime() + 2 * HOUR))
    // The one list the email is made from holds, for a note, its id and when it was added. No words.
    expect(Object.keys(list.notes[0]!).sort()).toEqual(['at', 'id'])
    const shown = await shownNotes(db, a, list.notes)
    expect(shown).toEqual([{ ...list.notes[0]!, start: 'Tomcat wants a bigger garage' }])
    // Even handed the words by mistake, the email prints the day and the time and nothing of the note.
    const letter = morningLetter({ ...list, notes: shown }, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    expect(`${letter.subject}\n${letter.text}\n${letter.html}`).not.toMatch(/tomcat|garage/i)
    expect(letter.text).toMatch(/\n- Your note from [A-Z][a-z]+day, [A-Z][a-z]{2} \d{1,2} at \d{1,2}:\d\d [AP]M\n/)
    // Another workspace asking about her note's id is told nothing.
    expect(await shownNotes(db, b, list.notes)).toEqual([{ ...list.notes[0]!, start: '' }])
    expect(await shownNotes(db, a, [])).toEqual([])
  })

  it('nothing in Today calls the AI, so it works with the monthly limit reached', async () => {
    await setAiLimit(db, a, 0)
    expect((await todayList(db, a, NOW)).leads).toHaveLength(1)
    const code = (f: string) => readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8')
    for (const f of ['today/list.ts', 'today/rules.ts', 'today/zone.ts', 'morning/letter.ts', 'morning/send.ts', 'morning/settings.ts']) expect(code(f), f).not.toMatch(/withAiBudget|ai\/claude|aiBudget/)
    await setAiLimit(db, a, 2000)
  })
})

// ---- The pretend sender ----------------------------------------------------------

const sent: MailOut[] = []
let refuse = false
const deps = (over: Partial<MorningDeps> = {}): MorningDeps => ({
  db,
  onlyTo: 'everyone',
  sender: async (mail) => {
    if (refuse) throw new Error('MessageRejected')
    sent.push(mail)
  },
  on: true,
  from: 'SunnyDay <today@sunnydaycrm.example>',
  appUrl: 'https://app.example.com',
  ...over,
})
const LATER = new Date(NOW.getTime() + 2 * HOUR)

describe('THE MORNING EMAIL SHOWS THE SAME LIST AS TODAY', () => {
  it('is made from the Today list and nothing else: the same people, in the same order, under the same headings', async () => {
    const list = await todayList(db, a, LATER)
    const letter = morningLetter(list, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    expect(letterParts(list, 'America/Los_Angeles').map((p) => p.heading)).toEqual(['New leads', 'Wrote to you', 'Notes to file', 'Build my list'])
    const order = ['Good morning.', 'New leads', 'Jane Roe: Buyer', 'Wrote to you', 'Ann Parker, on Wednesday, Dec 2', 'Notes to file', 'Your note from', 'Build my list', '2 people are waiting for your Yes or No.', 'Open SunnyDay: https://app.example.com/']
    let from = 0
    for (const piece of order) {
      const found = letter.text.indexOf(piece, from)
      expect(found, piece).toBeGreaterThanOrEqual(from)
      from = found
    }
    // Every person Today shows is in the email, and nobody else from her contacts is.
    for (const name of [...list.leads.map((l) => l.name), ...list.wrote.map((w) => w.name)]) expect(letter.text).toContain(name)
    for (const name of ['Tom Parker', 'Dana Li', 'Put Away', 'Sales Pitch']) expect(letter.text + letter.html).not.toContain(name)
    expect(letter.html).toContain('Ann Parker, on Wednesday, Dec 2')
  })

  it('WHAT A LEAD WROTE IS NOT IN IT: a new lead is a name and a kind, and the line on what they want stays in the app', async () => {
    const list = await todayList(db, a, LATER)
    expect(list.leads[0]!.line).toBe('Wants to see homes in Sequim this spring.')
    const letter = morningLetter(list, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    expect(`${letter.subject}${letter.text}${letter.html}`).not.toMatch(/Sequim|Wants to see/)
    const form: TodayList = { leads: [{ id: '1', what: 'new', contactId: null, answers: [], name: 'Vera Visitor', kind: 'plain', kindName: 'Website message', line: 'PLEASE CALL ME ABOUT MY DIVORCE SALE', source: 'Website form', unsure: true, at: NOW.toISOString() }], wrote: [], notes: [], cards: 0 }
    const out = morningLetter(form, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    expect(out.text).toContain('Vera Visitor')
    expect(out.text + out.html).not.toMatch(/DIVORCE|PLEASE CALL/)
  })

  it('the subject holds counts only: no name, and no detail about anyone', async () => {
    const list = await todayList(db, a, LATER)
    expect(morningSubject(list)).toBe('Today in SunnyDay: 1 new lead, 1 person wrote to you, 1 note to file, 2 people for your list')
    for (const word of ['Jane', 'Roe', 'Ann', 'Parker', 'Sequim', 'Buyer', 'garage']) expect(morningSubject(list)).not.toContain(word)
    expect(morningSubject({ leads: [], wrote: [], notes: [], cards: 0 })).toBe('Nothing needs you today')
  })

  it('A PRIVATE NICKNAME IS NOWHERE IN IT: not the subject, not the words, not even when her own note used it', async () => {
    // Tom Parker's private name is "Tomcat", and a waiting note of hers says it.
    await arrive(a, box, { from: 'tom@parker.example', ago: -3 * HOUR })
    const list = await todayList(db, a, new Date(NOW.getTime() + 4 * HOUR))
    expect(list.wrote.map((w) => w.name)).toContain('Tom Parker')
    const letter = morningLetter(list, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    expect(JSON.stringify([letter, list]).toLowerCase()).not.toContain('tomcat')
    await wroteDone(db, a, tom, new Date(NOW.getTime() + 4 * HOUR))
  })

  it('no words of any message are in it, no exclamation marks, and nothing calls anyone unanswered, ignored or waiting on her', async () => {
    const list = await todayList(db, a, LATER)
    const letter = morningLetter(list, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    const all = `${letter.subject}\n${letter.text}\n${letter.html}`
    expect(all).not.toContain('SECRET WORDS')
    expect(all).not.toMatch(/!|unanswered|ignored|overdue|no reply|not replied/i)
    expect(all.replace(/waiting for your Yes or No/g, '')).not.toMatch(/waiting/i)
  })

  it('what a lead wrote cannot put markup into the email', () => {
    const list: TodayList = { leads: [{ id: '1', what: 'new', contactId: null, answers: [], name: 'Eve <b>Bold</b>', kind: 'buyer', kindName: 'Buyer', line: '<script>x</script>', source: '', unsure: false, at: NOW.toISOString() }], wrote: [], notes: [], cards: 0 }
    const { html } = morningLetter(list, { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' })
    expect(html).not.toMatch(/<script>|<b>/)
    expect(html).toContain('Eve &lt;b&gt;Bold&lt;/b&gt;')
  })
})

describe('SENDING IT', () => {
  it('the round queues one job for her day when her time has come, holding the day and nothing of hers', async () => {
    const mine = async () => (await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => [a, b, quiet].includes(j.workspaceId))
    await morningRounds(deps(), new Date(NOW.getTime() - 60_000))
    expect(await mine()).toEqual([])
    // 7:00 AM Pacific: workspace A and the quiet one are due. B (New York, 6:15, weekdays) had its time hours ago.
    expect(await morningRounds(deps(), NOW)).toBeGreaterThanOrEqual(2)
    const jobs = await mine()
    expect(jobs.map((j) => [j.workspaceId, j.payload])).toEqual(expect.arrayContaining([[a, { day: '2026-12-02' }], [quiet, { day: '2026-12-02' }]]))
    expect(jobs.some((j) => j.workspaceId === b)).toBe(false)
    // Asked again a minute later, before the worker has sent it: still one job, not two.
    await morningRounds(deps(), new Date(NOW.getTime() + 60_000))
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => j.workspaceId === a)).toHaveLength(1)
  })

  it('IT GOES ONLY TO HER: the agent’s own sign-in address, never a helper, a client or anyone else', async () => {
    sent.length = 0
    expect(await sendMorningEmail(deps(), a, '2026-12-02', LATER)).toBe('sent')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.to).toBe('agent-a@example.com')
    expect(sent[0]!.from).toBe('SunnyDay <today@sunnydaycrm.example>')
    expect(await agentAddress(db, a)).toBe('agent-a@example.com')
    // The list it printed is the list Today showed at that moment.
    expect(sent[0]!.text).toBe(morningLetter(await todayList(db, a, LATER), { appUrl: 'https://app.example.com', timeZone: 'America/Los_Angeles' }).text)
  })

  it('the code that sends takes its address from one place, the agent’s sign-in, and has no other way to be given one', () => {
    const code = readFileSync(fileURLToPath(new URL('../src/morning/send.ts', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    // One hand-over to the sender, and its address is the one looked up just above it.
    expect(code.match(/deps\.sender!?\(/g)).toHaveLength(1)
    expect(code).toContain('const to = await agentAddress(deps.db, workspaceId)')
    expect(code).toMatch(/deps\.sender!\(\{ from: deps\.from, to, \.\.\.letter,/)
    // The address is set once, and the only other mention of one is the shape of what the sender is handed.
    expect(code.match(/\bto\s*=/g)).toHaveLength(1)
    expect(code.match(/\bto\s*:/g)).toEqual(['to:'])
    // It reads no mailbox, touches no contact's addresses, and has no place for a recipient in what it is handed.
    expect(code).not.toMatch(/contactWay|mail\/gmail|mail\/imap|mailMessage|ToAddresses: \[(?!mail\.to\])/)
    expect(code).not.toMatch(/CcAddresses|BccAddresses|ReplyTo/)
  })

  it('the same day is never sent twice, even if she changes the time afterwards', async () => {
    expect(await sendMorningEmail(deps(), a, '2026-12-02', LATER)).toBe('already')
    expect(sent).toHaveLength(1)
    await saveMorning(db, a, { ...DEFAULT_MORNING, time: '10:00', timeZone: 'America/Los_Angeles' })
    expect(await morningRounds(deps(), new Date(NOW.getTime() + 3 * HOUR))).toBe(0)
    await saveMorning(db, a, { ...DEFAULT_MORNING, timeZone: 'America/Los_Angeles' })
  })

  it('THE DAY IS MARKED SENT BEFORE THE EMAIL IS HANDED OVER, so a worker that stops half-way can never send it a second time', async () => {
    // What the record says at the very moment the sender is called.
    let atHandOver = ''
    const watching = deps({
      sender: async () => {
        atHandOver = (await inWorkspace(db, quiet, (tx) => tx.select().from(morningSent)))[0]?.outcome ?? 'no record'
        // The worker stops here: it never hears back, and never writes anything more.
        return new Promise<void>(() => {})
      },
    })
    void sendMorningEmail(watching, quiet, '2026-12-02', NOW)
    for (let i = 0; i < 50 && atHandOver === ''; i++) await new Promise((r) => setTimeout(r, 20))
    expect(atHandOver).toBe('sent')
    // The job is picked up again after the worker restarts: nothing is sent.
    sent.length = 0
    expect(await sendMorningEmail(deps(), quiet, '2026-12-02', NOW)).toBe('already')
    expect(sent).toHaveLength(0)
    await inWorkspace(db, quiet, (tx) => tx.delete(morningSent))
  })

  it('a job that waited past three hours (the worker was down all morning) sends nothing: the day is skipped, once and for all', async () => {
    sent.length = 0
    const noon = new Date(NOW.getTime() + 5 * HOUR)
    expect(await sendMorningEmail(deps(), quiet, '2026-12-02', noon)).toBe('too_late')
    expect(sent).toHaveLength(0)
    // The round, asked again inside the three hours, queues nothing more for that day.
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    await morningRounds(deps(), new Date(NOW.getTime() + 2 * HOUR))
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => j.workspaceId === quiet)).toEqual([])
    expect(await sendMorningEmail(deps(), quiet, '2026-12-02', NOW)).toBe('already')
    // A job for yesterday, run today, is too late as well.
    expect(await sendMorningEmail(deps(), quiet, '2026-12-01', NOW)).toBe('too_late')
    expect(sent).toHaveLength(0)
    await inWorkspace(db, quiet, (tx) => tx.delete(morningSent))
  })

  it('WHILE TESTING (MORNING_EMAIL_ONLY_TO) only the one named sign-in address gets an email: nobody else, by the round or by a job already queued', async () => {
    const only = deps({ onlyTo: ' Agent-Quiet@Example.com ' })
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    sent.length = 0
    await morningRounds(only, NOW)
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => [a, quiet].includes(j.workspaceId)).map((j) => j.workspaceId)).toEqual([quiet])
    // Everyone else's Settings says it is not switched on yet; hers says it is.
    expect((await morningView(db, a)).ready).toBe(false)
    expect((await morningView(db, quiet)).ready).toBe(true)
    // A job for someone else, queued before the limit was set, sends nothing and marks nothing.
    const before = await inWorkspace(db, a, (tx) => tx.select().from(morningSent))
    expect(await sendMorningEmail(only, a, '2026-12-05', NOW)).toBe('off')
    expect(sent).toHaveLength(0)
    expect(await inWorkspace(db, a, (tx) => tx.select().from(morningSent))).toEqual(before)
    expect(await sendMorningEmail(only, quiet, '2026-12-02', NOW)).toBe('sent')
    expect(sent.map((m) => m.to)).toEqual(['agent-quiet@example.com'])
    // The named address is never where mail is sent: when it is nobody's sign-in address, nothing goes anywhere.
    sent.length = 0
    const stranger = deps({ onlyTo: 'someone-else@example.com' })
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    await inWorkspace(db, quiet, (tx) => tx.delete(morningSent))
    await morningRounds(stranger, NOW)
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => [a, quiet].includes(j.workspaceId))).toEqual([])
    for (const w of [a, quiet]) expect(await sendMorningEmail(stranger, w, '2026-12-02', NOW)).toBe('off')
    expect(sent).toHaveLength(0)
    expect(readFileSync(fileURLToPath(new URL('../src/morning/send.ts', import.meta.url)), 'utf8')).not.toMatch(/to: deps\.onlyTo|ToAddresses: \[[^\]]*onlyTo/)
    // EMPTY MEANS NOBODY, never everyone: a forgotten or misspelt setting sends nothing at all.
    const forgotten = deps({ onlyTo: '' })
    await morningRounds(forgotten, NOW)
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => [a, quiet].includes(j.workspaceId))).toEqual([])
    for (const w of [a, quiet]) expect(await sendMorningEmail(forgotten, w, '2026-12-06', NOW)).toBe('off')
    expect(sent).toHaveLength(0)
    expect((await morningView(db, quiet)).ready).toBe(false)
    // What the worker says at start-up, for each case. It never prints the address.
    expect(await whoMorningGoesTo(forgotten)).toMatch(/goes to NOBODY: MORNING_EMAIL_ONLY_TO is empty/)
    expect(await whoMorningGoesTo(stranger)).toMatch(/NO agent here, so nobody is sent anything/)
    expect(await whoMorningGoesTo(only)).toMatch(/^TESTING: .* that address is an agent here\. Nobody else is sent one\.$/)
    expect(await whoMorningGoesTo(only)).not.toMatch(/@/)
    expect(await whoMorningGoesTo(deps())).toMatch(/switched on for EVERYONE/)
    expect(await whoMorningGoesTo(deps({ on: false }))).toMatch(/switched off/)
    // Put back as it was for the tests that follow.
    await morningRounds(deps(), NOW)
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
  })

  it('of two runs for one day only one sends: the day is taken under the lock, before the list is read', async () => {
    sent.length = 0
    const both = await Promise.all([sendMorningEmail(deps(), quiet, '2026-12-02', NOW), sendMorningEmail(deps(), quiet, '2026-12-02', NOW)])
    expect(both.sort()).toEqual(['already', 'sent'])
    expect(sent).toHaveLength(1)
    await inWorkspace(db, quiet, (tx) => tx.delete(morningSent))
  })

  it('a day the sender refused is handed back and is not lost: the round queues it again if its job is gone, and a late refusal shows as a failure', async () => {
    const refusing = deps({ sender: async () => { throw new Error('refused') } })
    await expect(sendMorningEmail(refusing, quiet, '2026-12-02', NOW)).rejects.toThrow('refused')
    expect((await inWorkspace(db, quiet, (tx) => tx.select().from(morningSent)))[0]!.outcome).toBe('sending')
    // Its job is gone (it was abandoned): the next round, still inside the three hours, queues the day again.
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    await morningRounds(deps(), new Date(NOW.getTime() + 10 * 60_000))
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => j.workspaceId === quiet).map((j) => j.payload.day)).toEqual(['2026-12-02'])
    // Still refused when the three hours are up: that is a failure she is told about, not a quiet skip.
    expect(await sendMorningEmail(deps(), quiet, '2026-12-02', new Date(NOW.getTime() + 5 * HOUR))).toBe('too_late')
    expect((await inWorkspace(db, quiet, (tx) => tx.select().from(morningSent)))[0]!.outcome).toBe('failed')
    expect((await morningView(db, quiet)).lastFailed).toBe(true)
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    await inWorkspace(db, quiet, (tx) => tx.delete(morningSent))
  })

  it('A QUIET MORNING STILL SENDS "Nothing needs you today."', async () => {
    sent.length = 0
    expect(await sendMorningEmail(deps(), quiet, '2026-12-02', NOW)).toBe('sent')
    expect(sent[0]).toMatchObject({ to: 'agent-quiet@example.com', subject: 'Nothing needs you today' })
    expect(sent[0]!.text).toContain('Nothing needs you today.')
    expect(sent[0]!.text).toContain('Open SunnyDay: https://app.example.com/')
    expect(sent[0]!.text).not.toMatch(/New leads|Wrote to you|Notes to file|Build my list/)
    const [row] = await inWorkspace(db, quiet, (tx) => tx.select().from(morningSent))
    expect(row).toMatchObject({ day: '2026-12-02', outcome: 'sent', quiet: true })
  })

  it('A DAY SHE HAS UNTICKED SENDS NOTHING, even if a job for it was already in line', async () => {
    sent.length = 0
    // Thursday Dec 3 unticked.
    await saveMorning(db, quiet, { on: true, time: '07:00', days: [true, true, true, true, false, true, true], timeZone: 'America/Los_Angeles' })
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    await morningRounds(deps(), new Date(NOW.getTime() + DAY))
    // Workspace A's Thursday is ticked, so it has a job. The quiet one's is not, so it has none.
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).filter((j) => [a, quiet].includes(j.workspaceId)).map((j) => j.workspaceId)).toEqual([a])
    expect(await sendMorningEmail(deps(), quiet, '2026-12-03', new Date(NOW.getTime() + DAY))).toBe('off')
    expect(sent).toHaveLength(0)
    // Friday is ticked, with nothing on it: it sends.
    expect(await sendMorningEmail(deps(), quiet, '2026-12-04', new Date(NOW.getTime() + 2 * DAY))).toBe('sent')
    expect(sent[0]!.subject).toBe('Nothing needs you today')
  })

  it('switched off in Settings, nothing is queued and nothing is sent', async () => {
    sent.length = 0
    await saveMorning(db, quiet, { on: false, time: '07:00', days: DEFAULT_MORNING.days, timeZone: 'America/Los_Angeles' })
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    await morningRounds(deps(), new Date(NOW.getTime() + 3 * DAY))
    expect((await db.select().from(job).where(eq(job.kind, MORNING_EMAIL))).some((j) => j.workspaceId === quiet)).toBe(false)
    expect(await sendMorningEmail(deps(), quiet, '2026-12-05', new Date(NOW.getTime() + 3 * DAY))).toBe('off')
    expect(sent).toHaveLength(0)
  })

  it('TAPPING DONE removes the person from the next morning’s email', async () => {
    sent.length = 0
    expect((await todayList(db, a, new Date(NOW.getTime() + DAY))).wrote.map((w) => w.name)).toEqual(['Ann Parker'])
    await wroteDone(db, a, ann, new Date(NOW.getTime() + 5 * HOUR))
    expect(await sendMorningEmail(deps(), a, '2026-12-03', new Date(NOW.getTime() + DAY))).toBe('sent')
    expect(sent[0]!.text).not.toContain('Ann Parker')
    expect(sent[0]!.text).not.toContain('Wrote to you')
    expect(sent[0]!.subject).not.toContain('wrote to you')
  })

  it('with MORNING_EMAIL off in the host’s settings, or no sender set up, nothing is queued or sent, and Settings is told it is not ready', async () => {
    sent.length = 0
    await db.delete(job).where(eq(job.kind, MORNING_EMAIL))
    for (const off of [{ on: false }, { sender: null }, { from: '' }]) {
      expect(await morningRounds(deps(off), new Date(NOW.getTime() + 4 * DAY))).toBe(0)
      expect(await sendMorningEmail(deps(off), a, '2026-12-06', new Date(NOW.getTime() + 4 * DAY))).toBe('off')
    }
    expect(sent).toHaveLength(0)
    expect((await morningView(db, a)).ready).toBe(false)
    await morningRounds(deps(), new Date(NOW.getTime() + 4 * DAY - HOUR))
    expect((await morningView(db, a)).ready).toBe(true)
  })

  it('when Amazon refuses it, the day is not marked sent, so it is tried again; given up on, Settings says so', async () => {
    sent.length = 0
    refuse = true
    await expect(sendMorningEmail(deps(), a, '2026-12-07', new Date(NOW.getTime() + 5 * DAY))).rejects.toThrow()
    refuse = false
    expect(await sendMorningEmail(deps(), a, '2026-12-07', new Date(NOW.getTime() + 5 * DAY))).toBe('sent')
    expect(sent).toHaveLength(1)
    await morningGaveUp(db, a, '2026-12-08')
    expect((await morningView(db, a)).lastFailed).toBe(true)
    // A day given up on is not tried for ever.
    expect(await inWorkspace(db, a, (tx) => morningRoundsDay(tx))).toContain('2026-12-08')
  })

  it('an agent whose invitation was taken away gets nothing', async () => {
    sent.length = 0
    await removeInvite(db, 'agent-quiet@example.com')
    await saveMorning(db, quiet, { ...DEFAULT_MORNING, timeZone: 'America/Los_Angeles' })
    expect(await sendMorningEmail(deps(), quiet, '2026-12-09', new Date(NOW.getTime() + 7 * DAY))).toBe('nobody')
    expect(sent).toHaveLength(0)
  })
})

const morningRoundsDay = (tx: Parameters<Parameters<typeof inWorkspace>[2]>[0]) => tx.select({ day: morningSent.day }).from(morningSent).then((r) => r.map((x) => x.day))

describe('ONE AGENT’S TODAY LIST AND MORNING EMAIL ARE NEVER VISIBLE TO ANOTHER', () => {
  it('workspace B, asking for its own Today, sees none of A’s leads, people, notes or cards', async () => {
    expect((await todayList(db, a, LATER)).leads.length).toBeGreaterThan(0)
    expect(await todayList(db, b, LATER)).toEqual({ leads: [], wrote: [], notes: [], cards: 0 })
  })

  it('B’s morning email goes to B’s agent and holds nothing of A’s', async () => {
    sent.length = 0
    // B: New York, 6:15 AM, weekdays. Dec 2, 2026 is a Wednesday.
    expect(await sendMorningEmail(deps(), b, '2026-12-02', new Date('2026-12-02T11:15:00Z'))).toBe('sent')
    expect(sent).toHaveLength(1)
    expect(sent[0]!.to).toBe('agent-b@example.com')
    expect(sent[0]!.text).toContain('Nothing needs you today.')
    expect(JSON.stringify(sent[0])).not.toMatch(/Jane|Parker|agent-a/)
  })

  it('and the record of what was sent, and each one’s Done, stay behind the wall', async () => {
    expect((await inWorkspace(db, b, (tx) => tx.select().from(morningSent))).every((r) => r.workspaceId === b)).toBe(true)
    expect((await inWorkspace(db, a, (tx) => tx.select().from(leadAlert))).length).toBeGreaterThan(0)
    expect(await inWorkspace(db, b, (tx) => tx.select().from(leadAlert))).toEqual([])
  })
})

describe('the first words of a note, as Today shows them (Eric, Dec 3, 2026)', () => {
  it('a short note is shown whole', () => {
    expect(noteStart('Tom Parker wants a shop')).toBe('Tom Parker wants a shop')
    expect(noteStart('one two three four five six seven eight')).toBe('one two three four five six seven eight')
  })

  it('a longer one is cut after its eighth word, with … to say there is more', () => {
    expect(noteStart('Jane Roe called about the house on Cedar Street and wants to see it Friday')).toBe('Jane Roe called about the house on Cedar…')
  })

  it('it is cut at a word, never inside one, and a comma or full stop is not left hanging before the …', () => {
    expect(noteStart('Met Ann at the open house on Sunday, she is moving in June')).toBe('Met Ann at the open house on Sunday…')
    expect(noteStart('Ann. Wants. A. Shop. And. A. Big. Garage. Soon.')).toBe('Ann. Wants. A. Shop. And. A. Big. Garage…')
  })

  it('new lines and runs of spaces read as one space', () => {
    expect(noteStart('  Tom\n\nParker   wants\ta shop  ')).toBe('Tom Parker wants a shop')
  })

  it('eight very long words are cut sooner, still at a word, so a line stays short on a phone', () => {
    const long = 'Congratulations extraordinarily comprehensive documentation requirements notwithstanding considerable misunderstandings everywhere'
    const start = noteStart(long)
    expect(start.length).toBeLessThanOrEqual(NOTE_START_LETTERS + 1)
    expect(start).toBe('Congratulations extraordinarily comprehensive documentation…')
  })

  it('one unbroken run of letters, such as a web address, is cut where the line ends', () => {
    const start = noteStart(`https://example.com/${'a'.repeat(200)} is the listing`)
    expect(start).toHaveLength(NOTE_START_LETTERS + 1)
    expect(start.endsWith('…')).toBe(true)
  })

  it('what the fresh reviewer found (Dec 3, 2026): a picture letter is never cut in half', () => {
    const faces = noteStart(`a${'😀'.repeat(100)}`)
    expect(faces.isWellFormed()).toBe(true)
    expect(faces).toBe(`a${'😀'.repeat(NOTE_START_LETTERS - 1)}…`)
    expect(noteStart(`${'a'.repeat(59)}🇺🇸🇺🇸 more`)).toBe(`${'a'.repeat(59)}🇺🇸…`)
  })

  it('what the fresh reviewer found: a note of dots or dashes is not shown as a bare …, and … is never doubled', () => {
    expect(noteStart('... ... ... ... ... ... ... ... ...')).toBe('... ... ... ... ... ... ... ...…')
    expect(noteStart('— — — — — — — — nine')).toBe('— — — — — — — —…')
    expect(noteStart('one two three four five six seven eight… nine')).toBe('one two three four five six seven eight…')
  })

  it('what the fresh reviewer found: letters nobody can see are not words, so a note of only those says "Your note"', () => {
    expect(noteStart('​​ ⁠﻿')).toBe('')
    expect(noteStart('Tom​ Parker')).toBe('Tom Parker')
  })

  it('a note of no words gives nothing, and the screen says "Your note" in its place', () => {
    expect(noteStart('   \n ')).toBe('')
    const screen = readFileSync(fileURLToPath(new URL('../../app/src/today/today-screen.tsx', import.meta.url)), 'utf8')
    expect(screen).toContain("{n.start || 'Your note'}")
  })
})
