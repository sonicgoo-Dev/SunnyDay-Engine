// Today and the morning email (Build 6): the rules that hold everywhere.
// What time it is for her, when her morning email is due, her choices in
// Settings, and the shape of the one list both Today and the email show.
// Plain logic with no database, so the screens can use it too
// (through "@sunnyday/shared/rules").
import { z } from 'zod'
import type { AlertView } from '../leads/rules.js'

// ---- Her own clock ------------------------------------------------------------------

/** Used until her own time zone is known: every agent so far works on the Olympic Peninsula. */
export const DEFAULT_TIME_ZONE = 'America/Los_Angeles'

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz.includes('/') || tz === 'UTC'
  } catch {
    return false
  }
}

export type LocalNow = {
  /** The day by her calendar, "2026-12-02". */
  day: string
  /** 0 is Sunday. */
  weekday: number
  /** Minutes since her midnight. */
  minutes: number
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * What her own clock and calendar say at this moment. Asked afresh each
 * time, never worked out ahead, so the day the clocks change needs no
 * special care: her 7:00 is whenever her clock next reads 7:00.
 */
export function localNow(timeZone: string, now: Date): LocalNow {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { day: `${get('year')}-${get('month')}-${get('day')}`, weekday: WEEKDAYS.indexOf(get('weekday')), minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) }
}

/** "Tuesday, Dec 2": a moment, by her calendar. */
export function dayLine(at: Date | string, timeZone: string): string {
  const here = localNow(timeZone, typeof at === 'string' ? new Date(at) : at)
  const [, m, d] = here.day.split('-').map(Number) as [number, number, number]
  return `${DAY_NAMES[here.weekday]}, ${MONTHS[m - 1]} ${d}`
}

/** "Dec 2, 2026": a moment, by her calendar. */
export function dateLine(at: Date | string, timeZone: string): string {
  const [y, m, d] = localNow(timeZone, typeof at === 'string' ? new Date(at) : at).day.split('-').map(Number) as [number, number, number]
  return `${MONTHS[m - 1]} ${d}, ${y}`
}

/** "7:00 AM", from "07:00". */
export function timeLabel(time: string): string {
  const [h, m] = time.split(':').map(Number) as [number, number]
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/** "9:14 AM", by her clock. */
export function clockLine(at: Date | string, timeZone: string): string {
  const { minutes } = localNow(timeZone, typeof at === 'string' ? new Date(at) : at)
  return timeLabel(`${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`)
}

// ---- Her choices for the morning email ---------------------------------------------

export type MorningChoice = {
  on: boolean
  /** "07:00", in quarter hours, by her own clock. */
  time: string
  /** Seven ticks, Sunday first. */
  days: boolean[]
}
/** Eric's decisions 1 and 2: 7:00 AM, every day of the week, switched on. */
export const DEFAULT_MORNING: MorningChoice = { on: true, time: '07:00', days: [true, true, true, true, true, true, true] }

/** With no day ticked it is switched off, whatever the switch was (decision 2). */
export const morningIsOn = (m: MorningChoice) => m.on && m.days.some(Boolean)
export const NO_DAYS = 'No days are ticked, so the morning email is switched off.'

/**
 * What is kept when she changes something. Unticking the last day turns
 * the switch off. Turning the switch on again with no day ticked ticks
 * all seven.
 */
export function settleMorning(next: MorningChoice, before: MorningChoice): MorningChoice {
  const anyDay = next.days.some(Boolean)
  if (anyDay) return next
  const switchedOn = next.on && !morningIsOn(before)
  return switchedOn ? { ...next, days: [...DEFAULT_MORNING.days] } : { ...next, on: false }
}

/** If the worker was not running at her time, the email still goes when it is back, up to this late. Later, the day is skipped. */
export const LATE_MINUTES = 180

/**
 * Is her morning email due at this moment? Returns the day (by her
 * calendar) it is for, or null. `sentDays` are the days that already have
 * one, so no day ever gets two: not when she changes the time afterwards,
 * and not in the hour the clocks repeat in the autumn.
 */
export function morningDue(m: MorningChoice, timeZone: string, now: Date, sentDays: readonly string[] = []): string | null {
  if (!morningIsOn(m)) return null
  const here = localNow(timeZone, now)
  if (!m.days[here.weekday]) return null
  const [h, min] = m.time.split(':').map(Number) as [number, number]
  const at = h * 60 + min
  if (here.minutes < at || here.minutes >= at + LATE_MINUTES) return null
  return sentDays.includes(here.day) ? null : here.day
}

export const morningInput = z.object({
  on: z.boolean(),
  time: z.string().regex(/^([01]\d|2[0-3]):(00|15|30|45)$/, 'Choose a time on the quarter hour.'),
  days: z.array(z.boolean()).length(7),
  timeZone: z.string().max(64).refine(isTimeZone, 'That time zone is not one SunnyDay knows.'),
})
export const zoneInput = z.object({ timeZone: z.string().max(64).refine(isTimeZone) })

/** A few zones by plain name, for the box in Settings; her own, whatever it is, is always offered too. */
export const ZONE_NAMES: ReadonlyArray<{ zone: string; name: string }> = [
  { zone: 'America/Los_Angeles', name: 'Pacific' },
  { zone: 'America/Denver', name: 'Mountain' },
  { zone: 'America/Phoenix', name: 'Arizona' },
  { zone: 'America/Chicago', name: 'Central' },
  { zone: 'America/New_York', name: 'Eastern' },
  { zone: 'America/Anchorage', name: 'Alaska' },
  { zone: 'Pacific/Honolulu', name: 'Hawaii' },
]
export const zoneName = (zone: string) => ZONE_NAMES.find((z) => z.zone === zone)?.name ?? zone.split('/').pop()!.replace(/_/g, ' ')

export type MorningView = MorningChoice & {
  timeZone: string
  /** False until the sender is set up and switched on in the host's settings. Her choices are kept all the same. */
  ready: boolean
  /** Where it goes: her own sign-in address, and nowhere else. */
  to: string | null
  /** True when the last one could not be handed to the sender. */
  lastFailed: boolean
}

// ---- The one list --------------------------------------------------------------------

export const NOTHING_TODAY = 'Nothing needs you today.'

export type WroteRow = { contactId: string; name: string; /** When they last wrote. */ at: string }
export type WaitingNote = { id: string; /** When it was added. */ at: string }
/** A waiting note as Today's screen shows it: with its own first words. The morning email is never given these. */
export type ShownNote = WaitingNote & { /** The first words of her note; empty when it has none. */ start: string }

export const NOTE_START_WORDS = 8
/** The most letters a note's first words may take, so a line stays short on a phone. */
export const NOTE_START_LETTERS = 60

/**
 * The first words of a note, for the line Today shows her: about eight
 * words, cut at a word, with "…" when the note goes on. Only this much of
 * a note ever travels to Today's screen.
 */
export function noteStart(text: string): string {
  // Letters nobody can see (a zero-width space, a byte-order mark) are not words.
  const words = text.replace(/[​⁠﻿]/g, '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const kept = words.slice(0, NOTE_START_WORDS)
  while (kept.length > 1 && kept.join(' ').length > NOTE_START_LETTERS) kept.pop()
  const line = kept.join(' ')
  // One unbroken run of letters, such as a web address: cut where the line ends, and never inside a picture letter.
  if (line.length > NOTE_START_LETTERS) {
    const letters = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line)].map((p) => p.segment)
    return `${letters.slice(0, NOTE_START_LETTERS).join('')}…`
  }
  if (kept.length === words.length) return line
  // No comma or full stop left hanging before the "…"; a last word made only of those is left as it is.
  const tidy = line.replace(/[.,;:!?\-–—…]+$/, '')
  return `${tidy && !tidy.endsWith(' ') ? tidy : line}…`
}

