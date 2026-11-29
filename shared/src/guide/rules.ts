// The SunnyDay Guide's plain rules (Build 5b): the sentences it always
// says in the same words, how a help page is read, and the check every
// answer passes before she sees it. Browser-safe: no database here, ever.
//
// The Guide only proposes an answer. holdToTheHelp is what decides: an
// answer stands only when it names a real help page and every button name
// in it appears in the help folder. Anything else becomes "I don't have an
// answer for that yet", so it can never guess.
import { z } from 'zod'

/** The nine screens, by the names on the menu. */
export const GUIDE_SCREENS = ['Today', 'Approvals', 'Contacts', 'Deals', 'Notes', 'Money', 'Website', 'Agents', 'Settings'] as const
export type GuideScreen = (typeof GUIDE_SCREENS)[number]

/** The sentences the app itself writes. The AI never words these. */
export const NO_ANSWER = 'I don’t have an answer for that yet.'
export const NOT_AVAILABLE = 'That isn’t available yet.'
export const NO_ADVICE = 'I can’t give legal, tax, lending or pricing advice. A lawyer, an accountant, a lender or your managing broker is the right person to ask.'
export const GUIDE_OFF = 'The SunnyDay Guide is not switched on yet.'
export const GUIDE_RESTING = 'The SunnyDay Guide has answered as many questions as it can this month. It starts again on the 1st.'
export const GUIDE_TROUBLE = 'The SunnyDay Guide could not answer just now. Please try again.'
/** The one opening the Guide's job gives it word for word, kept for a question about her own data ("Where is the Parker contact?"). */
export const SEARCH_OPENING = 'I can show you how to search.'
/** The help page whose steps that line opens. */
export const SEARCH_PAGE = 'tasks/search.md'

/** What the Guide said, in kind. "off", "resting" and "trouble" are the app speaking, when the AI was never asked or did not answer. */
export const GUIDE_SAID = ['answer', 'no_answer', 'not_available', 'advice', 'off', 'resting', 'trouble'] as const
export type GuideSaid = (typeof GUIDE_SAID)[number]

// ---- The help pages ----------------------------------------------------------

export type HelpPage = {
  /** "tasks/search.md", "screens/contacts.md", "README.md". */
  path: string
  title: string
  /** The screen named in the page's header, when it is one of the nine. */
  screen: GuideScreen | null
  kind: string | null
  /** The whole page, header included. */
  text: string
}

const isScreen = (s: string | undefined): s is GuideScreen => (GUIDE_SCREENS as readonly string[]).includes(s ?? '')

/** One help page from its file: the header between the two "---" lines gives the title, the screen and the kind. */
export function readHelpPage(path: string, raw: string): HelpPage {
  const text = raw.replace(/\r\n/g, '\n').trim()
  const header = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  const field = (name: string) => new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(header)?.[1]?.trim()
  const screen = field('screen')
  return { path, title: field('title') ?? /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? path, screen: isScreen(screen) ? screen : null, kind: field('kind') ?? null, text }
}

/** The screens that have a screen page, which is to say the screens with something built. "Take me there" opens only these. */
export const builtScreens = (pages: HelpPage[]): GuideScreen[] => GUIDE_SCREENS.filter((s) => pages.some((p) => p.kind === 'screen' && p.screen === s))

// ---- Where she is --------------------------------------------------------------

const SCREEN_AT: Record<string, GuideScreen> = { '': 'Today', approvals: 'Approvals', contacts: 'Contacts', deals: 'Deals', notes: 'Notes', money: 'Money', website: 'Website', agents: 'Agents', settings: 'Settings' }
export const SCREEN_ADDRESS: Record<GuideScreen, string> = { Today: '/', Approvals: '/approvals', Contacts: '/contacts', Deals: '/deals', Notes: '/notes', Money: '/money', Website: '/website', Agents: '/agents', Settings: '/settings' }

