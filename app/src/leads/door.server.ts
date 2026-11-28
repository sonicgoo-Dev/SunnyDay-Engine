// The website door: where the SunnyDay add-on posts a form submission.
//
// It answers without a sign-in (Eric's decision, Nov 28, 2026), because the
// sender is a website, not a person. It proves itself with the site's
// private key instead: every check is in shared (leads/site.ts), and a
// submission that fails any of them gets the same plain refusal.
//
// Nothing a visitor typed is ever written to a log here, and neither is
// the key or the signature.
import { MAX_SUBMISSION_BYTES, acceptSubmission, couldBeProven } from '@sunnyday/shared'
import { getDb, getSettings, whenReady } from '@/server/db.server'

const answer = (status: number, ok: boolean) => new Response(JSON.stringify({ ok }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

// A flood of requests that cannot be proven must not tie up the database.
// Each unproven try is counted for a minute: by the workspace it names,
// and in all. Past the limit the answer is the same refusal, given without
// reading the message or asking the database. Kept in this process's
// memory (on globalThis, since the bundle can hold two copies of a file).
const PER_KEY_A_MINUTE = 20
const IN_ALL_A_MINUTE = 300
type Counts = { since: number; all: number; byKey: Map<string, number> }
const KEY = Symbol.for('sunnyday.door')
const counts = ((globalThis as Record<symbol, unknown>)[KEY] ??= { since: 0, all: 0, byKey: new Map() }) as Counts

function tooManyRefused(keyId: string, now: number): boolean {
  if (now - counts.since > 60_000) {
    counts.since = now
    counts.all = 0
    counts.byKey.clear()
  }
  return counts.all >= IN_ALL_A_MINUTE || (counts.byKey.get(keyId) ?? 0) >= PER_KEY_A_MINUTE
}
function countRefused(keyId: string): void {
  counts.all++
  counts.byKey.set(keyId, (counts.byKey.get(keyId) ?? 0) + 1)
}
/** For tests: start counting afresh. */
export function forgetRefusals(): void {
  counts.since = 0
}

/** The message, read only up to the most a form may be. Null when it is larger. */
async function bodyOf(request: Request): Promise<string | null> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_SUBMISSION_BYTES) return null
  const reader = request.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_SUBMISSION_BYTES) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function receiveForm(request: Request): Promise<Response> {
  await whenReady()
  const h = request.headers
  const top = { keyId: h.get('x-sunnyday-key'), time: h.get('x-sunnyday-time'), signature: h.get('x-sunnyday-signature') }
  // Wrong shapes or a stale time: refused before the message is read or the database is asked.
  if (!couldBeProven(top)) return answer(401, false)
  const keyId = top.keyId!.toLowerCase()
  if (tooManyRefused(keyId, Date.now())) return answer(401, false)
  const body = await bodyOf(request)
  // Too large to be a form. Said as "cannot be read", so the add-on does not take it for a wrong key and does not try it again.
  if (body === null) return answer(422, false)
  const told = await acceptSubmission({ db: getDb(), connectionKey: getSettings().CONNECTION_KEY }, { ...top, body })
  if (told.ok) return answer(200, true)
  if (told.why === 'refused') countRefused(keyId)
  // refused: not proven. unreadable: proven, but not a submission (trying again will not help). busy: try again later.
  return answer(told.why === 'refused' ? 401 : told.why === 'unreadable' ? 422 : 429, false)
}
