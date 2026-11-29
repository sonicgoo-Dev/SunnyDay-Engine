// The one-time clean-up of "Test" leads, after a tester's website add-on
// has been tried on their real site (Build 5, Eric, Nov 28, 2026).
//
// Deleting a person for good is Build 22. Until then this is the only
// code that takes a contact away, and it is held narrow on purpose:
//  - only a name that starts with "Test ", given exactly;
//  - only someone who came in through lead capture from a website form
//    (never someone she added herself, or List Builder added);
//  - inside one workspace, behind the wall.
// It answers in numbers and in the test names it was given, never anything else.
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { contact, formSubmission, leadLesson, storyEvent } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'

export type TestLeadsRemoved = { people: number; submissions: number; notFound: string[]; removed: boolean }

const tidy = (n: string) => n.replace(/\s+/g, ' ').trim()

/** Counts the test leads of these names; with `really`, takes them away with everything of theirs. */
export async function removeTestLeads(db: Db, workspaceId: string, names: string[], really: boolean): Promise<TestLeadsRemoved> {
  const wanted = [...new Set(names.map(tidy))]
  if (wanted.length === 0) throw new Error('Give at least one name that starts with "Test ".')
  const wrong = wanted.filter((n) => !/^Test \S/.test(n))
  if (wrong.length) throw new Error(`Only names that start with "Test " can be removed. Not: ${wrong.join(', ')}`)
  return inWorkspace(db, workspaceId, async (tx) => {
    const found = await tx
      .select({ id: contact.id, fullName: contact.fullName })
      .from(contact)
      .where(
        and(
          inArray(contact.fullName, wanted),
          sql`exists (select 1 from ${storyEvent} where ${storyEvent.contactId} = ${contact.id} and ${storyEvent.kind} = 'added' and ${storyEvent.body}->>'via' = 'lead_capture')`,
          sql`exists (select 1 from ${formSubmission} where ${formSubmission.contactId} = ${contact.id})`,
        ),
      )
    const ids = found.map((f) => f.id)
    const notFound = wanted.filter((n) => !found.some((f) => f.fullName === n))
    if (ids.length === 0) return { people: 0, submissions: 0, notFound, removed: false }
    const forms = await tx.select({ id: formSubmission.id }).from(formSubmission).where(inArray(formSubmission.contactId, ids))
    if (!really) return { people: ids.length, submissions: forms.length, notFound, removed: false }
    // The forms they filled in and any lesson made from them would otherwise stay behind, unlinked.
    await tx.delete(formSubmission).where(inArray(formSubmission.contactId, ids))
    await tx.delete(leadLesson).where(inArray(leadLesson.contactId, ids))
    // Their phone and email, story and alerts go with them (the database's own rule).
    await tx.delete(contact).where(and(eq(contact.workspaceId, workspaceId), inArray(contact.id, ids)))
    return { people: ids.length, submissions: forms.length, notFound, removed: true }
  })
}
