# Build 6 task plan: Notes, Today and the morning email

Brief: `docs/briefs/build-06-notes-today-morning-email.md` (approved by
Eric, Nov 28, 2026). Branch: `build-06-notes-today-morning-email`,
started from main at Build 5b (678d548).

**Started Dec 2, 2026**, when Build 5b was ticked and Eric had answered
the five questions (his answers are in the brief). The twelve smaller
choices below are built as proposed and listed again in the end-of-build
report. `MORNING_EMAIL` and `NOTE_SORTER` stay off until Eric says.

**Global constraints:** rules 1, 2, 3, 4, 7, 8, 9, 10 of `CLAUDE.md`.
Every new customer table in `ws`, behind the wall in the same table
change. A job holds a kind and ids only. Every AI call goes through
`withAiBudget`; `shared/src/ai/claude.ts` stays the only file that
calls Claude. Tests use made-up notes, made-up mail, a pretend AI and a
pretend mail sender: no real mailbox, no paid call, no real email.

## How it works, in plain words

**A note**

1. She taps **Note** (beside **Add**, on every screen). A panel opens
   over the screen she is on. She types, or speaks with the keyboard's
   microphone; the phone turns speech into words, so SunnyDay never
   receives sound.
2. **Save note** stores her words on the Notes screen, marked waiting.
3. The worker hands the Note Sorter three things only: the note's
   words, the names of the people in her Contacts that the note seems
   to mention (found by code, names only), and the list of parts of a
   page. It returns facts, each with a person and a part.
4. The app checks each fact before she sees it: its words must come
   from her note (`holdToTheNote`), the person must be one it was
   shown, the part must be on the list. A fact that fails is shown with
   no person and no part, for her to place by hand, never guessed.
5. On the Notes screen each fact has **Yes**, **No** and **Change**.
   Yes writes the detail to that part of the person's page, through the
   same code as editing the page by hand, with "from your note on" and
   the date beside it, and puts the note in their story. No writes
   nothing, anywhere. Change lets her pick another person or part first.
6. A fact about nobody she knows offers **Add a new person** (the Add
   screen opens with the name filled in; how they found her is still
   asked, rule 6) or **Keep as a note on its own**.

**Today** is one list, built by one function (`todayList`), with no AI
in it. The screen shows it; the morning email prints the same list.
That is how "the same list" is kept true, and why both keep working at
the AI limit.

**The morning email**: about once a minute the worker asks, for each
workspace, "what time and day is it for her right now?" If the day is
ticked, the switch is on, her time has come, and today's email has not
gone, it sends one. Asking "what time is it for her" each time (rather
than working out a moment in advance) is what makes the daylight-saving
change safe. One row per workspace per calendar day makes sure a day
can never send twice.

## Decisions made while planning (for Eric to see)

Each has a default I will build unless Eric says otherwise.

1. **Rule 3 needs one sentence added.** It says mail goes out only from
   the agent's main mailbox. The morning email is SunnyDay writing to
   the agent herself, from SunnyDay's own address, not mail to a
   client. `CLAUDE.md` will say so, and a test will hold the one file
   that sends it (`shared/src/morning/send.ts`) to a single address:
   the sign-in address of the workspace's agent. The address is never
   handed in from outside that file.
2. **Amazon's standing is shared across the whole Amazon account**
   (see the SES steps). Answered Dec 2, 2026: the existing account is
   kept for now as a temporary exception to rule 9, with its own
   domain, configuration set and key; SunnyDay moves to its own Amazon
   account before Gate B. The region is read only from `SES_REGION`.
3. **Two switches, set by hand in Render on the worker**, like
   `LEAD_CAPTURE`: `NOTE_SORTER=on` (so it runs on made-up notes first,
   then on hers with Eric's go-ahead) and `MORNING_EMAIL=on`. With the
   Sorter off, a note is saved and waits, and the screen says so.
4. **Her time zone** is taken from her phone or computer the first time
   the agent opens the app after this build, kept as a setting, shown
   in Settings beside the time, and changeable there. Until it is
   known: Pacific. It does not follow her when she travels unless she
   changes it.
5. **The time** is chosen in quarter hours. The email leaves within
   about two minutes of it. If the worker was down at her time, the
   email still goes when it comes back, up to three hours late; later
   than that, the day is skipped.
6. **Unticking the last day turns the switch off**, and the screen
   says: "No days are ticked, so the morning email is switched off."
   Turning the switch on again with no day ticked ticks all seven.
7. **The subject line holds no names at all**: "Today in SunnyDay: 2
   new leads, 1 person wrote to you", or "Nothing needs you today".
   The brief allows a name; none is safer and still useful.
8. **The email's body** holds what Today holds: full names (never the
   nickname), the kind of lead and its one line, the day someone wrote.
   No mail text. A link to Today, and one line on how to change the
   time, the days or switch it off.
