// The lead alerts' server functions. Each runs the signed-in check, which
// also hands it the person's own workspace.
import { createServerFn } from '@tanstack/react-start'
import { signedInOnly } from '@/auth/auth.functions'
import { alertRef } from './leads.schema'
import { leadsView, notLead, open } from './leads.server'

export const getLeads = createServerFn({ method: 'GET' })
  .middleware([signedInOnly])
  .handler(({ context }) => leadsView(context.me))

export const openLeadFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(alertRef)
  .handler(({ context, data }) => open(context.me, data.alertId))

export const notALeadFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(alertRef)
  .handler(({ context, data }) => notLead(context.me, data.alertId))
