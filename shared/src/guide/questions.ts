// The questions people chose to send to support (Build 5b). Saved only on
// her own tap; read back only for the support page.
//
// Reading them is the one named exception beside rule 1: the support
// sign-in sees every workspace's saved questions. The wall is not switched
// off for it. supportQuestions visits each workspace in turn through
// inWorkspace, so the database still shows one workspace's rows at a time,
// and it reads this one table and nothing else.
import { desc, gte, sql } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { guideQuestion, workspace } from '../db/schema/index.js'
import { inWorkspace } from '../db/workspace.js'
import type { GuideSaid, QuestionReason } from './rules.js'

/** More than this in a day from one workspace is not a person asking. */
export const QUESTIONS_A_DAY = 100

export type NewQuestion = { question: string; screen: string; reason: QuestionReason; said: GuideSaid }

/** Saves one question in her own workspace. False when the day's limit is reached; nothing is saved then. */
export async function saveGuideQuestion(db: Db, workspaceId: string, q: NewQuestion, now = new Date()): Promise<boolean> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const [today] = await tx.select({ n: sql<number>`count(*)::int` }).from(guideQuestion).where(gte(guideQuestion.createdAt, new Date(now.getTime() - 86_400_000)))
    if ((today?.n ?? 0) >= QUESTIONS_A_DAY) return false
    await tx.insert(guideQuestion).values({ workspaceId, question: q.question, screen: q.screen, reason: q.reason, said: q.said, createdAt: now })
    return true
  })
}

export type SupportQuestion = { id: string; question: string; screen: string; reason: string; said: string; at: string }

/** The newest saved questions from every workspace, for the support page. Each row: the question, the screen and the date. */
export async function supportQuestions(db: Db, limit = 300): Promise<SupportQuestion[]> {
  const spaces = await db.select({ id: workspace.id }).from(workspace)
  const all: SupportQuestion[] = []
  for (const s of spaces) {
    const rows = await inWorkspace(db, s.id, (tx) =>
      tx
        .select({ id: guideQuestion.id, question: guideQuestion.question, screen: guideQuestion.screen, reason: guideQuestion.reason, said: guideQuestion.said, at: guideQuestion.createdAt })
        .from(guideQuestion)
        .orderBy(desc(guideQuestion.createdAt))
        .limit(limit),
    )
    for (const r of rows) all.push({ ...r, at: r.at.toISOString() })
  }
  return all.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit)
}
