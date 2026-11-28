# Build 5 task plan: Lead capture

Brief: `docs/briefs/build-05-lead-capture.md` (approved by Eric, Nov 28,
2026). Branch: `build-05-lead-capture`.

**Not started.** Build 4 is not ticked in the tracker, so only the
brief, this plan and the notice-email check are done. Tasks 1 onward
wait for the tick.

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

Done Nov 28, 2026, as far as it can be done from outside. **Not yet
answered.**

What was found, from public records only:

- The site now answers from Cloudways (its own cache header says so).
- Mail for amyhempelrealty.com is handled by Google, and the domain's
  list of servers allowed to send mail in its name names **only
  Google**. The Cloudways server is not on that list.
- So if the forms send their notice straight from the Cloudways server
  (the usual WordPress way, and what worked on SiteGround), Google has
  reason to distrust it: a notice may land in Spam or not arrive.
  Cloudways also sends no mail at all until a mail service is set up
  for the server. If instead the site sends through her Google account
  (a mail add-on in WordPress), the move changed nothing. This cannot be
  seen from outside.
- SunnyDay reads the inbox, not Spam. A notice in Spam is invisible to
  the safety net.

What could not be done: looking in SunnyDay's own record of her mail for
notices since Nov 22. The tool that asks the live database was refused
by this session's permission check, and was not worked around.

To settle it, one of (Eric chooses):

1. Allow the one read-only question to the live database (counts and
   dates of mail from the site's address, before and after Nov 22; no
   message text).
2. Eric searches her Google mailbox himself, inbox and Spam, for form
   notices since Nov 22.
3. If nobody has filled in a form since the move, neither proves
   anything: Eric submits one "Test" form and looks for its notice.

If the notices have stopped, fixing the site's outgoing mail is a job on
the website (Cloudways), outside this repo, and comes before task 7.

## The tables (change 0007)

In `ws`, each behind the wall in the same change:

