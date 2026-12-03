// Notes and the Note Sorter (Build 6), on made-up notes and a pretend AI.
// No paid call is made by any test. What is proven here: nothing from a
// note is saved until she says Yes; a saved detail shows where it came
// from; a No is saved nowhere; the Sorter is held to her words and shown
// names only; at the monthly limit a note waits and is not lost.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { NOTE_SORTER_BRIEF, NO_FACTS, readSort, sortPrompt, type SortInput, type SortOutput, type Sorter } from '../src/ai/claude.js'
import { aiBudget, setAiLimit } from '../src/ai/spend.js'
import { addInput, partInput } from '../src/contacts/input.js'
import { addContact, getContact, listContacts, putAway, saveContactPart } from '../src/contacts/store.js'
import { aiSpend, contact, detailSource, job, note, noteFact, storyEvent, workspace } from '../src/db/schema/index.js'
import { inWorkspace } from '../src/db/workspace.js'
import { keepOnItsOwn, sayNoToFact, sayYesToFact } from '../src/notes/file.js'
import { NOTE_PARTS, factYes, holdToTheNote, newNoteInput, type SorterFact } from '../src/notes/rules.js'
import { NOTE_SORTER, fileByHand, resumeNotes, sortNote, type NoteDeps } from '../src/notes/sort.js'
import { NOTE_SORT, NoteRefused, notesView, saveNote } from '../src/notes/store.js'
import { NOTE_TRY_SET, factThrownAway, noteLooksWrong } from '../src/notes/try-set.js'
import { whoIsIn } from '../src/notes/who.js'
import { openTestDb } from './db.js'

const { db, close } = openTestDb()
afterAll(close)

let a = ''
let b = ''
let tom = ''
let ann = ''
let bob = ''
let lender = ''
let otherTom = ''

const person = (fullName: string, more: Record<string, unknown> = {}) => addInput.parse({ business: false, fullName, buyer: true, seller: false, foundBy: 'unknown', ...more })

beforeAll(async () => {
  const made = await db.insert(workspace).values([{ name: 'Notes A' }, { name: 'Notes B' }]).returning({ id: workspace.id })
  a = made[0]!.id
  b = made[1]!.id
  const parkers = await addContact(db, a, person('Tom Parker', { partner: { fullName: 'Ann Parker' } }), null)
  tom = parkers.ids[0]!
  ann = parkers.ids[1]!
  bob = (await addContact(db, a, person('Robert Hale'), null)).ids[0]!
  await saveContactPart(db, a, bob, partInput.parse({ part: 'names', fullName: 'Robert Hale', goesBy: 'Bob', nickname: 'Grumpy Bob' }), null)
  lender = (await addContact(db, a, addInput.parse({ business: true, fullName: 'Dana Li', businessRole: 'lender' }), null)).ids[0]!
  otherTom = (await addContact(db, b, person('Tom Parker'), null)).ids[0]!
})

// ---- The pretend AI ---------------------------------------------------------------

const asked: SortInput[] = []
let answer: (input: SortInput) => SorterFact[] = () => []
const pretend: Sorter = async (input) => {
  asked.push(input)
  return { result: { facts: answer(input) }, costDollars: 0.002 }
}
const deps = (over: Partial<NoteDeps> = {}): NoteDeps => ({ db, sorter: pretend, on: true, ...over })
const fact = (text: string, person: number | null, part = 'personal', more: Partial<SorterFact> = {}): SorterFact => ({ text, person, personName: null, part, value: null, relation: null, ...more })

const PARKERS = 'The Parkers have a golden retriever named Biscuit and their daughter starts college in the fall.'
const everythingAbout = async (ws: string, id: string) => JSON.stringify([await getContact(db, ws, id, { withNickname: false }), await inWorkspace(db, ws, (tx) => tx.select().from(contact).where(eq(contact.id, id)))]).toLowerCase()
const waitingFacts = async (ws: string, noteId: string) => (await notesView(db, ws, true)).waiting.find((n) => n.id === noteId)!.facts

describe('what a part of a page is', () => {
  it('is one of a fixed list, each with a plain name', () => {
    expect(NOTE_PARTS.map((p) => p.label)).toEqual(['Personal notes', 'Family', 'Birthday', 'Wedding anniversary', 'Home purchase date', 'Phone', 'Email', 'Home address', 'Mailing address', 'What they want, buying', 'What they want, selling', 'Best times to reach them', 'Their story only'])
  })
})

