# CLAUDE.md — SunnyDay Engine

## Read this first

You are working with Eric Hempel. He is technical and learning, not a
developer, and he has ADD. The first user is his wife Amy, a real estate
broker in Port Angeles and Sequim, WA; about ten agents will test with her.

- Plain language. No unexplained jargon.
- Commands in copy boxes, with the folder to run them in and what success
  looks like. Click-by-click steps for anything he does himself.
- Do every step you can without him. He approves; he does not operate.
- Stop at each build's "show Eric" step. Never build ahead of the approved brief.
- If something in this file turns out to be a bad idea, say so.

The plans are in `docs/plan/`: `master-plan.md` (what and why) and
`build-plan.md` (22 builds, Gates A to D, the tracker). They are copies of
the two live documents in the "SunnyDay CRM" Claude project; when a live
document is newer, it wins, and the copy here is brought up to date. When
the plans disagree with this file, the plans win; update this file to match.

## What this is

SunnyDay is a CRM for busy solo real estate agents, sold as a service from
day one: each agent has a private workspace. Agents (the AI kind) draft;
the human agent approves. One screen opens first.

**Nothing here is shared with Oomph Engine or PlainSend.** No code import,
no database, no key, no setting, no host service. The old Firebase
SunnyDay (`sunnyday-web`, `sunnyday-ios`) is reference only.

## The eleven rules (non-negotiable)

1. **The workspace wall.** Every table of customer data lives in the `ws`
   schema, has `workspace_id`, and is behind the database's own row
   security (`core.put_behind_wall`). All access goes through
   `inWorkspace(db, workspaceId, fn)`. The app refuses to start as a
   database user that can bypass the wall. A new `ws` table without the
   wall fails a test.
   One named exception (Eric, Nov 28, 2026, Build 5b): the support page
   (`/support`) shows the questions people chose to send from the
   SunnyDay Guide, from every workspace, to one sign-in only
   (`SUPPORT_EMAIL`). It reads `ws.guide_question` and nothing else, one
   workspace at a time through `inWorkspace`; the wall is never switched
   off. `app/test/guide.test.ts` proves no other sign-in can open it.
   A second screen that reads across workspaces is Eric's decision.
2. **Nothing reaches a client without the agent's approval.** Helpers
   (assistant, transaction coordinator) may edit; only the agent sends.
