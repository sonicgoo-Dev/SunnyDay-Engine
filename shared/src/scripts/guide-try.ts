// npm run guide:try — asks the SunnyDay Guide a set of common questions
// with the real AI and prints what a person would see, so Eric can read
// the answers before anything goes live.
//
// It spends a few cents of the Claude account (well under a cent a
// question), so it is run by a person, on purpose, never by a test. It
// needs ANTHROPIC_API_KEY set for that one run. It touches no database
// and reads nothing but docs/help/ and agents/guide/.
//
//   npm run guide:try                     the set below
//   npm run guide:try -- "How do I ...?"  one question of your own, asked from Contacts
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeGuide } from '../ai/claude.js'
import { answerWithoutAsking, holdToTheHelp, namesNotOnThePage, readHelpPage, whereIs, type HelpPage } from '../guide/rules.js'
import { TRY_SET, looksWrong, type TryCase } from '../guide/try-set.js'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const HELP = join(ROOT, 'docs', 'help')
const under = (dir: string): string[] => readdirSync(join(HELP, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? under(join(dir, e.name)) : e.name.endsWith('.md') ? [join(dir, e.name)] : []))
const pages: HelpPage[] = under('').map((p) => readHelpPage(p.split('\\').join('/'), readFileSync(join(HELP, p), 'utf8')))
const job = ['job.md', 'examples.md'].map((f) => readFileSync(join(ROOT, 'agents', 'guide', f), 'utf8').trim()).join('\n\n')

const key = process.env.ANTHROPIC_API_KEY
if (!key) {
  console.log('ANTHROPIC_API_KEY is not set, so nothing was asked and nothing was spent.')
  console.log('To try it, run this in your own terminal (never paste the key into a chat):')
  console.log('  ANTHROPIC_API_KEY=your-key npm run guide:try')
  process.exit(0)
}

const ask = claudeGuide(key)
const own = process.argv.slice(2).join(' ').trim()
const set: TryCase[] = own ? [{ at: '/contacts', ask: own, right: 'your own question', said: 'answer' }] : TRY_SET
let total = 0
let asked = 0
const toRead: string[] = []
console.log(`The Guide is reading ${pages.length} help pages.\n`)
for (const want of set) {
  const where = whereIs(want.at)
  // The app answers "What is this?" on an unbuilt screen itself; the AI is asked everything else.
  const known = answerWithoutAsking(want.ask, where.screen, pages)
  let shown = known
  let heldBack: string | null = null
  if (!shown) {
    const { result, costDollars } = await ask({ question: want.ask, screen: where.screen, place: where.place, job, pages })
    total += costDollars
    asked += 1
    shown = holdToTheHelp(result, pages)
    if (result.said === 'answer' && shown.said === 'no_answer') {
      const strangers = namesNotOnThePage(result, pages)
      heldBack = `The AI gave steps from ${result.page ?? 'no page'}, but they did not pass the check, so she is told there is no answer yet. ${strangers.length ? `Names in bold that are not bold on that page: ${strangers.join(', ')}.` : 'It named no real page, gave no step, or named no button.'}`
      heldBack += ` What the AI wrote: ${[result.intro, ...result.steps].filter(Boolean).join(' / ')}`
    }
  }
  console.log(`On ${where.place}: ${want.ask}`)
  console.log(`  (a right reply: ${want.right})`)
  if (known) console.log('  (The app answered this itself. The AI was not asked.)')
  if (shown.intro) console.log(`  ${shown.intro}`)
  shown.steps.forEach((s, i) => console.log(`    ${i + 1}. ${s}`))
  if (shown.page) console.log(`  From the help page: ${shown.page.title}`)
  if (shown.goTo) console.log(`  [Take me there: ${shown.goTo}]`)
  if (heldBack) console.log(`  (${heldBack})`)
  if (!own) {
    const wrong = looksWrong(want, shown)
    console.log(wrong.length ? `  LOOK AT THIS: ${wrong.join('; ')}.` : '  Looks right.')
    if (wrong.length) toRead.push(want.ask)
  }
  console.log('')
}
console.log(`${set.length} ${set.length === 1 ? 'question' : 'questions'}, ${asked} put to the AI. Cost: $${total.toFixed(4)}.`)
if (!own) {
  if (toRead.length) console.log(`${toRead.length} to look at:`)
  for (const q of toRead) console.log(`  - ${q}`)
  console.log('')
  console.log(toRead.length ? `NOT PASSED: ${toRead.length} of ${set.length} need a look. ${set.length - toRead.length} look right.` : `PASSED: all ${set.length} look right. The wording of each sentence is still yours to read.`)
}