describe('the Note Sorter is held to her words', () => {
  it('a fact made of the words of her note stands, small joining words aside', () => {
    const held = holdToTheNote([fact('Has a golden retriever named Biscuit', 1), fact('Their daughter starts college in the fall', 1)], PARKERS, [1, 2])
    expect(held.map((f) => f.text)).toEqual(['Has a golden retriever named Biscuit', 'Their daughter starts college in the fall'])
    expect(held.every((f) => f.person === 1 && f.part === 'personal')).toBe(true)
  })

  it('a fact with a word of its own that she never said is a guess: she gets the whole note to place by hand, and nothing of the Sorter’s', () => {
    const held = holdToTheNote([fact('Has a golden retriever named Biscuit', 1), fact('They are getting divorced', 1)], PARKERS, [1])
    expect(held).toEqual([{ text: PARKERS, person: null, personName: null, part: 'story', value: null, relation: null }])
  })

  it('a number she never said is a guess too', () => {
    expect(holdToTheNote([fact('Budget is 450000', 1)], 'Their budget is around 400000', [1])[0]!.part).toBe('story')
    expect(holdToTheNote([fact('Budget is around 400000', 1)], 'Their budget is around 400000', [1])[0]!.text).toBe('Budget is around 400000')
  })

  it('a person it was never shown is refused: the fact is about nobody until she chooses', () => {
    const [f] = holdToTheNote([fact('Has a golden retriever named Biscuit', 7)], PARKERS, [1, 2])
    expect(f).toMatchObject({ person: null, personName: null })
  })

  it('someone not in her contacts is named only in the words of the note', () => {
    const said = 'Met Carla Reyes at the open house, she wants a rambler'
    expect(holdToTheNote([fact('Wants a rambler', null, 'personal', { personName: 'Carla Reyes' })], said, [])[0]).toMatchObject({ person: null, personName: 'Carla Reyes' })
    expect(holdToTheNote([fact('Wants a rambler', null, 'personal', { personName: 'Carla Jones' })], said, [])[0]).toMatchObject({ personName: null })
  })

  it('a phone, an email, an address, a date or a family name must be in the note itself, or the fact is kept as plain words', () => {
    const said = 'Tom Parker new cell is 360-555-0142, email tom@parker.example, their son Miles was born March 3rd 2015'
    const held = holdToTheNote(
      [
        fact('New cell is 360-555-0142', 1, 'phone', { value: '(360) 555-0142' }),
        fact('New cell is 360-555-0142', 1, 'phone', { value: '360-555-9999' }),
        fact('Email tom@parker.example', 1, 'email', { value: 'tom@parker.example' }),
        fact('Their son Miles', 1, 'family', { value: 'Miles', relation: 'child' }),
        fact('Their son Miles', 1, 'family', { value: 'Milo', relation: 'child' }),
        fact('Miles was born March 3rd 2015', 1, 'birthday', { value: '2015-03-03' }),
        fact('Miles was born March 3rd 2015', 1, 'birthday', { value: '2015-03-04' }),
      ],
      said,
      [1],
    )
    expect(held.map((f) => [f.part, f.value])).toEqual([
      ['phone', '(360) 555-0142'],
      ['personal', null],
      ['email', 'tom@parker.example'],
      ['family', 'Miles'],
      ['personal', null],
      ['birthday', '2015-03-03'],
      ['personal', null],
    ])
    expect(held[3]!.relation).toBe('child')
  })

  it('A CHANGED NUMBER IS A GUESS: a number is hers only as a whole number', () => {
    const guess = (text: string, note: string) => holdToTheNote([fact(text, 1)], note, [1])[0]!.part === 'story'
    expect(guess('Budget is $45,000', 'Their budget is $450,000')).toBe(true)
    expect(guess('Budget is $450,000', 'Their budget is $450,000')).toBe(false)
    expect(guess('Budget is 450000', 'Their budget is $450,000')).toBe(false)
    expect(guess('Wants 32 bedrooms', 'They want 3 bedrooms and 2 baths')).toBe(true)
    expect(guess('Wants 3 bedrooms', 'They want 3 bedrooms and 2 baths')).toBe(false)
  })

  it('A CHANGED MEANING IS A GUESS: "not", "before", "after", "must" and "his" or "her" are never the Sorter’s to add', () => {
    const guess = (text: string, note: string) => holdToTheNote([fact(text, 1)], note, [1])[0]!.part === 'story'
    expect(guess('They do not want a pool', 'They want a pool')).toBe(true)
    expect(guess('Closing after the fall', 'They hope to close before the fall')).toBe(true)
    expect(guess('Must have a pool', 'They would like a pool')).toBe(true)
    expect(guess('Her mother is moving in', 'Their mother is moving in')).toBe(true)
    expect(guess('No pets', 'They have two pets')).toBe(true)
    // And a word is never matched by a piece of another: "used" is not "us".
    expect(guess('Used to sell cars', 'Call us to sell a car')).toBe(true)
    expect(guess('Wants to sell a car', 'Call us, they want to sell a car')).toBe(false)
  })

  it('an email address or a phone number must be in the note WHOLE, and a month must be a word of its own', () => {
    const value = (part: string, v: string, note: string) => holdToTheNote([fact('Tom', 1, part, { value: v })], `Tom ${note}`, [1])[0]!.value
    expect(value('email', 'b@parker.example', 'email is bob@parker.example')).toBeNull()
    expect(value('email', 'bob@parker.example', 'email is bob@parker.example.')).toBe('bob@parker.example')
    expect(value('phone', '555-0142', 'cell is 360-555-0142')).toBeNull()
    expect(value('phone', '360-555-0199', 'cell is 360-555-0142 or 360-555-0143')).toBeNull()
    expect(value('phone', '+1 (360) 555-0142', 'cell is 360-555-0142')).toBe('+1 (360) 555-0142')
    // "maybe" is not May, one number is not both a day and a month, and a date in figures is read month first.
    expect(value('birthday', '1980-05-03', 'was maybe 3 in 1980')).toBeNull()
    expect(value('birthday', '1980-03-03', 'turned 3 in 1980')).toBeNull()
    expect(value('birthday', '1980-03-05', 'was born 3/5/1980')).toBe('1980-03-05')
    expect(value('birthday', '1980-05-03', 'was born 3/5/1980')).toBeNull()
    expect(value('birthday', '1980-03-05', 'was born 5 Mar 1980')).toBe('1980-03-05')
  })

  it('A DATE IS HERS ONLY WHEN SHE WROTE IT TOGETHER: a month, a day and a year scattered through the note are not a date', () => {
    const value = (v: string, note: string, part = 'birthday') => holdToTheNote([fact('Dana', 1, part, { value: v })], `Dana ${note}`, [1])[0]!.value
    expect(value('1980-03-12', 'was born in March 1980 and has 12 cats')).toBeNull()
    expect(value('1980-06-03', 'born March 3 1980, married June 5 2005')).toBeNull()
    expect(value('2027-05-02', 'may sell in 2027, has 2 dogs', 'home_purchase')).toBeNull()
    expect(value('1980-01-03', 'Jan Parker born 1980, 3 kids')).toBeNull()
    for (const said of ['born March 3 1980', 'born March 3rd, 1980', 'born Mar. 3 1980', 'born 3 March 1980', 'born the 3rd of March 1980', 'born 3/3/1980', 'born 1980-03-03']) expect(value('1980-03-03', said), said).toBe('1980-03-03')
    expect(value('1990-09-05', 'born Sept 5 1990')).toBe('1990-09-05')
  })

  it('a phone number is read one at a time: what follows it is never swallowed, and two of her numbers are never joined', () => {
    const value = (v: string, note: string) => holdToTheNote([fact('Tom', 1, 'phone', { value: v })], `Tom ${note}`, [1])[0]!.value
    for (const note of ['cell 360-555-0100. 3 kids', 'cell 360-555-0100 2 pm is best', 'cell 360-555-0100 3/3/1980', 'cell (360) 555-0100\n360-444-0199']) expect(value('360-555-0100', note), note).toBe('360-555-0100')
    expect(value('555-0100', 'local number 555-0100 after six')).toBe('555-0100')
    const two = 'Tom cell 360-555-0100 and work 360-444-0199'
    expect(holdToTheNote([fact('Tom cell 360-555-0199', 1)], two, [1])[0]!.part).toBe('story')
    expect(holdToTheNote([fact('Tom work 360-444-0199', 1)], two, [1])[0]!.part).toBe('personal')
  })

  it('a "not" she said is never dropped, a fact is never moved into the past, and "1980s" is not 1980', () => {
    const guess = (text: string, note: string) => holdToTheNote([fact(text, 1)], note, [1])[0]!.part === 'story'
    expect(guess('Wants a pool', 'Tom does not want a pool')).toBe(true)
    expect(guess('Does not want a pool', 'Tom does not want a pool')).toBe(false)
    expect(guess('Wants a pool', 'Tom wants a pool. He doesn’t like stairs')).toBe(false)
    expect(guess('Likes stairs', 'Tom wants a pool. He doesn’t like stairs')).toBe(true)
    expect(guess('Will never sell without a garage', 'Tom will never sell without a garage')).toBe(false)
    expect(guess('Will sell a garage', 'Tom will never sell without a garage')).toBe(true)
    expect(guess('Had a dog', 'Tom has a dog')).toBe(true)
    expect(guess('Home built in 1980', 'The home was built in the 1980s')).toBe(true)
    expect(guess('Is the', 'Tom is the one')).toBe(true)
  })

  it('ordinary right answers still stand: "James’s boat", dots after a word, "5pm", and an address with a mark after it', () => {
    const ok = (text: string, note: string) => holdToTheNote([fact(text, 1)], note, [1])[0]!.part !== 'story'
    expect(ok('James has a boat', 'James’s boat is a 22 footer')).toBe(true)
    expect(ok('Thinking about selling', 'They are thinking about selling... maybe spring')).toBe(true)
    expect(ok('Call after 5 pm', 'Call after 5pm')).toBe(true)
    expect(holdToTheNote([fact('Tom', 1, 'email', { value: 'tom@parker.example' })], 'Tom is at tom@parker.example!', [1])[0]!.value).toBe('tom@parker.example')
  })

  it('a date with no year in the note is never made into one', () => {
    expect(holdToTheNote([fact('Birthday is March 3rd', 1, 'birthday', { value: '2026-03-03' })], 'Toms birthday is March 3rd', [1])[0]).toMatchObject({ part: 'personal', value: null })
  })

  it('a part that is not on the list becomes Personal notes; no exclamation marks; an empty answer is the whole note by hand', () => {
    expect(holdToTheNote([fact('Has a golden retriever named Biscuit!', 1, 'favourites')], PARKERS, [1])[0]).toMatchObject({ part: 'personal', text: 'Has a golden retriever named Biscuit.' })
    expect(holdToTheNote([], PARKERS, [1])).toHaveLength(1)
    expect(holdToTheNote([], PARKERS, [1])[0]!.text).toBe(PARKERS)
  })

  it('a reply in the agreed shape is read; anything else is "no facts", so she places it by hand', () => {
    const good: SortOutput = { facts: [fact('Has a dog', 1)] }
    expect(readSort('end_turn', [{ type: 'text', text: JSON.stringify(good) }])).toEqual(good)
    expect(readSort('max_tokens', [{ type: 'text', text: JSON.stringify(good) }])).toEqual(NO_FACTS)
    expect(readSort('end_turn', [{ type: 'text', text: 'Sure. Here are the facts' }])).toEqual(NO_FACTS)
    expect(readSort('refusal', [])).toEqual(NO_FACTS)
  })
})