3. **Mail goes out only from the agent's main mailbox.** Other mailboxes
   (Amy's olypen address) are read only.
   System mail (the morning email and alerts) is SunnyDay writing to
   the agent herself: it goes only to her own sign-in address, and is
   never sent to a client or anyone else (Eric, Dec 2, 2026, Build 6).
   `shared/test/today.test.ts` proves it can go only to that address.
4. **A mailbox is read, never changed.** Never delete a sent email or a
   draft the agent edited.
5. **A deal's timeline is live only after the agent approves it.**
6. **Where a lead came from is recorded at the moment of capture.**
7. **Secrets live only in the host's settings** and Eric's password
   manager. Never in the repo, a screen, a log or a chat.
   One written exception (Eric, Nov 28, 2026, Build 5): the add-on key
   is shown once so Eric can copy it, can be replaced at any time from
   Settings, and is never shown again or written to a log.
8. **Every workspace has its own AI spend limit.** At the limit the
   agents pause and say so.
9. **Nothing shared with Oomph Engine or PlainSend.**
   One temporary exception (Eric, Dec 2, 2026, Build 6): system mail is
   sent through the Amazon account Eric already has, with SunnyDay's
   own verified domain (sunnydaycrm.com), its own configuration set and
   a sending key that can send only from that domain. Three things
   cannot be kept apart inside one Amazon account: the account's
   reputation, its daily sending allowance and its do-not-send list.
   SunnyDay moves to its own Amazon account before Gate B.
10. **No host-specific code.** Settings come from the environment,
    checked at startup; `render.yaml` only describes the services.
11. **No training on client data.** Every workspace can export and delete
    its data.

Claude Code never, on its own: sends anything to a real client, reads a
real mailbox before permission, spends money, publishes to a website,
deletes data, or goes live. Those wait for Eric.

## Stack

TypeScript on Node 22, npm workspaces. TanStack Start (React, Vite, Nitro
`node-server`), Tailwind v4 with semantic tokens, TanStack Query, Drizzle
on PostgreSQL, Better Auth (Google), Zod at every boundary, Vitest,
Sentry, Anthropic's own library (`@anthropic-ai/sdk`, in `shared` only).
Hosted on Render. `.npmrc` sets `legacy-peer-deps=true`; keep it.

## Layout

```
shared/   settings check, database schema and table changes, the wall, the invited list
app/      the screens and sign-in (TanStack Start)
worker/   the background worker: works through the job list, a fair turn per workspace
agents/   one folder per AI agent: its job in plain English, what it may read, good and bad examples (`guide/`, Build 5b; `note-sorter/`, Build 6)
voice/    how each agent sounds (later builds; never committed with client text)
wordpress/ the SunnyDay add-on for an agent's WordPress site (Build 5; PHP, shares no code with the rest)
docs/     briefs/, plans/, help/ (the pages the in-app Guide reads)
```

Database schemas: `auth` (sign-in), `core` (workspaces, memberships,
invited list; no customer data), `ws` (all customer data, behind the wall).

In `app/`, a feature splits three ways: `name.schema.ts` (Zod),
`name.server.ts` (database, server only), `name.functions.ts`
(`createServerFn`, each with `.middleware([signedInOnly])`). A test fails
any server function without that check, and any page that opens the
database itself. Routes stay thin.

Anything that must run at startup goes in a Nitro plugin (`app/server/`).
State the server keeps (database pool, ready flag) hangs off one
`globalThis` symbol, because the bundle can hold two copies of a module.

## Mail connections and the engine room (Build 2)

- **Mailboxes** (`ws.mailbox`): one `main` Gmail mailbox per workspace
  (the only one mail will ever go out from) and any `read_only` second
  mailbox, read by signing in to its mail server (IMAP, port 993 only).
  The way in is stored sealed (`shared/src/crypto/seal.ts`) with
  `CONNECTION_KEY`, tied to its workspace. The app and the worker hold the
  same key; never change it once mailboxes are connected.
- **Reading only.** `shared/src/mail/gmail.ts` can only ask (one function,
  GET). `imap.ts` opens a folder in the server's read-only mode: the inbox
  and the sent folder (Eric, Nov 18, 2026), and no other. The everyday
  read asks for envelopes only. Tests read both files and fail on any call that
  marks, moves, drafts, sends or deletes. Drafting and sending arrive in
  Build 8, in their own file, behind Approvals.
- **What is kept** (`ws.mail_message`): who, when, subject and a short
  excerpt. Never the whole message. A first read looks back 14 days.
- **Google permissions**: read, plus draft and send, asked for once
  (Eric, Nov 17, 2026). The same Google client as sign-in, with a second
  return address: `/api/mail/google/callback`.
- **The job list** (`core.job`) sits outside the wall so the worker can be
  fair across workspaces; so a job holds a kind and ids only, never a
  customer's words. `claimNext` always serves the workspace that has
  waited longest. A mailbox is read every 5 minutes; a failed job is
  retried with a growing wait, and a read is never lost for good.
- **AI spending** (rule 8): every AI call goes through `withAiBudget`
  (`shared/src/ai/spend.ts`). Default limit $20 a month, set in Settings,
  $0 to $200. No AI agent exists yet; the first arrives in Build 4.
- **Only the agent** (never a helper) connects or disconnects a mailbox
  or changes the limit. Checked on the server.
- Addresses the browser travels to itself (`/api/mail/google/start` and
  `/callback`) check the session first; `app/test/guard.test.ts` lists
  them and holds them to it.

## Contacts (Build 3)

- **Where it lives**: `shared/src/contacts/` (`rules.ts` stages and tabs,
  `input.ts` the Zod checks, `store.ts` everything that reads or writes).
  `rules.ts` and `input.ts` are browser-safe and reach the screens as
  `@sunnyday/shared/rules`; never import the package root into the browser.
- **Tables** (`ws`, all behind the wall): `contact`, `nickname`,
  `contact_way`, `household`, `family_member`, `custom_field`,
  `custom_value`, `story_event`. Emails in the story are read from
  `mail_message` by whole address, never copied.
- **Ids from the browser**: a foreign key ignores the wall, so any id a
  browser sends to be stored as a link (referrer, partner, field) is
  looked up inside `inWorkspace` first.
- **Stages**: only forward on the main path when automatic (`mayMove`);
  she moves back only after "Move back?" (`confirmBack`). Lead = New,
  Written to, Talking; past that, client; every side at a not-active stage (Not now, Not a lead, Gone quiet, Lost; never called "closed", which means the sale closed) = "Not active".
- **The nickname** lives in its own table. Anything that writes to a
  client uses `clientName()` (goes by, else first name).
  `shared/test/nickname.test.ts` lists the only files allowed to touch it;
  adding one is Eric's decision. Build 6 added one (Eric, Dec 2, 2026):
  `shared/src/notes/who.ts`, which matches a note to a person inside her
  workspace. It never appears in the morning email, in any draft, or in
  anything a client could see.
- **How they found her** (rule 6) is required when adding a person; a
  change keeps the original in the story.
- **Put away** hides, never deletes. Delete for good arrives with Build 22.

## List Builder (Build 4)

- **Where it lives**: `shared/src/list/` (`rules.ts` browser-safe,
  `runs.ts` starting and reading a year, `sort.ts` the no-AI sort,
  `think.ts` the AI look, `confirm.ts` her answers, `vcard.ts` the phone
  file), `shared/src/ai/claude.ts`, `app/src/list/`. The card sits at the
  top of Contacts; the confirm page is `/contacts/build`.
- **The waiting cards come newest first** (Eric, Nov 28, 2026): by the
  last email with each person, either way; the date is on the card, by
  the Pacific calendar (`HOME_TIME_ZONE`, `rules.ts`).
- **A waiting person who is already in Contacts is linked, never made
  twice** (`linkKnown`, Eric, Nov 28, 2026): by whole email address, or by
  phone only when the name matches too and one side has no address; only
  on the agent's own visit. `npm run duplicates` counts
  existing doubles, numbers only.
- **Only her tap reads a year** (`startYear`): one year at a time, never
  more than five, never a new year while one is working or cards wait.
- **Only `confirm.ts` makes a contact from a proposal**, through the same
  code as Add by hand (`addContactIn`). A test holds this. Every List
  Builder action is the agent's alone, never a helper's.
- **Tables** (`ws`, behind the wall): `list_run`, `list_mail` (a working
  copy of top lines, tidied away), `list_person`, `detail_source`; and
  `mailbox.can_read_contacts`.
- **Mail text is read for the AI and never kept**: not in the database, a
  job, a log or an error report. Machine mail is never sent. At most 8
  messages a person.
- **The AI only proposes.** Every detail it returns must appear in the
  text it was shown (`holdToTheMail`) and pass `cleanDetail`. How they
  found her (rule 6) is filled only when the mail plainly says it; the
  default is "Don't remember".
- **The one file that calls Claude** is `shared/src/ai/claude.ts`
  (`claude-haiku-5-5`). Callers wrap it in `withAiBudget`; a test fails
  any other import. `ANTHROPIC_API_KEY` is set on the worker (and, from
  Build 5b, on the app for the Guide alone); with none on the worker, a
  run reads and sorts, then pauses and says so.
- **At the limit** a run pauses, keeps everything, and carries on from
  where it stopped; nobody is paid for twice.
- **Google Contacts** are read with a read-only permission
  (`google-contacts.ts`, asking only). The phone file (.vcf) has its
  photos taken out in the browser and is never stored.
- **Where a detail came from** is kept per detail (`detail_source`) and
  shown on the contact page.
- **The pace of reading Gmail** is set in one place (`gmail.ts`,
  `GMAIL_PER_SECOND`, far below Google's limit for one mailbox). A "slow
  down" answer makes that one request wait and try again; if Google goes
  on saying it, the job is put back to wait five minutes (`postpone`) and
  is **not** counted toward giving up. Top lines are saved a few at a
  time, so a turn that stops part-way never repeats or loses work.
- **A mailbox set aside part-way through the newest year is picked up
  again by itself** (`pickUpLeftOutMail`, from housekeeping, three times
  at most), from where its reading stopped. What was sorted and proposed
  stays; `list_mail.sorted` keeps the second sort from counting mail
  twice. Learned Nov 18, 2026: the first real run read at Google's limit,
  was refused, and the year went on with only the newest part of her mail.

## Lead capture (Build 5)

- **Where it lives**: `shared/src/leads/` (`rules.ts` browser-safe,
  `known.ts` who is already known, `capture.ts` making the lead,
  `spot.ts` the Lead Spotter, `site.ts` the website door and its key,
  `notice.ts` a form's notice email, `answers.ts` Open and "Not a lead"),
  `app/src/leads/`, and the WordPress add-on in `wordpress/sunnyday-leads/`.
- **Three doors, one lead.** Email (both mailboxes), the add-on, and a
  form's notice email all ask `whoIsKnown` and all make the lead through
  `captureLead`. Known means: in Contacts, or holding a waiting List
  Builder card (the card stays), or on the lesson list. An email from
  someone known raises nothing.
- **A website form from someone known always raises an alert** (Eric,
  Nov 28, 2026; `lead_alert.what`). In Contacts: "Website form from
  [name]", opening their existing page; no second contact, no change of
  stage, the answers join their story. Waiting card: the alert shows
  the answers; the card stays. Neither can be answered "Not a lead".
- **The add-on sends only the forms chosen on its settings page**, and
  none until a choice is saved. The Contact form's "I'm interested in"
  answer sets the kind (`kindFromInterest`), with no AI.
- **Only `capture.ts` makes a contact here**, through `addContactIn`, at
  the stage New, with the source written at that moment (rule 6). A test
  holds this.
- **Only mail arriving from switch-on is looked at**, never further
  back. The worker's `LEAD_CAPTURE=on` (set by hand in Render) turns the
  Spotter on; the moment is kept per workspace (`lead_capture_since`).
  Each message is handed over once (`mail_message.lead_seen`).
- **The Lead Spotter** uses the cheap model through `withAiBudget`.
  Mailings, machines and her own addresses never reach it. Everything it
  returns is held to the words of the message (`holdToTheMessage`). Not
  sure is shown, marked "Not sure". At the limit, looks pause and say so.
- **Nothing is sent and no reply is drafted** (that is Build 8). Mail is
  read, never changed. Mail text is read for the AI and never kept.
- **"Not a lead" never deletes** (Eric, Nov 28, 2026). It moves the
  person to the not-active stage "Not a lead" and keeps the sender's address
  as the lesson (`ws.lead_lesson`, her workspace only). Moving them back
  takes the lesson away. Delete for good is Build 22.
- **The website door** (`/api/forms/fluent`) answers without a sign-in
  (Eric, Nov 28, 2026) and proves itself with the site's private key: the
  workspace, the time and a signature of the message. It is on the short
  list in `app/test/guard.test.ts`. The submission is stored inside the
  wall; the job holds its id only.
- **The add-on key** is the written exception to rule 7: shown once,
  replaceable from Settings, never shown again or logged. Stored sealed
  with `CONNECTION_KEY`. Only the agent makes or removes it.
- **The add-on works on the server only**, after Fluent Forms has saved
  a submission, and puts nothing into any page. Her form pages are
  cached by Cloudways' Varnish: it must never depend on anything that
  expires inside a cached page. `app/test/addon.test.ts` holds it to
  that and to "only sends"; `shared/test/addon.test.ts` runs its real
  code (needs PHP on this Mac) against SunnyDay's door.
- **A notice email** is recognised by who sent it (the site's domain or
  one of her own addresses) and its subject, and counts only when its
  text is laid out as a form's questions with an Email or Phone question
  (`readNoticeAnswers`). Her own notes, replies and forwards are never
  read as one.
- **A real notice goes from her own address to her own address** (the
  site's mail plugin sends as her; Eric, Nov 28, 2026). So from one of
  her own addresses it counts only with two of a notice's three signs:
  the subject's shape, an opening sentence, and "Sent from:" with the
  page. What follows "Sent from:" (the template's footer) is never an
  answer. One notice held twice (inbox and sent, or both mailboxes) is
  one submission: the same answers within twenty minutes
  (`sameAsAnother`). Mail from the site that cannot be read as a form goes to
  the Lead Spotter, marked "Not sure". Matched to the real wording of
  the first tester's four forms (Fluent Forms 6.2.17, given by Eric,
  Nov 28, 2026), kept in `shared/test/fixtures/fluent-notices.ts`. The
  two doors may name one form differently ("Contact", "Website
  message"): they are matched by the kind of form.
- **The add-on never keeps a visitor waiting**: one 3-second try in the
  visitor's request, none for two minutes after a failed one, and the
  waiting list is worked through only by the site's timer and the
  settings page. It asks Fluent Forms for a form's fields exactly as
  Fluent Forms asks itself (`getEntryInputs`, `['admin_label','raw']`).
- **Times**: the add-on within a minute; email and notice-email leads
  about 6 minutes (mail is read every 5).
- **Tables** (`ws`, behind the wall): `site_connection`,
  `form_submission`, `lead_alert`, `lead_check`, `lead_lesson`; and
  `mail_message.bulk` and `lead_seen`.

## The SunnyDay Guide, first version (Build 5b)

- **Where it lives**: `agents/guide/` (`job.md` is the text the AI is
  given, `may-read.md`, `examples.md`), `shared/src/guide/` (`rules.ts`
  browser-safe, `questions.ts`), the Guide's question in
  `shared/src/ai/claude.ts`, `app/src/guide/`, `app/src/support/`.
- **It answers from `docs/help/` only.** The pages and `agents/guide/`
  are packed into the server at build (`help.server.ts`,
  `import.meta.glob`), never sent to the browser. The whole folder goes
  with every question; there is no search step to pick the wrong pages.
- **What the AI is handed**: her question, the name of the screen she is
  on, the help folder. `GuideInput` has no place for anything of hers,
  and the address is reduced to its shape (`whereIs`), so which person's
  page it was never leaves the browser. Tests hold both, and hold the
  Guide's files to a short list of what they may bring in.
- **It only proposes.** `holdToTheHelp` decides: an answer stands only if
  it names a real help page (never the index), has a step, and every
  **bold** button name in it is, word for word, a name that page or its
  screen's page puts in bold. Otherwise: "I don't have an answer for
  that yet". The plain words between button names are not checked by
  code; they rest on `agents/guide/job.md` and on reading real answers.
  That sentence, "That isn't available yet" and the no-advice sentence
  are the app's own words, never the AI's.
- **A name the Guide may say must be bold on the help page.** That
  includes a choice inside a box: every stage name is bold on
  `tasks/move-a-stage.md`, and a test holds the page to the app's own
  list of stages. Learned Nov 28, 2026: "Choose **Under contract**" was
  a right answer the check threw out, because the page had the stage
  names in plain text.
- **"What is this?" on a screen with nothing built** is answered by the
  app itself (`answerWithoutAsking`): "That isn't available yet", with
  no AI call. Every other question goes to the help pages.
- **The screen she is on never decides whether a how-to is answered.**
  Learned Nov 28, 2026: a line in `job.md` saying an unbuilt screen is
  "not available, whatever is asked" made the AI refuse "How do I
  connect my Gmail?" from Today. The job, the examples and the line the
  AI is given about where she is (`guidePrompt`) now all say the
  opposite, and the try list asks a how-to from every unbuilt screen.
- **The Guide never says him or her** about a contact, and opens with
  "I can show you how to search." only when asked to find her own data.
  These two rest on `agents/guide/job.md`; `npm run guide:try` marks a
  reply that breaks either (`shared/src/guide/try-set.ts`).
- **It never acts.** "Take me there" opens the screen named in the help
  page's own header, only if that screen has a screen page, and taps
  nothing. One question at a time per workspace.
- **Its own allowance** (`withGuideAllowance`, $2 a month a workspace,
  not hers to set). Spending by the agent `guide` is not counted in
  `aiBudget`, so the monthly limit, even $0, never switches off help.
- **The app holds `ANTHROPIC_API_KEY` too**, for the Guide and nothing
  else, because she is waiting for the answer. Empty: Help says it is
  not switched on. Each question stands alone; none is sent with another.
- **Nothing is kept** but a question she chose to send: "Send to
  support", or No under "Did this help?" (`ws.guide_question`: the
  question, the screen, the reason, the date). The conversation lives in
  the open panel only; Close clears it. Her words are never logged.
- **The support page** is the one named exception beside rule 1.
  `SUPPORT_EMAIL` empty means nobody can open it.
- **Real answers are tried with `npm run guide:try`**, by a person: it
  spends a few cents, so no test ever runs it.
- Not in this build (Build 21): the guided setup, questions about her
  own workspace, "why did this happen?", the release check, the weekly
  email of unanswered questions.

## Notes, Today and the morning email (Build 6)

- **Where it lives**: `shared/src/notes/` (`rules.ts` browser-safe,
  `who.ts` who a note is about, `store.ts`, `sort.ts` the Note Sorter's
  turn, `file.ts` her Yes and No, `try-set.ts`), `shared/src/today/`
  (`rules.ts` browser-safe, `list.ts`, `zone.ts`), `shared/src/morning/`
  (`settings.ts`, `letter.ts`, `send.ts`), `agents/note-sorter/`,
  `app/src/notes/`, `app/src/today/`, the morning card in
  `app/src/settings/`.
- **Nothing from a note is saved until she says Yes.** Only `file.ts`
  writes from a note onto a person's page, and only on her tap. Each
  saved detail keeps its source (`detail_source`, `from: 'note'`), shown
  as "from your note on" and the date; the approved words join that
  person's story, one line per note. A No is saved nowhere. Words are
  added to a part, never put in its place (a date or an address is).
- **The Note Sorter only proposes.** `holdToTheNote` keeps a fact only
  if every word with a meaning of its own is in her note, its person is
  one it was shown, and any number, date, address or name is in the
  note (a date only when written together in one place; a phone or an
  email whole; a "not" she said never dropped; no "had" for "has"). One
  fact failing throws the whole answer away: she places the note by
  hand, never a guess. It is strict on purpose: a right answer worded
  too freely is thrown away too. Its job text is `NOTE_SORTER_BRIEF` in
  `shared/src/ai/claude.ts`; `agents/note-sorter/job.md` holds the same
  words and a test keeps them the same.
- **What the Sorter is shown**: her note, the day, the names of people
  the note seems to mention (found by code, numbered), and the list of
  parts. No mail, nothing else from a page, no ids.
- **The nickname** (Eric, Dec 2, 2026): `who.ts` may match by it. Where
  her note uses one, the Sorter's copy has the full name in its place
  (one pass, longest first). A one-word nickname written all in small
  letters could be an everyday word ("a red door"); code cannot tell,
  so that note is not shown to the AI at all (`keepFromAi`) and she
  places it by hand. So the nickname is never sent to the AI.
- **A helper can add a note. Only the agent** says Yes, No or Change,
  taps Done, or changes the morning email. Checked on the server.
- **`NOTE_SORTER=on`** (worker, by hand) lets the Sorter run. Off, with
  no key, or at the monthly limit: the note is saved, waits and says
  why, and "File it myself" places it with no AI. `npm run notes:try`
  puts made-up notes to the real AI; it runs on hers only on Eric's word.
- **One list** (`todayList`): new lead alerts, "Wrote to you", notes to
  file, the Build my list count. The Today screen and the morning email
  are both made from it. No AI is in it, so both work at the limit.
  The Today screen alone adds the first words of each waiting note
  (`shownNotes`, about eight words), so she can tell one note from
  another (Eric, Dec 3, 2026). The morning email never does: it is
  given `todayList` only, which holds no word of any note.
- **"Wrote to you"**: clients and leads only (business contacts left
  out; looked at again at Build 10), not put away, not "Not a lead",
  who emailed in the last 7 days with no email from her since and no
  Done since. Mailings never count. Never called waiting, unanswered or
  ignored anywhere (a test holds the screens and the email to that).
  Done changes nothing in a mailbox.
- **The morning email is system mail** (the sentence beside rule 3).
  `send.ts` is the only file that hands mail to Amazon SES, and its
  address comes from one place: `agentAddress` (the agent's sign-in
  address, while she is invited). The subject holds counts only. The
  body holds Today's list as names, the kind of lead and days: full
  names, never a nickname, never the words of a message or a note, and
  not the line on what a lead wants (that can be their own words). The
  day is taken under a lock and marked sent before the email is handed
  over, so of two runs one sends, and a worker that stops half-way
  never sends twice. If the sender refuses, the day is handed back and
  tried again. Known and accepted: if Amazon takes the email but its
  answer is lost, the retry can send that day a second time.
- **When it goes**: once a minute the worker asks, per workspace, what
  her own clock says now (`localNow`, `morningDue`). Never worked out
  ahead, so the clock changes need no special care. One row per
  workspace per day (`ws.morning_sent`) means a day sends once. Up to
  three hours late if the worker was down; later, the day is skipped.
- **Her choices** are settings of her workspace: the time (quarter
  hours, 7:00 AM to start), seven days (all ticked to start), the
  switch, and her time zone (learned once from the agent's own device,
  then changed only in Settings). No day ticked is switched off, and
  the screen says so.
- **The sender**: Amazon SES, region from `SES_REGION` only (none in
  the code), SunnyDay's own configuration set and key (the temporary
  exception beside rule 9). `MORNING_EMAIL=on` (worker, by hand) lets
  it go; the worker tells Settings whether it is ready.
  `MORNING_EMAIL_ONLY_TO` (worker, by hand, Eric, Dec 2, 2026) says who
  it may go to, in so many words: one sign-in address (only that agent,
  for testing; everyone else's Settings says not switched on yet), the
  word `everyone`, or empty, which means nobody. So a forgotten or
  misspelt setting sends nothing. It only narrows: it is never where
  mail is sent. The worker's first log lines say which it is.
  `everyone` is Eric's decision.
- **Tables** (`ws`, behind the wall): `note`, `note_fact`,
  `today_done`, `morning_sent`.

## Screens

Nine, in this order: Today, Approvals, Contacts, Deals, Notes, Money,
Website, Agents, Settings. The list is `app/src/frame/screens.ts`; a test
holds it to the route files. A screen not yet built says honestly what is
coming. Built so far: Today, Contacts, Notes, Settings. Every screen has
Note and Add at the top, and Help at the foot. No technical words on any screen, no exclamation marks, no
badges or unread counts. Every screen works at phone width, light and dark.
Semantic color tokens only. A client's nickname is internal: it never
appears in anything a client could see.

## Hosting (Render)

Its own Render workspace, "SunnyDay" (never the one holding Oomph Engine
and PlainSend): web service `sunnyday-app` database `sunnyday-db`
(Postgres 16) and, from Build 2, background worker `sunnyday-worker`, Oregon. Answers at `app.sunnydaycrm.com` (DNS at
Cloudflare, a DNS-only CNAME to `sunnyday-app.onrender.com`). Health check
`/healthz`. Live since Nov 17, 2026.

Known and harmless: at startup the sign-in library may warn that its
secret "appears low-entropy". `SIGNIN_SECRET` is Render's generated value;
the library's guess counts distinct characters and misjudges it. Leave it.

## Commands (run in the repo's top folder)

```
npm install          # once
npm run build        # builds shared, app, worker
npm test             # needs a local Postgres; see README
npm run typecheck
npm run db:generate  # after changing shared/src/db/schema
npm run invite -- someone@example.com
npm run uninvite -- someone@example.com   # takes it away and signs them out
npm run duplicates   # counts people in Contacts more than once; numbers only, changes nothing
npm run guide:try    # asks the Guide its try list with the real AI; needs ANTHROPIC_API_KEY for that run; a few cents
npm run notes:try    # puts made-up notes to the Note Sorter with the real AI; needs ANTHROPIC_API_KEY for that run; a few cents
npm run guide:try    # asks the Guide a set of questions with the real AI; spends a few cents, needs ANTHROPIC_API_KEY for that run
npm run remove-test-leads -- "Test Buyer"   # after trying a tester's add-on: counts those test leads; removes them only with --yes --workspace N before the names; --email for a test lead made by a test email
```

## The build routine

Brief (Eric approves) → task plan in `docs/plans/` → build on a branch,
tests first → self-check and a fresh reviewer → show Eric (he approves) →
deploy on his go-ahead → help pages and the tracker in the Build Plan.

Git: small commits, plain messages. Work on a branch; Eric says when it
goes to `main`. A push to `main` deploys. Settings that turn something on
are set by hand in Render, never in `render.yaml`.

## Don't

- Don't put a secret in the repo, a screen, a log or a chat.
- Don't read or write a `ws` table outside `inWorkspace`.
- Don't add a paid service without Eric's approval of the cost.
- Don't touch anything belonging to Oomph Engine or PlainSend.

<!-- BEGIN help library (added by the help-folder branch, Nov 28, 2026; keep as one section) -->
## The help library (`docs/help/`)

**Standing rule (Eric, Nov 28, 2026): a build is not ticked until its
screen page and task pages are written or updated in `docs/help/` and
the index is current.**

The pages a new user learns from, and the only source the in-app
SunnyDay Guide (Build 5b) answers from.

- `README.md` is the index: every page, one line each, by screen, and
  the screens that have no help yet. `getting-started.md` is the first
  day. `screens/` has one page per screen that exists today; `tasks/`
  one page per task, linked from its screen page.
- Every page has the same header (title, screen, kind, build, updated)
  and the same five headings, in this order: What this is for, How to,
  Common questions, If something goes wrong, Related.
- Plain language, written to "you", phone first. One page, one topic;
  each page stands alone. Button names match the app exactly.
- Only what is true today. No "coming soon" pages, nothing planned,
  nothing guessed. A screen with nothing built is listed in the index
  as having no help yet.
- Never a real person's name, address or email; made-up examples only.
<!-- END help library -->