/** What needs her, in the order Today shows it. The morning email is made from this and nothing else. The screen is made from this too, and adds only the first words of each waiting note (shownNotes). */
export type TodayList = {
  /** "New lead" and "Website form from" alerts she has not answered. */
  leads: AlertView[]
  /** Clients and leads who wrote in the last 7 days, with no written reply from her since, and no Done. */
  wrote: WroteRow[]
  /** Notes still waiting for her Yes or No. */
  notes: WaitingNote[]
  /** Build my list cards waiting. */
  cards: number
}
export const nothingToday = (l: TodayList) => l.leads.length === 0 && l.wrote.length === 0 && l.notes.length === 0 && l.cards === 0
export const WROTE_DAYS = 7

export type TodayView = Omit<TodayList, 'notes'> & { /** The waiting notes, each with its first words: for the screen only. */ notes: ShownNote[]; timeZone: string; /** Only the agent answers an alert or taps Done. */ canChange: boolean }
export const doneInput = z.object({ contactId: z.string().uuid() })

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`
/** The four headings and their lines, in words. Used by the email; the screen uses the same headings. */
export const TODAY_HEADINGS = { leads: 'New leads', wrote: 'Wrote to you', notes: 'Notes to file', cards: 'Build my list' } as const
export const cardsLine = (n: number) => `${many(n, 'person is', 'people are')} waiting for your Yes or No.`

/**
 * The subject of the morning email: counts only. No name is ever in it,
 * so a private name cannot be, and no detail about a client.
 */
export function morningSubject(l: TodayList): string {
  if (nothingToday(l)) return NOTHING_TODAY.replace(/\.$/, '')
  const parts = [
    l.leads.length ? many(l.leads.length, 'new lead', 'new leads') : '',
    l.wrote.length ? many(l.wrote.length, 'person wrote to you', 'people wrote to you') : '',
    l.notes.length ? many(l.notes.length, 'note to file', 'notes to file') : '',
    l.cards ? many(l.cards, 'person for your list', 'people for your list') : '',
  ].filter(Boolean)
  return `Today in SunnyDay: ${parts.join(', ')}`
}