describe('what the screens may send', () => {
  it('a note is trimmed, not empty and not endless', () => {
    expect(newNoteInput.parse({ text: '  The Parkers got a dog  ' })).toEqual({ text: 'The Parkers got a dog', aboutContactId: null })
    expect(newNoteInput.safeParse({ text: '   ' }).success).toBe(false)
    expect(newNoteInput.safeParse({ text: 'x'.repeat(5001) }).success).toBe(false)
  })
})

describe('saving a note', () => {
  it('keeps her words, marked as waiting, and puts nothing on anyone’s page', async () => {
    const before = await everythingAbout(a, tom)
    const { noteId } = await saveNote(db, a, { text: PARKERS, aboutContactId: null }, 'user-agent')
    const view = await notesView(db, a, true)
    expect(view.waiting.find((n) => n.id === noteId)).toMatchObject({ text: PARKERS, state: 'sorting', facts: [] })
    expect(await everythingAbout(a, tom)).toBe(before)
    await inWorkspace(db, a, (tx) => tx.delete(note).where(eq(note.id, noteId)))
  })

  it('the job for the Sorter holds the note’s id and never its words', async () => {
    const { noteId } = await saveNote(db, a, { text: 'Tom Parker likes fly fishing', aboutContactId: null }, null)
    const jobs = await db.select().from(job).where(eq(job.kind, NOTE_SORT))
    const mine = jobs.find((j) => j.payload.noteId === noteId)!
    expect(mine.payload).toEqual({ noteId })
    expect(JSON.stringify(jobs)).not.toMatch(/fishing|Parker/)
    await inWorkspace(db, a, (tx) => tx.delete(note).where(eq(note.id, noteId)))
  })

  it('a person’s page from another workspace is never linked to a note', async () => {
    const { noteId } = await saveNote(db, a, { text: 'Likes fly fishing', aboutContactId: otherTom }, null)
    const [row] = await inWorkspace(db, a, (tx) => tx.select().from(note).where(eq(note.id, noteId)))
    expect(row!.aboutContactId).toBeNull()
    await inWorkspace(db, a, (tx) => tx.delete(note).where(eq(note.id, noteId)))
  })
})

