// The website door: where the SunnyDay add-on posts a form submission.
//
// It answers without a sign-in (Eric's decision, Nov 28, 2026), because the
// sender is a website, not a person. It proves itself with the site's
// private key instead: every check is in shared (leads/site.ts), and a
// submission that fails any of them gets the same plain refusal.
//
// Nothing a visitor typed is ever written to a log here, and neither is
// the key or the signature.
import { MAX_SUBMISSION_BYTES, acceptSubmission } from '@sunnyday/shared'
import { getDb, getSettings, whenReady } from '@/server/db.server'

const answer = (status: number, ok: boolean) => new Response(JSON.stringify({ ok }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })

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
  const body = await bodyOf(request)
  if (body === null) return answer(401, false)
  const h = request.headers
  const told = await acceptSubmission({ db: getDb(), connectionKey: getSettings().CONNECTION_KEY }, { keyId: h.get('x-sunnyday-key'), time: h.get('x-sunnyday-time'), signature: h.get('x-sunnyday-signature'), body })
  if (told.ok) return answer(200, true)
  // refused: not proven. unreadable: proven, but not a submission (trying again will not help). busy: try again later.
  return answer(told.why === 'refused' ? 401 : told.why === 'unreadable' ? 422 : 429, false)
}
