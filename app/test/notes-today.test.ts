// Notes, Today and the morning email at the app's door (Build 6): who
// may do what, as the server decides it, whatever a browser sends. A
// helper can add a note; only the agent who owns the workspace says where
// its facts go, taps Done, or changes the morning email. And one agent's
// notes, Today list and morning email settings are never another's.
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { addContact, addInput, addInvite, getContact, inWorkspace, mailMessage, membership, note, noteFact, saveGmailConnection, sortNote, todayDone, type Sorter } from '@sunnyday/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TEST_DATABASE_URL } from './global-setup'

const SECRET = 'n'.repeat(40)
Object.assign(process.env, {
  DATABASE_URL: TEST_DATABASE_URL,
  APP_URL: 'https://app.example.com',
  SIGNIN_SECRET: SECRET,
  SIGNIN_GOOGLE_CLIENT_ID: 'client-id',
  SIGNIN_GOOGLE_CLIENT_SECRET: 'client-secret',
  CONNECTION_KEY: 'd'.repeat(40),
  FIRST_INVITES: '',
  SENTRY_DSN: '',
})

const { getSignIn, signedIn } = await import('@/auth/auth.server')
const { closeServer, getDb, setReady } = await import('@/server/db.server')
const notes = await import('@/notes/notes.server')
const today = await import('@/today/today.server')
const settings = await import('@/settings/settings.server')

setReady(true)
const db = getDb()
afterAll(closeServer)

async function person(email: string) {
  await addInvite(db, email)
  const a = (await getSignIn().$context).internalAdapter
  const user = await a.createUser({ email, name: email.split('@')[0]!, emailVerified: true }, { method: 'test' })
  const { token } = await a.createSession(user.id)
  const cookie = `__Secure-sunnyday.session_token=${encodeURIComponent(`${token}.${createHmac('sha256', SECRET).update(token).digest('base64')}`)}`
  return { cookie, me: (await signedIn(new Headers({ cookie })))! }
}

let agent: Awaited<ReturnType<typeof person>>
let helper: Awaited<ReturnType<typeof person>>
let other: Awaited<ReturnType<typeof person>>
let tom = ''
let othersPerson = ''
const sorter: Sorter = async (input) => ({ result: { facts: [{ text: 'Likes fly fishing', person: input.people[0]?.n ?? null, personName: null, part: 'personal', value: null, relation: null }] }, costDollars: 0.001 })
const lead = (fullName: string, email: string) => addInput.parse({ business: false, fullName, email, buyer: true, seller: false, foundBy: 'unknown' })

beforeAll(async () => {
  agent = await person('notes-agent@example.com')
  other = await person('notes-other@example.com')
  helper = await person('notes-helper@example.com')
  // The helper works in the agent's workspace, as a helper.
  await db.update(membership).set({ workspaceId: agent.me.workspaceId, role: 'helper' }).where(eq(membership.userId, helper.me.userId))
  helper.me = (await signedIn(new Headers({ cookie: helper.cookie })))!
  tom = (await addContact(db, agent.me.workspaceId, lead('Tom Parker', 'tom@parker.example'), null)).ids[0]!
  othersPerson = (await addContact(db, other.me.workspaceId, lead('Olive Other', 'olive@other.example'), null)).ids[0]!
  const box = await saveGmailConnection(db, 'd'.repeat(40), agent.me.workspaceId, { address: 'amy@amysite.example', refreshToken: 'LASTING' })
  await inWorkspace(db, agent.me.workspaceId, (tx) => tx.insert(mailMessage).values({ workspaceId: agent.me.workspaceId, mailboxId: box, providerId: 'm1', direction: 'in', fromEmail: 'tom@parker.example', toLine: 'amy@amysite.example', subject: 'Hello', excerpt: 'x', sentAt: new Date(Date.now() - 60 * 60_000) }))
})

const waitingFact = async () => (await notes.notesPage(agent.me)).waiting.flatMap((n) => n.facts).find((f) => f.answer === 'waiting')!

