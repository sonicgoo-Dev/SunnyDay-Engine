# Build 5: Lead capture

Status: approved by Eric on Nov 28, 2026. The live copy is
https://claude.ai/artifact/KhwNdDGR1ubux7Sa2j9mBJ. The build starts once
Build 4 is ticked in the tracker; until then only this brief, the task
plan and the notice-email check are done.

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
- Open and "Not a lead" on every alert. "Not a lead" removes the person
  and teaches the filter for her workspace only.
- Someone already in Contacts who writes again is never a new lead; the
  email joins their story.

## Eric's decisions

1. Install the add-on on amyhempelrealty.com: yes.
2. Alerts are in the app only for now. No system email until Build 6.
3. Anyone with a waiting List Builder card is never flagged as a new
   lead; their card stays where it is.
4. Lead capture looks only at mail arriving from switch-on, not back.
5. A lead the Spotter is unsure about is shown, marked "Not sure".
6. Claude Code installs the add-on through Cloudways. It asks Eric for
   access when it needs it and tells him exactly what to do; it never
   asks for a password or key in the chat. Eric pastes the SunnyDay key
   into the add-on himself.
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

## Done when

- A test submission of each of the four forms on the live site appears
  as a lead within a minute, with the form's answers on the contact page.
- A test email from a stranger becomes a lead; a supplier newsletter
  does not.
- With the add-on off, a submission still becomes a lead from its notice
  email, once only.
- An email from someone with a waiting List Builder card raises no alert.
- After "Not a lead", the next email from that sender raises no alert.

## Rules it keeps

Mail is read and never changed. Nothing is sent to anyone and no reply
is drafted (that is Build 8). One agent's leads and filter lessons are
never visible to another. The Lead Spotter runs on made-up mail first,
then on the first tester's real mail only with Eric's go-ahead. A thread
with no written reply is never called unanswered. No new paid service.

## Not in this build

Drafted replies, the morning email and Today, follow-up reminders,
Outlook mailboxes, form plugins other than Fluent Forms.
