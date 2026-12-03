// Who a note is about (Build 6). Her note is matched to the people in her
// contacts here, by code, inside her workspace, before the Note Sorter is
// asked anything. The Sorter is then shown those people's full names only.
//
// This is the one notes file that reads the private nickname (Eric, Dec 2,
// 2026): she will often say it. Where her note uses a nickname, the copy
// of the note handed to the Sorter has the person's full name in its
// place. Where code cannot tell whether a word is her nickname for someone
// or an everyday word, the note is not shown to the Sorter at all. So the
// nickname itself is never sent to the AI.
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
export async function whoIsIn(tx: InWorkspace, noteText: string, aboutContactId: string | null): Promise<{ people: NotePerson[]; text: string; /** True when the note may still hold a private name (written all in small letters): it is not shown to the AI. */ keepFromAi: boolean; /** The one person the note plainly names (or whose page she was on), when there is exactly one. For a note placed by hand. */ clear: string | null }> {
  const all = await tx
    .select({ id: contact.id, fullName: contact.fullName, goesBy: contact.goesBy, business: contact.business, householdId: contact.householdId, putAwayAt: contact.putAwayAt, nickname: nickname.nickname })
    .from(contact)
    .leftJoin(nickname, eq(nickname.contactId, contact.id))
  const family = await tx.select({ householdId: familyMember.householdId, name: familyMember.name }).from(familyMember)

  // Her private name for someone, where the note uses it, becomes their full name in the Sorter's copy.
  // Everyone's is looked for, people who are put away included, in ONE pass over her own words, longest
  // first ("Big Al" before "Al"), so a name just put in is never read again as someone else's private name.
  // A private name of several words is found however it is written. One of a single word ("Red") is a name
  // only when written with a capital ("Red", "RED"); all in small letters it may be an everyday word
  // ("a red door"), which code cannot tell apart. Then the note is not shown to the Sorter at all
  // (`keepFromAi`): she places it by hand, and her private name never leaves her workspace.
  const named = all
    .filter((x) => (x.nickname?.trim().length ?? 0) >= 2)
    .map((c) => ({ c, nick: c.nickname!.trim().replace(/\s+/g, ' ') }))
    .sort((x, y) => y.nick.length - x.nick.length)
  const byNickname = new Set<string>()
  let keepFromAi = false
  let text = noteText
  if (named.length > 0) {
    const anyOf = new RegExp(`(?<![\\p{L}\\p{N}])(?:${named.map((x) => escape(x.nick).replace(/ /g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
    text = noteText.replace(anyOf, (said: string) => {
      const who = named.find((x) => x.nick.toLowerCase() === said.replace(/\s+/g, ' ').toLowerCase())
      if (!who) return said
      if (!who.nick.includes(' ') && said === said.toLowerCase() && said !== said.toUpperCase()) {
        keepFromAi = true
        return said
      }
      byNickname.add(who.c.id)
      return who.c.fullName
    })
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
  return { people, text, clear, keepFromAi }
}
