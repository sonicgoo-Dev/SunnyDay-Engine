// Who a note is about (Build 6). Her note is matched to the people in her
// contacts here, by code, inside her workspace, before the Note Sorter is
// asked anything. The Sorter is then shown those people's full names only.
//
// This is the one notes file that reads the private nickname (Eric, Dec 2,
// 2026): she will often say it. Where her note uses a nickname, the copy
// of the note handed to the Sorter has the person's full name in its
// place, so the nickname itself is never sent to the AI and never comes
// back in a fact that could be saved to a page.
import { eq } from 'drizzle-orm'
import { contact, familyMember, nickname } from '../db/schema/index.js'
import type { InWorkspace } from '../db/workspace.js'
import { MAX_PEOPLE } from './rules.js'

export type NotePerson = { n: number; contactId: string; name: string; goesBy: string | null; kind: 'client or lead' | 'business contact'; with: string[] }

const plain = (s: string) => s.toLowerCase().replace(/[’']s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A name is "said" when its words stand in the note as whole words: "Parker", "Parkers" and "Parker's" all say Parker. */
function says(noteWords: Set<string>, name: string | null | undefined): boolean {
  const words = plain(name ?? '').split(' ').filter((w) => w.length >= 2)
  return words.length > 0 && words.every((w) => noteWords.has(w) || noteWords.has(`${w}s`))
}

/**
 * The people this note seems to mention, best match first, and the note
 * as the Sorter may see it. `aboutContactId` is the person whose page she
 * was on when she tapped Note: offered first, as a first guess.
 */
export async function whoIsIn(tx: InWorkspace, noteText: string, aboutContactId: string | null): Promise<{ people: NotePerson[]; text: string; /** The one person the note plainly names (or whose page she was on), when there is exactly one. For a note placed by hand. */ clear: string | null }> {
  const all = await tx
    .select({ id: contact.id, fullName: contact.fullName, goesBy: contact.goesBy, business: contact.business, householdId: contact.householdId, putAwayAt: contact.putAwayAt, nickname: nickname.nickname })
    .from(contact)
    .leftJoin(nickname, eq(nickname.contactId, contact.id))
  const family = await tx.select({ householdId: familyMember.householdId, name: familyMember.name }).from(familyMember)

  // Her private name for someone, where the note uses it, becomes their full name in the Sorter's copy.
  // Everyone's is looked for, people who are put away included, longest first ("Grumpy Bob" before "Bob").
  // A private name of several words is found however it is capitalised. One of a single word ("Red") is found
  // only with its capital letter, as a name is written, so "a red door" stays a red door.
  let text = noteText
  const byNickname = new Set<string>()
  for (const c of all.filter((x) => (x.nickname?.trim().length ?? 0) >= 2).sort((x, y) => y.nickname!.trim().length - x.nickname!.trim().length)) {
    const nick = c.nickname!.trim()
    const oneWord = !/\s/.test(nick)
    const asWritten = oneWord ? escape(nick[0]!.toUpperCase() + nick.slice(1)) : escape(nick)
    const found = new RegExp(`(?<![\\p{L}\\p{N}])${asWritten}(?![\\p{L}\\p{N}])`, oneWord ? 'gu' : 'giu')
    if (!found.test(text)) continue
    text = text.replace(found, c.fullName)
    byNickname.add(c.id)
  }
  // Only people who are not put away are offered to the Sorter.
  const everyone = all.filter((c) => c.putAwayAt === null)

  const noteWords = new Set(plain(text).split(' ').filter(Boolean))
  const scored = everyone
    .map((c) => {
      const names = plain(c.fullName).split(' ').filter(Boolean)
      const last = names.at(-1) ?? ''
      const first = names[0] ?? ''
      const whole = says(noteWords, c.fullName)
      const lastSaid = last.length >= 3 && says(noteWords, last)
      const firstSaid = (first.length >= 3 && says(noteWords, first)) || says(noteWords, c.goesBy)
      const familySaid = c.householdId !== null && family.some((f) => f.householdId === c.householdId && says(noteWords, f.name))
      const score = (c.id === aboutContactId ? 100 : 0) + (byNickname.has(c.id) ? 50 : 0) + (whole ? 40 : 0) + (firstSaid && lastSaid ? 20 : 0) + (lastSaid ? 6 : 0) + (firstSaid ? 5 : 0) + (familySaid ? 3 : 0)
      return { c, score }
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score || x.c.fullName.localeCompare(y.c.fullName))
    .slice(0, MAX_PEOPLE)

  const people = scored.map(({ c }, i) => ({
    n: i + 1,
    contactId: c.id,
    name: c.fullName,
    goesBy: c.goesBy,
    kind: c.business ? ('business contact' as const) : ('client or lead' as const),
    with: c.householdId ? everyone.filter((o) => o.householdId === c.householdId && o.id !== c.id).map((o) => o.fullName) : [],
  }))
  // Plainly named: the page she was on, her private name for them, or their whole name. Only when one person stands out.
  const plainly = scored.filter((x) => x.score >= 40)
  const clear = scored[0] && scored[0].score >= 40 && (plainly.length === 1 || scored[0].score >= 100) ? scored[0].c.id : null
  return { people, text, clear }
}