describe('who the Sorter is shown', () => {
  it('the people her note seems to mention, by name: a last name finds the whole household, and nobody from another workspace', async () => {
    const { people } = await inWorkspace(db, a, (tx) => whoIsIn(tx, PARKERS, null))
    expect(people.map((p) => p.name).sort()).toEqual(['Ann Parker', 'Tom Parker'])
    expect(people.find((p) => p.name === 'Tom Parker')!.with).toEqual(['Ann Parker'])
    expect(people.map((p) => p.contactId)).not.toContain(otherTom)
  })

  it('a note that names nobody she knows shows the Sorter nobody', async () => {
    expect((await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Met Carla Reyes at the open house', null))).people).toEqual([])
  })

  it('the person whose page she was on is offered first', async () => {
    const { people } = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Ann Parker called about the inspection', bob))
    expect(people[0]!.contactId).toBe(bob)
  })

  it('HER PRIVATE NAME FOR SOMEONE finds them, and the Sorter’s copy of the note has their full name in its place', async () => {
    const found = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Grumpy Bob wants a bigger garage. grumpy bob’s lease ends in May', null))
    expect(found.people.map((p) => p.name)).toEqual(['Robert Hale'])
    expect(found.text).toBe('Robert Hale wants a bigger garage. Robert Hale’s lease ends in May')
    expect(JSON.stringify(found).toLowerCase()).not.toContain('grumpy')
  })

  it('her private name is found when it is two letters long, and when the person is put away (who is then not offered)', async () => {
    const jj = (await addContact(db, a, person('Jordan Jones'), null)).ids[0]!
    await saveContactPart(db, a, jj, partInput.parse({ part: 'names', fullName: 'Jordan Jones', goesBy: null, nickname: 'JJ' }), null)
    const found = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'JJ wants a bigger kitchen', null))
    expect(found.text).toBe('Jordan Jones wants a bigger kitchen')
    expect(found.people.map((p) => p.name)).toEqual(['Jordan Jones'])
    await putAway(db, a, jj, null)
    const away = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'JJ wants a bigger kitchen', null))
    expect(away.text).toBe('Jordan Jones wants a bigger kitchen')
    expect(away.people).toEqual([])
  })

  it('a private name that is an everyday word is only a name when it is written as one: "a red door" stays a red door', async () => {
    const red = (await addContact(db, a, person('Jane Smith'), null)).ids[0]!
    await saveContactPart(db, a, red, partInput.parse({ part: 'names', fullName: 'Jane Smith', goesBy: null, nickname: 'Red' }), null)
    const found = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Red wants a red door', null))
    expect(found.text).toBe('Jane Smith wants a red door')
    // The longer private name wins over a shorter one inside it.
    expect((await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Grumpy Bob called', null))).text).toBe('Robert Hale called')
  })

  it('private names are swapped in ONE pass, however they are written: "Big Al" is never read again as "Al", and "JB" is found for "jb"', async () => {
    const add = async (name: string, nick: string) => {
      const id = (await addContact(db, a, person(name), null)).ids[0]!
      await saveContactPart(db, a, id, partInput.parse({ part: 'names', fullName: name, goesBy: null, nickname: nick }), null)
      return id
    }
    const capp = await add('Al Capp', 'Big Al')
    const albert = await add('Albert Jones', 'Al')
    await add('Jay Bee $& Co', 'jb')
    const big = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Big Al called about the offer', null))
    expect(big.text).toBe('Al Capp called about the offer')
    expect(big.clear).toBe(capp)
    expect(big.people.map((p) => p.contactId)).not.toContain(albert)
    expect((await inWorkspace(db, a, (tx) => whoIsIn(tx, 'JB and BIG AL called', null))).text).toBe('Jay Bee $& Co and Al Capp called')
  })

  it('A PRIVATE NAME IN SMALL LETTERS IS NEVER SHOWN TO THE AI: code cannot tell it from an everyday word, so she places that note by hand', async () => {
    const said = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'talked to red about the offer', null))
    expect(said.keepFromAi).toBe(true)
    expect((await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Red wants a new door', null))).keepFromAi).toBe(false)
    let asked = 0
    const saved = await saveNote(db, a, { text: 'talked to red about the offer', aboutContactId: null }, null)
    expect(await sortNote({ db, on: true, sorter: async () => (asked++, { result: { facts: [] }, costDollars: 0 }) }, a, saved.noteId)).toBe('sorted')
    expect(asked).toBe(0)
    const facts = await inWorkspace(db, a, (tx) => tx.select().from(noteFact).where(eq(noteFact.noteId, saved.noteId)))
    expect(facts.map((f) => [f.text, f.part])).toEqual([['talked to red about the offer', 'story']])
    await sayNoToFact(db, a, facts[0]!.id)
  })

  it('what is sent is the note, the day, names and the list of parts: no mail, and nothing else from anyone’s page', async () => {
    await saveContactPart(db, a, tom, partInput.parse({ part: 'personal', personalNotes: 'Allergic to cats' }), null)
    await saveContactPart(db, a, tom, partInput.parse({ part: 'ways', ways: [{ kind: 'phone', value: '360-555-0100', label: 'mobile' }], mailingAddress: null, homeAddress: '12 Cedar Lane' }), null)
    asked.length = 0
    answer = () => []
    const { noteId } = await saveNote(db, a, { text: PARKERS, aboutContactId: null }, null)
    await sortNote(deps(), a, noteId)
    expect(asked).toHaveLength(1)
    expect(Object.keys(asked[0]!).sort()).toEqual(['note', 'parts', 'people', 'today'])
    expect(Object.keys(asked[0]!.people[0]!).sort()).toEqual(['goesBy', 'kind', 'n', 'name', 'with'])
    const sent = sortPrompt(asked[0]!)
    expect(sent).toContain(PARKERS)
    expect(sent).toContain('Tom Parker')
    expect(sent).not.toMatch(/Allergic|360-555|Cedar Lane|@/)
    // No id of hers goes either: people are numbered for the answer.
    expect(sent).not.toContain(tom)
    await inWorkspace(db, a, (tx) => tx.delete(note).where(eq(note.id, noteId)))
  })
})

