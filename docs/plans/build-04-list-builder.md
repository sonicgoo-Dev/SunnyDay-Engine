# Build 4 task plan: List Builder

Brief: `docs/briefs/build-04-list-builder.md` (approved Nov 18, 2026;
decision 1 is Eric's own: one year at a time, up to five). Branch:
`build-04-list-builder`.

**Goal:** a "Build my list" card at the top of Contacts. It reads one
year of mail at a time, sorts senders with no AI, has the AI look only at
likely people, and shows her ten cards at a time: Yes, No, Change.
Nothing becomes a contact without her tap. Each detail says where it came
from.

**Global constraints:** rules 1, 2, 4, 6, 7, 8, 11 of `CLAUDE.md`. Every
new table in `ws`, behind the wall in the same table change. Mail and
Google Contacts are read, never changed. Every AI call goes through
`withAiBudget`. No mail text in a job, a log or an error report. Tests
use made-up mail and a pretend AI; no real mailbox and no paid call.

## The tables (change 0005, all in `ws`, all behind the wall)

- `list_run`: one per year she asks for. Which year (1 to 5), the dates
  it covers, how far along it is (reading, sorting, thinking, paused,
  ready), counts for the progress line, and where each mailbox's reading
  got to.
- `list_mail`: the top lines of each message read for a run (who, when,
  subject, excerpt, and whether it looks automated). A working table:
  rows for automated senders go when sorting ends; the rest go when the
  year is finished or after 90 days. On Yes, that person's rows are
  copied to `mail_message` so their story shows the history.
- `list_person`: one per person or sender found (in mail, Google
  Contacts or the phone file). Their addresses, counts, what List Builder
  proposes and why, the details found with where each came from, and her
  answer. A No keeps the name and address only.
- `detail_source`: for a saved contact, where one detail came from ("an
  email on Mar 3, 2025", "Google Contacts", "your phone contacts").
- `mailbox.can_read_contacts`: whether Google's contacts permission was given.

## Tasks

- [x] 1. **Rules, tests first** (`shared/src/list/rules.ts`, browser-safe):
  the kinds, the stage each kind goes in at (decision 7), what a card
  still needs from her, the automated-sender test, the Zod checks for her
  answers.
- [x] 2. **Tables** (change 0005) and the wall on each.
- [x] 3. **Reading a year of mail, tests first.** Gmail: a page of ids for
  a window, then each message's top lines; the text of one message. The
  second mailbox: envelopes for a window; the text of chosen messages,
  opened read only. Google Contacts (`google-contacts.ts`, asking only).
  The rule-4 test is widened: text may be read, nothing may be changed.
- [x] 4. **Runs and sorting, tests first** (`shared/src/list/`): start a
  year (only the agent, only one at a time, never past five, never
  reaching back before the last year is finished), the read jobs, the
  no-AI sort into people and "Not contacts", matching Google Contacts
  and the phone file by address and phone number.
- [x] 5. **The AI look, tests first** (`shared/src/ai/claude.ts`,
  `shared/src/list/think.ts`): one call per likely person through
  `withAiBudget`, with a pretend AI in tests. At the limit the run
  pauses, keeps everything, and resumes without paying for anyone twice.
- [x] 6. **Her answers, tests first** (`shared/src/list/confirm.ts`): Yes
  (through the same code as Add by hand), No, Change, "Yes to all ten",
  the tick list, "add this detail?", pulling someone out of "Not
  contacts". A test proves this file is the only way a proposal becomes
  a contact.
- [x] 7. **The phone file** (`shared/src/list/vcard.ts`): read a .vcf,
  keep people, throw the file away.
- [x] 8. **Worker**: the new job kinds; housekeeping restarts a paused run
  when the limit allows.
- [x] 9. **Server functions** (`app/src/list/*.functions.ts`), each behind
  `signedInOnly`, agent only, workspace from the session.
- [x] 10. **Screens**: the card on Contacts (each state in plain words),
  the confirm page (ten cards, Keep going / That's enough for today),
  the tick list, "Not contacts", the phone-file upload, where a detail
  came from on the contact page, the contacts line on Settings.
- [x] 11. **Household warning** carried from Build 3.
- [x] 12. **Self-check**: all tests, typecheck, build; the screens at phone
  width in light and dark with made-up mail on a local database; the
  "Done when" as far as possible without a real person; the real cost
  per person worked out from the made-up run's sizes.
- [x] 13. **Fresh reviewer**; fix what it finds.
- [x] 14. Help page, `CLAUDE.md`, `.env.example`, `render.yaml`.
- [x] 15. **Show Eric**, and stop. Approved by Eric, Nov 18, 2026. Deployed
  on his go-ahead the same day; both services came up live.

## Review focus

1. Any way a contact is created from a proposal without her answer.
2. One workspace reaching another's runs, people or mail lines.
3. Anything that could change a mailbox or Google Contacts.
4. Mail text reaching a job, a log, an error report or the database.
5. An AI call that does not go through the spending limit, or a person
   paid for twice.
6. A year read without her tap, or a sixth year.
7. Words from an email steering what the AI proposes (it only ever
   proposes; every value is checked before it is shown).

## To verify by Eric, not provable here

- The real Claude call: no key exists yet, and a paid call is his to
  approve. The code path is tested with a pretend AI only.
- Google's permission screen with the contacts line, and the People
  service switched on in the Google project.
- The .vcf export from a real iPhone.
- The "Done when" on Amy's real mail.

## Fresh review (Nov 18, 2026)

An independent reviewer read the whole change. Found sound: only her
answer makes a contact; the wall; mail and Google Contacts are only read;
one year per tap and never a sixth; the job list; the names used in
Anthropic's library.

Fixed, each with a test:

1. An AI answer that was declined or cut short threw an error, so its
   cost went unrecorded and the year stalled on that person. Now it
   becomes a card she fills in herself, and the cost is recorded.
2. One message made of unclosed markup could freeze the worker for every
   workspace. Message text is now read in a single pass with a size cap.
3. An older copy of a person could be written back over her answer while
   Google Contacts or the phone file was being taken in. Those steps now
   hold the rows until they are saved.
4. A slow AI turn could outlast the worker's time for one job and be
   started again beside itself, paying twice. A turn now stops taking new
   people after 100 seconds, and checks each person is still waiting
   before asking.
5. A name, company or "referred by" from the AI must now appear in the
   messages, like every other detail.
6. A contact detail must be in what the person wrote, never in her own
   messages (her signature).
7. Two people who share a phone number but have their own addresses stay
   two people.
8. The phone file: a value ending in "=" no longer swallows the next line.
9. Error reports and job reasons never carry the values a database step
   was run with.

Known and left, for Eric to see:

- A call to the AI that times out may be charged by Anthropic without
  SunnyDay recording it (the cost is only known from an answer). One
  retry at most, so it is small.
- An address that came only from Google Contacts or the phone is labelled
  "from an email" when the person was also found in mail.
- A Google contact holding two addresses that were already two separate
  people stays two cards.

## Added after the review (Eric, Nov 18, 2026)

The second mailbox's sent folder is read as well as its inbox, because
the olypen address was Amy's main work mailbox for years. Read only, like
the inbox. The sent folder is found by the server's own mark, or by its
usual names (Sent, Sent Items, Sent Messages, Sent Mail). A server with
no sent folder is simply read without one. To verify on the real olypen
server: that its sent folder is found.

## The order of the cards (Eric, Nov 28, 2026)

Branch `list-cards-newest-first`. The waiting cards now come by the date
of the newest message with each person, either way, newest first; before,
the surest came first, then those she had written to most. Each card
shows that date ("Last email Nov 9, 2026"). Batches of ten, and "an
answered card is never shown again", are as they were, now each with its
own test.

- Two people whose newest message is the very same one (she wrote to
  both) go by name, so the order never shuffles. Someone with no mail at
  all (moved in from "Not contacts" out of her phone) comes last.
- The date is shown by the Pacific calendar (`HOME_TIME_ZONE` in
  `shared/src/list/rules.ts`), so an evening email is not shown as the
  next day. One place to change when an agent elsewhere joins.
- Known and left, for Eric to decide: a person added by hand while their
  card still waits is not matched to that card. The card stays, and a Yes
  on it makes a second contact for the same person. Also left: "from an
  email on ..." beside a detail still goes by the world's clock, so it can
  read one day late for an evening email.

Fresh review (Nov 28, 2026): nothing serious. Fixed: the months on the
card ("May 2026 to Nov 2026") now go by the same calendar as the last
email date, so the two never disagree; the test for people tied on one
message now uses fourteen of them. Known and left, there before this
change: if she taps "Keep going" in the same instant as her last answer,
the ten she just answered can show once more. A Yes on one is refused, so
nothing is harmed; opening the page again clears it.

## A waiting card for someone already in Contacts (Eric, Nov 28, 2026)

Branch `list-card-links-known-contact`. Before: a person added by hand
while their card waited was not matched to it, and a Yes on the card
made a second contact. Now (`linkKnown` in `shared/src/list/confirm.ts`)
the card is linked to that contact and leaves the list; nothing is added
to the contact by itself, and what was found for them is offered under
"New details". It runs whenever the card on Contacts or the confirm page
is read, and again at the moment of a Yes, a No, "Yes to all" or a tick,
so a page left open cannot make a second contact either: she is told
"They are already in your contacts".

- Matched with care, because a wrong link is silent: by a whole email
  address; or by a phone number only when the name is the same too and
  one side has no address. So a couple on one home phone, or someone at an
  office on its main line, stay their own people. The numbers looked at
  are those from her own contacts and those found in the mail.
- Someone she said No to stays a No. Machine mail in "Not contacts" is
  left alone.
- Only the agent's own visit links anyone; a helper looking changes
  nothing.
- `npm run duplicates` counts people already in Contacts more than once,
  for each workspace: numbers only, never a name, and it changes nothing.
  The hosted database takes no connections from outside, so the count on
  the first tester's workspace is run from the app's own shell on Render.
  Existing duplicates are counted, not merged: merging is its own decision.
- "from an email on ..." now goes by the Pacific calendar, like the card
  dates, for details found from now on. A detail already found keeps the
  day it was saved with: only the day was kept, not the hour.

Fresh review (Nov 28, 2026). Fixed, each with a test: a card whose only
match was a phone number found in the mail could still become a second
contact; a phone number alone could link two different people (a spouse,
a colleague on an office line), so the name must now match too; a
helper's visit could link a card; rows are now read in a fixed order.

Known and left; Eric kept all three as built (Nov 28, 2026):

- A card for someone she has **put away** is linked to that hidden
  contact and leaves the list, rather than making a second one. She is
  not told. The other choice is to leave such cards waiting.
- Two people who share one email address become one card and one
  contact; the partner is added by hand and linked as a household.
  Revisit after the test group starts (Eric, Nov 28, 2026).
- A link cannot be undone from the screen. With the matching above a
  wrong one should be rare.
- Someone added by hand under a different spelling of their name, with
  only a phone number in common, is not matched: the card stays, and a
  Yes makes a second contact.

The everyday five-minute read of the second mailbox reads its sent folder
too (Eric, Nov 18, 2026), so her replies from that address show in each
person's story. Each folder keeps its own place. This changes Build 2's
reading; the guard test now allows the inbox and the sent folder only.
