// What the Guide's panel sends and gets back. The checks live in shared
// (browser-safe); the server checks again whatever the browser did.
export { GUIDE_SCREENS, MAX_QUESTION, SCREEN_ADDRESS, askInput, boldIn, fixedAnswer, sendInput, whereIs, type AskInput, type GuideAnswer, type GuideSaid, type GuideScreen, type QuestionReason, type SendInput } from '@sunnyday/shared/rules'

export type Sent = { ok: true } | { ok: false; message: string }
