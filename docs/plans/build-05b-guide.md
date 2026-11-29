# Build 5b task plan: The SunnyDay Guide, first version

Brief: `docs/briefs/build-05b-guide.md` (approved by Eric, Nov 28, 2026).
Branch: `build-05b-guide`, started from main at Build 5 (3db90b6) with
the help library.

## How it works, in plain words

1. She taps **Help**. A panel opens over the screen she is on.
2. She types a question (or speaks it with the keyboard's microphone).
3. The app sends the AI three things only: her question, the name of
   the screen she is on, and the pages of `docs/help/`. Nothing else.
4. The AI answers in a fixed shape: an answer in steps, "no answer",
   "not available yet", or "that is advice I do not give". It names the
   help page it used and the screen the answer is about.
5. The app checks the answer before showing it. The help page must be a
   real one, there must be a step, and every button name in bold must
   be, word for word, a name that page (or its screen's page) puts in
   bold. If not, she gets "I don't have an answer for that yet". The
   plain words between button names cannot be checked by code; they
   rest on the Guide's job description and on reading real answers.
6. The two fixed sentences are written by the app, never by the AI.

## Decisions made while planning (for Eric to see)

- **The app needs the AI key.** Until now only the worker held
  `ANTHROPIC_API_KEY`. Help must answer in seconds, so the app holds a
  key too. Same Anthropic account, no new service. Eric pastes it into
  Render on `sunnyday-app`. Without it, Help says it is not switched on.
- **Saved questions live behind the wall** (`ws.guide_question`), like
  all customer words. Eric's page reads them by visiting each workspace
  in turn through `inWorkspace`; the wall itself is never switched off.
- **Who is support** is a setting, `SUPPORT_EMAIL`, typed into Render by
  hand. Empty means nobody can open the page.
- **The Guide's own allowance** is $2 a month per workspace, counted
  apart from the monthly AI limit. Its spending is not added to the
  limit's total.
- **A saved question keeps two more small things** than the brief's
  three (question, screen, date): which button she tapped, and what kind
  of reply the Guide had given (never its words). Both help Eric see what
  to fix. Say the word and they come out.
- **Each question stands alone.** The AI is not sent earlier questions.
- **"Take me there" tucks the panel away** so she can see the screen;
  tapping Help again shows the same steps. **Close** clears everything.
- **The whole help folder is sent with every question** (about 30
  pages). It is small enough, costs well under a cent, and nothing can
  be missed by a search that picked the wrong pages.

## Tasks

- [x] 1. Brief and this plan saved.
- [x] 2. `agents/guide/`: `job.md` (its job, in plain English; this is
  the text the AI is given), `may-read.md`, `examples.md`.
- [x] 3. Tests first, `shared/test/guide.test.ts`: the checks on an
  answer (`holdToTheHelp`); the fixed sentences; the allowance is apart
  from the monthly limit; saved questions stay behind the wall; the
  support read sees all workspaces.
- [x] 4. `shared/src/guide/` (`rules.ts` browser-safe, `questions.ts`),
  the Guide's question in `shared/src/ai/claude.ts`, the allowance in
  `shared/src/ai/spend.ts`.
- [x] 5. Table change `ws.guide_question`, behind the wall. Number
  checked against main.
- [x] 6. Tests first, `app/test/guide.test.ts`: with the monthly limit
  reached, Help still answers; what is sent to the AI holds no contact,
  mail or note; the Guide's files import nothing that reads them; only
  the support sign-in opens the list; a helper and another agent cannot;
  a question is saved only on "Send to support" or No.
- [x] 7. `app/src/guide/`: the help pages loaded at build, the server
  functions, the panel, the suggested questions. The Help button in the
  frame.
- [x] 8. `app/src/support/` and the page `/support`.
- [x] 9. Settings: `ANTHROPIC_API_KEY` and `SUPPORT_EMAIL` on the app,
  `.env.example`, `render.yaml` (names only).
- [x] 10. Help page `tasks/ask-for-help.md`; the index.
- [x] 11. `CLAUDE.md`: the named exception beside rule 1; a Build 5b
  section.
- [x] 12. Self-check: all tests, typecheck, build; the panel at phone
  width, light and dark, with made-up data.
- [x] 13. Fresh reviewer; fix what is found.
- [x] 14. Bring main in again; re-run every test. (Main at 60f9b76, the
  finished Build 5; its help text fitted into `docs/help/tasks/`.)
- [x] 15. Show Eric. (Three real tries with `npm run guide:try`; his yes
  to go live, Nov 28, 2026. Not ticked until the first tester has asked
  her own questions from her phone.)

## What cannot be checked without Eric

- Real answers to ten common questions need the real AI and a key. A
  script is prepared (`npm run guide:try`); running it spends a few
  cents, so it waits for Eric.
- The "Done when" on her phone.
