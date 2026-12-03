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
import { BUYER_STAGES, CLOSED_STAGES, SELLER_STAGES } from '../src/contacts/rules.js'
import { GUIDE_SCREENS, NOT_AVAILABLE, NO_ADVICE, NO_ANSWER, SEARCH_OPENING, answerWithoutAsking, askInput, boldIn, builtScreens, holdToTheHelp, namesNotOnThePage, namesOn, readHelpPage, sendInput, whereIs, type GuideRaw, type HelpPage } from '../src/guide/rules.js'
import { TRY_SET, looksWrong } from '../src/guide/try-set.js'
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
  ownData: false,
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
    expect(builtScreens(pages)).toEqual(['Today', 'Contacts', 'Notes', 'Settings'])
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

describe('"I can show you how to search." is the app\'s own line', () => {
  it('is added by the app when the question was recognised as asking for her own data, whatever opening the AI wrote', () => {
    for (const intro of ['', 'Search finds a person by any detail.', SEARCH_OPENING, 'I can show you how to search!']) expect(holdToTheHelp(answer({ ownData: true, intro }), pages).intro, intro).toBe(SEARCH_OPENING)
  })

  it('is stripped from every other answer, so a plain how-to never opens with it', () => {
    expect(holdToTheHelp(answer({ intro: SEARCH_OPENING }), pages)).toMatchObject({ said: 'answer', intro: '' })
    expect(holdToTheHelp(answer({ intro: 'I can show you how to search. Search looks at every detail.' }), pages).intro).toBe('Search looks at every detail.')
    expect(holdToTheHelp(answer({ intro: 'i can show you how to search' }), pages).intro).toBe('')
    expect(holdToTheHelp(answer({ intro: 'I can show you how to search for someone.' }), pages).intro).toBe('')
    expect(holdToTheHelp(answer({ intro: 'Search looks at every detail.' }), pages).intro).toBe('Search looks at every detail.')
    // Left out by an older reply: the same as no.
    const { ownData: _left, ...old } = answer({ intro: SEARCH_OPENING })
    expect(holdToTheHelp(old, pages).intro).toBe('')
  })

  it('is only ever put on the steps for searching, and never rescues an answer that fails the check', () => {
    expect(holdToTheHelp(answer({ ownData: true, intro: 'Their stage is on their page.', page: 'tasks/move-a-stage.md', steps: ['Tap the box under **Buyer stage**.'] }), pages).intro).toBe('Their stage is on their page.')
    expect(holdToTheHelp(answer({ ownData: true, steps: ['Tap **Export**.'] }), pages).said).toBe('no_answer')
    expect(holdToTheHelp({ ...answer({ ownData: true }), said: 'no_answer' }, pages).intro).toBe(NO_ANSWER)
  })

  it('the AI\'s reply has a yes or no for it, and a reply without one is not read', () => {
    const said = (o: unknown) => [{ type: 'text', text: JSON.stringify(o) }]
    expect(readGuide('end_turn', said(answer({ ownData: true })))).toMatchObject({ ownData: true })
    const { ownData: _left, ...without } = answer()
    expect(readGuide('end_turn', said(without))).toEqual(NO_GUIDE_ANSWER)
  })
})