describe('SHE SPEAKS ONE NOTE AND APPROVES WHERE EACH FACT GOES', () => {
  let noteId = ''
  let before = ''

  it('the Sorter splits it into facts, each with a person and a part, and still nothing is saved', async () => {
    before = await everythingAbout(a, tom)
    const spentBefore = (await aiBudget(db, a)).spentCents
    answer = (input) => {
      const n = input.people.find((p) => p.name === 'Tom Parker')!.n
      return [fact('Has a golden retriever named Biscuit', n), fact('Their daughter starts college in the fall', n), fact('The Parkers have a golden retriever', n, 'story')]
    }
    noteId = (await saveNote(db, a, { text: PARKERS, aboutContactId: null }, 'user-agent')).noteId
    expect(await sortNote(deps(), a, noteId)).toBe('sorted')
    const facts = await waitingFacts(a, noteId)
    expect(facts.map((f) => [f.text, f.personName, f.partLabel, f.answer])).toEqual([
      ['Has a golden retriever named Biscuit', 'Tom Parker', 'Personal notes', 'waiting'],
      ['Their daughter starts college in the fall', 'Tom Parker', 'Personal notes', 'waiting'],
      ['The Parkers have a golden retriever', 'Tom Parker', 'Their story only', 'waiting'],
    ])
    expect(await everythingAbout(a, tom)).toBe(before)
    expect((await aiBudget(db, a)).spentCents - spentBefore).toBeCloseTo(0.2)
  })

  it('YES saves the detail to that part of the page, with "from your note on" and the date, and the note joins their story', async () => {
    const [first] = await waitingFacts(a, noteId)
    await sayYesToFact(db, a, factYes.parse({ factId: first!.id, contactId: tom, part: 'personal', text: first!.text }), 'user-agent')
    const page = (await getContact(db, a, tom))!
    // Added to what was there, never in its place.
    expect(page.personalNotes).toBe('Allergic to cats\nHas a golden retriever named Biscuit')
    const source = page.sources.find((s) => s.value === 'Has a golden retriever named Biscuit')!
    expect(source.kind).toBe('personal')
    expect(source.line).toMatch(/^from your note on [A-Z][a-z]{2} \d{1,2}, 20\d\d$/)
    expect(page.story.filter((s) => s.kind === 'note').map((s) => s.body.text)).toEqual(['Has a golden retriever named Biscuit'])
    // Search finds them by it, and their partner too (one household).
    expect((await listContacts(db, a, { q: 'biscuit' })).map((c) => c.fullName).sort()).toEqual(['Ann Parker', 'Tom Parker'])
  })

  it('A FACT SHE ANSWERS NO TO IS SAVED NOWHERE: not the page, not the story, not search, not where details come from', async () => {
    const second = (await waitingFacts(a, noteId)).find((f) => f.answer === 'waiting')!
    const was = await everythingAbout(a, tom)
    await sayNoToFact(db, a, second.id)
    expect(await everythingAbout(a, tom)).toBe(was)
    expect(await everythingAbout(a, ann)).not.toContain('college')
    expect(await listContacts(db, a, { q: 'college' })).toEqual([])
    const sources = await inWorkspace(db, a, (tx) => tx.select().from(detailSource))
    const stories = await inWorkspace(db, a, (tx) => tx.select().from(storyEvent))
    expect(JSON.stringify([sources, stories])).not.toContain('college')
  })

  it('CHANGE files it to a different person: the story of the one first proposed is untouched, and the same note is one line in a story', async () => {
    const third = (await waitingFacts(a, noteId)).find((f) => f.answer === 'waiting')!
    const tomBefore = await everythingAbout(a, tom)
    await sayYesToFact(db, a, factYes.parse({ factId: third.id, contactId: ann, part: 'story', text: 'The Parkers have a golden retriever' }), 'user-agent')
    expect(await everythingAbout(a, tom)).toBe(tomBefore)
    const annPage = (await getContact(db, a, ann))!
    expect(annPage.story.filter((s) => s.kind === 'note').map((s) => s.body.text)).toEqual(['The Parkers have a golden retriever'])
    expect(annPage.personalNotes).toBeNull()
  })

  it('with every fact answered the note is filed: off the waiting list, and under each person it went to', async () => {
    const view = await notesView(db, a, true)
    expect(view.waiting.find((n) => n.id === noteId)).toBeUndefined()
    expect(view.byPerson.map((g) => [g.name, g.facts.map((f) => f.text)])).toEqual([
      ['Ann Parker', ['The Parkers have a golden retriever']],
      ['Tom Parker', ['Has a golden retriever named Biscuit']],
    ])
    expect(JSON.stringify(view.byPerson)).not.toContain('college')
  })

  it('a fact already answered cannot be answered again', async () => {
    const [f] = await inWorkspace(db, a, (tx) => tx.select().from(noteFact).where(eq(noteFact.noteId, noteId)))
    await expect(sayYesToFact(db, a, factYes.parse({ factId: f!.id, contactId: tom, part: 'personal', text: 'Again' }), null)).rejects.toBeInstanceOf(NoteRefused)
    await expect(sayNoToFact(db, a, f!.id)).rejects.toBeInstanceOf(NoteRefused)
  })
})

