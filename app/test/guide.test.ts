// The SunnyDay Guide at the app's door (Build 5b). What the brief asks to
// be proven:
//  - with the monthly AI limit reached, Help still answers;
//  - the Guide has no way to read contacts, mail or notes;
//  - a question is saved only on her own tap;
//  - the support page opens for the support sign-in and for nobody else.
// The AI here is a pretend one, so no test ever makes a paid call.
import { createHmac } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GuideFault, addInvite, aiBudget, aiSpend, contact, guideQuestion, inWorkspace, mailMessage, mailbox, membership, setAiLimit, storyEvent, type GuideAsker, type GuideInput } from '@sunnyday/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TEST_DATABASE_URL } from './global-setup'

const SECRET = 'g'.repeat(40)
const SUPPORT = 'guide-support@example.com'
Object.assign(process.env, {
  DATABASE_URL: TEST_DATABASE_URL,
  APP_URL: 'https://app.example.com',
  SIGNIN_SECRET: SECRET,
  SIGNIN_GOOGLE_CLIENT_ID: 'client-id',
  SIGNIN_GOOGLE_CLIENT_SECRET: 'client-secret',
  CONNECTION_KEY: 'c'.repeat(40),
  FIRST_INVITES: '',
  SENTRY_DSN: '',
  // No key: the Guide starts switched off, and a test hands in a pretend AI.
  ANTHROPIC_API_KEY: '',
  SUPPORT_EMAIL: SUPPORT,
})

const { getSignIn, signedIn } = await import('@/auth/auth.server')
const { closeServer, getDb, getServer, setReady } = await import('@/server/db.server')
const guide = await import('@/guide/guide.server')
const { GUIDE_JOB, HELP_PAGES } = await import('@/guide/help.server')
const support = await import('@/support/support.server')
const { suggestionsFor } = await import('@/guide/suggestions')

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
let eric: Awaited<ReturnType<typeof person>>
let personId = ''

/** A pretend AI that notes exactly what it was handed, and answers as told. */
const handed: GuideInput[] = []
const pretend =
  (said: Awaited<ReturnType<GuideAsker>>['result'], costDollars = 0.004): GuideAsker =>
  async (input) => {
    handed.push(input)
    return { result: said, costDollars }
  }
const searchSteps = { said: 'answer' as const, intro: 'Search looks at every detail.', steps: ['Tap **Menu** at the top right, then **Contacts**.', 'Tap the box that says **Search by any detail**.'], page: 'tasks/search.md', screen: 'Contacts' as const }

const saved = (workspaceId: string) => inWorkspace(db, workspaceId, (tx) => tx.select().from(guideQuestion))

beforeAll(async () => {
  agent = await person('guide-agent@example.com')
  other = await person('guide-other@example.com')
  helper = await person('guide-helper@example.com')
  eric = await person(SUPPORT)
  await db.update(membership).set({ workspaceId: agent.me.workspaceId, role: 'helper' }).where(eq(membership.userId, helper.me.userId))
  helper.me = (await signedIn(new Headers({ cookie: helper.cookie })))!
  // Things of hers the Guide must never see: a contact with private notes, a note in their story, and an email.
  personId = await inWorkspace(db, agent.me.workspaceId, async (tx) => {
    const [c] = await tx
      .insert(contact)
      .values({ workspaceId: agent.me.workspaceId, fullName: 'Parker Zebrawood', buyerStage: 'Talking', personalNotes: 'Has a dog called QUILLFEATHER', homeAddress: '12 Marmoset Lane' })
      .returning({ id: contact.id })
    await tx.insert(storyEvent).values({ workspaceId: agent.me.workspaceId, contactId: c!.id, kind: 'note', body: { text: 'Wants a view of the water PLOVERWORD' } })
    const [box] = await tx.insert(mailbox).values({ workspaceId: agent.me.workspaceId, kind: 'gmail', role: 'main', address: 'guide-agent@example.com', sealed: 'x' }).returning({ id: mailbox.id })
    await tx.insert(mailMessage).values({ workspaceId: agent.me.workspaceId, mailboxId: box!.id, providerId: 'm1', direction: 'in', fromEmail: 'parker@example.com', toLine: 'guide-agent@example.com', subject: 'About the HERONWORD house', excerpt: 'Can we see it', sentAt: new Date() })
    return c!.id
  })
})

