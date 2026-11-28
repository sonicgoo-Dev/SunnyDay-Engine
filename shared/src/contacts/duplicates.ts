// Counting people who are in Contacts more than once. Only counts: never a
// name, an address or a number, so the answer is safe to read out or paste.
// It reads and changes nothing.
import { and, inArray, isNull } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { contactWay, listPerson } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import { phoneKey } from '../list/rules.js'

export type DuplicateCount = {
  /** Contacts in the workspace that have an email address or a phone number. */
  reachable: number
  /** People who are in Contacts more than once: two or more contacts with the very same email address. */
  people: number
  /** How many contacts that makes beyond one each: what merging would take away. */
  extra: number
  /** Pairs of contacts that share a phone number and no email address. Often a couple, so only a maybe. */
  samePhoneOnly: number
  /** People still waiting in List Builder who are already in Contacts: each would have become a second contact on Yes. */
  waitingButKnown: number
}

export async function countDuplicates(db: Db, workspaceId: string): Promise<DuplicateCount> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const ways = await tx.select({ kind: contactWay.kind, value: contactWay.value, contactId: contactWay.contactId }).from(contactWay)
    // Contacts joined into groups by a shared address.
    const group = new Map<string, string>()
    const top = (id: string): string => {
      const up = group.get(id) ?? id
      if (up === id) return id
      const t = top(up)
      group.set(id, t)
      return t
    }
    const byEmail = new Map<string, string>()
    const byPhone = new Map<string, Set<string>>()
    for (const w of ways) {
      if (!group.has(w.contactId)) group.set(w.contactId, w.contactId)
      if (w.kind === 'email') {
        const e = w.value.trim().toLowerCase()
        const first = byEmail.get(e)
        if (first === undefined) byEmail.set(e, w.contactId)
        else if (top(first) !== top(w.contactId)) group.set(top(w.contactId), top(first))
      } else if (w.kind === 'phone') {
        const k = phoneKey(w.value)
        if (k.length >= 7) byPhone.set(k, (byPhone.get(k) ?? new Set()).add(w.contactId))
      }
    }
    const sizes = new Map<string, number>()
    for (const id of group.keys()) sizes.set(top(id), (sizes.get(top(id)) ?? 0) + 1)
    const many = [...sizes.values()].filter((n) => n > 1)
    const pairs = new Set<string>()
    for (const ids of byPhone.values()) {
      const list = [...ids].sort()
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (top(list[i]!) !== top(list[j]!)) pairs.add(`${list[i]} ${list[j]}`)
    }
    const waiting = await tx.select({ emails: listPerson.emails }).from(listPerson).where(and(isNull(listPerson.contactId), inArray(listPerson.state, ['new', 'proposed'])))
    return {
      reachable: group.size,
      people: many.length,
      extra: many.reduce((sum, n) => sum + n - 1, 0),
      samePhoneOnly: pairs.size,
      waitingButKnown: waiting.filter((p) => p.emails.some((e) => byEmail.has(e))).length,
    }
  })
}
