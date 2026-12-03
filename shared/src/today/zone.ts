// Her own time zone (Build 6): one setting per workspace. It is taken from
// her phone or computer the first time the agent opens the app, shown in
// Settings, and changed only there. Until it is known: Pacific.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { setting } from '../db/schema/index.js'
import { inWorkspace, type InWorkspace } from '../db/workspace.js'
import { DEFAULT_TIME_ZONE, isTimeZone } from './rules.js'

export const ZONE_SETTING = 'time_zone'

export async function timeZoneOf(tx: InWorkspace, workspaceId: string): Promise<string> {
  const [row] = await tx.select({ value: setting.value }).from(setting).where(and(eq(setting.workspaceId, workspaceId), eq(setting.name, ZONE_SETTING)))
  return row && isTimeZone(row.value) ? row.value : DEFAULT_TIME_ZONE
}

/** Keeps the zone her device reports, only if none is kept yet. It never follows her when she travels: Settings changes it. */
export async function learnTimeZone(db: Db, workspaceId: string, timeZone: string): Promise<void> {
  if (!isTimeZone(timeZone)) return
  await inWorkspace(db, workspaceId, (tx) => tx.insert(setting).values({ workspaceId, name: ZONE_SETTING, value: timeZone }).onConflictDoNothing())
}

export const putSetting = (tx: InWorkspace, workspaceId: string, name: string, value: string) =>
  tx
    .insert(setting)
    .values({ workspaceId, name, value })
    .onConflictDoUpdate({ target: [setting.workspaceId, setting.name], set: { value, updatedAt: new Date() } })
