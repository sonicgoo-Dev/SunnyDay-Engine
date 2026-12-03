// What the Note button and the Notes screen send and get back. The checks
// live in shared (browser-safe); the server checks again whatever the
// browser did.
import { z } from 'zod'
export { clockLine, dateLine, FACT_MAX, NOTE_MAX, NOTE_PARTS, WHY_WAITING, factRef, factYes, isDatePart, newNoteInput, noteRef, partHoldsOne, valueLabel, type FactView, type NoteView, type NotesView } from '@sunnyday/shared/rules'

export const newPersonInput = z.object({ factId: z.string().uuid(), contactId: z.string().uuid() })
export type Done = { ok: true } | { ok: false; message: string }