- `site_connection`: one per workspace. The private key (sealed with
  `CONNECTION_KEY`, like a mailbox's way in), the site's address, when
  the key was made, when a submission last arrived.
- `form_submission`: one per website form submission. The form's name,
  the page, every answer, when it arrived, by which door (add-on or
  notice email), the site's own entry number when the add-on sent it,
  and the contact it belongs to. One entry number can be stored once.
- `lead_alert`: one per new lead. The contact, the kind (buyer, seller,
  relocating, home value, plain), the one line on what they want, where
  it came from (which mailbox, or which form and page), "Not sure" or
  not, and her answer (waiting, opened, not a lead).
- `lead_check`: one per incoming message the Spotter has to look at,
  with how far it got (waiting, looked at, paused at the limit). No mail
  text. Tidied away once looked at.
- `lead_lesson`: what "Not a lead" taught: the sender's address, and
  the whole sending domain only when the message was a mailing.
- `workspace_setting` (or the existing settings row): the moment lead
  capture was switched on for this workspace (decision 4).

In `core` (no customer data): `site_key`, the public half of a key (a
short id) and the workspace it belongs to, so the door can find the
workspace before it is inside the wall.

## Tasks

- [ ] 1. **Rules, tests first** (`shared/src/leads/rules.ts`,
  browser-safe): the four kinds and "plain lead"; the side and stage
  each goes in at (always New); which form is which kind (Contact is
  decided by its message); the fields each kind carries (relocating:
  where from, when; home value: address, timeframe); the words of the
  alert; the Zod checks for a submission and for her two answers.
- [ ] 2. **Tables** (change 0007) and the wall on each; the wall test
  widened to the new tables.
- [ ] 3. **Who is already known, tests first**
  (`shared/src/leads/known.ts`): by whole email address, or by phone
  only when the name matches too (the same test as `linkKnown`). Known
  means: in Contacts (put away included), or holding a waiting List
  Builder card (decision 3), or on the lesson list. One function, used
  by all three doors, so the doors cannot disagree.
- [ ] 4. **Making the lead, tests first** (`shared/src/leads/capture.ts`):
  the one place a lead is made, through `addContactIn` (so every Contacts
  rule holds), with the source written at that moment (rule 6): the
  door, the mailbox or the form and page. A website form records "Your
  website"; an email records "Don't remember" unless the message plainly
  says. Makes the alert in the same step. A test proves this file and
  `confirm.ts` are the only two that make a contact without her typing it.
- [ ] 5. **The Lead Spotter, tests first** (`shared/src/leads/spot.ts`,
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
- [ ] 6. **The website door, tests first** (`shared/src/leads/site.ts`,
  `app/src/routes/api/forms/fluent.ts`): one address the add-on posts
  to. It has no sign-in, so it proves itself another way: a key id, the
  time, and a signature of the message made with the private key.
  Refused, with the same plain answer every time, when: the key is
  unknown, the signature is wrong, the time is more than five minutes
  off, the message is too big, or one site sends far too many. The
  submission is saved inside the wall, then a job with its id only. The
  same entry sent twice (a retry) is stored once. **This adds one
  address to the short list in `app/test/guard.test.ts` that answers
  without a session; that list says adding one is a decision, so it is
  shown to Eric by name.**
- [ ] 7. **The notice email, tests first** (`shared/src/leads/notice.ts`):
  recognise a form's notice by who sent it and its subject, read the
  submitter's name, email, phone and answers from its text (read, never
  kept beyond the answers), and treat it as the same submission the
  add-on would have sent. Counted once: whichever of the two arrives
  second finds the person already known and adds nothing but what is
  missing. Built on made-up notices first; matched to one real notice
  only with Eric's go-ahead.
- [ ] 8. **The key** (`shared/src/leads/site.ts`): made in Settings by
  the agent only (never a helper), shown once to copy, stored sealed.
  Make a new one (the old one stops working), or disconnect.
- [ ] 9. **"Not a lead" and Open, tests first**
  (`shared/src/leads/answers.ts`): Open marks the alert seen and goes to
  the contact page. "Not a lead" removes the person the capture made,
  keeps the lesson, and the next message from that sender raises
  nothing. Agent only. Lessons never leave the workspace (a wall test).
- [ ] 10. **Worker**: the new job kinds (look at a message, take in a
  submission); a mailbox read queues a look for each new incoming
  message; housekeeping restarts paused looks when the limit allows.
  Lead capture runs only when the host setting that turns it on is set
  (by hand in Render), and the switch-on moment is written per workspace
  the first time.
- [ ] 11. **Server functions** (`app/src/leads/*.functions.ts`), each
  behind `signedInOnly`, workspace from the session.
- [ ] 12. **Screens**: the "New lead" alert at the top of Contacts and on
  the Leads tab (name, kind, one line, where from, Open, Not a lead,
  "Not sure" when it is); the form's answers and the source on the
  contact page; "Your website" in Settings (connected or not, last
  received, the key shown once). Phone width, light and dark, no
  counts, no badges, no exclamation marks, no technical words.
- [ ] 13. **The add-on** (`wordpress/sunnyday/`, PHP, its own folder,
  nothing shared with the app's code): listens for a finished Fluent
  Forms submission and posts it over a secure connection with the
  signature; keeps a short waiting list and tries again if SunnyDay is
  down, giving up after a day; one settings page (paste the key,
  connected or not, last sent). It adds no page, no script for
  visitors, no address SunnyDay could call, and removes its own
  settings when deleted. The Fluent Forms hook names are checked
  against its current documentation before writing. Tested on a local
  WordPress with Fluent Forms before it goes near the real site.
- [ ] 14. **Self-check**: all tests, typecheck, build; the screens with
  made-up leads on a local database; each "Done when" line as far as
  possible without the real site: four made-up submissions through the
  door, a stranger's email and a supplier newsletter through the
  Spotter with a pretend AI, the add-on off and a notice email in, a
  waiting-card sender, and a sender after "Not a lead". The real cost
  per message worked out from the made-up run.
- [ ] 15. **Fresh reviewer**; fix what it finds.
- [ ] 16. Help page (`docs/help/new-leads.md`), `CLAUDE.md`,
  `.env.example`, `render.yaml`, the guard test's list.
- [ ] 17. **Show Eric**, and stop.

After Eric's go-ahead, in this order, each its own yes:

- [ ] 18. Deploy; confirm both services are healthy.
- [ ] 19. Install the add-on through Cloudways. Claude Code makes a
  sign-in key pair on this Mac and gives Eric the public half (safe to
  paste) with click-by-click steps for adding it in Cloudways. No
  password or secret key is asked for in the chat. Eric makes the
  SunnyDay key in Settings and pastes it into the add-on himself.
- [ ] 20. Eric submits the four "Test" forms. Then Claude Code removes
  the test leads from SunnyDay and gives Eric the steps to clear the
  test entries in Fluent Forms.
- [ ] 21. Switch the Lead Spotter on for the first tester's real mail.
- [ ] 22. Tracker ticked when the "Done when" passes.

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

## To settle with Eric before the build starts

1. **The notice-email check** above is not answered yet.
2. **"Within a minute" is the add-on's promise.** A mailbox is read
   every 5 minutes, so a lead that comes by email or by notice email can
   take up to about 6 minutes. Reading more often is possible but is its
   own decision.
3. **The key is shown on a screen once** so Eric can copy it. Rule 7
   says no secret on a screen; this one belongs to her workspace, not to
   the host, and the brief asks for it. Named here so it is a decision
   and not a quiet workaround.
4. **"Not a lead" removes for good** the contact that capture made (the
   brief's word is "removes"), not "put away". Her mail is untouched and
   the sender's address is kept as the lesson. Delete for good was
   otherwise planned for Build 22.
5. **A notice in Spam is never seen**, because only the inbox is read.

## To verify by Eric, not provable here

- The real add-on on the real site, and the four real forms.
- One real notice email's exact wording.
- The real Claude call on real mail (a paid call, his to approve).
