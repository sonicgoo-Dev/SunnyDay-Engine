# Build 5b brief: The SunnyDay Guide, first version

Approved by Eric, Nov 28, 2026. Moved up from Build 21 so the first
tester can learn the system by asking. Nothing goes live without Eric's
go-ahead, and not before Build 5 is ticked.

## What gets built

A Help button on every screen. Tapping it opens the SunnyDay Guide in a
panel over the screen she is on, so she never loses her place.

- Answers "how do I..." and "where is..." questions in short numbered
  steps, using the exact words on the buttons.
- Knows which screen she is on, so "What is this?" gets an answer about
  that screen.
- A "Take me there" button opens the screen the answer is about. It
  only opens a screen; it never taps anything for her.
- She types, or speaks using the phone keyboard's microphone key. No
  sound is stored.
- When the help folder has no answer it says "I don't have an answer
  for that yet". It never guesses.
- When something is not built yet it says "That isn't available yet",
  from the help folder's index.
- A few suggested questions for the screen she is on.
- Under each answer: "Did this help?" with Yes and No.
- When it cannot answer: a "Send to support" button.

## Where its answers come from

Only `docs/help/`: the screen pages, the task pages and the index.
Nothing else. They are loaded at build or start-up, so a build's new
help pages are known the day it ships.

## Eric's decisions

1. A question is saved for Eric only when she taps "Send to support" or
   taps No on "Did this help?". She is told so on the screen.
2. The button is called "Help". The panel title is "SunnyDay Guide".
3. Eric reads the saved questions on a page only his sign-in can open.
   Each row shows the question, the screen and the date.
4. How-to questions only. It reads none of her contacts, leads, mail or
   notes in this version.
5. Unanswered questions go to that list, not to email. Email waits for
   Build 6.

## What it never does

- Send, approve, change or delete anything.
- Read her contacts, leads, mail or notes. "Where is the Parker
  contact?" gets "I can show you how to search" and the steps.
- Give legal, tax, lending or pricing advice. It says so and suggests
  who to ask.
- See or mention any other agent's workspace.

## Rules it keeps

- It runs on the cheap AI model with a small allowance of its own, so
  reaching the monthly AI limit never switches off help.
- No new paid service.
- The conversation is not kept. Closing the panel clears it.
- One agent's saved questions are never visible to another agent. Only
  Eric, as support, sees the list. This is the first screen that reads
  across workspaces: it is written down next to rule 1 in `CLAUDE.md` as
  the one named exception, and a test proves no other sign-in can open it.
- The Guide is an agent built the usual way: a folder with its job
  description in plain English, what it may read, and examples of good
  and bad answers.

## Done when

- From her phone she asks ten common questions and each gets a correct
  answer in steps.
- "What is this?" on Contacts and on Settings each gets an answer about
  that screen.
- "Take me there" opens the right screen and changes nothing.
- A question the help folder does not cover gets "I don't have an
  answer for that yet" and "Send to support", and the question then
  appears on Eric's list.
- A question about a screen that is not built gets "That isn't
  available yet".
- With the monthly AI limit reached in a test, Help still answers.
- A test proves the Guide has no way to read contacts, mail or notes.

## Not in this build (stays in Build 21)

The guided first-time setup; questions about her own workspace; "why
did this happen?" answers; the check that blocks a release when a
screen changed and its help page did not; the weekly email of
unanswered questions.

## Working alongside Build 5

- Build 5 may still add small fixes to main. Before showing Eric, this
  branch is brought up to date with main again and every test re-run.
- A database table change is numbered against main at that moment, so
  two changes never share a number.
- Build 5's help pages (connect your website, new lead alerts, "Not a
  lead") are fitted into the `docs/help/` structure and the index.
- The Guide gets its own help page: `tasks/ask-for-help.md`.