describe('the help folder is packed into the app', () => {
  const HELP = fileURLToPath(new URL('../../docs/help', import.meta.url))
  const under = (dir: string): string[] => readdirSync(join(HELP, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? under(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name).split('\\').join('/')] : []))

  it('every page on disk is known to the Guide, so a build\'s new pages are known the day it ships', () => {
    expect(HELP_PAGES.map((p) => p.path).sort()).toEqual(under('').sort())
    expect(HELP_PAGES.find((p) => p.path === 'README.md')?.text).toContain('Screens with no help yet')
  })

  it('its job comes from agents/guide, in plain English, with the examples', () => {
    expect(GUIDE_JOB).toContain('You are the SunnyDay Guide.')
    expect(GUIDE_JOB).toContain('Examples of good and bad replies')
    expect(GUIDE_JOB).toMatch(/You never act/)
    expect(GUIDE_JOB).toMatch(/cannot see the contacts, leads, mail, notes/)
    expect(GUIDE_JOB).toMatch(/legal, tax, lending or pricing advice/)
  })
})

describe('asking', () => {
  it('with no key in the host\'s settings it says it is not switched on, and nothing is spent', async () => {
    guide.setGuideAsker(undefined)
    expect(getServer().settings.ANTHROPIC_API_KEY).toBe('')
    expect(await guide.ask(agent.me, { question: 'How do I search?', address: '/contacts' })).toEqual({ said: 'off', intro: 'The SunnyDay Guide is not switched on yet.', steps: [], page: null, goTo: null })
    expect(await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select().from(aiSpend))).toEqual([])
  })

  it('answers in steps, names the help page, and offers the screen to go to', async () => {
    guide.setGuideAsker(pretend(searchSteps))
    const shown = await guide.ask(agent.me, { question: 'How do I find someone?', address: '/settings' })
    expect(shown).toEqual({ said: 'answer', intro: 'Search looks at every detail.', steps: searchSteps.steps, page: { path: 'tasks/search.md', title: 'Search your contacts' }, goTo: 'Contacts' })
  })

  it('"What is this?" is asked with the screen she is on', async () => {
    handed.length = 0
    guide.setGuideAsker(pretend({ said: 'answer', intro: 'This is Settings.', steps: ['**Mail** connects your Gmail.'], page: 'screens/settings.md', screen: 'Settings' }))
    expect((await guide.ask(agent.me, { question: 'What is this?', address: '/settings' })).page?.path).toBe('screens/settings.md')
    await guide.ask(agent.me, { question: 'What is this?', address: '/contacts' })
    expect(handed.map((h) => [h.screen, h.place])).toEqual([['Settings', 'the Settings screen'], ['Contacts', 'the Contacts screen']])
  })

  it('WITH THE MONTHLY AI LIMIT REACHED, Help still answers, and her limit is not charged for it', async () => {
    await setAiLimit(db, agent.me.workspaceId, 0)
    expect((await aiBudget(db, agent.me.workspaceId)).paused).toBe(true)
    guide.setGuideAsker(pretend(searchSteps))
    expect((await guide.ask(agent.me, { question: 'How do I search?', address: '/contacts' })).said).toBe('answer')
    expect((await aiBudget(db, agent.me.workspaceId)).spentCents).toBe(0)
    const spent = await inWorkspace(db, agent.me.workspaceId, (tx) => tx.select({ agent: aiSpend.agent }).from(aiSpend))
    expect(new Set(spent.map((s) => s.agent))).toEqual(new Set(['guide']))
  })

  it('a guess is never shown: a button no help page has becomes "I don\'t have an answer for that yet"', async () => {
    guide.setGuideAsker(pretend({ ...searchSteps, steps: ['Tap **Export**, then **Print labels**.'] }))
    expect(await guide.ask(agent.me, { question: 'How do I print labels?', address: '/contacts' })).toEqual({ said: 'no_answer', intro: 'I don’t have an answer for that yet.', steps: [], page: null, goTo: null })
  })

  it('something not built gets "That isn\'t available yet", in the app\'s own words', async () => {
    guide.setGuideAsker(pretend({ said: 'not_available', intro: 'Deals are great and coming very soon!', steps: [], page: null, screen: 'Deals' }))
    expect(await guide.ask(agent.me, { question: 'How do I add a deal?', address: '/deals' })).toEqual({ said: 'not_available', intro: 'That isn’t available yet.', steps: [], page: null, goTo: null })
  })

  it('advice is declined in the app\'s own words, with who to ask', async () => {
    guide.setGuideAsker(pretend({ said: 'advice', intro: 'Offer 5 percent under asking.', steps: [], page: null, screen: null }))
    const shown = await guide.ask(agent.me, { question: 'What should I offer?', address: '/contacts' })
    expect(shown.intro).toMatch(/can’t give legal, tax, lending or pricing advice/)
    expect(shown.intro).toMatch(/lawyer, an accountant, a lender or your managing broker/)
    expect(shown.intro).not.toMatch(/percent/)
  })

  it('one question at a time for a workspace: a second, asked while the first is being answered, never reaches the AI', async () => {
    handed.length = 0
    let let_go = () => {}
    const waiting = new Promise<void>((r) => (let_go = r))
    guide.setGuideAsker(async (input) => {
      handed.push(input)
      await waiting
      return { result: searchSteps, costDollars: 0.004 }
    })
    const first = guide.ask(agent.me, { question: 'How do I search?', address: '/contacts' })
    await new Promise((r) => setTimeout(r, 50))
    expect((await guide.ask(helper.me, { question: 'And again?', address: '/contacts' })).said).toBe('trouble')
    // Another workspace is not kept waiting by hers.
    const theirs = guide.ask(other.me, { question: 'How do I search?', address: '/contacts' })
    await new Promise((r) => setTimeout(r, 50))
    let_go()
    expect((await first).said).toBe('answer')
    expect((await theirs).said).toBe('answer')
    expect(handed).toHaveLength(2)
    // And once answered, she can ask again.
    guide.setGuideAsker(pretend(searchSteps))
    expect((await guide.ask(agent.me, { question: 'How do I search?', address: '/contacts' })).said).toBe('answer')
  })

  it('"What is this?" on a screen with nothing built is "That isn\'t available yet", and the AI is not asked', async () => {
    handed.length = 0
    guide.setGuideAsker(async (input) => {
      handed.push(input)
      return { result: { said: 'no_answer', intro: '', steps: [], page: null, screen: null }, costDollars: 0.004 }
    })
    for (const address of ['/approvals', '/deals', '/money', '/website', '/agents']) expect((await guide.ask(agent.me, { question: 'What is this?', address })).said, address).toBe('not_available')
    expect(handed).toHaveLength(0)
    // A how-to asked from any of those screens still goes to the help pages, and its steps are shown.
    handed.length = 0
    guide.setGuideAsker(async (input) => {
      handed.push(input)
      return { result: searchSteps, costDollars: 0.004 }
    })
    const from = ['/', '/approvals', '/deals', '/notes', '/money', '/website', '/agents']
    for (const address of from) expect((await guide.ask(agent.me, { question: 'How do I connect my Gmail?', address })).said, address).toBe('answer')
    expect(handed).toHaveLength(from.length)
  })

  it('"Take me there" is the help page\'s own screen, whatever screen the AI named', async () => {
    guide.setGuideAsker(pretend({ said: 'answer', intro: '', steps: ['Tap **Connect Gmail**.'], page: 'tasks/connect-gmail.md', screen: 'Contacts' }))
    expect((await guide.ask(agent.me, { question: 'How do I connect my Gmail?', address: '/contacts' })).goTo).toBe('Settings')
  })

  it('a button from some other help page is a guess too', async () => {
    guide.setGuideAsker(pretend({ ...searchSteps, steps: ['Tap **Menu**, then **Contacts**, then **Export**.'] }))
    expect((await guide.ask(agent.me, { question: 'How do I export my contacts?', address: '/contacts' })).said).toBe('no_answer')
  })

  it('when the AI fails she is told plainly, and her question is in no log line', async () => {
    const lines: string[] = []
    const real = console.error
    console.error = (...a: unknown[]) => void lines.push(a.join(' '))
    try {
      guide.setGuideAsker(async () => {
        throw new Error('the service is busy')
      })
      expect((await guide.ask(agent.me, { question: 'SECRETQUESTIONWORD how do I search?', address: '/contacts' })).said).toBe('trouble')
      // A request the AI service turned down is trouble that can be seen, with its number, not a quiet "no answer".
      guide.setGuideAsker(async () => {
        throw new GuideFault('the AI service answered 400')
      })
      expect((await guide.ask(agent.me, { question: 'SECRETQUESTIONWORD again', address: '/contacts' })).said).toBe('trouble')
    } finally {
      console.error = real
    }
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('the AI service answered 400')
    expect(lines.join('\n')).not.toContain('SECRETQUESTIONWORD')
  })
})