describe('each part of a page', () => {
  const sorted = async (text: string, facts: (n: number) => SorterFact[], about = tom) => {
    answer = (input) => facts(input.people.find((p) => p.name === (about === tom ? 'Tom Parker' : 'Robert Hale'))!.n)
    const { noteId } = await saveNote(db, a, { text, aboutContactId: about }, null)
    await sortNote(deps(), a, noteId)
    return waitingFacts(a, noteId)
  }
  const yes = (f: { id: string; text: string; part: string; value: string | null; relation: string | null }, contactId: string, over: Record<string, unknown> = {}) =>
    sayYesToFact(db, a, factYes.parse({ factId: f.id, contactId, part: f.part, text: f.text, value: f.value, relation: f.relation, ...over }), null)

  it('a phone and an email are added beside the ones she has, each showing where it came from', async () => {
    const facts = await sorted('Tom Parker new cell is 360-555-0142 and his email is tom@parker.example', (n) => [fact('New cell is 360-555-0142', n, 'phone', { value: '360-555-0142' }), fact('Email is tom@parker.example', n, 'email', { value: 'tom@parker.example' })])
    for (const f of facts) await yes(f, tom)
    const page = (await getContact(db, a, tom))!
    expect(page.ways.map((w) => w.value)).toEqual(['360-555-0100', '360-555-0142', 'tom@parker.example'])
    expect(page.sources.filter((s) => s.kind === 'phone' || s.kind === 'email').map((s) => [s.value, s.line.slice(0, 17)])).toEqual([
      ['360-555-0142', 'from your note on'],
      ['tom@parker.example', 'from your note on'],
    ])
  })

  it('a family member goes to the household, so both partners see them', async () => {
    const [f] = await sorted('Tom Parker son Miles just turned ten', (n) => [fact('Son Miles just turned ten', n, 'family', { value: 'Miles', relation: 'child' })])
    await yes(f!, tom)
    expect((await getContact(db, a, ann))!.household!.family.map((m) => [m.name, m.relation])).toEqual([['Miles', 'child']])
  })

  it('a whole date is saved as the date; and a part that needs one thing refuses to be saved without it, in plain words', async () => {
    const [f] = await sorted('Tom Parker was born on March 3rd 1980', (n) => [fact('Born on March 3rd 1980', n, 'birthday', { value: '1980-03-03' })])
    await expect(yes(f!, tom, { value: 'the third of March' })).rejects.toThrow(/whole date, with its year/)
    await expect(yes(f!, tom, { part: 'phone', value: 'no number' })).rejects.toThrow(/does not look like a phone number/)
    await yes(f!, tom)
    expect((await getContact(db, a, tom))!.dates.birthday).toBe('1980-03-03')
  })

  it('what they want goes to the side they have, and is refused in plain words for a side they do not', async () => {
    const [buy, sell] = await sorted('Tom Parker wants a shop and a view of the water', (n) => [fact('Wants a shop', n, 'buying'), fact('Wants a view of the water', n, 'selling')])
    await yes(buy!, tom)
    expect((await getContact(db, a, tom))!.buyerWants.mustHaves).toBe('Wants a shop')
    await expect(yes(sell!, tom)).rejects.toThrow('Tom is not marked as a seller. Choose another part, such as Personal notes.')
    await sayNoToFact(db, a, sell!.id)
  })

  it('she may correct the words before saying Yes: what is saved is what she saw', async () => {
    const [f] = await sorted('Tom Parker prefers a call after sex', (n) => [fact('Prefers a call after sex', n, 'reach')])
    await yes(f!, tom, { text: 'Prefers a call after six' })
    const page = (await getContact(db, a, tom))!
    expect(page.reach.bestTimes).toBe('Prefers a call after six')
    expect(JSON.stringify(page)).not.toContain('after sex')
  })

  it('two answers to one note at the same moment both land, and the note is filed: it can never be left stuck with no buttons', async () => {
    for (let round = 0; round < 4; round++) {
      const facts = await sorted('Tom Parker likes kayaks and Tom Parker likes canoes', (n) => [fact('Likes kayaks', n, 'story'), fact('Likes canoes', n, 'story')])
      await Promise.all([yes(facts[0]!, tom), sayNoToFact(db, a, facts[1]!.id)])
      const [row] = await inWorkspace(db, a, (tx) => tx.select({ state: note.state }).from(note).innerJoin(noteFact, eq(noteFact.noteId, note.id)).where(eq(noteFact.id, facts[0]!.id)))
      expect(row!.state, `round ${round}`).toBe('filed')
    }
  })

  it('an answer waits its turn behind another answer to the same note (the note is locked first), so the last one always files it', async () => {
    const facts = await sorted('Tom Parker likes sailing and Tom Parker likes rowing boats', (n) => [fact('Likes sailing', n, 'story'), fact('Likes rowing boats', n, 'story')])
    const order: string[] = []
    // Another answer is half-way: it holds the note.
    const holding = inWorkspace(db, a, async (tx) => {
      const [of] = await tx.select({ noteId: noteFact.noteId }).from(noteFact).where(eq(noteFact.id, facts[0]!.id))
      await tx.select({ id: note.id }).from(note).where(eq(note.id, of!.noteId)).for('update')
      await new Promise((r) => setTimeout(r, 400))
      order.push('first answer finished')
    })
    await new Promise((r) => setTimeout(r, 100))
    await sayNoToFact(db, a, facts[1]!.id).then(() => order.push('second answer landed'))
    await holding
    expect(order).toEqual(['first answer finished', 'second answer landed'])
    await sayNoToFact(db, a, facts[0]!.id)
  })

  it('a person who is put away is not filed to: she is told to bring them back or choose someone else', async () => {
    const gone = (await addContact(db, a, person('Gone Away'), null)).ids[0]!
    await putAway(db, a, gone, null)
    const [f] = await sorted('Tom Parker likes rowing', (n) => [fact('Likes rowing', n)])
    await expect(yes(f!, gone)).rejects.toThrow('Gone Away is put away. Bring them back first, or choose someone else.')
    await sayNoToFact(db, a, f!.id)
  })

  it('a person from another workspace can never be filed to', async () => {
    const [f] = await sorted('Tom Parker likes sailing', (n) => [fact('Likes sailing', n)])
    await expect(yes(f!, otherTom)).rejects.toBeInstanceOf(NoteRefused)
    expect(await everythingAbout(b, otherTom)).not.toContain('sailing')
    await sayNoToFact(db, a, f!.id)
  })
})

