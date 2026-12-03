# Build 6: setting up Amazon SES for the morning email

For Eric. Prepared Dec 2, 2026 from Amazon's own documentation
(docs.aws.amazon.com/ses/latest/dg/), read that day. No key is ever
pasted into a chat, a file or this repo: keys go from Amazon straight
into Render and your password manager.

## What was found

**sunnydaycrm.com today** (public records, looked up Dec 2, 2026): the
name servers are Cloudflare's, `app` points at Render, and there is
nothing else. No SPF record, no DMARC record, no mail records at all.
A clean start: nothing to untangle.

**A new domain in an account that already has production access**

- Production access belongs to the account, per Amazon region, not to
  a domain. A new domain can send as soon as it is verified, with no
  new request, **in the region that already has production access**.
  In any other region the account is back in the "sandbox" (it could
  only send to addresses you verify one by one).
- Verifying a domain is done by DKIM alone now: three CNAME records.
  There is no separate verification record any more.
- A custom MAIL FROM (two more records) lets the email pass SPF under
  your own domain as well as DKIM. Worth doing; it is free.

**What you should know for decision 4.** Using the existing account
keeps the key, the sending domain and the settings separate, as you
decided. But three things in Amazon are shared by everything in one
account and region, and no setting separates them fully:

1. **Reputation.** Amazon counts bounces and complaints for the whole
   account. If Oomph Engine's or PlainSend's sending ever got the
   account put under review or paused, SunnyDay's morning email would
   stop too. And the other way round, though one email a day to ten
   agents who asked for it is very unlikely to cause that.