describe('THE GUIDE HAS NO WAY TO READ CONTACTS, MAIL OR NOTES', () => {
  it('asked about a person, on that person\'s own page, the AI is handed her question, the screen\'s name and the help folder, and nothing of hers', async () => {
    handed.length = 0
    guide.setGuideAsker(pretend({ ...searchSteps, ownData: true }))
    const shown = await guide.ask(agent.me, { question: 'Where is the Parker contact?', address: `/contacts/${personId}` })
    expect(shown.intro).toBe('I can show you how to search.')
    expect(handed).toHaveLength(1)
    const sent = handed[0]!
    expect(Object.keys(sent).sort()).toEqual(['job', 'pages', 'place', 'question', 'screen'])
    expect(sent).toMatchObject({ question: 'Where is the Parker contact?', screen: 'Contacts', place: 'a person’s page', job: GUIDE_JOB })
    expect(sent.pages).toBe(HELP_PAGES)
    const everything = JSON.stringify(sent)
    for (const hers of ['Zebrawood', 'QUILLFEATHER', 'Marmoset', 'PLOVERWORD', 'HERONWORD', 'parker@example.com', personId, agent.me.workspaceId, agent.me.email]) expect(everything, hers).not.toContain(hers)
  })

  const SRC = fileURLToPath(new URL('../src', import.meta.url))
  const code = (f: string) => readFileSync(join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const guideFiles = readdirSync(join(SRC, 'guide')).map((f) => `guide/${f}`)

  it('the Guide\'s files bring in only what it needs: its allowance, saving her question, and the AI call', () => {
    // Every name the Guide takes from the shared package. Adding one here is a decision, not a chore.
    const ALLOWED = ['GuideFault', 'GuideRestingError', 'claudeGuide', 'saveGuideQuestion', 'withGuideAllowance', 'GuideAsker']
    const taken = guideFiles.flatMap((f) => [...code(f).matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'@sunnyday\/shared'/g)].flatMap((m) => m[1]!.split(',').map((n) => n.replace(/\btype\b/, '').trim()).filter(Boolean)))
    expect(taken.length).toBeGreaterThan(0)
    for (const name of taken) expect(ALLOWED, name).toContain(name)
    // And there is no other way in: every mention of the shared package is one of those plain lists of names, or its browser-safe rules.
    for (const f of guideFiles) {
      const text = code(f)
      const mentions = text.match(/@sunnyday\/shared[^'"`]*/g) ?? []
      for (const m of mentions) expect(['@sunnyday/shared', '@sunnyday/shared/rules'], `${f}: ${m}`).toContain(m)
      expect(text, f).not.toMatch(/import\s*\*|import\(|require\(|\.query\./)
      expect((text.match(/from\s+'@sunnyday\/shared'/g) ?? []).length, f).toBe((text.match(/import\s+(?:type\s+)?\{[^}]*\}\s+from\s+'@sunnyday\/shared'/g) ?? []).length)
    }
  })

  it('and reach into no other part of the app, the database or the workspace wall', () => {
    for (const f of guideFiles) {
      const text = code(f)
      const fromApp = [...text.matchAll(/from\s+'@\/([^']+)'/g)].map((m) => m[1]!)
      for (const path of fromApp) expect(path, `${f} imports @/${path}`).toMatch(/^(guide\/|auth\/auth\.(server|functions)$|server\/db\.server$|components\/ui\/|lib\/)/)
      // ("asking" is the Guide's own short list of workspaces mid-question, not the database.)
      expect(text, f).not.toMatch(/inWorkspace|\.select\(|\.insert\(|\.update\(|(?<!asking)\.delete\(|\.execute\(|drizzle-orm/)
      // None of the code that reads her people, her mail, her lists or her leads is named anywhere in it.
      expect(text, f).not.toMatch(/\b(getContact\w*|findContacts|addContactIn|mailMessage|mailbox|storyEvent|listPerson|listMail|leadAlerts?|formSubmission|personalNotes)\b/)
    }
  })

  it('the conversation is kept nowhere: not in the browser\'s storage, not in a cookie, not in a log', () => {
    for (const f of guideFiles) {
      const text = code(f)
      expect(text, f).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/)
      expect(text, f).not.toMatch(/console\.(log|info|warn)\(/)
      expect(text, f).not.toMatch(/console\.error\([^)]*(question|input)/)
    }
  })

  it('what an answer shows is words only: nothing in it is ever put on the page as markup', () => {
    expect(code('guide/guide-panel.tsx')).not.toMatch(/dangerouslySetInnerHTML|innerHTML/)
  })
})

describe('a question is saved only when she chooses', () => {
  it('asking saves nothing, however it was answered', async () => {
    expect(await saved(agent.me.workspaceId)).toEqual([])
    expect(await saved(other.me.workspaceId)).toEqual([])
  })

  it('"Send to support", or No under "Did this help?", saves the question, the screen and the date in her own workspace', async () => {
    expect(await guide.send(agent.me, { question: 'How do I print labels GUIDEWORDA?', address: '/contacts', reason: 'support', said: 'no_answer' })).toEqual({ ok: true })
    expect(await guide.send(helper.me, { question: 'Where is the Zebrawood contact GUIDEWORDB?', address: `/contacts/${personId}`, reason: 'not_helpful', said: 'answer' })).toEqual({ ok: true })
    expect(await guide.send(other.me, { question: 'How do I add a deal GUIDEWORDC?', address: '/deals', reason: 'support', said: 'not_available' })).toEqual({ ok: true })
    const mine = await saved(agent.me.workspaceId)
    expect(mine.map((q) => [q.question, q.screen, q.reason, q.said])).toEqual([
      ['How do I print labels GUIDEWORDA?', 'Contacts', 'support', 'no_answer'],
      ['Where is the Zebrawood contact GUIDEWORDB?', 'Contacts', 'not_helpful', 'answer'],
    ])
    // Which person's page she was on is not kept.
    expect(JSON.stringify(mine)).not.toContain(personId)
    // One agent's saved questions are never visible to another agent.
    expect((await saved(other.me.workspaceId)).map((q) => q.question)).toEqual(['How do I add a deal GUIDEWORDC?'])
  })
})

describe('THE SUPPORT PAGE: the one named exception beside rule 1', () => {
  it('the support sign-in sees the saved questions of every workspace: the question, the screen and the date', async () => {
    expect(support.isSupport(eric.me)).toBe(true)
    const list = (await support.supportView(eric.me))!.filter((q) => /GUIDEWORD/.test(q.question))
    expect(list.map((q) => [q.question, q.screen]).sort()).toEqual([
      ['How do I add a deal GUIDEWORDC?', 'Deals'],
      ['How do I print labels GUIDEWORDA?', 'Contacts'],
      ['Where is the Zebrawood contact GUIDEWORDB?', 'Contacts'],
    ])
    for (const q of list) expect(Number.isNaN(new Date(q.at).getTime())).toBe(false)
    expect(Object.keys(list[0]!).sort()).toEqual(['at', 'id', 'question', 'reason', 'said', 'screen'])
  })

  it('NO OTHER SIGN-IN CAN OPEN IT: not an agent, not a helper, not another agent', async () => {
    for (const p of [agent, helper, other]) {
      expect(support.isSupport(p.me), p.me.email).toBe(false)
      expect(await support.supportView(p.me), p.me.email).toBeNull()
    }
  })

  it('an address that only looks like support\'s does not open it', async () => {
    for (const email of ['guide-support@example.com.evil.example', 'xguide-support@example.com', 'guide-support+1@example.com', '', 'not an address']) expect(await support.supportView({ email }), email).toBeNull()
    // Capitals and stray spaces are the same address, as at sign-in.
    expect(support.isSupport({ email: ' Guide-Support@Example.com ' })).toBe(true)
  })

  it('with no support address in the host\'s settings, nobody can open it, support included', async () => {
    const settings = getServer().settings
    const was = settings.SUPPORT_EMAIL
    settings.SUPPORT_EMAIL = ''
    try {
      for (const p of [eric, agent]) expect(await support.supportView(p.me)).toBeNull()
      expect(await support.supportView({ email: '' })).toBeNull()
    } finally {
      settings.SUPPORT_EMAIL = was
    }
  })

  it('support, in the Guide itself, is a person like any other: their own workspace and nobody else\'s', async () => {
    expect(await saved(eric.me.workspaceId)).toEqual([])
    expect(eric.me.workspaceId).not.toBe(agent.me.workspaceId)
  })

  const SRC = fileURLToPath(new URL('../src', import.meta.url))
  const all = (dir: string): string[] => readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name).split('\\').join('/')] : []))
  const code = (f: string) => readFileSync(join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('the read across workspaces is called from one place only, and only after the support check', () => {
    expect(all('').filter((f) => /supportQuestions\(/.test(code(f)))).toEqual(['support/support.server.ts'])
    const server = code('support/support.server.ts')
    expect(server.match(/supportQuestions\(/g)).toHaveLength(1)
    const view = server.slice(server.indexOf('export async function supportView'))
    expect(view.indexOf('if (!isSupport(me)) return null')).toBeGreaterThan(-1)
    expect(view.indexOf('if (!isSupport(me)) return null')).toBeLessThan(view.indexOf('supportQuestions('))
    // The page's server function turns everyone else away as "not here".
    const fn = code('support/support.functions.ts')
    expect(fn).toMatch(/\.middleware\(\[signedInOnly\]\)/)
    expect(fn).toMatch(/if \(!questions\) throw notFound\(\)/)
    // And the support page reads nothing but that list.
    for (const f of all('support')) expect(code(f), f).not.toMatch(/inWorkspace|getContact|leadAlerts|getDb\(\)\.(select|insert|update|delete|execute)/)
  })
})

describe('the words on the panel', () => {
  const SRC = fileURLToPath(new URL('../src', import.meta.url))
  const panel = readFileSync(join(SRC, 'guide/guide-panel.tsx'), 'utf8')
  const frame = readFileSync(join(SRC, 'frame/frame.tsx'), 'utf8')

  it('the button is called Help, the panel SunnyDay Guide, and it is in the frame every screen sits in', () => {
    expect(panel).toMatch(/>\s*Help\s*<\/button>/)
    expect(panel).toMatch(/>\s*SunnyDay Guide\s*<\/h2>/)
    expect(frame).toContain('<Guide pathname={pathname} />')
  })

  it('has "Take me there", "Did this help?" with Yes and No, and "Send to support", and says what No and Send do', () => {
    for (const words of ['Take me there', 'Did this help?', 'Send to support', 'Tapping No sends this question to SunnyDay support', 'This sends your question to SunnyDay support to read']) expect(panel, words).toContain(words)
    expect(panel).toMatch(/>\s*Yes\s*<\/Button>/)
    expect(panel).toMatch(/>\s*No\s*<\/Button>/)
  })

  it('has no exclamation marks and no technical words in what she reads', () => {
    const shown = [...panel.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => m[1]!.trim()).filter(Boolean)
    expect(shown.length).toBeGreaterThan(8)
    for (const s of shown) expect(s, s).not.toMatch(/!|\b(AI model|token|prompt|API|database|server|cache)\b/i)
  })

  it('offers a few plain questions for wherever she is', () => {
    for (const where of [{ screen: 'Contacts' as const, place: 'the Contacts screen' }, { screen: 'Settings' as const, place: 'the Settings screen' }, { screen: 'Deals' as const, place: 'the Deals screen' }, { screen: 'Contacts' as const, place: 'a person’s page' }, { screen: null, place: 'SunnyDay' }]) {
      const offered = suggestionsFor(where)
      expect(offered.length, where.place).toBeGreaterThanOrEqual(3)
      expect(offered.length, where.place).toBeLessThanOrEqual(4)
      for (const q of offered) expect(q, q).toMatch(/^[A-Z][^!]*\?$/)
    }
    expect(suggestionsFor({ screen: 'Contacts', place: 'the Contacts screen' })[0]).toBe('What is this?')
    // On a screen with nothing built, "What is this?" would only meet "That isn't available yet", so it is not offered.
    for (const screen of ['Approvals', 'Deals'] as const) expect(suggestionsFor({ screen, place: `the ${screen} screen` })).not.toContain('What is this?')
    // Build 6: Today and Notes are built, and each offers its own questions.
    for (const screen of ['Today', 'Notes'] as const) expect(suggestionsFor({ screen, place: `the ${screen} screen` })).toEqual(expect.arrayContaining(['What is this?', 'How do I add a note?']))
  })

  it('the Guide\'s list of screens is the app\'s own, name for name and address for address', async () => {
    const { SCREENS } = await import('@/frame/screens')
    const { GUIDE_SCREENS, SCREEN_ADDRESS, whereIs } = await import('@/guide/guide.schema')
    expect([...GUIDE_SCREENS]).toEqual(SCREENS.map((s) => s.name))
    for (const s of SCREENS) {
      expect(SCREEN_ADDRESS[s.name as keyof typeof SCREEN_ADDRESS], s.name).toBe(s.to)
      expect(whereIs(s.to).screen, s.to).toBe(s.name)
    }
  })

  it('"Take me there" only travels: the panel\'s code for it changes the address and nothing else', () => {
    const go = panel.slice(panel.indexOf('function takeMeThere'), panel.indexOf('function takeMeThere') + 400)
    expect(go).toMatch(/navigate\(/)
    expect(go).not.toMatch(/Fn\(|fetch\(|mutate|\.click\(/)
    // Close clears the conversation; being taken to a screen only tucks the panel away.
    const close = panel.slice(panel.indexOf('function close()'), panel.indexOf('function close()') + 300)
    expect(close).toMatch(/setTalk\(\[\]\)/)
    expect(go).not.toMatch(/setTalk\(\[\]\)/)
  })
})
