// The SunnyDay Guide (Build 5b), below the screens: the check every answer
// passes, the allowance that keeps help on at the monthly limit, and the
// saved questions behind the wall.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NO_GUIDE_ANSWER, guideLibrary, guidePrompt, readGuide } from '../src/ai/claude.js'
import { AiPausedError, GUIDE_ALLOWANCE_CENTS, GuideRestingError, aiBudget, guideAllowance, setAiLimit, withAiBudget, withGuideAllowance } from '../src/ai/spend.js'
import { guideQuestion, workspace } from '../src/db/schema/index.js'
import { inWorkspace } from '../src/db/workspace.js'
import { QUESTIONS_A_DAY, saveGuideQuestion, supportQuestions } from '../src/guide/questions.js'
import { GUIDE_SCREENS, NOT_AVAILABLE, NO_ADVICE, NO_ANSWER, askInput, boldIn, builtScreens, holdToTheHelp, namesOn, readHelpPage, sendInput, whereIs, type GuideRaw, type HelpPage } from '../src/guide/rules.js'
import { openTestDb } from './db.js'

const HELP = fileURLToPath(new URL('../../docs/help', import.meta.url))
const SRC = fileURLToPath(new URL('../src', import.meta.url))

/** The real help folder, read the way the app reads it. */
function realPages(): HelpPage[] {
  const under = (dir: string): string[] => readdirSync(join(HELP, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? under(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : []))
  return under('').map((p) => readHelpPage(p.split('\\').join('/'), readFileSync(join(HELP, p), 'utf8')))
}
const pages = realPages()

const answer = (over: Partial<GuideRaw> = {}): GuideRaw => ({
  said: 'answer',
  intro: 'Search looks at every detail.',
  steps: ['Tap **Menu** at the top right, then **Contacts**.', 'Tap the box that says **Search by any detail**.'],
  page: 'tasks/search.md',
  screen: 'Contacts',
  ...over,
})

describe('the help folder, as the Guide reads it', () => {
  it('every page gives its title, and its screen when it has one', () => {
    expect(pages.length).toBeGreaterThan(20)
    const search = pages.find((p) => p.path === 'tasks/search.md')!
    expect(search).toMatchObject({ title: 'Search your contacts', screen: 'Contacts', kind: 'task' })
    expect(pages.find((p) => p.path === 'README.md')).toMatchObject({ kind: 'index', screen: null })
    for (const p of pages) expect(p.title.length, p.path).toBeGreaterThan(3)
  })

  it('the screens with something built are the ones with a screen page', () => {
    expect(builtScreens(pages)).toEqual(['Contacts', 'Settings'])
  })

  it('the index names each screen that has no help yet, so "not available" has a source', () => {
    const index = pages.find((p) => p.path === 'README.md')!.text
    for (const s of GUIDE_SCREENS.filter((s) => !builtScreens(pages).includes(s))) expect(index, s).toContain(`**${s}**`)
    expect(index).toContain('Not in SunnyDay yet')
  })

  it('the Guide has its own help page, and the index lists it', () => {
    expect(pages.find((p) => p.path === 'tasks/ask-for-help.md')).toBeTruthy()
    expect(pages.find((p) => p.path === 'README.md')!.text).toContain('tasks/ask-for-help.md')
  })
})

describe('the check on every answer', () => {
  it('an answer from a real page, with button names the pages have, stands', () => {
    const shown = holdToTheHelp(answer(), pages)
    expect(shown).toMatchObject({ said: 'answer', page: { path: 'tasks/search.md', title: 'Search your contacts' }, goTo: 'Contacts' })
    expect(shown.steps).toHaveLength(2)
  })

  it('a button name that is in no help page turns the whole answer into "no answer yet": it never guesses', () => {
    const shown = holdToTheHelp(answer({ steps: ['Tap **Export**, then **Print labels**.'] }), pages)
    expect(shown).toEqual({ said: 'no_answer', intro: NO_ANSWER, steps: [], page: null, goTo: null })
  })

  it('an answer that names no page, or a page that does not exist, or says nothing, is "no answer yet"', () => {
    expect(holdToTheHelp(answer({ page: null }), pages).said).toBe('no_answer')
    expect(holdToTheHelp(answer({ page: 'tasks/print-labels.md' }), pages).said).toBe('no_answer')
    expect(holdToTheHelp(answer({ intro: ' ', steps: ['', '  '] }), pages).said).toBe('no_answer')
    expect(holdToTheHelp(answer({ steps: ['Tap **Menu'] }), pages).said).toBe('no_answer')
  })

  it('a name that is only SOMEWHERE in the help folder is not enough: it must be a bold name on the page the answer is from', () => {
    // "Export" is a real button, on an iPhone, in another help page. It is not a button on the search page.
    expect(pages.some((p) => p.text.includes('**Export**'))).toBe(true)
    expect(holdToTheHelp(answer({ steps: ['Tap **Menu**, then **Contacts**, then **Export**.'] }), pages).said).toBe('no_answer')
    // Words that turn up in the help's sentences, and single letters, are not button names.
    for (const word of ['delete', 'merge', 'Send', 'Undo', 'Password', 'a', 'S', 'menu', 'Search']) expect(holdToTheHelp(answer({ steps: [`Tap **${word}**.`] }), pages).said, word).toBe('no_answer')
    // A screen with nothing built is in bold in the index only, and the index is never a how-to.
    expect(holdToTheHelp(answer({ steps: ['Tap **Menu**, then **Deals**, then **Add**.'] }), pages).said).toBe('no_answer')
    expect(holdToTheHelp(answer({ page: 'README.md', steps: ['Tap **Menu**, then **Deals**.'] }), pages).said).toBe('no_answer')
  })

  it('an answer with no button name at all, or with words and no step, is "no answer yet"', () => {
    expect(holdToTheHelp(answer({ intro: 'Offer 5 percent under asking.', steps: [] }), pages).said).toBe('no_answer')
    expect(holdToTheHelp(answer({ intro: '', steps: ['Offer 5 percent under asking.'] }), pages).said).toBe('no_answer')
    expect(holdToTheHelp(answer({ intro: 'Tap **Menu**.', steps: [] }), pages).said).toBe('no_answer')
  })

  it('a name on the page of that page\'s own screen counts too, and a name that runs over a line break is still found', () => {
    expect(holdToTheHelp(answer({ steps: ['Tap **Clients**, then **Leads**.'] }), pages).said).toBe('answer')
    const made: HelpPage[] = [readHelpPage('tasks/made-up.md', '---\ntitle: Made up\nscreen: Contacts\nkind: task\n---\n\nTap **Save\nthis person** now.')]
    expect(holdToTheHelp({ said: 'answer', intro: '', steps: ['Tap **Save this person**.'], page: 'tasks/made-up.md', screen: 'Contacts' }, made).said).toBe('answer')
  })

  it('the fixed sentences are the app\'s own words, whatever the AI wrote beside them', () => {
    const noise = { intro: 'Sure. Here is how.', steps: ['Tap **Menu**.'], page: 'tasks/search.md', screen: 'Contacts' as const }
    expect(holdToTheHelp({ said: 'no_answer', ...noise }, pages)).toEqual({ said: 'no_answer', intro: 'I don’t have an answer for that yet.', steps: [], page: null, goTo: null })
    expect(holdToTheHelp({ said: 'not_available', ...noise }, pages)).toEqual({ said: 'not_available', intro: 'That isn’t available yet.', steps: [], page: null, goTo: null })
    expect(holdToTheHelp({ said: 'advice', ...noise }, pages)).toMatchObject({ said: 'advice', intro: NO_ADVICE, steps: [], goTo: null })
    expect(NOT_AVAILABLE).not.toMatch(/!/)
    expect(NO_ADVICE).toMatch(/legal, tax, lending or pricing/)
  })

  it('"Take me there" goes by the help page\'s own header, never by the screen the AI named, and only to a screen with something built', () => {
    const gmail = { page: 'tasks/connect-gmail.md', steps: ['Tap **Connect Gmail**.'] }
    expect(holdToTheHelp(answer({ ...gmail, screen: 'Settings' }), pages).goTo).toBe('Settings')
    expect(holdToTheHelp(answer({ ...gmail, screen: 'Contacts' }), pages).goTo).toBe('Settings')
    expect(holdToTheHelp(answer({ ...gmail, screen: 'Deals' }), pages).goTo).toBe('Settings')
    expect(holdToTheHelp(answer({ screen: null }), pages).goTo).toBe('Contacts')
    // A page that belongs to no one screen offers nowhere to go.
    const home = pages.find((p) => p.kind !== 'index' && p.screen === null)
    if (home) expect(holdToTheHelp({ said: 'answer', intro: '', steps: [`Tap **${[...namesOn(home)][0]}**.`], page: home.path, screen: 'Contacts' }, pages).goTo).toBeNull()
  })

  it('tidies what it shows: no exclamation marks, no doubled numbers, not endless', () => {
    const shown = holdToTheHelp(answer({ intro: 'Easy!', steps: ['1. Tap **Menu**!', ...Array.from({ length: 20 }, () => 'Tap **Contacts**.')] }), pages)
    expect(shown.intro).toBe('Easy.')
    expect(shown.steps[0]).toBe('Tap **Menu**.')
    expect(shown.steps).toHaveLength(10)
  })

  it('reads the bold names out of a line', () => {
    expect(boldIn('Tap **Menu**, then **Contacts**.')).toEqual(['Menu', 'Contacts'])
    expect(boldIn('No buttons here.')).toEqual([])
  })
})

describe('what the AI hands back', () => {
  const said = (o: unknown) => [{ type: 'text', text: JSON.stringify(o) }]
  it('a reply in the agreed shape is read; anything else is "no answer yet"', () => {
    expect(readGuide('end_turn', said(answer()))).toEqual(answer())
    expect(readGuide('max_tokens', said(answer()))).toEqual(NO_GUIDE_ANSWER)
    expect(readGuide('refusal', [])).toEqual(NO_GUIDE_ANSWER)
    expect(readGuide('end_turn', [{ type: 'text', text: 'not json' }])).toEqual(NO_GUIDE_ANSWER)
    expect(readGuide('end_turn', said({ said: 'answer', steps: 'Tap Menu' }))).toEqual(NO_GUIDE_ANSWER)
    expect(readGuide('end_turn', said({ ...answer(), screen: 'Reports' }))).toEqual(NO_GUIDE_ANSWER)
  })

  it('what is sent is the question, the screen and the help pages, each under its own path', () => {
    const prompt = guidePrompt({ question: 'What is this?', screen: 'Settings', place: 'the Settings screen' })
    expect(prompt).toContain('the Settings screen')
    expect(prompt).toContain('What is this?')
    const library = guideLibrary([{ path: 'tasks/search.md', text: 'Search text' }])
    expect(library).toContain('<page path="tasks/search.md">')
  })
})

describe('where she is, from the address alone', () => {
  it('names the screen and the part of it, never which person', () => {
    expect(whereIs('/')).toEqual({ screen: 'Today', place: 'the Today screen' })
    expect(whereIs('/contacts')).toEqual({ screen: 'Contacts', place: 'the Contacts screen' })
    expect(whereIs('/contacts/new')).toEqual({ screen: 'Contacts', place: 'the Add someone page' })
    expect(whereIs('/contacts/build?view=not')).toEqual({ screen: 'Contacts', place: 'the Build my list page' })
    const person = whereIs('/contacts/0b0b3c0e-6a3e-4a53-9a39-0d6a3f0b7c11')
    expect(person).toEqual({ screen: 'Contacts', place: 'a person’s page' })
    expect(JSON.stringify(person)).not.toContain('0b0b3c0e')
    expect(whereIs('/settings')).toMatchObject({ screen: 'Settings' })
    expect(whereIs('/support')).toEqual({ screen: null, place: 'SunnyDay' })
  })
})

describe('what the screens may send', () => {
  it('a question is trimmed, not empty and not endless', () => {
    expect(askInput.parse({ question: '  How do I search?  ', address: '/contacts' }).question).toBe('How do I search?')
    expect(askInput.safeParse({ question: '   ', address: '/' }).success).toBe(false)
    expect(askInput.safeParse({ question: 'x'.repeat(501), address: '/' }).success).toBe(false)
  })
  it('a question is saved for one of two reasons only', () => {
    expect(sendInput.safeParse({ question: 'q', address: '/', reason: 'support', said: 'no_answer' }).success).toBe(true)
    expect(sendInput.safeParse({ question: 'q', address: '/', reason: 'not_helpful', said: 'answer' }).success).toBe(true)
    expect(sendInput.safeParse({ question: 'q', address: '/', reason: 'helpful', said: 'answer' }).success).toBe(false)
  })
})

describe('against the database', () => {
  const { db, close } = openTestDb()
  let a = ''
  let b = ''
  beforeAll(async () => {
    const made = await db.insert(workspace).values([{ name: 'Guide A' }, { name: 'Guide B' }]).returning({ id: workspace.id })
    a = made[0]!.id
    b = made[1]!.id
  })
  afterAll(close)

  const asked = (costDollars: number) => async () => ({ result: 'steps', costDollars })

  describe('the Guide\'s own allowance', () => {
    it('with the monthly AI limit reached, the agents pause and help still answers', async () => {
      await setAiLimit(db, a, 100)
      await withAiBudget(db, a, 'pretend', asked(1))
      expect((await aiBudget(db, a)).paused).toBe(true)
      await expect(withAiBudget(db, a, 'pretend', asked(0.01))).rejects.toBeInstanceOf(AiPausedError)
      expect(await withGuideAllowance(db, a, asked(0.004))).toBe('steps')
    })

    it('a limit of $0 switches the agents off, and help still answers', async () => {
      await setAiLimit(db, b, 0)
      await expect(withAiBudget(db, b, 'pretend', asked(0.01))).rejects.toBeInstanceOf(AiPausedError)
      expect(await withGuideAllowance(db, b, asked(0.004))).toBe('steps')
    })

    it('what help costs is not counted against her limit', async () => {
      const before = (await aiBudget(db, a)).spentCents
      await withGuideAllowance(db, a, asked(0.5))
      expect((await aiBudget(db, a)).spentCents).toBe(before)
      expect((await guideAllowance(db, a)).spentCents).toBeCloseTo(50.4, 4)
    })

    it('it is small, and when it is used up the Guide stops BEFORE anything is spent', async () => {
      expect(GUIDE_ALLOWANCE_CENTS).toBeLessThanOrEqual(500)
      await withGuideAllowance(db, a, asked(GUIDE_ALLOWANCE_CENTS / 100))
      expect((await guideAllowance(db, a)).used).toBe(true)
      let called = false
      await expect(
        withGuideAllowance(db, a, async () => {
          called = true
          return { result: 'x', costDollars: 1 }
        }),
      ).rejects.toBeInstanceOf(GuideRestingError)
      expect(called).toBe(false)
      // One workspace's questions never use up another's.
      expect((await guideAllowance(db, b)).used).toBe(false)
    })
  })

  describe('questions she chose to send', () => {
    it('are saved in her own workspace, behind the wall', async () => {
      expect(await saveGuideQuestion(db, a, { question: 'How do I print labels ALPHAWORD?', screen: 'Contacts', reason: 'support', said: 'no_answer' })).toBe(true)
      expect(await saveGuideQuestion(db, b, { question: 'Where are my deals BETAWORD?', screen: 'Deals', reason: 'not_helpful', said: 'not_available' })).toBe(true)
      expect((await inWorkspace(db, a, (tx) => tx.select().from(guideQuestion))).map((r) => r.question)).toEqual(['How do I print labels ALPHAWORD?'])
      expect((await inWorkspace(db, b, (tx) => tx.select().from(guideQuestion))).map((r) => r.question)).toEqual(['Where are my deals BETAWORD?'])
      // Outside a workspace the table looks empty.
      expect(await db.select().from(guideQuestion)).toEqual([])
    })

    it('the support read sees every workspace\'s, newest first, each with its question, screen and date', async () => {
      const mine = (await supportQuestions(db)).filter((q) => /ALPHAWORD|BETAWORD/.test(q.question))
      expect(mine.map((q) => [q.question, q.screen, q.reason])).toEqual([
        ['Where are my deals BETAWORD?', 'Deals', 'not_helpful'],
        ['How do I print labels ALPHAWORD?', 'Contacts', 'support'],
      ])
      for (const q of mine) expect(new Date(q.at).getTime()).toBeGreaterThan(Date.now() - 60_000)
      // It says which screen, never whose workspace.
      expect(Object.keys(mine[0]!).sort()).toEqual(['at', 'id', 'question', 'reason', 'said', 'screen'])
    })

    it('a flood from one workspace stops at the day\'s limit and never touches another', async () => {
      const [c] = await db.insert(workspace).values({ name: 'Guide C' }).returning({ id: workspace.id })
      for (let i = 0; i < QUESTIONS_A_DAY; i++) expect(await saveGuideQuestion(db, c!.id, { question: `q${i}`, screen: 'Today', reason: 'support', said: 'no_answer' })).toBe(true)
      expect(await saveGuideQuestion(db, c!.id, { question: 'one too many', screen: 'Today', reason: 'support', said: 'no_answer' })).toBe(false)
      expect(await saveGuideQuestion(db, a, { question: 'still fine', screen: 'Today', reason: 'support', said: 'no_answer' })).toBe(true)
    })
  })
})

describe('the Guide\'s files keep to their own business', () => {
  const code = (f: string) => readFileSync(join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

  it('nothing in shared/src/guide reads contacts, mail, lists or leads, or calls the AI itself', () => {
    for (const f of readdirSync(join(SRC, 'guide'))) {
      const text = code(`guide/${f}`)
      expect(text, f).not.toMatch(/from '\.\.\/(contacts|mail|list|leads|jobs|crypto)\//)
      expect(text, f).not.toMatch(/@anthropic-ai|messages\.create/)
      // The one table it touches is its own.
      const tables = [...text.matchAll(/\.(?:from|insert|update|delete)\((\w+)\)/g)].map((m) => m[1])
      for (const t of tables) expect(['guideQuestion', 'workspace'], `${f}: ${t}`).toContain(t)
    }
  })

  it('what the AI is handed has no place for anything of hers', () => {
    const text = code('ai/claude.ts')
    const input = /export type GuideInput = \{([\s\S]*?)\n\}/.exec(text)?.[1] ?? ''
    const fields = [...input.matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1])
    expect(fields).toEqual(['question', 'screen', 'place', 'job', 'pages'])
  })
})