9. **Only the agent gets the morning email.** A helper gets none.
10. **Wrote to you**, exactly: a person in Contacts, not put away,
    whose email address sent a message in the last 7 days to either
    mailbox, where no message from her to that address is newer, and
    she has not tapped Done since. Mailings never count. A person whose
    "New lead" alert is still waiting shows under New leads only, not
    twice. Business contacts (lenders, title officers) are left out
    for now: clients and leads only (Eric, Dec 2, 2026). **To look at
    again at Build 10**, when a deal makes mail from a lender or title
    officer matter.
11. **Matching a note to a person by private nickname.** She will often
    say the nickname. The match would be done by code inside her
    workspace; the Sorter is shown the full name only. Eric said yes
    (Dec 2, 2026): `shared/src/notes/who.ts` joins the short list, and
    a test holds the morning email clear of it.
12. **One fact goes to one person.** "The Parkers" proposes one of the
    two; Change picks the other. A child or family member is kept on
    the household, so it shows on both partners' pages anyway.
13. **The parts of a page a fact can go to** are a fixed list in
    `shared/src/notes/rules.ts`: Personal notes, Family, Dates
    (birthday, anniversary, home purchase), Phone or email, Addresses,
    What they want (buying or selling), How to reach them, and "Their
    story only". Free-text parts have the fact added to what is there,
    never replacing it.
14. **A note added from a person's page** offers that person as the
    first guess.
15. **Undelivered email, first version**: if Amazon refuses a send,
    Settings says the last morning email could not be delivered. A
    bounce reported later by Amazon is not seen by SunnyDay in this
    build.
16. **Cost.** Amazon SES is $0.10 per 1,000 emails: ten agents every
    day is about 3 cents a month. The Note Sorter is the cheap model,
    well under a cent a note, counted against her monthly AI limit. One
    new code library, Amazon's own (`@aws-sdk/client-sesv2`), free.
17. **The help page `tasks/add-a-note.md`** becomes the Note button's
    steps (so "How do I add a note?" gets the new steps), and keeps the
    box on a person's page as a second way.

## The tables (change 0010)

In `ws`, each behind the wall in the same change:

- `note`: her words, who added it, when, where it has got to (waiting
  for the Sorter, waiting for her, filed, kept on its own), and why it
  is paused if it is (limit, or not switched on).
- `note_fact`: one per fact. The fact's words, the proposed person (or
  the name as she said it, when nobody is known), the proposed part,
  her answer (waiting, yes, no), and where it was filed. A fact
  answered No keeps only that it was answered; the page and the story
  get nothing.
- `today_done`: one per person she tapped Done on, and when.
- `morning_sent`: one per workspace per calendar day, so a day sends
  once. No words in it.

Changed: `detail_source.source` gains `from: 'note'` with the note's
date; `story_event` bodies may carry the note's id. The morning
email's time, days, switch and her time zone are rows in `ws.setting`.

## Tasks

- [x] 1. Brief and this plan saved.
- [x] 2. Amazon SES steps prepared for Eric
  (`build-06-amazon-ses-setup.md`); the domain's public records checked.
- [x] 3. `agents/note-sorter/`: `job.md` (the text the AI is given),
  `may-read.md`, `examples.md` (good and bad output, made-up notes).
- [x] 4. Tests first, `shared/test/notes.test.ts`: a fact's words must
  come from the note; a person not shown to the Sorter is refused; Yes
  writes the detail, its source and one story line; No writes nothing
  anywhere (the page, the story, search and `detail_source` are all
  checked); Change files to the other person; nobody known gives the
  two choices; a helper can add and cannot approve; at the limit a note
  waits, is not lost, and carries on later without paying twice; the
  Sorter is handed no mail and no detail beyond names.
