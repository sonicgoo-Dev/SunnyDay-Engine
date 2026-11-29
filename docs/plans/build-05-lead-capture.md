# Build 5 task plan: Lead capture

Brief: `docs/briefs/build-05-lead-capture.md` (approved by Eric, Nov 28,
2026). Branch: `build-05-lead-capture`.

**Started Nov 28, 2026**, when Build 4 was ticked.

**Goal:** a lead arrives by email (both mailboxes), by the website
add-on, or by a form's notice email, and lands on the Leads tab marked
New with its source recorded at capture. She sees a "New lead" alert
with Open and "Not a lead". The same person is never a lead twice.

**Global constraints:** rules 1, 2, 3, 4, 6, 7, 8, 9, 10 of `CLAUDE.md`.
Every new customer table in `ws`, behind the wall in the same table
change. Mail is read, never changed; nothing is sent and nothing is
drafted. Every AI call goes through `withAiBudget`, and
`shared/src/ai/claude.ts` stays the only file that calls Claude. Mail
text is read for the AI and never kept. A job holds a kind and ids only.
Tests use made-up mail, made-up form submissions and a pretend AI; no
real mailbox, no real website and no paid call.

## The notice-email check (the brief's "check first")

**Answered Nov 28, 2026: the notices still arrive.** Eric submitted a
test Relocation form on the live site and its notice arrived in her
Google Inbox, not Spam. The live database was not asked and is not to
be asked for this.

Found on the way (Eric, Nov 28, 2026):

- Every form on amyhempelrealty.com had been rejecting visitors with
  "Suspicious activity detected. Form submission blocked" since the
  Cloudways move on Nov 22. Cause: Cloudways' Varnish cache was serving
  a six-day-old page, and Fluent Forms' Token Based Spam Protection
  needs a fresh code in the page.
- Fixed Nov 28: Varnish cache purged, Token Based Spam Protection
  switched off, Honeypot Security left on.
- Pages with forms are cached by Varnish. The add-on must not depend on
  anything that expires inside a cached page (task 13).
- The site sends mail through the FluentSMTP plugin. Task 7 learns what
  a notice sent that way looks like from one real notice, with Eric's
  go-ahead.
- Other testers' sites may sit behind a page cache too (task 16, the
  help page).

## The tables (change 0007)

In `ws`, each behind the wall in the same change:

