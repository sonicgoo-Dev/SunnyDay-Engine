# Build 5: Lead capture

Status: approved by Eric on Nov 28, 2026. The live copy is
https://claude.ai/artifact/KhwNdDGR1ubux7Sa2j9mBJ. Build 4 was ticked on
Nov 28, 2026, so the build has started.

Changed by Eric on Nov 28, 2026, after the task plan: the "Done when"
times (the add-on within a minute, email about 6 minutes), and what
"Not a lead" does (it closes, it does not delete). The notice-email
check is answered. See "Notes from the check" at the end.

## What gets built

A lead arrives by three doors and lands on the Leads tab marked New,
with its source recorded at capture.

1. **Email, both mailboxes.** New mail from someone not in Contacts is
   read by a Lead Spotter on the cheap model. A real inquiry becomes a
   lead. Newsletters, suppliers, other agents and automatic mail do not.
2. **Website form.** A SunnyDay add-on for WordPress sends each Fluent
   Forms submission the moment it happens, with every answer, the form
   name and the page.
3. **Form notice email.** The safety net when the add-on is down. The
   same submission is never counted twice.

Four kinds of lead: buyer, seller, relocating (where from, when),
home-value request (address, timeframe). Her forms: Contact, Home value
request, Relocation inquiry, Buyer inquiry. The Contact form becomes
whichever kind its message fits, or a plain lead.

## What she sees

- A "New lead" alert at the top of Contacts and on the Leads tab: name,
  kind, one line on what they want, where it came from.
- Open and "Not a lead" on every alert. "Not a lead" does not delete the
  person. It moves them to the closed stage "Not a lead" from the Master
  Plan: gone from the Leads tab, kept, and recoverable if she tapped by
  mistake. The sender's address is kept as the lesson, and the lesson
  teaches the filter for her workspace only. Delete for good stays in
  Build 22.
- Someone already in Contacts who writes again is never a new lead; the
  email joins their story.
- A website form from someone already known is always told to her
  (Eric, Nov 28, 2026):
  - From someone already in Contacts: an alert that says "Website form
    from [name]" and opens their existing page. No second contact is
    made and their stage never moves backward. The form's answers join
    their story.
  - From someone with a waiting List Builder card: an alert that shows
    the form's answers straight away. Their card stays where it is.
- The add-on sends only the forms chosen on its settings page (Eric,
  Nov 28, 2026). On amyhempelrealty.com those are forms 3 to 6: Contact,
  Home value request, Relocation inquiry, Buyer inquiry. Form 1 (a demo)
  and form 2 (a newsletter sign-up) are not lead forms.
- The Contact form's "I'm interested in" answer sets the kind of lead:
  Buying is a buyer, Selling a seller, Relocating relocating, Something
  else a plain lead.

## Eric's decisions

1. Install the add-on on amyhempelrealty.com: yes.
2. Alerts are in the app only for now. No system email until Build 6.
3. Anyone with a waiting List Builder card is never flagged as a new
   lead; their card stays where it is.
4. Lead capture looks only at mail arriving from switch-on, not back.
5. A lead the Spotter is unsure about is shown, marked "Not sure".
6. Eric installs the add-on through the WordPress Plugins screen
   (Plugins, Add New Plugin, Upload Plugin), with click-by-click steps
   from Claude Code (changed Nov 28, 2026; it was to be through
   Cloudways). Claude Code is given no access to the site or its
   server, and never asks for a password or key in the chat. Eric makes
   the SunnyDay key in Settings, pastes it into the add-on himself, and
   ticks the forms to send.
7. Eric submits the four test forms on the live site, using a name that
   starts with "Test". Claude Code removes the test leads from SunnyDay
   afterwards and tells him how to clear the test entries from Fluent
   Forms.

## The add-on

**Does:** send each submission over a secure connection, prove it is her
site with a private key from her SunnyDay Settings, retry if SunnyDay is
briefly down, show one settings page (connected or not, last sent).

**Never:** change pages, forms or settings, read or track visitors,
publish or schedule anything, or let SunnyDay call the site.
Deactivating it leaves her forms and notice emails working as before.

## Check first

The site moved from SiteGround to Cloudways on Nov 22, 2026. Before
building, find out whether the four forms' notice emails still arrive in
her Google mailbox since the move, and tell Eric what is found.

**Answered Nov 28, 2026:** yes. Eric submitted a test Relocation form on
the live site and its notice arrived in her Google Inbox, not Spam.

## Done when

- A test submission of each of the four forms on the live site appears
  as a lead within a minute through the add-on, with the form's answers
  on the contact page.
- A test email from a stranger becomes a lead, within about 6 minutes; a
  supplier newsletter does not.
- With the add-on off, a submission still becomes a lead from its notice
  email, within about 6 minutes, once only.
- An email from someone with a waiting List Builder card raises no alert.
- A website form from someone already in Contacts raises "Website form
  from [name]", opens their existing page, and makes no second contact.
- A website form from someone with a waiting List Builder card raises an
  alert showing the answers; the card is untouched.
- After "Not a lead", the next email from that sender raises no alert,
  and the person is still there under the closed stage "Not a lead".

## Rules it keeps

Mail is read and never changed. Nothing is sent to anyone and no reply
is drafted (that is Build 8). One agent's leads and filter lessons are
never visible to another. The Lead Spotter runs on made-up mail first,
then on the first tester's real mail only with Eric's go-ahead. A thread
with no written reply is never called unanswered. No new paid service.

## Not in this build

Drafted replies, the morning email and Today, follow-up reminders,
Outlook mailboxes, form plugins other than Fluent Forms.

## Notes from the check (Eric, Nov 28, 2026)

- **The forms had been broken since the move.** Every form on
  amyhempelrealty.com had been rejecting visitors with "Suspicious
  activity detected. Form submission blocked" since the Cloudways move
  on Nov 22. Cause: Cloudways' Varnish cache was serving a six-day-old
  page, and Fluent Forms' Token Based Spam Protection needs a fresh code
  in the page.
- **Fixed Nov 28:** Varnish cache purged, Token Based Spam Protection
  switched off, Honeypot Security left on.
- **Pages with forms are cached by Varnish.** The add-on must not depend
  on anything that expires inside a cached page (no nonce or token baked
  into the HTML). The build has a test for this.
- **The site sends mail through the FluentSMTP plugin.**
- **Other testers' sites may sit behind a page cache too.** The add-on's
  help page says so.

## Decisions on the task plan (Eric, Nov 28, 2026)

1. The add-on door is within a minute. Email and notice-email leads may
   take about 6 minutes.
2. The website door needs no sign-in and proves itself with the site's
   private key.
3. A written exception to rule 7: the add-on key is shown once so Eric
   can copy it, can be replaced at any time from Settings, and is never
   shown again or written to a log.
4. "Not a lead" does not delete. It moves the person to the closed stage
   "Not a lead"; the sender's address is kept as the lesson.
