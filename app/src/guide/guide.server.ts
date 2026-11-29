// The SunnyDay Guide's two doings (Build 5b): answer a how-to question
// from the help folder, and save a question she chose to send.
//
// What it is given to work with is on purpose very little: the signed-in
// person's workspace (for its own allowance and for saving her question),
// her question, and the shape of the address she is on. It has no way to
// her contacts, leads, mail or notes: nothing that reads them is brought
// into this file, and a test (app/test/guide.test.ts) holds it to that.
//
// Nothing here is kept or logged but what she chose to send. The
// conversation lives in her open panel and nowhere else.
import { GuideFault, GuideRestingError, claudeGuide, saveGuideQuestion, withGuideAllowance, type GuideAsker } from '@sunnyday/shared'
import { answerWithoutAsking, fixedAnswer, holdToTheHelp, whereIs, type AskInput, type GuideAnswer, type SendInput } from '@sunnyday/shared/rules'
import type { Me } from '@/auth/auth.server'
import { getDb, getSettings } from '@/server/db.server'
import type { Sent } from './guide.schema'
import { GUIDE_JOB, HELP_PAGES } from './help.server'

// Kept on globalThis for the same reason as the database: the built server can hold this file twice.
const KEY = Symbol.for('sunnyday.guide')
const held = ((globalThis as Record<symbol, unknown>)[KEY] ??= {}) as { asker?: GuideAsker | null; asking?: Set<string> }
/** The workspaces with a question being answered this moment. One at a time each, so a flood of taps can never run past the Guide's allowance. */
const asking = (held.asking ??= new Set<string>())

/** The AI behind the Guide: the real one when a key is set, none when it is not. A test hands in a pretend one. */
function asker(): GuideAsker | null {
  if (held.asker === undefined) {
    const key = getSettings().ANTHROPIC_API_KEY
    held.asker = key ? claudeGuide(key) : null
  }
  return held.asker
}
export const setGuideAsker = (a: GuideAsker | null | undefined) => {
  held.asker = a
}

/** One question, one answer. Each question stands alone: nothing said before is sent with it. */
export async function ask(me: Pick<Me, 'workspaceId'>, input: AskInput): Promise<GuideAnswer> {
  const ai = asker()
  if (!ai) return fixedAnswer('off')
  const where = whereIs(input.address)
  // "What is this?" on a screen with nothing built: the app says "That isn't available yet" itself. Nothing is asked or spent.
  const known = answerWithoutAsking(input.question, where.screen, HELP_PAGES)
  if (known) return known
  if (asking.has(me.workspaceId)) return fixedAnswer('trouble')
  asking.add(me.workspaceId)
  try {
    const raw = await withGuideAllowance(getDb(), me.workspaceId, () => ai({ question: input.question, screen: where.screen, place: where.place, job: GUIDE_JOB, pages: HELP_PAGES }))
    return holdToTheHelp(raw, HELP_PAGES)
  } catch (err) {
    if (err instanceof GuideRestingError) return fixedAnswer('resting')
    // Only the kind of fault is noted, never her words.
    console.error(`[guide] could not answer: ${err instanceof GuideFault ? err.kind : err instanceof Error ? err.name : 'unknown error'}`)
    return fixedAnswer('trouble')
  } finally {
    asking.delete(me.workspaceId)
  }
}

/** Saves her question for support. Only ever called by her own tap: "Send to support", or No under "Did this help?". */
export async function send(me: Pick<Me, 'workspaceId'>, input: SendInput): Promise<Sent> {
  const saved = await saveGuideQuestion(getDb(), me.workspaceId, { question: input.question, screen: whereIs(input.address).screen ?? 'SunnyDay', reason: input.reason, said: input.said })
  return saved ? { ok: true } : { ok: false, message: 'That was not sent. Too many questions have been sent today. Please try again tomorrow.' }
}