- `site_connection`: one per workspace. The private key (sealed with
  `CONNECTION_KEY`, like a mailbox's way in), the site's address, when
  the key was made, when a submission last arrived.
- `form_submission`: one per website form submission. The form's name,
  the page, every answer, when it was filled in, by which door (add-on
  or notice email), the site's own entry number when the add-on sent it,
  and the contact it belongs to. One entry number can be stored once.
- `lead_alert`: one per new lead. The contact, the kind (buyer, seller,
  relocating, home value, plain), the one line on what they want, where
  it came from, "Not sure" or not, and her answer (waiting, opened, not
  a lead).
- `lead_check`: one per incoming message the Spotter has to look at, and
  why it is still waiting if it is (the limit, or the AI not switched
  on). No mail text. The row goes once the message has been looked at.
- `lead_lesson`: what "Not a lead" taught: the sender's address.
- `mail_message` gains two marks: `bulk` (the message says it is a
  mailing) and `lead_seen` (handed to the Spotter once).
- The moment lead capture was switched on is one row in the existing
  `ws.setting` table (`lead_capture_since`).

**Changed from the first plan, while building:**

- No table outside the wall was needed. The key itself names its
  workspace (`sd1.<workspace>.<secret>`), so the door goes straight
  inside the wall to check it. One less place for anything to leak.
- The lesson is the sender's address only, never a whole domain. A
  domain lesson could have hidden a real lead from someone else at the
  same company, and mailings never reach the Spotter anyway.

## Tasks

- [x] 1. **Rules, tests first** (`shared/src/leads/rules.ts`,
  browser-safe): the four kinds and "plain lead"; the side and stage
  each goes in at (always New); which form is which kind (Contact is
  decided by its message); the fields each kind carries (relocating:
  where from, when; home value: address, timeframe); the words of the
  alert; the Zod checks for a submission and for her two answers.
- [x] 2. **Tables** (change 0007) and the wall on each; the wall test
  widened to the new tables.
- [x] 3. **Who is already known, tests first**
  (`shared/src/leads/known.ts`): by whole email address, or by phone
  only when the name matches too (the same test as `linkKnown`). Known
  means: in Contacts (put away included), or holding a waiting List
  Builder card (decision 3), or on the lesson list. One function, used
  by all three doors, so the doors cannot disagree.
- [x] 4. **Making the lead, tests first** (`shared/src/leads/capture.ts`):
  the one place a lead is made, through `addContactIn` (so every Contacts
  rule holds), with the source written at that moment (rule 6): the
  door, the mailbox or the form and page. A website form records "Your
  website"; an email records "Don't remember" unless the message plainly
  says. Makes the alert in the same step. A test proves this file and
  `confirm.ts` are the only two that make a contact without her typing it.
- [x] 5. **The Lead Spotter, tests first** (`shared/src/leads/spot.ts`,
  and a second prompt in `shared/src/ai/claude.ts`, `claude-haiku-5-5`):
  - Only mail that arrived after switch-on (decision 4), coming in, from
    someone not known (task 3).
  - A no-AI filter first: mailings, automatic senders and her own
    addresses never reach the AI and cost nothing.
  - One call per message through `withAiBudget`, pretend AI in tests.
    The answer: lead, not a lead, or not sure; the kind; one line on
    what they want; the details. Every detail must appear in the text
    shown (`holdToTheMail`, `cleanDetail`).
  - Not sure is shown, marked "Not sure" (decision 5).
  - At the limit it pauses and says so; the waiting messages are looked
    at when the limit allows; nobody is paid for twice.
  - The same person writing to both mailboxes is one lead.
  - Nothing here says "unanswered", and nothing is drafted.
- [x] 6. **The website door, tests first** (`shared/src/leads/site.ts`,
  `app/src/routes/api/forms/fluent.ts`): one address the add-on posts
  to. It has no sign-in, so it proves itself another way: a key id, the
  time, and a signature of the message made with the private key.
  Refused, with the same plain answer every time, when: the key is
  unknown, the signature is wrong, the time is more than five minutes
  off, the message is too big, or one site sends far too many. The
  submission is saved inside the wall, then a job with its id only. The
  same entry sent twice (a retry) is stored once. This adds one address
  to the short list in `app/test/guard.test.ts` that answers without a
  session. Eric decided it on Nov 28, 2026; the decision is written
  beside that list, and the address joins the list in this task.
- [x] 7. **The notice email, tests first** (`shared/src/leads/notice.ts`):
  recognise a form's notice by who sent it and its subject, read the
  submitter's name, email, phone and answers from its text (read, never
  kept beyond the answers), and treat it as the same submission the
  add-on would have sent. Counted once: whichever of the two arrives
  second finds the person already known and adds nothing but what is
  missing. Built on made-up notices first; matched to one real notice
  only with Eric's go-ahead.
- [x] 8. **The key, tests first** (`shared/src/leads/site.ts`): made in
  Settings by the agent only (never a helper), stored sealed. The
  written exception to rule 7: it is shown once so Eric can copy it, can
  be replaced at any time from Settings (the old one stops working at
  once), and is never shown again or written to a log. Tests: a second
  look at Settings does not return it; nothing the door or the worker
  logs or reports contains it.
- [x] 9. **"Not a lead" and Open, tests first**
  (`shared/src/leads/answers.ts`): Open marks the alert seen and goes to
  the contact page. "Not a lead" deletes nothing: it moves the person to the
  closed stage "Not a lead" on whichever side they came in on (her tap,
  so the stage rules allow it), which takes them off the Leads tab,
  writes it in their story, keeps the sender's address as the lesson,
  and the next message from that sender raises nothing. She can bring
  them back from the contact page (the stage moves back to New and the
  lesson is taken away). Agent only. Lessons never leave the workspace (a wall test).