describe('a note that names nobody she knows', () => {
  it('offers the name as she said it and no person; she may keep it as a note on its own', async () => {
    answer = () => [fact('Wants a rambler near town', null, 'personal', { personName: 'Carla Reyes' })]
    const { noteId } = await saveNote(db, a, { text: 'Met Carla Reyes at the open house, wants a rambler near town', aboutContactId: null }, null)
    await sortNote(deps(), a, noteId)
    const [f] = await waitingFacts(a, noteId)
    expect(f).toMatchObject({ contactId: null, personName: 'Carla Reyes', answer: 'waiting' })
    await keepOnItsOwn(db, a, f!.id)
    const view = await notesView(db, a, true)
    expect(view.onTheirOwn.map((n) => n.text)).toContain('Wants a rambler near town')
    expect(view.byPerson.flatMap((g) => g.facts.map((x) => x.text))).not.toContain('Wants a rambler near town')
    expect(await listContacts(db, a, { q: 'rambler' })).toEqual([])
  })

  it('"Add a new person" files it to the person she then adds', async () => {
    answer = () => [fact('Wants a rambler near town', null, 'personal', { personName: 'Carla Reyes' })]
    const { noteId } = await saveNote(db, a, { text: 'Carla Reyes wants a rambler near town', aboutContactId: null }, null)
    await sortNote(deps(), a, noteId)
    const [f] = await waitingFacts(a, noteId)
    const carla = (await addContact(db, a, person('Carla Reyes', { foundBy: 'open_house' }), null)).ids[0]!
    await sayYesToFact(db, a, factYes.parse({ factId: f!.id, contactId: carla, part: f!.part, text: f!.text }), null)
    const page = (await getContact(db, a, carla))!
    expect(page.personalNotes).toBe('Wants a rambler near town')
    // Rule 6: how they found her was asked when she added them, as for anyone.
    expect(page.found.foundBy).toBe('open_house')
  })
})

describe('AT THE MONTHLY AI LIMIT the Note Sorter pauses and says so, and her notes wait and are not lost', () => {
  let noteId = ''
  it('nothing is spent, the note keeps waiting with the reason, and Today still counts it', async () => {
    answer = (input) => [fact('Likes fly fishing', input.people[0]!.n)]
    await setAiLimit(db, a, 0)
    const spent = (await inWorkspace(db, a, (tx) => tx.select().from(aiSpend))).length
    asked.length = 0
    noteId = (await saveNote(db, a, { text: 'Tom Parker likes fly fishing', aboutContactId: null }, null)).noteId
    expect(await sortNote(deps(), a, noteId)).toBe('paused')
    expect(asked).toHaveLength(0)
    expect((await inWorkspace(db, a, (tx) => tx.select().from(aiSpend))).length).toBe(spent)
    expect((await notesView(db, a, true)).waiting.find((n) => n.id === noteId)).toMatchObject({ text: 'Tom Parker likes fly fishing', state: 'sorting', pausedWhy: 'limit' })
    expect(await resumeNotes(deps(), a)).toBe(0)
  })

  it('when the limit allows, it carries on by itself, and is paid for once', async () => {
    await setAiLimit(db, a, 2000)
    expect(await resumeNotes(deps(), a)).toBeGreaterThan(0)
    expect((await db.select().from(job).where(eq(job.kind, NOTE_SORT))).some((j) => j.payload.noteId === noteId && j.status === 'queued')).toBe(true)
    expect(await sortNote(deps(), a, noteId)).toBe('sorted')
    // A second turn for the same note (a job run twice) asks nobody and saves nothing twice.
    asked.length = 0
    expect(await sortNote(deps(), a, noteId)).toBe('gone')
    expect(asked).toHaveLength(0)
    expect(await waitingFacts(a, noteId)).toHaveLength(1)
  })

  it('with the Sorter not switched on, or no key, a note is saved and waits, and says so', async () => {
    const one = (await saveNote(db, a, { text: 'Ann Parker likes tulips', aboutContactId: null }, null)).noteId
    expect(await sortNote(deps({ on: false }), a, one)).toBe('paused')
    expect((await notesView(db, a, true)).waiting.find((n) => n.id === one)!.pausedWhy).toBe('off')
    expect(await sortNote(deps({ sorter: null }), a, one)).toBe('paused')
    expect((await notesView(db, a, true)).waiting.find((n) => n.id === one)!.pausedWhy).toBe('not_ready')
  })

  it('"File it myself" turns a waiting note into one fact for her to place, with no AI and no cost', async () => {
    const one = (await notesView(db, a, true)).waiting.find((n) => n.text === 'Ann Parker likes tulips')!
    asked.length = 0
    await fileByHand(db, a, one.id)
    expect(asked).toHaveLength(0)
    const [f] = await waitingFacts(a, one.id)
    expect(f).toMatchObject({ text: 'Ann Parker likes tulips', personName: 'Ann Parker', partLabel: 'Their story only' })
    await expect(fileByHand(db, a, one.id)).rejects.toBeInstanceOf(NoteRefused)
  })
})

