// The only things the SunnyDay Guide answers from: the help folder
// (docs/help/) and its own job description (agents/guide/). Both are
// packed into the server when the app is built, so a build's new help
// pages are known the day it ships, and nothing is read from disk while
// it runs. Server only.
import { readHelpPage, type HelpPage } from '@sunnyday/shared/rules'

const helpFiles = import.meta.glob<string>('../../../docs/help/**/*.md', { query: '?raw', import: 'default', eager: true })
const agentFiles = import.meta.glob<string>('../../../agents/guide/*.md', { query: '?raw', import: 'default', eager: true })

/** Every help page: the index, getting started, the screen pages and the task pages. */
export const HELP_PAGES: HelpPage[] = Object.entries(helpFiles)
  .map(([file, raw]) => readHelpPage(file.split('/docs/help/')[1]!, raw))
  .sort((a, b) => a.path.localeCompare(b.path))

const agentFile = (name: string) => Object.entries(agentFiles).find(([file]) => file.endsWith(`/agents/guide/${name}`))?.[1]?.trim() ?? ''

/** What the Guide is told its job is, with the examples of good and bad replies. Plain English, kept in agents/guide/. */
export const GUIDE_JOB = [agentFile('job.md'), agentFile('examples.md')].filter(Boolean).join('\n\n')

// A build that lost the help folder or the job must fail loudly, not answer "no answer yet" to everything.
if (HELP_PAGES.length < 5 || !HELP_PAGES.some((p) => p.kind === 'index') || !agentFile('job.md')) throw new Error('The help folder (docs/help) or the Guide\'s job (agents/guide/job.md) was not packed into this build.')
