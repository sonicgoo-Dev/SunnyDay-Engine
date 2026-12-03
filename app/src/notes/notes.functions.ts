// The Note button's and the Notes screen's server functions. Each runs
// the signed-in check, which also hands it the person's own workspace.
import { createServerFn } from '@tanstack/react-start'
import { signedInOnly } from '@/auth/auth.functions'
import { factRef, factYes, newNoteInput, newPersonInput, noteRef } from './notes.schema'
import { addNote, byHand, keep, newPersonName, no, notesPage, toNewPerson, yes } from './notes.server'

export const getNotes = createServerFn({ method: 'GET' })
  .middleware([signedInOnly])
  .handler(({ context }) => notesPage(context.me))

// POST, so her words never sit in a web address or a host's log.
export const saveNoteFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(newNoteInput)
  .handler(({ context, data }) => addNote(context.me, data))

export const factYesFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(factYes)
  .handler(({ context, data }) => yes(context.me, data))

export const factNoFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(factRef)
  .handler(({ context, data }) => no(context.me, data.factId))

export const factKeepFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(factRef)
  .handler(({ context, data }) => keep(context.me, data.factId))

export const fileByHandFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(noteRef)
  .handler(({ context, data }) => byHand(context.me, data.noteId))

export const factToNewPersonFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(newPersonInput)
  .handler(({ context, data }) => toNewPerson(context.me, data.factId, data.contactId))

// POST, like every read of her words: the answer is never kept by a browser or a host as a remembered page.
export const factNameFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(factRef)
  .handler(({ context, data }) => newPersonName(context.me, data.factId))