describe('A HELPER CAN ADD A NOTE; ONLY THE AGENT APPROVES WHERE ITS FACTS GO', () => {
  it('a helper’s note is saved, marked as waiting, and shows who added it', async () => {
    expect(helper.me).toMatchObject({ workspaceId: agent.me.workspaceId, role: 'helper' })
    expect(await notes.addNote(helper.me, { text: 'Tom Parker likes fly fishing', aboutContactId: null })).toEqual({ ok: true })
    const view = await notes.notesPage(agent.me)
    expect(view.waiting).toHaveLength(1)
    expect(view.waiting[0]).toMatchObject({ text: 'Tom Parker likes fly fishing', state: 'sorting', byHelper: 'notes-helper' })
    expect(view.canFile).toBe(true)
    expect((await notes.notesPage(helper.me)).canFile).toBe(false)
  })

  it('the helper cannot file it by hand, say Yes or No, or keep it on its own: nothing changes', async () => {
    const noteId = (await notes.notesPage(agent.me)).waiting[0]!.id
    expect(await notes.byHand(helper.me, noteId)).toMatchObject({ ok: false, message: 'Only the agent who owns this workspace can file a note.' })
    await sortNote({ db, sorter, on: true }, agent.me.workspaceId, noteId)
    const f = await waitingFact()
    expect(f).toMatchObject({ text: 'Likes fly fishing', personName: 'Tom Parker' })
    const yes = { factId: f.id, contactId: tom, part: 'personal' as const, text: f.text, value: null, relation: null }
    expect(await notes.yes(helper.me, yes)).toMatchObject({ ok: false })
    expect(await notes.no(helper.me, f.id)).toMatchObject({ ok: false })
    expect(await notes.keep(helper.me, f.id)).toMatchObject({ ok: false })
    expect(await notes.toNewPerson(helper.me, f.id, tom)).toMatchObject({ ok: false })
    expect((await waitingFact()).id).toBe(f.id)
    expect((await getContact(db, agent.me.workspaceId, tom))!.personalNotes).toBeNull()
  })

  it('the agent says Yes, and the detail is on the person’s page with "from your note on" and the date', async () => {
    const f = await waitingFact()
    expect(await notes.yes(agent.me, { factId: f.id, contactId: tom, part: 'personal', text: f.text, value: null, relation: null })).toEqual({ ok: true })
    const page = (await getContact(db, agent.me.workspaceId, tom))!
    expect(page.personalNotes).toBe('Likes fly fishing')
    expect(page.sources).toEqual([{ kind: 'personal', value: 'Likes fly fishing', line: expect.stringMatching(/^from your note on [A-Z][a-z]{2} \d{1,2}, 20\d\d$/), fromNote: true }])
    // Answered once: a second answer is refused in plain words.
    expect(await notes.no(agent.me, f.id)).toEqual({ ok: false, message: 'That fact has already been answered.' })
  })
})

describe('ONE AGENT’S NOTES AND TODAY LIST ARE NEVER VISIBLE TO ANOTHER AGENT', () => {
  it('the other agent’s Notes screen and Today are empty of them', async () => {
    await notes.addNote(agent.me, { text: 'Tom Parker wants a shop', aboutContactId: tom })
    const mine = await today.todayView(agent.me)
    expect(mine.wrote.map((w) => w.name)).toEqual(['Tom Parker'])
    expect(mine.notes).toHaveLength(1)
    expect(await notes.notesPage(other.me)).toMatchObject({ waiting: [], byPerson: [], onTheirOwn: [] })
    expect(await today.todayView(other.me)).toMatchObject({ leads: [], wrote: [], notes: [], cards: 0 })
    expect(JSON.stringify([await notes.notesPage(other.me), await today.todayView(other.me)])).not.toMatch(/Parker|fishing|shop/)
  })

  it('the other agent cannot answer her fact, file her note, put a fact on her person, or reach her person through a note of their own', async () => {
    const noteId = (await notes.notesPage(agent.me)).waiting[0]!.id
    expect(await notes.byHand(other.me, noteId)).toMatchObject({ ok: false })
    await sortNote({ db, sorter, on: true }, agent.me.workspaceId, noteId)
    const f = await waitingFact()
    expect(await notes.yes(other.me, { factId: f.id, contactId: othersPerson, part: 'personal', text: 'x', value: null, relation: null })).toMatchObject({ ok: false })
    expect(await notes.no(other.me, f.id)).toMatchObject({ ok: false })
    expect(await notes.keep(other.me, f.id)).toMatchObject({ ok: false })
    expect((await waitingFact()).id).toBe(f.id)
    // Her own fact can never land on another workspace's person, and a note of theirs is never linked to hers.
    expect(await notes.yes(agent.me, { factId: f.id, contactId: othersPerson, part: 'personal', text: f.text, value: null, relation: null })).toMatchObject({ ok: false, message: 'That person is no longer in your contacts. Choose someone else.' })
    await notes.addNote(other.me, { text: 'A note of their own', aboutContactId: tom })
    const [theirs] = await inWorkspace(db, other.me.workspaceId, (tx) => tx.select().from(note))
    expect(theirs!.aboutContactId).toBeNull()
    expect(await inWorkspace(db, other.me.workspaceId, (tx) => tx.select().from(noteFact))).toEqual([])
  })
})

