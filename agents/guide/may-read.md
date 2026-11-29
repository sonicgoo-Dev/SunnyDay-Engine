# What the SunnyDay Guide may read

The Guide is given three things with each question, and nothing else.

1. **Her question**, as she typed or spoke it.
2. **Where she is**: the name of the screen she has open, such as
   Contacts, and whether it is a person's page, the Add someone page or
   the Build my list page. Never which person.
3. **The help folder**, `docs/help/`: the index, getting started, the
   screen pages and the task pages. These are packed into the app when
   it is built, so a build's new help pages are known the day it ships.

## What it may never read

- Her contacts, leads, households, notes or stories.
- Her mail, in any mailbox.
- Anything in Build my list.
- Anything a website form sent.
- Any other workspace.

A test holds this (`app/test/guide.test.ts`): the Guide's files may not
bring in any code that reads those things, and what is sent to the AI is
checked to hold none of them.

## What it may write

- What each answer cost, against its own small monthly allowance. This
  is counted apart from the monthly AI spending limit, so reaching that
  limit never switches off help.
- A question she chose to send: only when she taps **Send to support**,
  or **No** under "Did this help?". It keeps the question, the screen
  and the date.

Nothing else is kept. The conversation lives only in the open panel and
is gone when she taps Close.

## What it may do

Nothing but answer. "Take me there" opens a screen; it taps nothing.
