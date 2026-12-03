// Her choices for the morning email (Build 6), kept as settings of her
// workspace: the time, the days and the switch. Only the agent changes
// them (checked where the screens call this). Reading and saving only:
// nothing here sends anything.
import { and, desc, eq, inArray } from 'drizzle-orm'
import type { Db } from '../db/client.js'
import { authUser, membership, morningSent, setting } from '../db/schema/index.js'
import { isInvited } from '../db/directory.js'
import { inWorkspace, type InWorkspace } from '../db/workspace.js'
import { DEFAULT_MORNING, isTimeZone, settleMorning, type MorningChoice, type MorningView } from '../today/rules.js'
import { ZONE_SETTING, putSetting, timeZoneOf } from '../today/zone.js'

const ON = 'morning_on'
const TIME = 'morning_time'
const DAYS = 'morning_days'
/** Written by the worker: "yes" when the sender is set up and switched on in the host's settings. The app only reads it. */
export const READY = 'morning_ready'

export async function morningChoice(tx: InWorkspace, workspaceId: string): Promise<MorningChoice> {
  const rows = await tx.select({ name: setting.name, value: setting.value }).from(setting).where(and(eq(setting.workspaceId, workspaceId), inArray(setting.name, [ON, TIME, DAYS])))
  const get = (name: string) => rows.find((r) => r.name === name)?.value
  const time = get(TIME)
  const days = get(DAYS)
  return {
    on: get(ON) === undefined ? DEFAULT_MORNING.on : get(ON) === 'yes',
    time: time && /^([01]\d|2[0-3]):(00|15|30|45)$/.test(time) ? time : DEFAULT_MORNING.time,
    days: days && /^[01]{7}$/.test(days) ? [...days].map((d) => d === '1') : [...DEFAULT_MORNING.days],
  }
}

/**
 * The one address system mail may go to: the sign-in address of the agent
 * who owns this workspace, while she is still invited. Never a helper,
 * never a client, never an address handed in from anywhere else.
 */
export async function agentAddress(db: Db, workspaceId: string): Promise<string | null> {
  const [agent] = await db
    .select({ email: authUser.email })
    .from(membership)
    .innerJoin(authUser, eq(authUser.id, membership.userId))
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.role, 'agent')))
    .orderBy(membership.createdAt)
    .limit(1)
  if (!agent || !(await isInvited(db, agent.email))) return null
  return agent.email
}

export async function morningView(db: Db, workspaceId: string): Promise<MorningView> {
  const to = await agentAddress(db, workspaceId)
  return inWorkspace(db, workspaceId, async (tx) => {
    const [ready] = await tx.select({ value: setting.value }).from(setting).where(and(eq(setting.workspaceId, workspaceId), eq(setting.name, READY)))
    const [last] = await tx.select({ outcome: morningSent.outcome }).from(morningSent).orderBy(desc(morningSent.day)).limit(1)
    return { ...(await morningChoice(tx, workspaceId)), timeZone: await timeZoneOf(tx, workspaceId), ready: ready?.value === 'yes', to, lastFailed: last?.outcome === 'failed' }
  })
}

/** Saves what she chose. With no day ticked it is kept as switched off; switched on again with no day ticked, all seven are ticked. */
export async function saveMorning(db: Db, workspaceId: string, next: MorningChoice & { timeZone: string }): Promise<MorningChoice> {
  return inWorkspace(db, workspaceId, async (tx) => {
    const kept = settleMorning({ on: next.on, time: next.time, days: next.days }, await morningChoice(tx, workspaceId))
    await putSetting(tx, workspaceId, ON, kept.on ? 'yes' : 'no')
    await putSetting(tx, workspaceId, TIME, kept.time)
    await putSetting(tx, workspaceId, DAYS, kept.days.map((d) => (d ? '1' : '0')).join(''))
    if (isTimeZone(next.timeZone)) await putSetting(tx, workspaceId, ZONE_SETTING, next.timeZone)
    return kept
  })
}