describe('Today, at the app’s door', () => {
  it('a helper sees Today and cannot tap Done; another agent cannot clear her person', async () => {
    expect((await today.todayView(helper.me)).canChange).toBe(false)
    expect(await today.done(helper.me, tom)).toMatchObject({ ok: false })
    expect(await today.done(other.me, tom)).toMatchObject({ ok: false })
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(todayDone))).toEqual([])
    expect((await today.todayView(agent.me)).wrote).toHaveLength(1)
  })

  it('the agent taps Done and the person is gone from Today', async () => {
    expect(await today.done(agent.me, tom)).toEqual({ ok: true })
    expect((await today.todayView(agent.me)).wrote).toEqual([])
  })

  it('her time zone is learned from the agent’s own device, never a helper’s', async () => {
    await today.learnZone(helper.me, 'Pacific/Honolulu')
    expect((await today.todayView(agent.me)).timeZone).toBe('America/Los_Angeles')
    await today.learnZone(agent.me, 'America/Denver')
    expect((await today.todayView(agent.me)).timeZone).toBe('America/Denver')
    expect((await today.todayView(other.me)).timeZone).toBe('America/Los_Angeles')
  })
})

describe('the morning email in Settings', () => {
  const none = [false, false, false, false, false, false, false]
  const weekdays = [false, true, true, true, true, true, false]

  it('starts at 7:00 AM, every day, switched on, and shows the agent where it goes: her own sign-in address', async () => {
    expect((await settings.settingsView(agent.me)).morning).toMatchObject({ on: true, time: '07:00', days: [true, true, true, true, true, true, true], to: 'notes-agent@example.com', ready: false })
  })

  it('only the agent changes it; a helper cannot, and is not shown her address', async () => {
    expect(await settings.changeMorning(helper.me, { on: false, time: '09:00', days: weekdays, timeZone: 'America/Denver' })).toMatchObject({ ok: false })
    expect((await settings.settingsView(helper.me)).morning).toMatchObject({ on: true, time: '07:00', to: null })
    expect(await settings.changeMorning(agent.me, { on: true, time: '06:30', days: weekdays, timeZone: 'America/Denver' })).toEqual({ ok: true })
    expect((await settings.settingsView(agent.me)).morning).toMatchObject({ on: true, time: '06:30', days: weekdays })
  })

  it('WITH EVERY DAY UNTICKED, SETTINGS SHOWS THE MORNING EMAIL AS SWITCHED OFF', async () => {
    await settings.changeMorning(agent.me, { on: true, time: '06:30', days: none, timeZone: 'America/Denver' })
    expect((await settings.settingsView(agent.me)).morning).toMatchObject({ on: false, days: none })
    // Switching it back on with no day ticked ticks all seven.
    await settings.changeMorning(agent.me, { on: true, time: '06:30', days: none, timeZone: 'America/Denver' })
    expect((await settings.settingsView(agent.me)).morning).toMatchObject({ on: true, days: [true, true, true, true, true, true, true] })
  })

  it('one agent’s choices are never another’s', async () => {
    expect((await settings.settingsView(other.me)).morning).toMatchObject({ on: true, time: '07:00', to: 'notes-other@example.com' })
  })
})

describe('the help pages name the buttons exactly as the screens do', () => {
  const src = (f: string) => readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8')
  const help = (f: string) => readFileSync(fileURLToPath(new URL(`../../docs/help/${f}`, import.meta.url)), 'utf8').replace(/\s+/g, ' ')
  const NAMES: Array<[screen: string, page: string, names: string[]]> = [
    ['notes/note-panel.tsx', 'tasks/add-a-note.md', ['Save note', 'Go to Notes', 'Add another note', 'Close']],
    ['notes/notes-screen.tsx', 'tasks/file-a-note.md', ['Yes', 'No', 'Change', 'Pick a different person', 'Which part of their page', 'The words to save', 'Yes, save it', 'Add a new person', 'Keep as a note on its own', 'File it myself', 'Waiting to be filed', 'Filed, by person', 'Notes on their own']],
    ['notes/notes-screen.tsx', 'screens/notes.md', ['Waiting to be filed', 'Filed, by person', 'Notes on their own', 'Yes', 'No', 'Change', 'File it myself', 'Pick a person']],
    ['today/today-screen.tsx', 'screens/today.md', ['Open Notes', 'Open Build my list', 'Open', 'Done']],
    ['today/today-screen.tsx', 'tasks/wrote-to-you.md', ['Open', 'Done']],
    ['settings/settings-screen.tsx', 'tasks/morning-email.md', ['Morning email', 'Send me the morning email', 'Time', 'Days', 'Your time zone', 'Save morning email']],
    ['frame/frame.tsx', 'tasks/add-a-note.md', ['Note', 'Add']],
  ]

  it('every name a help page puts in bold for these screens is on the screen, word for word', () => {
    for (const [screen, page, names] of NAMES) {
      for (const name of names) {
        expect(src(screen), `${screen} shows "${name}"`).toContain(name)
        expect(help(page), `${page} has **${name}**`).toContain(`**${name}**`)
      }
    }
  })

  it('the four headings on Today, the quiet sentence and the "no days" sentence are the app\'s own words in the help', async () => {
    const { NOTHING_TODAY, NO_DAYS, TODAY_HEADINGS, NOTE_PARTS } = await import('@sunnyday/shared/rules')
    for (const heading of Object.values(TODAY_HEADINGS)) expect(help('screens/today.md')).toContain(`**${heading}**`)
    expect(help('screens/today.md')).toContain(`**${NOTHING_TODAY}**`)
    expect(help('tasks/morning-email.md')).toContain(`**${NO_DAYS}**`)
    // Every part of a page a fact can go to is named in the help, in bold, as the screen names it.
    for (const p of NOTE_PARTS) expect(help('tasks/file-a-note.md'), p.label).toContain(`**${p.label}**`)
    expect(help('tasks/file-a-note.md')).toContain('**from your note on**')
  })
})