- [x] 5. Table change 0010, behind the wall. Number checked against main.
- [x] 6. `shared/src/notes/` (`rules.ts` browser-safe, `store.ts`,
  `who.ts`, `sort.ts`, `file.ts`), the Sorter's question in
  `shared/src/ai/claude.ts`, the job kind `NOTE_SORT` in the worker,
  housekeeping that starts paused notes again. `NOTE_SORTER` setting.
- [x] 7. `npm run notes:try`: made-up notes put to the real AI, each
  with the right answer stated. Spends a few cents; waits for Eric.
- [x] 8. Tests first, `shared/test/today.test.ts`: the order of the
  four parts; only what exists shows; "Nothing needs you today."; Wrote
  to you (7 days, a reply from her clears it, Done clears it for good,
  a new message brings them back, mailings never count, a waiting lead
  is not shown twice); the words "waiting", "unanswered" and "ignored"
  appear nowhere on Today or in the email; nothing here calls the AI.
- [x] 9. `shared/src/today/` (`list.ts`, `done.ts`, `rules.ts`).
- [x] 10. Tests first (they live in `shared/test/today.test.ts`): a day left
  unticked sends nothing; every day unticked shows as switched off; a
  ticked day with nothing on it sends "Nothing needs you today."; the
  email leaves at her chosen time in her own zone, on the days around
  Mar 14, 2027 and Nov 7, 2027 (the clock changes) and for an agent in
  another zone; a day never sends twice, even when she changes the
  time afterwards; the email's list equals `todayList`; Done removes
  the person from the next email; the subject holds no name; a nickname
  appears nowhere in it; it goes only to the workspace's agent; the
  sending file is not on the nickname list and reads no mailbox.
- [x] 11. `shared/src/morning/` (`when.ts` the time rule, `letter.ts`
  the words, `send.ts` the one file that talks to Amazon, `settings.ts`),
  the job kind `MORNING_EMAIL`, the once-a-minute check in the worker.
  Settings: `SES_REGION`, `SES_CONFIGURATION_SET`, `SES_ACCESS_KEY_ID`,
  `SES_SECRET_ACCESS_KEY`, `MORNING_EMAIL_FROM`, `MORNING_EMAIL`, and
  `APP_URL` on the worker;
  `.env.example`, `render.yaml` (names only).
- [x] 12. Tests first, `app/test/`: one agent's notes, Today list and
  morning email are never visible to another agent (two workspaces,
  each asking for the other's); every new server function has the
  sign-in check; only the agent approves a fact or changes the morning
  email.
- [x] 13. Screens: the Note button and panel in the frame; `/notes`;
  `/` (Today, with the lead alerts' own buttons reused from Contacts);
  the morning email part of Settings; "from your note on" on the
  contact page.
- [x] 14. Also in this build: the "not closed from here" message in
  `shared/src/leads/answers.ts` and its comments. "Closed stages" in
  `docs/plan/`: looked for, and already "not-active stages" in both
  copies (Build 5b changed them), so nothing was left to change.
- [x] 15. Help pages: `screens/today.md`, `screens/notes.md`,
  `tasks/add-a-note.md` (rewritten), `tasks/file-a-note.md`,
  `tasks/morning-email.md`, `tasks/wrote-to-you.md`; the index (Today
  and Notes off the "no help yet" list; "SunnyDay does not send any
  email" made exact); the Guide's suggested questions and try list
  ("What is this?" on Today and Notes now gets an answer).
- [x] 16. `CLAUDE.md`: the sentence beside rule 3; a Build 6 section.
- [x] 17. Self-check: all tests, typecheck, build; every new screen at
  phone width, light and dark, with made-up data. The phone's top bar
  now holds Note, Add and Menu: checked at the narrowest width.
- [x] 18. Fresh reviewer; fix what is found. (Two reviews, Dec 2, 2026: the
  whole branch, then the fixes alone. Every finding fixed with a test, or
  named to Eric as left on purpose.)
- [x] 19. Bring main in again; re-run every test.
- [ ] 20. Show Eric. With his go-ahead and a few cents: `notes:try`,
  `guide:try`, and one real morning email to his own address.
- [ ] 21. After the first real email passes: tighten the DMARC record
  (see the SES steps). The tracker.

## What cannot be checked without Eric

- Whether the morning email reaches an Inbox, not Spam: needs the
  Amazon identity, the DNS records and one real send.
- Real Note Sorter answers: need the real AI (`notes:try`, a few cents).
- Speaking a note on her phone, and the "Done when" lines on her phone.
- The standing of the existing Amazon account: only Eric can see it.
