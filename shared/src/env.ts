// Every setting the app and the worker read, checked once at startup
// (rule 10: no host-specific code, everything from settings). A missing or
// malformed setting stops the process with a message that names the
// setting and never prints a value (rule 7).
import { z } from 'zod'

const url = z.string().url()

const schema = z.object({
  DATABASE_URL: z.string().min(1).refine((v) => /^postgres(ql)?:\/\//.test(v), 'must start with postgres://'),
  APP_URL: url.refine((v) => !v.endsWith('/'), 'must not end with a slash'),
  SIGNIN_SECRET: z.string().min(32, 'must be at least 32 characters'),
  SIGNIN_GOOGLE_CLIENT_ID: z.string().min(1),
  SIGNIN_GOOGLE_CLIENT_SECRET: z.string().min(1),
  FIRST_INVITES: z.string().default(''),
  SENTRY_DSN: z.string().default(''),
  // Seals each mailbox connection. Empty = mail connections are not switched
  // on yet; the app still starts and Settings says so.
  CONNECTION_KEY: z.string().default('').refine((v) => v === '' || v.length >= 32, 'must be at least 32 characters'),
  // The SunnyDay Guide (Build 5b) answers while she waits, so the app asks
  // Claude itself. Empty = Help says it is not switched on yet. The app
  // uses this key for the Guide and nothing else.
  ANTHROPIC_API_KEY: z.string().default(''),
  // The one sign-in that may open the support page (Build 5b), where the
  // questions people chose to send are read. Empty = nobody can open it.
  SUPPORT_EMAIL: z.string().default('').refine((v) => v === '' || z.string().email().safeParse(v.trim()).success, 'must be an email address'),
})

export type Settings = z.infer<typeof schema>

export class SettingsError extends Error {
  constructor(readonly problems: string[]) {
    super(`Settings are missing or wrong: ${problems.join('; ')}. Fix them in the host's settings (or .env on this computer).`)
    this.name = 'SettingsError'
  }
}

/** Reads and checks the settings. Throws SettingsError naming each bad setting, never its value. */
export function readSettings(source: Record<string, string | undefined> = process.env): Settings {
  const parsed = schema.safeParse(source)
  if (parsed.success) return parsed.data
  const problems = parsed.error.issues.map((i) => {
    const name = i.path.join('.') || 'settings'
    const missing = source[name] === undefined || source[name] === ''
    return missing ? `${name} is not set` : `${name} ${i.message}`
  })
  throw new SettingsError([...new Set(problems)])
}

/** Only the database address: what the worker and the scripts need. */
export function readDatabaseUrl(source: Record<string, string | undefined> = process.env): string {
  const v = source.DATABASE_URL
  if (!v || !/^postgres(ql)?:\/\//.test(v)) throw new SettingsError(['DATABASE_URL is not set'])
  return v
}

const workerSchema = schema.pick({ DATABASE_URL: true, SENTRY_DSN: true, CONNECTION_KEY: true }).extend({
  // The worker renews Gmail connections, so it needs the same Google client as the app.
  SIGNIN_GOOGLE_CLIENT_ID: z.string().default(''),
  SIGNIN_GOOGLE_CLIENT_SECRET: z.string().default(''),
  // The Claude API key (Build 4). Only the worker holds it. Empty = the AI is
  // not switched on: List Builder still reads and sorts, then waits and says so.
  ANTHROPIC_API_KEY: z.string().default(''),
  // Lead capture from mail (Build 5): "on" lets the Lead Spotter look at new mail, from that moment on.
  // Empty = off. Set by hand in the host's settings, on Eric's go-ahead. Website forms do not depend on it.
  LEAD_CAPTURE: z.enum(['', 'on']).default(''),
  // The Note Sorter (Build 6): "on" lets it sort her notes. Empty = off: a note is saved and waits, and the screen says so.
  // Set by hand in the host's settings, on Eric's go-ahead, after it has been tried on made-up notes.
  NOTE_SORTER: z.enum(['', 'on']).default(''),
  // The morning email (Build 6): "on" lets it go out. Empty = off. Set by hand, on Eric's go-ahead.
  MORNING_EMAIL: z.enum(['', 'on']).default(''),
  // WHO the morning email may go to. It must be said in so many words, or nothing is sent:
  //   one sign-in address = only the agent who signs in with it (for testing; everyone else is treated as not switched on);
  //   the word "everyone" = every agent, each at her own sign-in address;
  //   empty               = nobody. So a forgotten or misspelt setting can never mean "everyone".
  // It only ever narrows: mail still goes to an agent's own sign-in address, and to nobody if the address matches no agent.
  MORNING_EMAIL_ONLY_TO: z
    .string()
    .default('')
    .transform((v) => v.trim().toLowerCase())
    .refine((v) => v === '' || v === 'everyone' || /^[^<>\s@,;]+@[^<>\s@,;]+$/.test(v), 'must be one email address, the word everyone, or empty'),
  // The sender of system mail: Amazon SES. The region is read only from here; none is written into the code.
  // Empty = no sender: nothing is sent, and Settings says the morning email is not switched on yet.
  SES_REGION: z.string().default('').refine((v) => v === '' || /^[a-z]{2}(-[a-z]+)+-\d$/.test(v), 'must be an Amazon region, such as us-west-2'),
  // SunnyDay's own configuration set in Amazon SES, shared with nothing else.
  SES_CONFIGURATION_SET: z.string().default(''),
  // A key that can send only from SunnyDay's own domain. Never Oomph Engine's or PlainSend's (rule 9).
  SES_ACCESS_KEY_ID: z.string().default(''),
  SES_SECRET_ACCESS_KEY: z.string().default(''),
  // Who the morning email is from: "SunnyDay <today@sunnydaycrm.com>".
  MORNING_EMAIL_FROM: z.string().default('').refine((v) => v === '' || /^(.+ <[^<>\s@]+@[^<>\s@]+>|[^<>\s@]+@[^<>\s@]+)$/.test(v), 'must be an address, such as SunnyDay <today@sunnydaycrm.com>'),
  // The app's own address, for the link in the morning email. No slash at the end.
  APP_URL: z.string().default('').refine((v) => v === '' || (z.string().url().safeParse(v).success && !v.endsWith('/')), 'must be an address with no slash at the end'),
})
export type WorkerSettings = z.infer<typeof workerSchema>

/** The worker's settings. Only the database is required; without the rest it starts and does no mail work. */
export function readWorkerSettings(source: Record<string, string | undefined> = process.env): WorkerSettings {
  const parsed = workerSchema.safeParse(source)
  if (parsed.success) return parsed.data
  throw new SettingsError([...new Set(parsed.error.issues.map((i) => `${i.path.join('.') || 'settings'} ${i.message}`))])
}
