// The background worker: one process that works through the job list,
// giving every workspace a fair turn. Its jobs: reading a connected mailbox
// (Build 2), List Builder's reading, sorting and AI look (Build 4), and lead capture's looks and website forms (Build 5). Exactly one worker runs; the job list is
// built so a second would be safe, but there is no need for one.
import * as Sentry from '@sentry/node'
import { assertWallHolds, claudeSorter, claudeSpotter, claudeThinker, morningRounds, openDb, readWorkerSettings, scrubReport, sesSender } from '@sunnyday/shared'
import { keepHouse, morningDeps, workDueJobs, type WorkerDeps } from './run.js'

const PAUSE_MS = 5_000
const HOUSEKEEPING_EVERY_MS = 10 * 60_000
/** How often each workspace is asked whether its morning email is due (Build 6). */
const MORNING_EVERY_MS = 60_000

async function main() {
  const settings = readWorkerSettings()
  if (settings.SENTRY_DSN) Sentry.init({ dsn: settings.SENTRY_DSN, dataCollection: { httpBodies: [], urlQueryParams: false, cookies: false, stackFrameVariables: false }, beforeSend: scrubReport })
  const { db, close } = openDb(settings.DATABASE_URL, 4)
  await assertWallHolds(db)
  // The Claude key lives only here, in the worker's settings (rule 7). Without it List Builder reads and sorts, then waits.
  const thinker = settings.ANTHROPIC_API_KEY ? claudeThinker(settings.ANTHROPIC_API_KEY) : null
  const spotter = settings.ANTHROPIC_API_KEY ? claudeSpotter(settings.ANTHROPIC_API_KEY) : null
  const sorter = settings.ANTHROPIC_API_KEY ? claudeSorter(settings.ANTHROPIC_API_KEY) : null
  // The sender of system mail (Build 6): Amazon SES, in the region the settings name, through SunnyDay's own configuration set.
  // Without all four of these, nothing is sent.
  const sender = settings.SES_REGION && settings.SES_CONFIGURATION_SET && settings.SES_ACCESS_KEY_ID && settings.SES_SECRET_ACCESS_KEY ? sesSender(settings) : null
  const deps: WorkerDeps = { db, settings, fetch, thinker, spotter, sorter, sender, log: (line) => console.log(line) }
  console.log(settings.NOTE_SORTER === 'on' ? '[worker] The Note Sorter is switched on.' : '[worker] The Note Sorter is switched off (NOTE_SORTER is not "on"). Notes are saved and wait.')
  if (settings.MORNING_EMAIL_ONLY_TO) console.log('[worker] Testing: the morning email is limited to one sign-in address (MORNING_EMAIL_ONLY_TO). Nobody else is sent one.')
  console.log(settings.MORNING_EMAIL === 'on' && sender && settings.MORNING_EMAIL_FROM && settings.APP_URL ? '[worker] The morning email is switched on.' : '[worker] The morning email is switched off (MORNING_EMAIL is not "on", or the sender is not set up). Nothing is sent.')
  console.log(settings.LEAD_CAPTURE === 'on' ? '[worker] Lead capture from mail is switched on.' : '[worker] Lead capture from mail is switched off (LEAD_CAPTURE is not "on"). Website forms are still taken in.')
  if (!thinker) console.warn('[worker] ANTHROPIC_API_KEY is not set: List Builder reads and sorts mail, but its AI is not switched on, and the Lead Spotter waits.')
  if (!settings.CONNECTION_KEY) console.warn('[worker] CONNECTION_KEY is not set: the worker runs, but no mailbox can be read.')
  console.log('[worker] SunnyDay worker is ready.')

  let stopping = false
  let timer: NodeJS.Timeout | undefined
  let lastHousekeeping = 0
  let lastMorningRound = 0

  const pass = async () => {
    try {
      if (Date.now() - lastHousekeeping > HOUSEKEEPING_EVERY_MS) {
        await keepHouse(deps)
        lastHousekeeping = Date.now()
      }
      // Whose morning email is due right now, by their own clock? Asked every minute; each due one becomes a job.
      if (Date.now() - lastMorningRound > MORNING_EVERY_MS) {
        lastMorningRound = Date.now()
        await morningRounds(morningDeps(deps))
      }
      await workDueJobs(deps)
    } catch (err) {
      // One bad pass (the database restarting, say) never stops the worker.
      console.error('[worker] a pass did not finish:', err instanceof Error ? err.name : 'unknown error')
      Sentry.captureException(err)
    }
    // The next pass is planned only when this one has ended, so two never overlap.
    if (!stopping) timer = setTimeout(pass, PAUSE_MS)
  }

  const stop = async () => {
    stopping = true
    clearTimeout(timer)
    await close().catch(() => {})
    process.exit(0)
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
  void pass()
}

main().catch((err) => {
  console.error('[worker] could not start:', err instanceof Error ? err.message : err)
  process.exit(1)
})