describe('"closed" means one thing: the sale closed', () => {
  const page = pages.find((p) => p.path === 'tasks/move-a-stage.md')!
  const plan = readFileSync(fileURLToPath(new URL('../../docs/plan/master-plan.md', import.meta.url)), 'utf8')

  it('no help page, nor the Guide\'s job, calls Not now, Not a lead, Gone quiet and Lost "closed"', () => {
    const told = ['job.md', 'examples.md'].map((f) => readFileSync(fileURLToPath(new URL(`../../agents/guide/${f}`, import.meta.url)), 'utf8'))
    for (const text of [...pages.map((p) => p.text), ...told]) {
      expect(text).not.toMatch(/closed\s+(stage|one)|sides\s+are\s+closed|closed\s+as\s+a|closes\s+anyone/i)
    }
    // And "put away" stays the name of one thing only: the Put away button.
    for (const p of pages) expect(p.text, p.path).not.toMatch(/put-away\s+stage/i)
  })

  it('they are the not-active stages, in the help and in the plan', () => {
    expect(page.text).toMatch(/### What are the not-active stages\?/)
    expect(plan).toMatch(/\*\*Not-active stages for both:\*\* Not now, Not a lead, Gone quiet, Lost\./)
    expect(plan).not.toMatch(/Closed stages/)
    // The stage named Closed keeps its name.
    expect(plan).toMatch(/Under contract, Closed, Past client/)
    expect(namesOn(page)).toContain('Closed')
  })

  it('the Move a stage page answers "How do I mark someone as closed?": Closed for a sale that closed, a not-active stage otherwise, with what each one means', () => {
    const at = page.text.indexOf('### How do I mark someone as closed?')
    expect(at).toBeGreaterThan(0)
    const answer = page.text.slice(at, page.text.indexOf('###', at + 5))
    expect(answer).toMatch(/sale or purchase has closed, choose \*\*Closed\*\*/)
    for (const name of CLOSED_STAGES) expect(answer, name).toContain(`**${name}**:`)
    expect(answer).toMatch(/not-active stage/)
  })

  it('the try list asks it three more ways', () => {
    expect(TRY_SET.find((c) => c.ask === 'My client’s sale closed today. How do I update them?')).toMatchObject({ said: 'answer', page: 'tasks/move-a-stage.md', bold: ['Closed'] })
    expect(TRY_SET.find((c) => c.ask === 'I’m not working with this lead any more. What do I do?')).toMatchObject({ said: 'answer', page: 'tasks/move-a-stage.md', boldAny: [...CLOSED_STAGES] })
    expect(TRY_SET.find((c) => c.ask === 'How do I put someone away?')).toMatchObject({ said: 'answer', page: 'tasks/put-away-and-bring-back.md', bold: ['Put away'] })
    expect(TRY_SET.find((c) => c.ask === 'How do I mark someone as closed?')).toMatchObject({ bold: ['Closed'] })
  })
})

describe('moving a stage, one of the most common questions', () => {
  const stage = (steps: string[]): GuideRaw => ({ said: 'answer', intro: '', steps, page: 'tasks/move-a-stage.md', screen: 'Contacts' })
  const page = pages.find((p) => p.path === 'tasks/move-a-stage.md')!

  it('every stage the app has is a name the Move a stage page puts in bold, so an answer may name the stage to choose', () => {
    for (const name of [...BUYER_STAGES, ...SELLER_STAGES, ...CLOSED_STAGES]) expect(namesOn(page), name).toContain(name)
  })

  it('"Choose **Under contract**" stands, and so do closing someone and moving back', () => {
    expect(holdToTheHelp(stage(['Tap **Menu**, then **Contacts**, then the person\'s name.', 'Tap the box under **Buyer stage** or **Seller stage**.', 'Choose **Under contract**.']), pages).said).toBe('answer')
    expect(holdToTheHelp(stage(['Tap the box under **Buyer stage**.', 'Choose **Closed**.']), pages).said).toBe('answer')
    expect(holdToTheHelp(stage(['Tap the box under **Seller stage**.', 'Choose the earlier stage, such as **Talking**.', 'Tap **Yes, move back**.']), pages).said).toBe('answer')
    expect(holdToTheHelp(stage(['Tap **Also selling?** or **Also buying?**', 'Tick **Buying**, **Selling** or both.', 'Tap **Save**.']), pages).said).toBe('answer')
  })

  it('a stage SunnyDay does not have is still a guess', () => {
    for (const made of ['In escrow', 'Pending', 'Sold', 'under contract']) {
      const raw = stage(['Tap the box under **Buyer stage**.', `Choose **${made}**.`])
      expect(holdToTheHelp(raw, pages).said, made).toBe('no_answer')
      expect(namesNotOnThePage(raw, pages)).toEqual([made])
    }
    expect(namesNotOnThePage(stage(['Choose **Under contract**.']), pages)).toEqual([])
  })
})

describe('a screen with nothing built', () => {
  const unbuilt = GUIDE_SCREENS.filter((s) => !builtScreens(pages).includes(s))

  it('"What is this?" there is "That isn\'t available yet", said by the app itself, on every screen the index lists as having no help yet', () => {
    expect(unbuilt).toEqual(['Approvals', 'Deals', 'Money', 'Website', 'Agents'])
    for (const screen of unbuilt) {
      for (const q of ['What is this?', 'what is this', 'What’s this?', "what's this screen", 'What is this page for?', 'What can I do here?', 'what do I do here', 'What does this screen do?', `What is the ${screen} screen?`, `what is ${screen} for`]) {
        expect(answerWithoutAsking(q, screen, pages), `${screen}: ${q}`).toMatchObject({ said: 'not_available', intro: NOT_AVAILABLE, steps: [], goTo: null })
      }
    }
  })

  it('any other question there still goes to the help pages, and a built screen is never cut short', () => {
    for (const q of ['How do I add a contact?', 'What is this button for?', 'Where do I connect my Gmail?', 'What is a stage?']) expect(answerWithoutAsking(q, 'Deals', pages), q).toBeNull()
    for (const screen of ['Today', 'Notes', 'Contacts', 'Settings', null] as const) expect(answerWithoutAsking('What is this?', screen, pages)).toBeNull()
  })
})

describe('the screen she is standing on never decides whether a how-to can be answered', () => {
  const unbuilt = GUIDE_SCREENS.filter((s) => !builtScreens(pages).includes(s))
  const HOW_TOS = ['How do I connect my Gmail?', 'How do I put this on my phone like an app?', 'How do I add a contact?', 'How do I search for someone?', 'How does Build my list work?', 'How do I change the AI spending limit?', 'Where do I connect my website?', 'What is Build my list?', 'What does the Add button do?', 'How do I use this on my phone?']

  it('the app\'s own shortcut lets every how-to through, from every unbuilt screen', () => {
    for (const screen of unbuilt) for (const q of HOW_TOS) expect(answerWithoutAsking(q, screen, pages), `${screen}: ${q}`).toBeNull()
  })

  it('"What can I do here?" and its like are the only questions it answers itself', () => {
    for (const screen of unbuilt) for (const q of ['What is this?', 'What can I do here?', 'What does this screen do?']) expect(answerWithoutAsking(q, screen, pages)?.said, `${screen}: ${q}`).toBe('not_available')
  })

  it('the AI is told so each time, on a screen with nothing built, and is not told it is somewhere that changes the answer', () => {
    for (const screen of unbuilt) {
      const prompt = guidePrompt({ question: 'How do I connect my Gmail?', screen, place: `the ${screen} screen` }, pages)
      expect(prompt, screen).toMatch(/does not change the answer/)
      expect(prompt, screen).toMatch(/as you would from any other screen/)
    }
    const built = guidePrompt({ question: 'How do I move them?', screen: 'Contacts', place: 'a person’s page' }, pages)
    expect(built).toContain('Contacts')
    expect(built).toContain('a person’s page')
  })

  it('the job description says it too, and no longer says "whatever is asked"', () => {
    const job = readFileSync(fileURLToPath(new URL('../../agents/guide/job.md', import.meta.url)), 'utf8')
    expect(job).not.toMatch(/whatever is asked/)
    expect(job).toMatch(/never decides whether a how-to question can be answered/)
    const examples = readFileSync(fileURLToPath(new URL('../../agents/guide/examples.md', import.meta.url)), 'utf8')
    expect(examples).toMatch(/Asked from Deals: "How do I connect my Gmail\?"\n- kind: answer/)
    expect(examples).toMatch(/Asked from Deals: "How do I connect my Gmail\?" and the reply is not_available/)
  })

  it('the try list asks a how-to from every unbuilt screen, more from Today, and "What can I do here?" on each', () => {
    for (const s of unbuilt) {
      const at = `/${s.toLowerCase()}`
      expect(TRY_SET.some((c) => c.at === at && c.said === 'answer' && c.page), `a how-to from ${s}`).toBe(true)
      expect(TRY_SET.find((c) => c.at === at && c.ask === 'What can I do here?'), s).toMatchObject({ said: 'not_available' })
    }
    for (const q of ['How do I connect my Gmail?', 'How do I put this on my phone like an app?', 'How do I search for someone?', 'How does Build my list work?', 'How do I change the AI spending limit?']) expect(TRY_SET.find((c) => c.at === '/' && c.ask === q), q).toMatchObject({ said: 'answer' })
    // No question on the list is cut short by the shortcut unless "not available" is the right reply.
    for (const c of TRY_SET) if (c.said !== 'not_available') expect(answerWithoutAsking(c.ask, whereIs(c.at).screen, pages), c.ask).toBeNull()
  })
})

describe('the Guide\'s job, as it is written down', () => {
  const told = ['job.md', 'examples.md'].map((f) => readFileSync(fileURLToPath(new URL(`../../agents/guide/${f}`, import.meta.url)), 'utf8')).join('\n')

  it('never calls anyone him or her, so the Guide does not pick up the habit', () => {
    // The words appear only inside quotation marks: in the rule that names them, and in the bad examples.
    expect(told.replace(/"[^"\n]*"/g, '""')).not.toMatch(/\b(he|she|him|her|his|hers|herself|himself)\b/i)
    expect(told).toMatch(/their page/)
  })

  it('no longer asks the AI to write the search opening: it only says whether the question asks for her own data', () => {
    // The sentence is in the job only where it says the app adds it, and in a bad example.
    expect(told).not.toMatch(/open with "I can show you how to search\."/)
    expect(told).not.toMatch(/- opening: "I can show you how to search\."/)
    expect(told).toMatch(/never write .*"I can show you how to search\."/i)
    expect(told).toMatch(/own data: yes/)
    expect(told).toMatch(/dog/)
  })
})

describe('the try list (npm run guide:try)', () => {
  const asked = (q: string, at?: string) => TRY_SET.find((t) => t.ask === q && (at === undefined || t.at === at))

  it('holds the five cases Eric found, with the right reply for each', () => {
    expect(asked('How do I move them to under contract?')).toMatchObject({ said: 'answer', page: 'tasks/move-a-stage.md', bold: ['Under contract'] })
    // Build 6: Today is built now, so "What is this?" there is answered from its own screen page.
    expect(asked('What is this?', '/')).toMatchObject({ said: 'answer', page: 'screens/today.md' })
    expect(asked('What is this?', '/deals')).toMatchObject({ said: 'not_available' })
    expect(asked('How do I find someone by their dog’s name?')).toMatchObject({ said: 'answer', page: 'tasks/search.md', search: false })
    expect(asked('Send Dana a text that I am running late')).toMatchObject({ said: 'answer', page: 'tasks/call-text-email.md' })
    expect(asked('Where is the Parker contact?')).toMatchObject({ said: 'answer', search: true })
  })

  it('asks about stages in other words, and "What is this?" on every unbuilt screen', () => {
    for (const q of ['How do I mark someone as closed?', 'How do I move a lead back a stage?', 'Can a person be a buyer and a seller?']) expect(asked(q), q).toMatchObject({ said: 'answer', page: 'tasks/move-a-stage.md' })
    for (const at of ['/approvals', '/deals', '/money', '/website', '/agents']) expect(asked('What is this?', at), at).toMatchObject({ said: 'not_available' })
  })

  it('every page and button name it expects is real', () => {
    for (const t of TRY_SET) {
      if (!t.page) continue
      const page = pages.find((p) => p.path === t.page)
      expect(page, t.page).toBeDefined()
      for (const name of [...(t.bold ?? []), ...(t.boldAny ?? [])]) expect(namesOn(page!), `${t.ask}: ${name}`).toContain(name)
    }
  })

  it('a reply is marked wrong for the wrong kind, the wrong page, a missing button, him or her, or the search opening out of place', () => {
    const dog = asked('How do I find someone by their dog’s name?')!
    const good = holdToTheHelp(answer({ intro: 'Search finds a person by any detail.' }), pages)
    expect(looksWrong(dog, good)).toEqual([])
    expect(looksWrong(dog, { ...good, intro: SEARCH_OPENING })).toHaveLength(1)
    expect(looksWrong(dog, { ...good, steps: [...good.steps, 'Open her page.'] })).toHaveLength(1)
    expect(looksWrong(dog, { ...good, steps: [...good.steps, 'Tap his name.'] })).toHaveLength(1)
    expect(looksWrong(dog, holdToTheHelp({ ...answer(), said: 'no_answer' }, pages))).toHaveLength(1)
    expect(looksWrong(dog, { ...good, page: { path: 'tasks/add-a-contact.md', title: 'x' } })).toHaveLength(1)
    const parker = asked('Where is the Parker contact?')!
    expect(looksWrong(parker, { ...good, intro: SEARCH_OPENING })).toEqual([])
    expect(looksWrong(parker, good)).toHaveLength(1)
    const contract = asked('How do I move them to under contract?')!
    expect(looksWrong(contract, { ...good, page: { path: 'tasks/move-a-stage.md', title: 'Move a stage' } })).toHaveLength(1)
    const dana = asked('Send Dana a text that I am running late')!
    expect(looksWrong(dana, { ...good, page: { path: 'tasks/call-text-email.md', title: 'x' }, intro: 'I sent it.', steps: ['Tap **Text**.'] }).length).toBeGreaterThan(0)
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
