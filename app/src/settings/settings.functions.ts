// The Settings screen's server functions. Each runs the signed-in check,
// which also hands it the person's own workspace.
import { createServerFn } from '@tanstack/react-start'
import { signedInOnly } from '@/auth/auth.functions'
import { disconnectInput, limitInput, morningInput, secondMailboxInput } from './settings.schema'
import { changeAiLimit, changeMorning, connectSecondMailbox, disconnect, disconnectWebsite, makeWebsiteKey, settingsView } from './settings.server'

export const getSettingsView = createServerFn({ method: 'GET' })
  .middleware([signedInOnly])
  .handler(({ context }) => settingsView(context.me))

export const saveAiLimit = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(limitInput)
  .handler(({ context, data }) => changeAiLimit(context.me, data.dollars))

export const saveSecondMailbox = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(secondMailboxInput)
  .handler(({ context, data }) => connectSecondMailbox(context.me, data))

export const removeMailbox = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(disconnectInput)
  .handler(({ context, data }) => disconnect(context.me, data.mailboxId))

// POST, so the key it answers with is never kept by a browser or a host as a remembered page.
export const makeWebsiteKeyFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .handler(({ context }) => makeWebsiteKey(context.me))

export const disconnectWebsiteFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .handler(({ context }) => disconnectWebsite(context.me))

export const saveMorningFn = createServerFn({ method: 'POST' })
  .middleware([signedInOnly])
  .validator(morningInput)
  .handler(({ context, data }) => changeMorning(context.me, data))