2. **The daily sending allowance** is one number for the account.
3. **The "do not send" list** (Amazon's suppression list) is one list
   for the account: an address that bounced for one product is skipped
   for all.

**Decided (Eric, Dec 2, 2026):** the existing account is kept for now,
as a temporary exception to rule 9, with SunnyDay's own verified
domain, its own configuration set and a key that can send only from
sunnydaycrm.com. SunnyDay moves to its own Amazon account before Gate
B (it is in the Build Plan's "Still needed" table). Step 1 below is
still the check that the account is in good standing today.

## What I recommend

- **Sender address:** `SunnyDay <today@sunnydaycrm.com>`
- **Verify the whole domain** `sunnydaycrm.com` (not one address).
- **MAIL FROM subdomain:** `bounce.sunnydaycrm.com` (used for nothing
  else, as Amazon requires).
- **Configuration set:** `sunnyday-system-mail`, used by nothing else.
- **Region:** the one where your account already has production
  access, which you find in step 1. SunnyDay reads it only from the
  `SES_REGION` setting; no region is written into the code. Record 4
  below depends on it. Oregon (`us-west-2`) is used as the worked
  example throughout.

One thing to know: nobody can reply to that address, because
sunnydaycrm.com has no mailbox. A reply would bounce back to the
agent. The email will say to use Help in the app instead. If you want
replies to reach you, say so and I will prepare that separately.

## Step 1: check the account (2 minutes)

1. Sign in to the Amazon (AWS) console.
2. In the search bar at the top, type **SES** and choose **Amazon
   Simple Email Service**.
3. At the top right, beside your name, is the region. Note which one
   is showing.
4. In the left menu, click **Account dashboard**.
5. Success looks like: a green **Production access** line (not
   "Sandbox"), and the account status **Healthy**. If it says Sandbox,
   change the region at the top right until you find the one with
   production access. If it says anything like "under review", stop
   and tell me.

## Step 2: create the configuration set, then the domain

First the configuration set (SunnyDay's own group of sending settings):

1. Left menu: **Configuration**, then **Configuration sets**.
2. Click **Create set**.
3. Configuration set name: `sunnyday-system-mail`
4. Leave everything else as it is. In particular leave **Reputation
   metrics** off (it says "Additional charges apply").
5. Click **Create set**. Success looks like: `sunnyday-system-mail` in
   the list.

Then the domain:

1. Left menu: **Configuration**, then **Identities**.
2. Click **Create identity**.
3. Identity type: **Domain**.
4. Domain: `sunnydaycrm.com`
5. Tick **Assign a default configuration set** and choose
   `sunnyday-system-mail`.
6. Tick **Use a custom MAIL FROM domain**.
   - MAIL FROM domain: `bounce`
   - Behavior on MX failure: **Use default MAIL FROM domain**
   - **Publish DNS records to Route53**: untick it (your DNS is at
     Cloudflare).
7. Under **Verifying your domain**, open **Advanced DKIM settings**:
   - Identity type: **Easy DKIM**
   - DKIM signing key length: **RSA_2048_BIT**
   - **Publish DNS records to Route53**: unticked
   - DKIM signatures: **Enabled**
8. Click **Create identity**.
9. Success looks like: the page for `sunnydaycrm.com` opens, saying
   **Verification pending**. On its **Authentication** tab, under
   **Publish DNS records**, Amazon lists the records. Keep this tab
   open for step 3.

## Step 3: add the records at Cloudflare, one at a time

In Cloudflare: choose **sunnydaycrm.com**, then **DNS**, then
**Records**. For each record click **Add record**, fill it in, **Save**.

**Records 1, 2 and 3 (DKIM).** Amazon shows three CNAME records. Copy
each name and value from Amazon's page with its copy button; never
type them. For each:

- Type: **CNAME**
- Name: the part Amazon shows before `.sunnydaycrm.com` (it ends in
  `._domainkey`)
- Target: the value Amazon shows (it ends in `amazonses.com`)
- Proxy status: **DNS only** (grey cloud). This matters: with the
  orange cloud on, verification fails.

**Record 4 (MAIL FROM, mail server).** This one depends on the region
you found in step 1.

- Type: **MX**
- Name: `bounce`
- Mail server: `feedback-smtp.REGION.amazonses.com`, with your region
  in place of REGION. Worked example, for Oregon:
  `feedback-smtp.us-west-2.amazonses.com`. Amazon shows the exact value
  on the identity's **Authentication** tab; copy it from there.
- Priority: `10`

**Record 5 (MAIL FROM, SPF)**

- Type: **TXT**
- Name: `bounce`
- Content: `v=spf1 include:amazonses.com ~all`

**Record 6 (DMARC)**

- Type: **TXT**
- Name: `_dmarc`
- Content: `v=DMARC1; p=none;`

That is all six. No SPF record is needed on sunnydaycrm.com itself:
SPF is checked on the MAIL FROM name (record 5), and DKIM covers the
address she sees.

About record 6: `p=none` means "check, and deliver as usual". Once one
real morning email shows a pass, I will ask you to change it to
`v=DMARC1; p=quarantine;`, which tells mail services to distrust
anything pretending to be sunnydaycrm.com.

**Success looks like:** back in Amazon, on the identity's page (refresh
it after a few minutes; it can take up to an hour or so), **Identity
status: Verified**, **DKIM configuration: Successful**, and **MAIL FROM
configuration: Successful**. Tell me when it does and I will check the
public records from here.

## Step 4: make SunnyDay's own key

This key can do one thing: send as `today@sunnydaycrm.com`, through
SunnyDay's own configuration set.

1. In the console's search bar, type **IAM** and open it.
2. Left menu: **Users**, then **Create user**.
3. User name: `sunnyday-morning-email`. Leave console access
   unticked. **Next**.
4. Choose **Attach policies directly**, then **Next**, then **Create
   user** (no policy yet).
5. Click the new user, then **Add permissions**, **Create inline
   policy**, then the **JSON** tab. Replace what is there with the
   text below, changing `REGION` to your region (for example
   `us-west-2`) and `ACCOUNT` to your 12-digit account number (top
   right menu of the console):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["ses:SendEmail", "ses:SendRawEmail"],
         "Resource": [
           "arn:aws:ses:REGION:ACCOUNT:identity/sunnydaycrm.com",
           "arn:aws:ses:REGION:ACCOUNT:configuration-set/sunnyday-system-mail"
         ],
         "Condition": {
           "StringEquals": { "ses:FromAddress": "today@sunnydaycrm.com" }
         }
       }
     ]
   }
   ```

6. **Next**, name it `send-morning-email-only`, **Create policy**.
7. On the user's page: **Security credentials** tab, **Create access
   key**, choose **Application running outside AWS**, **Next**,
   **Create access key**.
8. Amazon shows the **Access key** and the **Secret access key** once.
   Save both in your password manager now. Do not paste them here.

## Step 5: the settings for Render (later, when I say the build is ready)

In Render, workspace **SunnyDay**, service **sunnyday-worker**,
**Environment**. Nothing happens until the build is deployed, so these
can wait for the "show Eric" step.

| Name | Value |
| --- | --- |
| `SES_REGION` | the region from step 1, for example `us-west-2` |
| `SES_CONFIGURATION_SET` | `sunnyday-system-mail` |
| `SES_ACCESS_KEY_ID` | the Access key from step 4 |
| `SES_SECRET_ACCESS_KEY` | the Secret access key from step 4 |
| `MORNING_EMAIL_FROM` | `SunnyDay <today@sunnydaycrm.com>` |
| `APP_URL` | `https://app.sunnydaycrm.com` |
| `MORNING_EMAIL_ONLY_TO` | your own sign-in address (step 6). Empty means nobody is sent anything |
| `MORNING_EMAIL` | leave empty; `on` only on your go-ahead |
| `NOTE_SORTER` | leave empty; `on` only on your go-ahead, after the made-up notes |

