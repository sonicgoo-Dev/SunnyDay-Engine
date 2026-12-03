// npm run notes:try — puts a set of MADE-UP notes to the Note Sorter with
// the real AI and prints the facts a person would see, so Eric can read
// them before the Sorter is ever switched on for a real note.
//
// It spends a few cents of the Claude account (well under a cent a note),
// so it is run by a person, on purpose, never by a test. It needs
// ANTHROPIC_API_KEY set for that one run. It touches no database: every
// person and every note is invented (shared/src/notes/try-set.ts).
//
//   npm run notes:try                        the set
//   npm run notes:try -- "A note of my own"  one made-up note, with nobody from any contacts shown
import { claudeSorter } from '../ai/claude.js'
import { MAX_FACTS, NOTE_PARTS, holdToTheNote, notePartLabel } from '../notes/rules.js'
import { NOTE_TRY_SET, factThrownAway, noteLooksWrong, type NoteTry } from '../notes/try-set.js'

const key = process.env.ANTHROPIC_API_KEY
if (!key) {
  console.log('ANTHROPIC_API_KEY is not set, so nothing was asked and nothing was spent.')
  console.log('To try it, run this in your own terminal (never paste the key into a chat):')
  console.log('  ANTHROPIC_API_KEY=your-key npm run notes:try')
  process.exit(0)
}

const sort = claudeSorter(key)
const own = process.argv.slice(2).join(' ').trim()
const set: NoteTry[] = own ? [{ note: own, people: [], right: 'your own made-up note', facts: [1, 12] }] : NOTE_TRY_SET
let total = 0
// How strict the check is in practice: of the facts the AI proposed, how many the check would not let through.
let proposed = 0
let thrownAway = 0
let notesByHand = 0
const toRead: string[] = []
for (const want of set) {
  const { result, costDollars } = await sort({ note: want.note, today: '2026-12-02', people: want.people, parts: NOTE_PARTS.map((p) => ({ key: p.key, label: p.label })) })
  total += costDollars
  const held = holdToTheNote(result.facts, want.note, want.people.map((p) => p.n))
  // Each proposed fact, put to the check alone. (One fact failing throws the whole answer away, so she places that note by hand.)
  const failed = result.facts.slice(0, MAX_FACTS).filter((f) => factThrownAway(f, want.note, want.people.map((p) => p.n)))
  proposed += result.facts.length
  thrownAway += failed.length
  if (failed.length) notesByHand += 1
  console.log(`Note: ${want.note}`)
  console.log(`  People shown: ${want.people.length ? want.people.map((p) => `${p.n}. ${p.name}`).join(', ') : 'nobody'}`)
  console.log(`  (a right answer: ${want.right})`)
  for (const f of held) {
    const who = f.person !== null ? (want.people.find((p) => p.n === f.person)?.name ?? '?') : f.personName ? `${f.personName}, who is not in her contacts` : 'nobody chosen'
    console.log(`    - ${f.text}`)
    console.log(`      About: ${who}. Goes to: ${notePartLabel(f.part)}${f.value ? `: ${f.value}` : ''}${f.relation ? ` (${f.relation})` : ''}`)
  }
  if (result.facts.length !== held.length || result.facts.some((f, i) => f.text.replace(/\s+/g, ' ').replace(/!+/g, '.').trim() !== held[i]?.text)) console.log(`  (The check changed the AI's answer. What the AI wrote: ${result.facts.map((f) => `${f.text} [${f.part}]`).join(' / ') || 'nothing'})`)
  console.log(`  The AI proposed ${result.facts.length} ${result.facts.length === 1 ? 'fact' : 'facts'}; the check threw away ${failed.length}.${failed.length ? ` Thrown away: ${failed.map((f) => `"${f.text}"`).join(' / ')}` : ''}`)
  if (!own) {
    const wrong = noteLooksWrong(want, held)
    console.log(wrong.length ? `  LOOK AT THIS: ${wrong.join('; ')}.` : '  Looks right.')
    if (wrong.length) toRead.push(want.note)
  }
  console.log('')
}
console.log(`${set.length} made-up ${set.length === 1 ? 'note' : 'notes'}. Cost: $${total.toFixed(4)}.`)
console.log(`THE CHECK: ${thrownAway} of ${proposed} proposed facts were thrown away by the check. ${notesByHand} of ${set.length} ${set.length === 1 ? 'note' : 'notes'} would be left for her to place by hand because of it.`)
if (!own) {
  for (const n of toRead) console.log(`  - ${n}`)
  console.log(toRead.length ? `NOT PASSED: ${toRead.length} of ${set.length} need a look. ${set.length - toRead.length} look right.` : `PASSED: all ${set.length} look right. The wording of each fact is still yours to read.`)
}
