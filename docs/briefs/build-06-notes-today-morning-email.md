# Build 6 brief: Notes, Today and the morning email

Approved by Eric, Nov 28, 2026. Given to Claude Code on Dec 2, 2026.
Nothing goes live without Eric's go-ahead.

If Build 5b is not ticked in the tracker yet, only three things are
done: this brief is saved, the task plan is written, and the Amazon SES
steps are prepared. Then stop and tell Eric.

## What gets built

### 1. The Note button and the Note Sorter

- A Note button on every screen, beside Add.
- She types, or speaks using the phone keyboard's microphone. No sound
  is ever stored.
- "Save note" puts the note on the Notes screen, marked as waiting.
- The Note Sorter (cheap AI model) splits the note into facts and
  proposes, for each one, the person and the part of their page it
  belongs to. Example: "The Parkers have a golden retriever named
  Biscuit and their daughter starts college in the fall."
- For each fact she taps Yes, No or Change. Change lets her pick a
  different person or a different part.
- Nothing is saved until she approves it. A saved detail shows "from
  your note on" and the date, and the note joins that person's story.
- A fact she answers No to is saved nowhere.
- The Notes screen: notes waiting to be filed at the top, then filed
  notes by person.

### 2. The Today screen

Today opens first and shows only what exists, in this order:

- **New leads**: any "New lead" or "Website form from" alert she has not
  answered, with the same buttons as on Contacts.
- **Wrote to you**: clients and leads in her Contacts who emailed in
  the last 7 days with no written reply since. Business contacts are
  left out for now (Eric, Dec 2, 2026; looked at again at Build 10).
  Buttons: Open, and Done.
- **Notes to file**: notes still waiting for her Yes or No.
- **Build my list**: one quiet line with the count if cards are waiting.

If every part is empty, Today says "Nothing needs you today."

### 3. The morning email

One short email each morning with the same list as Today and a link
into the app. A quiet morning still sends "Nothing needs you today."
Sent from an address at sunnydaycrm.com through Amazon SES.

## Eric's decisions

1. The morning email arrives at 7:00 AM in her own time zone. She can
   change the time in Settings.
2. She chooses which days the morning email comes, in Settings. It
   starts on every day of the week. Settings for the morning email
   holds three things:
   - the time (starting at 7:00 AM in her own time zone)
   - the days (seven ticks, all ticked to start with)
   - an on/off switch

   If she unticks every day, treat that the same as switching it off,
   and say so on the screen in plain words. On every day she has
   ticked, the quiet-morning rule holds: a ticked day with nothing on
   it still sends "Nothing needs you today."
3. "Wrote to you" is on Today now. It is never headed "Waiting" or
   "Unanswered", and nothing on any screen or in the email calls a
   thread unanswered or ignored, because agents often answer by phone.
   One tap on Done clears that person for good; they return only if
   they write again.
4. The sender lives in the Amazon account Eric already has, with its
   own sending domain (sunnydaycrm.com) and its own access key. No key,
   identity or setting is shared with Oomph Engine or PlainSend
   (rule 9).
5. A note that names nobody she knows offers two choices: "Add a new
   person", or keep it as a note on its own.
6. Birthdays and anniversaries are not shown on Today. They wait for
   Build 17.
7. A helper can add a note. Only the agent approves where its facts go.

## Eric's answers, Dec 2, 2026

1. The Amazon region is read only from the `SES_REGION` setting. No
   region is written into the code.
2. The existing Amazon account is kept for now, as a temporary
   exception to rule 9: a key that can send only from sunnydaycrm.com,
   its own verified domain and its own configuration set. The account's
   reputation, daily sending allowance and do-not-send list are shared
   and cannot be kept apart. SunnyDay moves to its own Amazon account
   before Gate B.
3. One sentence is added under rule 3: system mail (the morning email
   and alerts) is SunnyDay writing to the agent herself, goes only to
   her own sign-in address, and is never sent to a client or anyone
   else. A test proves it can go only to that address.
