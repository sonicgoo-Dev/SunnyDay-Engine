// The support page (Build 5b): the questions people chose to send from
// the SunnyDay Guide.
//
// THE ONE NAMED EXCEPTION BESIDE RULE 1 (Eric, Nov 28, 2026). Every other
// screen shows one workspace: the signed-in person's own. This one shows
// the saved questions of every workspace, to one sign-in only: the address
// in the host's SUPPORT_EMAIL setting. Empty setting, nobody. It reads the
// question, the screen and the date, and nothing else of anyone's.
// app/test/guide.test.ts proves no other sign-in can open it.
import { normalizeEmail, supportQuestions, type SupportQuestion } from '@sunnyday/shared'
import type { Me } from '@/auth/auth.server'
import { getDb, getSettings } from '@/server/db.server'

/** True only for the one support sign-in. A session's address is always one Google has verified (auth.server.ts). */
export function isSupport(me: Pick<Me, 'email'>): boolean {
  const support = normalizeEmail(getSettings().SUPPORT_EMAIL)
  return support !== null && normalizeEmail(me.email) === support
}

/** The saved questions, for support. Null for everyone else: the check comes first, and nothing is read without it. */
export async function supportView(me: Pick<Me, 'email'>): Promise<SupportQuestion[] | null> {
  if (!isSupport(me)) return null
  return supportQuestions(getDb())
}
