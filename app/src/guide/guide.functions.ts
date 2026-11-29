// The SunnyDay Guide's server functions. Each runs the signed-in check,
// which also hands it the person's own workspace.
import { createServerFn } from '@tanstack/react-start'
import { signedInOnly } from '@/auth/auth.functions'
import { askInput, sendInput } from './guide.schema'
import { ask, send } from './guide.server'

export const askGuideFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(askInput)
  .handler(({ context, data }) => ask(context.me, data))

export const sendToSupportFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(sendInput)
  .handler(({ context, data }) => send(context.me, data))
