// A few questions to start from, for the screen she is on. Each is one the
// help folder answers today; a test holds every button-free word of them
// to plain language.
import type { GuideScreen } from './guide.schema'

const ANYWHERE = ['How do I add a contact?', 'How do I connect my Gmail?', 'How do I put SunnyDay on my home screen?']

const FOR_SCREEN: Partial<Record<GuideScreen, string[]>> = {
  Contacts: ['What is this?', 'How do I add a contact?', 'How do I search for someone?', 'How does Build my list work?'],
  Settings: ['What is this?', 'How do I connect my Gmail?', 'How do I change the AI spending limit?', 'How do I connect my website?'],
}

const FOR_PLACE: Record<string, string[]> = {
  'the Add someone page': ['How do I add a contact?', 'How do I add their partner too?', 'How do I add a lender?'],
  'the Build my list page': ['How does Build my list work?', 'What happens when I tap No?', 'How do I add contacts from my phone?'],
  'a person’s page': ['How do I move a stage?', 'How do I link a partner?', 'How do I add a note?', 'How do I put someone away?'],
}

/** Up to four questions for where she is. A screen with nothing built still offers "What is this?". */
export const suggestionsFor = (where: { screen: GuideScreen | null; place: string }): string[] =>
  FOR_PLACE[where.place] ?? (where.screen ? (FOR_SCREEN[where.screen] ?? ['What is this?', ...ANYWHERE]) : ANYWHERE)
