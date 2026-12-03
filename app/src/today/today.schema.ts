// What Today sends and gets back. The checks live in shared
// (browser-safe); the server checks again whatever the browser did.
export { NOTHING_TODAY, TODAY_HEADINGS, cardsLine, clockLine, dayLine, doneInput, nothingToday, zoneInput, type TodayView } from '@sunnyday/shared/rules'

export type Done = { ok: true } | { ok: false; message: string }
