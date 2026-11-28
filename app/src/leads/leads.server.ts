// What the "New lead" alerts read and change. Every function takes the
// workspace from the session (handed in by the caller), never from the
// browser. Anyone in the workspace sees the alerts; only the agent who
// owns it answers one, because "Not a lead" teaches her filter.
import { LeadRefused, leadAlerts, notALead, openAlert } from '@sunnyday/shared'
import type { Me } from '@/auth/auth.server'
import { getDb } from '@/server/db.server'
import type { LeadsView, Opened } from './leads.schema'

const AGENT_ONLY = { ok: false as const, message: 'Only the agent who owns this workspace can answer a new lead.' }

export const leadsView = async (me: Me): Promise<LeadsView> => ({ ...(await leadAlerts(getDb(), me.workspaceId)), canChange: me.role === 'agent' })

async function answer(me: Me, work: () => Promise<{ contactId: string | null }>): Promise<Opened> {
  if (me.role !== 'agent') return AGENT_ONLY
  try {
    return { ok: true, ...(await work()) }
  } catch (err) {
    if (err instanceof LeadRefused) return { ok: false, message: err.message }
    throw err
  }
}

export const open = (me: Me, alertId: string) => answer(me, () => openAlert(getDb(), me.workspaceId, alertId))
export const notLead = (me: Me, alertId: string) => answer(me, () => notALead(getDb(), me.workspaceId, alertId, me.userId))