/**
 * The screen an address belongs to, and the part of it she has open. It
 * reads only the shape of the address. The server is sent the address and
 * keeps this much of it and no more: which person's page it was reaches
 * neither the AI nor the database.
 */
export function whereIs(pathname: string): { screen: GuideScreen | null; place: string } {
  const [first = '', second] = pathname.split('?')[0]!.split('/').filter(Boolean)
  const screen = SCREEN_AT[first] ?? null
  if (!screen) return { screen: null, place: 'SunnyDay' }
  if (screen === 'Contacts' && second === 'new') return { screen, place: 'the Add someone page' }
  if (screen === 'Contacts' && second === 'build') return { screen, place: 'the Build my list page' }
  if (screen === 'Contacts' && second) return { screen, place: 'a person’s page' }
  return { screen, place: `the ${screen} screen` }
}

// ---- The check on every answer ---------------------------------------------------

/** What the AI hands back, before the check. */
export type GuideRaw = {
  said: 'answer' | 'no_answer' | 'not_available' | 'advice'
  intro: string
  steps: string[]
  page: string | null
  screen: GuideScreen | null
  /** The AI's yes or no: does the question ask the Guide to find or tell her something of her own (a person, a deal, mail, a note)? It cannot, so the app opens the search steps with its own line. */
  ownData?: boolean
}

/** What she is shown. */
export type GuideAnswer = {
  said: GuideSaid
  /** One opening sentence, or one of the fixed sentences. May hold **bold** button names. */
  intro: string
  steps: string[]
  /** The help page the answer came from. */
  page: { path: string; title: string } | null
  /** The screen "Take me there" opens. Only ever a screen with something built. */
  goTo: GuideScreen | null
}

export const fixedAnswer = (said: Exclude<GuideSaid, 'answer'>): GuideAnswer => ({
  said,
  intro: { no_answer: NO_ANSWER, not_available: NOT_AVAILABLE, advice: NO_ADVICE, off: GUIDE_OFF, resting: GUIDE_RESTING, trouble: GUIDE_TROUBLE }[said],
  steps: [],
  page: null,
  goTo: null,
})

const MAX_STEPS = 10
const MAX_LINE = 400
/** One line for a screen: no exclamation marks (the house rule), no line breaks, a leading "3." taken off, not too long. */
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/!+/g, '.').replace(/^\s*\d+[.)]\s+/, '').trim().slice(0, MAX_LINE)
/** Curly and straight quotes are the same words. */
const plain = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"')
/** Every **bold** phrase in a line: by the Guide's own rule, the name of a button, tab or box. */
export const boldIn = (line: string): string[] => [...line.matchAll(/\*\*([^*]+)\*\*/g)].map((m) => m[1]!.trim()).filter(Boolean)

/** The names a help page itself puts in bold: its buttons, tabs and boxes, exactly as written (a name may run over a line break). */
export const namesOn = (page: HelpPage): Set<string> => new Set(boldIn(plain(page.text).replace(/\s+/g, ' ')))

/**
 * The names an answer puts in bold that the page it cites (and that page's
 * screen page) does not. Any at all, and the answer does not stand. Also
 * printed by npm run guide:try, so a held-back answer says why.
 */
export function namesNotOnThePage(raw: Pick<GuideRaw, 'intro' | 'steps' | 'page'>, pages: HelpPage[]): string[] {
  const page = pages.find((p) => p.path === raw.page)
  const named = [raw.intro, ...raw.steps].map(tidy).flatMap(boldIn).map(plain)
  if (!page) return named
  const screenPage = pages.find((p) => p.kind === 'screen' && p.screen !== null && p.screen === page.screen)
  const allowed = new Set([...namesOn(page), ...(screenPage ? namesOn(screenPage) : [])])
  return named.filter((name) => !allowed.has(name))
}

/**
 * The one question the app answers itself, without the AI: "What is this?"
 * (or "What can I do here?") asked on a screen with nothing built. The
 * index lists that screen as having no help yet, so the answer is always
 * "That isn't available yet". Any other question, and any built screen,
 * gets null and goes to the help pages as usual.
 */
