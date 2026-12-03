// A few questions to start from, for where she is. Each is one the help
// folder answers today. A screen with nothing built offers the general
// ones, so her first tap never meets "That isn't available yet".
import type { GuideScreen } from './guide.schema'

const ANYWHERE = ['How do I add a contact?', 'How do I connect my Gmail?', 'How do I put SunnyDay on my home screen?']

const FOR_SCREEN: Partial<Record<GuideScreen, string[]>> = {
  Today: ['What is this?', 'How do I add a note?', 'What does Wrote to you mean?', 'How do I change my morning email?'],
  Notes: ['What is this?', 'How do I add a note?', 'How do I file a note?', 'How do I change who a note is about?'],
  Contacts: ['What is this?', 'How do I add a contact?', 'How do I search for someone?', 'How does Build my list work?'],
  Settings: ['What is this?', 'How do I connect my Gmail?', 'How do I change my morning email?', 'How do I change the AI spending limit?'],
}

const FOR_PLACE: Record<string, string[]> = {
  'the Add someone page': ['How do I add a contact?', 'How do I add their partner too?', 'How do I add a lender?'],
  'the Build my list page': ['How does Build my list work?', 'What happens when I tap No?', 'How do I add contacts from my phone?'],
  'a person’s page': ['How do I move a stage?', 'How do I link a partner?', 'How do I add a note?', 'How do I put someone away?'],
}

/** Three or four questions for where she is. */
export const suggestionsFor = (where: { screen: GuideScreen | null; place: string }): string[] => FOR_PLACE[where.place] ?? (where.screen ? (FOR_SCREEN[where.screen] ?? ANYWHERE) : ANYWHERE)
