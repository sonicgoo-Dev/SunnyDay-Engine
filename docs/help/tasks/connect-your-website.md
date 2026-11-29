---
title: Connect your website
screen: Settings
kind: task
build: 5
updated: 2026-11-28
---

# Connect your website

## What this is for

The SunnyDay add-on is a small plugin for a WordPress website that uses
**Fluent Forms**. Each time a visitor fills in a form, it sends the
answers to SunnyDay, where they become a new lead. You put the add-on
on your website, then connect the two with a key made in SunnyDay's
Settings.

## How to

**Put the add-on on your website**

The add-on comes as one file. Its name starts with `sunnyday-leads` and
ends in `.zip`.

1. Sign in to your website's WordPress admin.
2. In the left menu, click **Plugins**, then **Add New Plugin**.
3. At the top, click **Upload Plugin**, then **Choose File**, and pick the add-on's file.
4. Click **Install Now**, then **Activate Plugin**.

**Settings** in the left menu now has a **SunnyDay Leads** entry. Until
you connect it, the page says **Not connected** and nothing is sent.

**Make the key in SunnyDay**

1. Tap **Menu** at the top right, then **Settings**.
2. Scroll to **Your website**.
3. Tap **Make an add-on key**.
4. The key is shown once. Tap **Copy the key**.

**Paste it into your website**

1. Sign in to your website's WordPress admin.
2. Open **Settings**, then **SunnyDay Leads**.
3. Under **Your SunnyDay key**, paste the key into the box.
4. Tap **Save the key**.

The page says "Connected. SunnyDay accepted the key." To check again at
any time, tap **Check the connection**.

**Choose which forms are sent**

1. On the same **SunnyDay Leads** page, find **Which forms to send**.
2. Tick the forms that bring you leads. Leave out anything else, such as a newsletter sign-up.
3. Tap **Save these forms**.

Nothing is sent until you save this list.

**Finish in SunnyDay**

1. Go back to SunnyDay and tap **I have pasted it**.

**Replace a lost key**

1. In SunnyDay, tap **Menu**, then **Settings**, and scroll to **Your website**.
2. Tap **Make a new key**, then **Make a new key** again to confirm.
3. Tap **Copy the key**.
4. On your website, open **Settings**, then **SunnyDay Leads**.
5. Paste it into the box and tap **Save the new key**.

The old key stops working at once.

**Disconnect**

1. In SunnyDay, tap **Menu**, then **Settings**, and scroll to **Your website**.
2. Tap **Disconnect**, then **Disconnect** again to confirm.

The add-on can no longer send. Leads you already have are untouched.

## Common questions

### What does the add-on do?

- It sends each form's answers, the form's name and the page it was on,
  over a secure connection.
- It proves it is your site, with the key from your SunnyDay Settings.
- If SunnyDay cannot be reached, it keeps the form and tries again for
  up to a day. Your visitor is never kept waiting.
- It leaves out anything your site's own spam check has marked as spam.

### Does anyone need access to my web host to install it?

No. You install it from WordPress itself, under **Plugins**. Nobody
needs access to your web host, and no password is shared.

### What does the SunnyDay Leads page on my website show?

- **Status** says **Connected** when SunnyDay has accepted your key.
- **Forms sent** lists the forms you ticked.
- **Last sent** is the last time SunnyDay accepted anything from the
  add-on. A connection check counts too, so a time here does not always
  mean a visitor filled in a form.

### Which forms are sent?

Only the forms you ticked under **Which forms to send**. The first time,
the page ticks its best guess for you: check it, then save. You can
change the list at any time. A form you add to your site later is not
sent until you tick it.

### What does it never do?

- Change a page, a form or a setting on your site.
- Read or track your visitors.
- Publish or schedule anything.
- Let SunnyDay reach into your site. The add-on only sends.

### Do my forms still work if I turn it off or disconnect?

Yes. Your forms, and the notice emails they send you, work exactly as before.

### How do I know it is working?

In SunnyDay's Settings, **Your website** shows your site's address and a
line such as "Last form received today at 3:10 PM". On your website, the
**SunnyDay Leads** page says **Connected** and when it last sent.

### Can I see the key again?

No. It is shown only once. If you lose it, make a new one.

### Is this the Website screen in the menu?

No. The **Website** screen says **Coming soon**. Connecting your forms
is done in **Settings**.

### What if my site keeps saved copies of pages to load faster?

Many hosts do this, and it is called a page cache. The add-on does not
mind: it puts nothing into your pages and works after a form has been
saved. Fluent Forms itself can mind. Its **Token Based Spam Protection**
setting needs a fresh code in the page. On a saved copy that code is
stale, and every visitor is turned away with "Suspicious activity
detected. Form submission blocked." If your form pages are cached, leave
that setting **off** and keep **Honeypot** on. After changing a form,
clear the page cache so visitors get the new copy.

## If something goes wrong

On your website's **SunnyDay Leads** page:

- **"That does not look like a SunnyDay key."** Only part of the key was
  pasted. Copy it again in SunnyDay and paste the whole of it.
- **"SunnyDay did not accept this key."** The key was replaced or your
  website was disconnected. Make a new key in SunnyDay and paste it in.
- **"This website's clock is wrong by several minutes."** Ask your web
  host to correct the server's time. A new key will not help.
- **"SunnyDay could not be reached just now. The key is saved."** Wait a
  few minutes and tap **Check the connection**.
- **"Fluent Forms does not seem to be active on this site."** The add-on
  sends Fluent Forms submissions only. Switch Fluent Forms on.
- **"Not reaching SunnyDay just now. Submissions are being kept and
  tried again."** Nothing is lost. Forms are sent when the connection returns.

In SunnyDay's **Settings**:

- **"A key has been made. Waiting to hear from the add-on."** The key
  has not been pasted into your website yet, or not saved there.
- **"No form has arrived yet."** On your website's **SunnyDay Leads**
  page, check that the form is ticked under **Which forms to send** and
  that you tapped **Save these forms**. Then fill in one of your own
  forms to try it. If the form itself refuses you, look at the page
  cache question above.
- **"The key was not made. Please try again."** Tap **Make an add-on
  key** again.
- **"Copying did not work here. Select the key and copy it by hand."**
  Press and hold on the key, select all of it, and copy.
- **"Website connections are being switched on. Check back shortly."**
  There is nothing for you to do. Try again later.
- **There is no "Make an add-on key" button.** You are signed in as a
  helper. Only the agent who owns the workspace can make the key.

## Related

- [The Settings screen](../screens/settings.md)
- [New lead alerts and "Not a lead"](new-lead-alerts.md)
- [The Contacts screen](../screens/contacts.md)