- [x] 10. **Worker**: the new job kinds (look at a message, take in a
  submission); a mailbox read queues a look for each new incoming
  message; housekeeping restarts paused looks when the limit allows.
  Lead capture runs only when the host setting that turns it on is set
  (by hand in Render), and the switch-on moment is written per workspace
  the first time.
- [x] 11. **Server functions** (`app/src/leads/*.functions.ts`), each
  behind `signedInOnly`, workspace from the session.
- [x] 12. **Screens**: the "New lead" alert at the top of Contacts and on
  the Leads tab (name, kind, one line, where from, Open, Not a lead,
  "Not sure" when it is); the form's answers and the source on the
  contact page; "Your website" in Settings (connected or not, last
  received, the key shown once). Phone width, light and dark, no
  counts, no badges, no exclamation marks, no technical words.
- [x] 13. **The add-on** (`wordpress/sunnyday/`, PHP, its own folder,
  nothing shared with the app's code): listens for a finished Fluent
  Forms submission and posts it over a secure connection with the
  signature; keeps a short waiting list and tries again if SunnyDay is
  down, giving up after a day; one settings page (paste the key,
  connected or not, last sent). It adds no page, no script for
  visitors, no address SunnyDay could call, and removes its own
  settings when deleted. **It works from the server side only, after
  Fluent Forms has saved the submission, so nothing of its own sits in
  the page: no nonce, no token, no script, nothing that could expire in
  a cached page.** A test reads the add-on's files and fails if it puts
  anything into a page or uses a WordPress nonce outside its own
  settings page (`app/test/addon.test.ts`); and the add-on's real code
  is run on a stand-in WordPress with a form filled in on a days-old
  page copy, and what it posts is handed to SunnyDay's real door
  (`shared/test/addon.test.ts`, needs PHP on this Mac). **Not done: a
  run on a real local WordPress with Fluent Forms.** This Mac has no
  WordPress; the first run on a real one is the install on her site. The Fluent Forms hook names are checked
  against its current documentation before writing. Tested on a local
  WordPress with Fluent Forms before it goes near the real site.
- [x] 14. **Self-check**: all tests, typecheck, build; the screens with
  made-up leads on a local database; each "Done when" line as far as
  possible without the real site: four made-up submissions through the
  door, a stranger's email and a supplier newsletter through the
  Spotter with a pretend AI, the add-on off and a notice email in, a
  waiting-card sender, and a sender after "Not a lead". The real cost
  per message worked out from the made-up run.
- [x] 15. **Fresh reviewer**; fix what it finds. (Two readers: one for
  the app, one for the WordPress add-on.)
- [x] 16. Help pages: `docs/help/tasks/new-lead-alerts.md`, and
  `docs/help/tasks/connect-your-website.md` with a line on page caches (a site
  behind a page cache can show visitors an old copy of a form page; the
  add-on does not mind, but a form plugin's own token-based spam
  protection can then block every visitor, as happened on the first
  tester's site; what to check). `CLAUDE.md`, `.env.example`,
  `render.yaml`.
- [x] 17. **Show Eric**, and stop. Shown Nov 28, 2026; waiting for him to try it.

After Eric's go-ahead, in this order, each its own yes:

- [x] 18. Deploy; confirm both services are healthy. Done Nov 28, 2026.
- [x] 19. Install the add-on. Done Nov 28, 2026, by Eric through the
  WordPress Plugins screen (Upload Plugin, version 1.1.0), not through
  Cloudways: no access to the site or server was needed, and no key
  pair was made. Eric made the SunnyDay key in Settings and pasted it
  in himself; forms 3 to 6 are ticked; the settings page says Connected.
- [x] 20. Eric submitted the four "Test" forms (Nov 28, 2026): all four
  arrived as described. Removing the test leads waits for his yes. Since
  "Not a lead" no longer deletes, it is a one-time clean-up of those
  named "Test" people only: `npm run remove-test-leads` (counts first;
  removes only with `--yes`).
- [x] 21. Lead Spotter switched on for the first tester's real mail:
  `LEAD_CAPTURE=on` set by Eric on the worker, 6:47 PM Pacific,
  Nov 28, 2026. The worker's start-up line confirmed it.
- [x] 22. Tracker ticked Nov 28, 2026, on Eric's word: four "Done
  when" lines tried live and passed, three left as watch items (in the
  tracker's Build 5 status).

## Review focus

1. Any way one site's key, or a made-up signature, puts a lead into
   another workspace, or into any workspace.
2. One workspace reaching another's leads, alerts, submissions or lessons.
3. The same submission becoming two leads (add-on and notice, a retry,
   both mailboxes), or a known person becoming a new lead.
4. Anything that could change a mailbox, send anything, or draft a reply.
5. Mail text or a form's answers reaching a job, a log or an error report.
6. An AI call that does not go through the spending limit, or a message
   paid for twice.
7. Words in an email or a form steering the Spotter (it only proposes;
   every value is checked before it is shown).
8. Mail from before switch-on being looked at.
9. The add-on doing anything on the site beyond sending a submission.

## Settled by Eric (Nov 28, 2026)

1. **The notice-email check** is answered: the notices arrive.
2. **Times.** The add-on door is within a minute. A mailbox is read
   every 5 minutes, so a lead by email or by notice email may take about
   6 minutes. The brief's "Done when" now says so.
3. **The website door needs no sign-in** and proves itself with the
   site's private key. Recorded where `app/test/guard.test.ts` lists
   such addresses.
4. **A written exception to rule 7**, now in `CLAUDE.md`: the add-on key
   is shown once so Eric can copy it, can be replaced at any time from
   Settings, and is never shown again or written to a log.
5. **"Not a lead" does not delete.** It moves the person to the closed
   stage "Not a lead": gone from the Leads tab, kept, and recoverable.
   The sender's address is kept as the lesson. Delete for good stays in
   Build 22.

Still true, and accepted as it stands: only the inbox is read, so a
notice that ever lands in Spam is not seen.

## Self-check (Nov 28, 2026)

- All tests, the type check and the build pass.
- The screens were opened on this Mac with made-up leads, at phone
  width, light and dark: the alerts on Contacts and the Leads tab, the
  paused line, Open, "Not a lead" (the person moved under "Not active"),
  the form's answers and the source on the contact page, and "Your
  website" in Settings (the key shown once, gone on the next visit).
- The website door was tried with real requests on this Mac: a signed
  one was accepted, a forged one refused.
- "Done when", as far as possible without the real site: four made-up
  forms through the door became four leads of the right kinds; a
  stranger's email became a lead and a newsletter and a supplier did
  not; with the add-on off a notice email became a lead once; a
  waiting-card sender raised nothing; after "Not a lead" the next email
  from that sender raised nothing and cost nothing.
- **What one look costs** (worked out from the sizes in the made-up
  run and the prices already in `claude.ts`): about a fiftieth of a
  cent per email looked at. Only mail from strangers that is not a
  mailing is looked at. At 30 such emails a day that is under 25 cents
  a month, inside her $20 limit. To be checked against the first real
  week.

## Fresh review (Nov 28, 2026)

Two independent readers: one for the app, one for the WordPress add-on.
Found sound: nothing is stored at the website door without the site's
key, and one site's key opens no other workspace; the wall on all five
new tables; mail is only read and nothing is sent or drafted; every AI
call goes through the spending limit; only mail from switch-on is
looked at; "Not a lead" deletes nothing; the add-on puts nothing into
any page.

Fixed, each with a test:

1. **The add-on never read the forms' real questions.** It asked Fluent
   Forms in a way that always came back empty, so every answer would
   have arrived named "Input text" or "Dropdown", and "where from" and
   "when" would often have been missed. It now asks the way Fluent Forms
   itself asks.
2. **A visitor could be kept waiting after an outage.** The add-on sent
   its whole waiting list inside one visitor's form request. Now a
   visitor's request makes one 3-second try at most; after a failed try
   no visitor waits at all for two minutes; the waiting list is worked
   through by the site's own timer and the settings page only.
3. **A slip of the paste deleted a working key.** The key is now checked
   before it is saved.
4. **Entries the site's spam check marked as spam were sent as leads.**
   Now skipped.
5. **The add-on's waiting list could lose a submission** when two things
   wrote it at once. It is now merged, not written over.
6. **A long answer, or one with emoji, was dropped whole.** Now shortened.
7. **One stuck message held up the rest for a day.** Now let go after
   twenty tries.
8. **Entry numbers could collide** between a site and its staging copy.
   The number is now tied to the site and the moment.
9. **A wrong clock on the site looked like a wrong key.** The settings
   page now says which it is.
10. **Her own note to herself could become a "website form" lead**, with
    her note kept. A notice now counts only when it is laid out as a
    form's questions with an Email or Phone question; her own replies
    and forwards are never read as one.
11. **A real notice with a heading line above the answers was lost.**
    The reader now allows for that. Mail from the site that still cannot
    be read as a form goes to the Lead Spotter, marked "Not sure",
    instead of being dropped.
12. **A mail server hiccup made the Spotter judge a stranger on the
    subject alone.** Such a message now waits for the next read, up to
    half an hour.
13. **One unreadable notice slowed all email leads for a day.** It now
    waits quietly without holding anything up.
14. **A notice sent through her own account to another of her addresses
    was skipped.** Now handed over.
15. **The door asked the database about every unproven request.**
    Requests that cannot be right are now refused before the message is
    read, and a flood is cut off after 20 tries a minute per workspace.
16. **An unusual address made a new lead on every email.** Now one.
17. **The one line on an alert could carry a planted phone number or
    link.** A line with an address, link or long number that is not in
    the message is now left blank.
18. **"3 emails are waiting"** was a count on a screen. Now "Some email
    is waiting".

Left as it is, on purpose:

- A website form from someone already in Contacts, or with a waiting
  List Builder card, raises no alert (the brief's rule). For a waiting
  card the form's answers show only once she says Yes to the card. See
  "For Eric to decide".
- The AI can be paid twice for one message in rare cases (a fault at
  the exact moment between asking and saving). The cost is a fraction
  of a cent and no second lead results.
- Someone who knows her workspace number could, by flooding the door,
  get the real site's forms turned away for as long as the flood lasts.
  The add-on keeps and re-sends them, and the notice email still works.

## Decided by Eric after the first showing (Nov 28, 2026)

1. **A website form from someone already known always raises an alert.**
   Someone already in Contacts: "Website form from [name]", which opens
   their existing page; no second contact, no change of stage, the
   answers join their story. Someone with a waiting List Builder card:
   the alert shows the form's answers straight away and the card stays.
   Neither alert offers "Not a lead". An email from someone known still
   raises nothing. Table change 0008 (`lead_alert.what`, `submission_id`,
   `person_name`; `contact_id` may be empty for a card).
2. **The add-on sends only chosen forms.** A list on its settings page;
   nothing is sent until the list is saved. For her site: forms 3 to 6.
3. **The Contact form's "I'm interested in" answer sets the kind.** The
   AI is not asked when the form says it.

## The real notices (given by Eric, Nov 28, 2026)

Kept as fixtures in `shared/test/fixtures/fluent-notices.ts`: the four
forms' names, questions, field names, choices, subjects and opening
sentences, and the table Fluent Forms 6.2.17 builds for "all data".
No visitor's answers are in the repo.

What differed from what was built on made-up notices:

- **The subject.** Real: `Buyer inquiry from Pat Buyer (on "Page
  title")`. The form's name is read from before "from"; the page's
  title after it is not allowed to mislead.
- **The Contact form's notice is called "Website message"**, not
  "Contact". The two doors would have made two leads from one
  submission. They are now matched by the kind of form.
- **An opening sentence comes before the answers and "Sent from:" after
  them.** Neither is taken for an answer; the page's address is kept as
  where the form was filled in.
- **A message of several lines** threw the question-then-answer reading
  off. The reader now steadies itself on the questions it knows.
- **The Home value form asks the address before the name.** Handled.
- **The questions' wording**: "Rough timeline or start date", "Anything
  I should know about the home?", "What are you looking for?", "Where
  are you looking?" are now understood. "Price range" is free text, so
  it is kept with the form's answers and not put into the price boxes.
- **The field names** (`full_name`, `moving_from` and so on) were as the
  fixed add-on expects: it reads each question's label from the form.

## Second fresh review (Nov 28, 2026): the alerts, the real notices, the forms list

Found sound: no second contact and no change of stage for someone
known; one alert when both doors bring one submission; table change
0008 is safe after 0007; the add-on's new list is behind the same
administrator checks and puts nothing into any page.

Fixed, each with a test:

1. The add-on's list of forms could have come back empty on the real
   Fluent Forms (it may hand back a collection, not a plain list), and
   then nothing would ever have been sent. Both are now read.
2. Lines in a visitor's message such as "Email: other@address" could
   replace the form's real answers and make a second contact. The
   table's own layout now always wins.
3. A contact she added by hand who later filled in a form was shown as
   having "come in" from the website. Now only a real new lead is.
4. Two different general forms from one person within twenty minutes
   could be taken for one. Only forms plainly named as the contact form
   are matched that way.
5. A sentence typed into a "How can we help?" box was read as a choice
   of kind. Only a short answer is.
6. A question word alone on a line inside a message ("Email") split the
   message. A question now counts once.
7. Her own note with a notice-like subject could be read as a form. From
   her own address, the subject must have a notice's whole shape.

Left, and known:

- A message line that starts "From:" cuts a notice's text short there
  (the mail tidier's rule for quoted mail). The add-on's copy is whole.
- A submission already waiting in the add-on when its form is unticked
  is still sent.

Also fixed: one worker test failed now and then. Its made-up mail was
dated at the very instant of switch-on, so it passed or failed by luck.
The mail is now dated a moment before it is read, as real mail is; the
rule itself (only mail from switch-on) was right and is unchanged.

Looked at on a screen here (made-up people, phone width, light and
dark): the three kinds of alert, a long unbroken word, and a closed
client who stays closed.

## The real notice (read by Eric from the site's mail log, Nov 28, 2026)

His test Relocation form. What it showed, and what changed:

- **It goes from her own address to her own address.** The site's mail
  plugin sends as her, under the business's name. So the sender proves
  nothing. Mail from one of her own addresses now counts as a notice
  only when it carries at least two of a notice's three signs: the
  subject's shape ('... from [name] (on "page")'), an opening sentence
  before the answers, and "Sent from:" with the page's address after
  them. Two of three, not all three, so another tester's differently
  worded notice still has a chance; her own notes carry none.
- **A footer follows the page's address**: "© Amy Hempel Realty.
  Powered by FluentForm." As first built it would have joined the last
  answer. Everything after the "Sent from:" line is now left out, and a
  footer is also known by its own words when that line is missing.
- **One notice may be held more than once**: in her inbox and among her
  sent mail, and in her second mailbox. Her Google mailbox keeps one
  message under both names, which SunnyDay stores once. Her second
  mailbox keeps separate copies. A second notice with the very same
  answers within twenty minutes is now the same submission: one lead,
  one alert.
- **Blank questions are missing altogether** (his had only Name, Email
  and Message). This was already handled; it is now tested on his exact
  notice.
- Reply-To is the visitor: confirmed. It arrived in her Inbox, not Spam.

The fixtures (`shared/test/fixtures/fluent-notices.ts`) now build the
notice this way, footer included.

A fresh reviewer read this change. Fixed, each with a test:

- A visitor's own last line ("Copyright question about your photos")
  could be taken for the footer and lost. The footer rule now applies
  only where it cannot be an answer.
- Her own note with a listing's web address in it could pass as a
  notice. "Sent from:" now counts only for a page on her own website,
  and a page on any other website is never kept.
- Copies of one notice arriving hours apart (a slow forward to her
  second mailbox) made a second alert. The same notice within a day is
  now one, matched by form, person and message.
- A notice that names its page before its answers is still read.

Known and left: a tester whose forms send Fluent Forms' default notice
(no opening sentence, no "Sent from:") from their own address will not
have it read. The add-on is the main door; the notice is the net. To
look at with each new tester's site.

## To verify by Eric, not provable here

- The real add-on on the real site, and the four real forms. The add-on
  has never run on a real WordPress.
- The notice as SunnyDay's own mailbox reading gets it. The reader is
  matched to the mail log's text; the first notice read from her real
  mailbox (after the Lead Spotter is switched on) is the proof.
- The real Claude call on real mail (a paid call, his to approve).

## The add-on on the real site (Nov 28, 2026)

- Installed by Eric from the WordPress Plugins screen (version 1.1.0),
  forms 3 to 6 ticked, the settings page says Connected.
- **Website leads land in the first tester's workspace**: the add-on key
  was made in it, and a key belongs to the workspace it was made in.
- Eric's four "Test" forms (5:37 to 5:38 PM) each arrived within a
  minute with the right kind (Seller, Home value request, Relocating,
  Buyer), the answers on the page and "Your website" as how they found
  her. A three-line message arrived whole.
- The add-on's "Last sent" also shows the time of a connection check.
  To be reworded the next time the add-on changes.
- Those four forms' notices arrived before switch-on, so they are never
  read (decision 4). The notice reader is proven by two fresh tests
  after switch-on: one form with its tick taken off (the notice alone
  makes the lead), and one through both doors (one lead, not two).

## The notice reader on real mail (Nov 28, 2026, after switch-on)

Both passed, tried by Eric on the live site:

- **The notice alone.** Buyer inquiry's tick taken off in the add-on, a
  form sent as "Test Notice": a "New lead · Buyer" appeared, its source
  ending "(read from its notice email)". The reader matches a real
  notice as SunnyDay's own mailbox reading gets it.
- **Both doors.** The Contact form sent as "Test Both" with every form
  ticked: one lead within a minute, and ten minutes later still one
  alert, one person and one entry under "From your website". The add-on
  calls the form "Contact" and the notice "Website message"; they were
  matched as one submission.

## Removing the test leads

`shared/src/scripts/test-leads.ts`, run as `npm run remove-test-leads`.
It is the only code that takes a contact away before Build 22, and it is
held narrow: only names given exactly that start with "Test ", only
people who came in as a lead from a website form, one workspace at a
time behind the wall. Without `--yes` it only counts. It prints numbers
and the test names it was given. `shared/test/test-leads.test.ts` holds
it to that.

A fresh reviewer read it. Changed, each with a test: removing needs
`--workspace` and the number the count gave (one tester's "Test Buyer"
must never go with another's); a lead made from an email who later
filled in a form is not a website lead and is left; a test lead since
linked to a List Builder card or a household is left alone.

Known and left: a test form sent under an address already in Contacts,
or holding a waiting card, made no lead, so its alert and answers are
not found by this (none of the six were sent that way).

## The test leads removed (Nov 28, 2026)

Run by Eric in the Shell of `sunnyday-app`, count first: 6 test leads
and 6 website forms, all in workspace 2, then removed. Contacts shows
none of them and no alerts; the Build my list card is unchanged. He
cleared the test entries in Fluent Forms himself.

## A stranger's email, live (Nov 28, 2026)

Tried by Eric: an email from an unknown address to her main mailbox
became a "New lead" alert within about 6 to 10 minutes, the first real
Lead Spotter call on real mail. After "Not a lead", a second email from
the same sender raised no alert.

"Not a lead" leaves the person at the closed stage "Not a lead" and the
sender's address as a lesson. For a test sender neither should stay, so
the clean-up command can also find a test lead made by email, only when
asked with `--email` (a website lead and an email lead are never mixed
up). Tested in `shared/test/test-leads.test.ts`.
