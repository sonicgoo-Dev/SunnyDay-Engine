# Your website and the SunnyDay add-on

The SunnyDay add-on is a small plugin for a WordPress site that uses
**Fluent Forms**. Each time a visitor fills in a form, it sends the
answers to SunnyDay, where they become a new lead.

## What it does, and never does

**It does:**

- Send each form's answers, the form's name and the page it was on, over
  a secure connection.
- Prove it is your site, with a private key from your SunnyDay Settings.
- Keep a form and try again, for up to a day, if SunnyDay cannot be
  reached. Your visitor is never kept waiting while it does.
- Leave out anything your site's own spam check has marked as spam.
- Show one page in your site's admin: **Settings**, then **SunnyDay
  Leads**. It says connected or not, and when it last sent.

**It never:**

- Changes a page, a form or a setting on your site.
- Reads or tracks your visitors.
- Publishes or schedules anything.
- Lets SunnyDay reach into your site. The add-on only sends.

Turning it off leaves your forms, and the notice emails they send you,
working exactly as before.

## Installing it

The add-on comes as one file, `sunnyday-leads` followed by its version
number, ending in `.zip`. You put it on your site from WordPress itself.
Nobody needs access to your web host, and no password is shared.

1. Sign in to your website's WordPress admin.
2. In the left menu, click **Plugins**, then **Add New Plugin**.
3. At the top, click **Upload Plugin**, then **Choose File**, and pick
   the add-on's file.
4. Click **Install Now**, then **Activate Plugin**.

**Settings** in the left menu now has a **SunnyDay Leads** entry. Until
you connect it, the page says **Not connected** and nothing is sent.

## Connecting it

1. In SunnyDay, open **Settings** and find **Your website**.
2. Tap **Make an add-on key**. The key is shown once. Tap **Copy the key**.
3. On your website, open **Settings**, then **SunnyDay Leads**. Paste the
   key and save.
4. The page should say **Connected**. To check again at any time, click
   **Check the connection**.
5. Under **Which forms to send**, tick the forms that bring you leads and
   tap **Save these forms**. Leave out anything else, such as a
   newsletter sign-up. Nothing is sent until you save this list.

The key is shown only that one time. If you lose it, tap **Make a new
key** in SunnyDay and paste the new one into the add-on. The old key
stops working at once.

## Choosing which forms are sent

Only the forms you tick are sent to SunnyDay. The first time, the page
ticks its best guess for you: check it, then save. You can change the
list at any time. A form you add to your site later is not sent until
you tick it.

## What the page shows

- **Status** says **Connected** when SunnyDay has accepted your key.
- **Forms sent** lists the forms you ticked.
- **Last sent** is the last time SunnyDay accepted anything from the
  add-on. A connection check counts too, so a time here does not always
  mean a visitor filled in a form.

## If your site uses a page cache

Many hosts keep a saved copy of each page so it loads quickly (Cloudways,
SiteGround, WP Engine and others, and many caching plugins). A visitor
may be looking at a copy of your form page that is hours or days old.

- **The add-on does not mind.** It puts nothing into your pages. It
  works after a form has been saved, so an old copy of the page makes no
  difference to it.
- **Fluent Forms itself can mind.** Its **Token Based Spam Protection**
  setting needs a fresh code in the page. On a saved copy that code is
  stale, and every visitor is turned away with "Suspicious activity
  detected. Form submission blocked." If your form pages are cached,
  leave that setting **off** and keep **Honeypot** on.
- **After changing a form**, clear the page cache, so visitors get the
  new copy.

If no leads arrive from your website, fill in one of your own forms
first. If the form itself refuses you, the cache is the place to look.

## Disconnecting

In SunnyDay, **Settings**, **Your website**, **Disconnect**. The add-on
can no longer send. Leads you already have are untouched.
