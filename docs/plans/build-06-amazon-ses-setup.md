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

If the account's standing is healthy and PlainSend is not a bulk
sender at risk, your choice is fine and is the quickest path. The only
way to share nothing at all is a separate Amazon account for SunnyDay;
it would start in the sandbox and need its own production-access
request (usually about a day). I could not see your account, so step 1
below is the check. Amazon's documents do not say which to prefer.

## What I recommend

- **Sender address:** `SunnyDay <today@sunnydaycrm.com>`
- **Verify the whole domain** `sunnydaycrm.com` (not one address).
- **MAIL FROM subdomain:** `bounce.sunnydaycrm.com` (used for nothing
  else, as Amazon requires).
- **Region:** the one where your account already has production
  access. I expect US West (Oregon), `us-west-2`, the same place as
  Render. **Tell me the region** and I will confirm record 4 below.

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

## Step 2: create the domain in Amazon

1. Left menu: **Configuration**, then **Identities**.
2. Click **Create identity**.
3. Identity type: **Domain**.
4. Domain: `sunnydaycrm.com`
5. Leave **Assign a default configuration set** unticked.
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

**Record 4 (MAIL FROM, mail server)**

- Type: **MX**
- Name: `bounce`
- Mail server: `feedback-smtp.us-west-2.amazonses.com` (if your region
  is not Oregon, copy the value Amazon shows instead)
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

This key can do one thing: send as `today@sunnydaycrm.com`.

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
         "Resource": "arn:aws:ses:REGION:ACCOUNT:identity/sunnydaycrm.com",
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
| `SES_REGION` | your region, for example `us-west-2` |
| `SES_ACCESS_KEY_ID` | the Access key from step 4 |
| `SES_SECRET_ACCESS_KEY` | the Secret access key from step 4 |
| `MORNING_EMAIL_FROM` | `SunnyDay <today@sunnydaycrm.com>` |
| `APP_URL` | `https://app.sunnydaycrm.com` |
| `MORNING_EMAIL` | `on` (only on your go-ahead) |
| `NOTE_SORTER` | `on` (only on your go-ahead, after the made-up notes) |

## Not confirmed from Amazon's pages

- Whether Gmail's rules for bulk senders (one-click unsubscribe) apply
  to one daily email to an account's owner. Amazon's documents only
  point elsewhere. To be safe the email will carry the standard
  unsubscribe header, pointing at her own Settings.
- Whether Amazon recommends separate accounts for separate products.
  It says neither yes nor no.
