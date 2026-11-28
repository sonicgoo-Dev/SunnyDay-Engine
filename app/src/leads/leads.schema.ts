// What the lead alerts send and get back. The checks live in shared
// (browser-safe); the server checks again whatever the browser did.
export { alertRef, type AlertView, type LeadsView } from '@sunnyday/shared/rules'

export type Done = { ok: true } | { ok: false; message: string }
export type Opened = { ok: true; contactId: string | null } | { ok: false; message: string }