describe('ONE AGENT’S NOTES ARE NEVER VISIBLE TO ANOTHER', () => {
  it('the other workspace sees no note, no fact, and cannot answer one', async () => {
    const mine = await notesView(db, a, true)
    expect(mine.waiting.length + mine.byPerson.length).toBeGreaterThan(0)
    expect(await notesView(db, b, true)).toMatchObject({ waiting: [], byPerson: [], onTheirOwn: [] })
    const [f] = await inWorkspace(db, a, (tx) => tx.select().from(noteFact).where(eq(noteFact.answer, 'waiting')))
    await expect(sayYesToFact(db, b, factYes.parse({ factId: f!.id, contactId: otherTom, part: 'personal', text: 'x' }), null)).rejects.toBeInstanceOf(NoteRefused)
    await expect(sayNoToFact(db, b, f!.id)).rejects.toBeInstanceOf(NoteRefused)
    expect(await sortNote(deps(), b, f!.noteId)).toBe('gone')
    expect(await inWorkspace(db, b, (tx) => tx.select().from(note))).toEqual([])
  })
})

describe('the Note Sorter is an agent built the usual way', () => {
  const folder = fileURLToPath(new URL('../../agents/note-sorter/', import.meta.url))
  const read = (f: string) => readFileSync(`${folder}${f}`, 'utf8')

  it('has a folder with its job, what it may read, and examples of good and bad output', () => {
    expect(readdirSync(folder).sort()).toEqual(['examples.md', 'job.md', 'may-read.md'])
    expect(read('examples.md')).toMatch(/## Good/)
    expect(read('examples.md')).toMatch(/## Bad/)
    expect(read('may-read.md')).toMatch(/never/i)
  })

  it('its job, in plain English, is word for word the text the AI is given', () => {
    const job = read('job.md').replace(/\r/g, '')
    expect(job).toContain(NOTE_SORTER_BRIEF)
  })

  it('counts against her monthly limit under its own name, and business contacts can be named in a note too', async () => {
    expect((await inWorkspace(db, a, (tx) => tx.select().from(aiSpend))).some((s) => s.agent === NOTE_SORTER)).toBe(true)
    const { people } = await inWorkspace(db, a, (tx) => whoIsIn(tx, 'Dana Li can close in 21 days', null))
    expect(people).toMatchObject([{ contactId: lender, kind: 'business contact' }])
  })
})

describe('THE NOTE SORTER RUNS ON MADE-UP NOTES FIRST (npm run notes:try)', () => {
  it('the try list holds only made-up notes, each with its right answer stated, and every part it expects is real', () => {
    expect(NOTE_TRY_SET.length).toBeGreaterThanOrEqual(10)
    const parts = NOTE_PARTS.map((p) => p.key as string)
    for (const t of NOTE_TRY_SET) {
      expect(t.right.length, t.note).toBeGreaterThan(10)
      for (const w of t.want ?? []) expect(parts, t.note).toContain(w.part)
      for (const w of t.want ?? []) if (typeof w.person === 'number') expect(t.people.map((p) => p.n), t.note).toContain(w.person)
      expect(t.note).not.toMatch(/@|amyhempel|hempel/i)
    }
  })

  it('an answer is marked wrong for a guess, a left-out fact, the wrong person, or being thrown away by the check', () => {
    const [parkers, cell] = NOTE_TRY_SET
    const good = holdToTheNote([fact('Has a golden retriever named Biscuit', 1), fact('Their daughter starts college in the fall', 1)], parkers!.note, [1, 2])
    expect(noteLooksWrong(parkers!, good)).toEqual([])
    expect(noteLooksWrong(parkers!, good.slice(0, 1)).join(' ')).toMatch(/found 1 fact/)
    expect(noteLooksWrong(parkers!, holdToTheNote([fact('Has a dog and wants a fenced yard', 1)], parkers!.note, [1, 2]))).toEqual(['the whole answer was thrown away by the check, so she would place this note by hand'])
    const wrongPerson = holdToTheNote([fact('New cell is 360-555-0142', null, 'phone', { value: '360-555-0142' }), fact('Likes a call after six', 1, 'reach')], cell!.note, [1])
    expect(noteLooksWrong(cell!, wrongPerson).join(' ')).toMatch(/no fact goes to "phone" for person 1/)
  })

  it('the try counts each proposed fact the check throws away, so Eric can see whether strict is too strict', () => {
    const note = 'Tom Parker wanted a rambler and has a dog named Biscuit'
    expect(factThrownAway(fact('Wants a rambler', 1), note, [1])).toBe(true)
    expect(factThrownAway(fact('Has a dog named Biscuit', 1), note, [1])).toBe(false)
    const script = readFileSync(fileURLToPath(new URL('../src/scripts/notes-try.ts', import.meta.url)), 'utf8')
    expect(script).toContain('proposed facts were thrown away by the check')
  })

  it('the script asks nothing and spends nothing without a key, and never opens the database', () => {
    const script = readFileSync(fileURLToPath(new URL('../src/scripts/notes-try.ts', import.meta.url)), 'utf8')
    expect(script).toMatch(/if \(!key\) \{[\s\S]*process\.exit\(0\)/)
    expect(script).not.toMatch(/openDb|DATABASE_URL|inWorkspace/)
  })
})