describe('the words on the screens', () => {
  const read = (f: string) => readFileSync(fileURLToPath(new URL(`../src/${f}`, import.meta.url)), 'utf8')
  /** What she reads: the text between tags and inside quotes, with the code's own comments taken out. */
  const shown = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

  it('the Note button is in the frame every screen sits in, beside Add, on a phone and on a computer', () => {
    const frame = shown('frame/frame.tsx')
    expect(frame).toMatch(/<NoteButton onClick=\{openNote\} compact \/>\s*<AddLink compact \/>/)
    expect(frame).toMatch(/<NoteButton onClick=\{onNote\} className="flex-1" \/>\s*<AddLink className="flex-1" \/>/)
    expect(frame).toContain('<NotePanel pathname={pathname}')
  })

  it('the panel says "Save note", says she may speak it, and that no sound is kept; it keeps her words nowhere but the server', () => {
    const panel = shown('notes/note-panel.tsx')
    expect(panel).toContain('Save note')
    expect(panel).toContain('tap the microphone on your keyboard and say it')
    expect(panel).toContain('never the sound')
    expect(panel).not.toMatch(/localStorage|sessionStorage|document\.cookie|console\.|MediaRecorder|getUserMedia|SpeechRecognition/)
  })

  it('each fact has Yes, No and Change; a fact about nobody she knows offers "Add a new person" or "Keep as a note on its own"', () => {
    const screen = shown('notes/notes-screen.tsx')
    for (const words of ['Yes', 'No', 'Change', 'Add a new person', 'Keep as a note on its own', 'Waiting to be filed', 'Filed, by person', 'Pick a different person', 'Which part of their page']) expect(screen, words).toContain(words)
  })

  it('"Wrote to you" is never headed Waiting or Unanswered, and nothing calls a person or a thread unanswered, ignored or overdue', () => {
    const screen = shown('today/today-screen.tsx')
    expect(screen).toContain('TODAY_HEADINGS.wrote')
    for (const f of ['today/today-screen.tsx', 'notes/notes-screen.tsx', 'notes/note-panel.tsx']) expect(shown(f), f).not.toMatch(/unanswered|ignored|overdue|no reply|not replied|haven.t replied|awaiting/i)
    expect(screen).not.toMatch(/>\s*Waiting\s*</)
    expect(screen).toContain('Open')
    expect(screen).toContain('Done')
    expect(screen).toContain('NOTHING_TODAY')
  })

  it('no exclamation marks, no counts in badges, and no technical words in what she reads', () => {
    for (const f of ['today/today-screen.tsx', 'notes/notes-screen.tsx', 'notes/note-panel.tsx']) {
      // The words between tags on one line, and the sentences handed to a notice or a placeholder.
      const said = [...shown(f).matchAll(/>\s*([A-Z][^<>{}=\n]{2,})</g), ...shown(f).matchAll(/(?:placeholder="|'|`)([A-Z][^"'`\n]{12,})/g), ...shown(f).matchAll(/^\s+([A-Z][^<>{}=;()\n]{2,})$/gm)].map((m) => m[1]!.trim()).filter(Boolean)
      expect(said.length, f).toBeGreaterThan(3)
      for (const s of said) expect(s, `${f}: ${s}`).not.toMatch(/!|\b(AI model|token|schema|database|server|queue|job|API|JSON|null|undefined)\b/i)
    }
  })
})