## Step 6: one real email to you, and to nobody else

`MORNING_EMAIL_ONLY_TO` says who the morning email may go to. It has to
be said in so many words:

- **your own sign-in address**: only you. Everyone else gets nothing, and
  their Settings screen says the morning email is not switched on yet.
- **the word `everyone`**: every agent, each at her own sign-in address.
- **empty** (or misspelt, or put on the wrong service): **nobody**.
  Nothing is sent. So a mistake here can never send to everyone.

Do this in the morning, between 7:00 AM and about 9:00 AM your time, so
your email is still "this morning's" when the worker restarts.

1. Sign in once at `https://app.sunnydaycrm.com` with your own address,
   so you have a workspace of your own. You can leave the **Time** at
   7:00 AM.
2. In Render, workspace **SunnyDay**, service **sunnyday-worker** (not
   sunnyday-app), **Environment**: set `MORNING_EMAIL_ONLY_TO` to that
   same address. Save, and wait for the worker to restart (a few
   minutes).
3. Open the worker's **Logs**. Look for the line that starts
   `[worker] The morning email is switched off`. That is right for now.
4. Set `MORNING_EMAIL` to `on`. Save, and wait for the restart.
5. In **Logs**, look for exactly this:
   `[worker] TESTING: the morning email is limited to one sign-in
   address (MORNING_EMAIL_ONLY_TO), and that address is an agent here.
   Nobody else is sent one.`
   If it says `NO agent here`, the address is misspelt or you have not
   signed in yet: nobody is sent anything; fix it and save again. If it
   says `goes to NOBODY`, the setting is empty or on the wrong service.
6. Within a few minutes of that restart, one email arrives from
   SunnyDay at your address. (It does not wait for the next morning,
   because it is still within three hours of 7:00 AM.) Check it.
7. Tell me what you saw. `MORNING_EMAIL_ONLY_TO` stays as your address
   until you decide otherwise.

**Sending to everyone, later, on your decision only:** change
`MORNING_EMAIL_ONLY_TO` to the word `everyone`. Do it in the afternoon
or evening. If you do it between 7:00 and 10:00 AM, everyone whose time
has passed that morning is sent theirs at once, late.

## Not confirmed from Amazon's pages

- Whether Gmail's rules for bulk senders (one-click unsubscribe) apply
  to one daily email to an account's owner. Amazon's documents only
  point elsewhere. To be safe the email will carry the standard
  unsubscribe header, pointing at her own Settings.
- Whether Amazon recommends separate accounts for separate products.
  It says neither yes nor no.