export function answerWithoutAsking(question: string, screen: GuideScreen | null, pages: HelpPage[]): GuideAnswer | null {
  if (!screen || builtScreens(pages).includes(screen)) return null
  const q = plain(question).toLowerCase().replace(/'/g, '').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
  const here = `(this|here|this screen|this page|the ${screen.toLowerCase()} screen|the ${screen.toLowerCase()} page|${screen.toLowerCase()})`
  const about = [new RegExp(`^(what is|whats) ${here}( for)?$`), new RegExp(`^what (can|do|should) i do (here|on ${here}|with ${here})$`), new RegExp(`^what does ${here} do$`), new RegExp(`^what is ${here} (screen|page)( for)?$`)]
  return about.some((r) => r.test(q)) ? fixedAnswer('not_available') : null
}

/**
 * The check. The two fixed sentences and the advice sentence are the app's
 * own words. An answer in steps stands only when:
 *  - it names a help page that exists, and not the index (the index lists
 *    what cannot be done; it is never a how-to),
 *  - it has at least one step, and names at least one button, and
 *  - every name it puts in bold is, word for word, a name that page (or
 *    the page of that page's screen) puts in bold. A name that merely
 *    turns up somewhere in the help folder is not enough.
 * Otherwise she is told there is no answer yet.
 *
 * What this cannot check is the plain words between the button names.
 * Those rest on the Guide's job description and on reading real answers
 * (npm run guide:try) before a change goes live.
 */
export function holdToTheHelp(raw: GuideRaw, pages: HelpPage[]): GuideAnswer {
  if (raw.said !== 'answer') return fixedAnswer(raw.said)
  const page = pages.find((p) => p.path === raw.page)
  // "I can show you how to search." is the app's line, never the AI's: taken off whatever the AI wrote,
  // and put on by the app only when the question asks for her own data and the answer is the steps for searching.
  const written = tidy(raw.intro).replace(/^i can show you how to search\b[^.]*\.?\s*/i, '')
  const intro = raw.ownData === true && page?.path === SEARCH_PAGE ? SEARCH_OPENING : written
  const steps = raw.steps.map(tidy).filter(Boolean).slice(0, MAX_STEPS)
  if (!page || page.kind === 'index' || steps.length === 0) return fixedAnswer('no_answer')
  // A stray, unclosed "**" would show as two asterisks.
  if ([intro, ...steps].some((l) => (l.match(/\*\*/g)?.length ?? 0) % 2 === 1)) return fixedAnswer('no_answer')
  const named = [intro, ...steps].flatMap(boldIn)
  if (named.length === 0 || namesNotOnThePage(raw, pages).length > 0) return fixedAnswer('no_answer')
  // "Take me there" goes by the help page's own header, never by what the AI said the screen was.
  return { said: 'answer', intro, steps, page: { path: page.path, title: page.title }, goTo: page.screen && builtScreens(pages).includes(page.screen) ? page.screen : null }
}

// ---- What the screens send ---------------------------------------------------------

export const MAX_QUESTION = 500
const question = z.string().trim().min(1, 'Type a question first.').max(MAX_QUESTION, 'That question is too long. Try a shorter one.')
/** The address of the page she is on, as the browser has it. Only its shape is used. */
const address = z.string().max(300)

export const askInput = z.object({ question, address })
export type AskInput = z.infer<typeof askInput>

/** Why a question was saved: she tapped "Send to support", or No under "Did this help?". Nothing else saves one. */
export const QUESTION_REASONS = ['support', 'not_helpful'] as const
export type QuestionReason = (typeof QUESTION_REASONS)[number]

export const sendInput = z.object({ question, address, reason: z.enum(QUESTION_REASONS), said: z.enum(GUIDE_SAID) })
export type SendInput = z.infer<typeof sendInput>
