// Today's server functions. Each runs the signed-in check, which also
// hands it the person's own workspace.
import { createServerFn } from '@tanstack/react-start'
import { signedInOnly } from '@/auth/auth.functions'
import { doneInput, zoneInput } from './today.schema'
import { done, learnZone, todayView } from './today.server'

export const getToday = createServerFn({ method: 'GET' })
  .middleware([signedInOnly])
  .handler(({ context }) => todayView(context.me))

export const wroteDoneFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(doneInput)
  .handler(({ context, data }) => done(context.me, data.contactId))

export const learnZoneFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(zoneInput)
  .handler(({ context, data }) => learnZone(context.me, data.timeZone))