4. "Wrote to you" shows clients and leads only. Business contacts are
   left out for now, and looked at again at Build 10, when a deal makes
   mail from a lender or title officer matter.
5. The Note Sorter may match a person by private nickname, inside her
   workspace only. The nickname never appears in the morning email, in
   any draft, or in anything a client could see.
6. The smaller choices in the task plan are built as proposed and
   listed in the end-of-build report, so Eric can change any of them.
7. `MORNING_EMAIL` and `NOTE_SORTER` stay switched off until Eric says.

## Amazon SES, prepared first

- Confirm from Amazon's own documentation what a new sending domain
  needs in an existing account that already has production access, and
  what DNS records it needs (domain verification, DKIM, and a custom
  MAIL FROM if recommended). Tell Eric if anything about the existing
  account's standing changes his choice in decision 4.
- sunnydaycrm.com's DNS is at Cloudflare. Give Eric the exact records
  to add, one at a time, and the click-by-click steps in Amazon.
- Tell Eric which sender address is recommended, and the names of the
  settings he will paste into Render himself. Never ask for a key in
  the chat.
- Check SPF and DMARC for sunnydaycrm.com so the email lands in the
  Inbox, not Spam, and say what to add.

## Done when

- She speaks one note about a client and approves where each fact goes.
- Today and the morning email show the same list.
- A quiet morning still sends "Nothing needs you today."
- The morning email reaches her Inbox, not Spam.
- A day she has unticked sends nothing.
- With every day unticked, Settings shows the morning email as
  switched off.
- Tapping Done on a Today item removes it from Today and from the next
  morning's email.
- A saved detail shows "from your note on" and the date on the
  person's page.
- A fact she answers No to is saved nowhere.
- Asked "How do I add a note?", the SunnyDay Guide answers with the new
  steps.

## Rules it keeps

- Nothing from a note is saved until she approves it, and every saved
  detail shows where it came from.
- The morning email goes only to her. Nothing is sent to any client.
- Mail is read and never changed.
- A private nickname never appears in the morning email's subject
  line, and no client detail beyond a name appears in the subject.
- The Note Sorter runs on made-up notes first, then on hers with Eric's
  go-ahead.
- One agent's notes, Today list and morning email are never visible to
  another agent. Proved with a test.
- At the monthly AI limit the Note Sorter pauses and says so. Notes she
  has spoken wait and are not lost. Today and the morning email keep
  working.
- The Note Sorter is an agent built the usual way: a folder with its
  job description in plain English, what it may read, and examples of
  good and bad output.

## Also in this build

- Fix the one message that still uses "closed" in the old sense: "This
  person is already in your contacts, so they are not closed from
  here." (`shared/src/leads/answers.ts`). It should say they are not
  made not active from here, in natural words.
- In the Master Plan and Build Plan copies under `docs/plan/`, change
  "closed stages" to "not-active stages", to match the app and the help
  pages.
- Help pages, in the `docs/help/` layout: a screen page for Today and
  for Notes; task pages for adding a note, filing a note, the morning
  email (including the time, the days and switching it off), and "Wrote
  to you"; the index updated, with Today and Notes taken off the "no
  help yet" list. Add these to the Guide's try list with the right
  replies, and run the try before showing Eric.

## Tests to include

- A day left unticked sends nothing.
- Every day unticked shows as switched off.
- A ticked day with nothing on it sends "Nothing needs you today."
- The email goes out at her chosen time in her own time zone, including
  across a daylight-saving change.

## Not in this build

Drafted replies (Build 8). Calls and texts to make (Build 9). Deadlines
on Today and notes on a deal (Build 10). Birthday reminders (Build 17).
"Send this to support" by email and the weekly list of unanswered
questions (Build 21).

## At the end

Tell Eric in plain language when there is something for him to try,
what was tested, and what could not be checked.
