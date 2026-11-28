=== SunnyDay Leads ===
Requires at least: 6.0
Requires PHP: 7.4
Stable tag: 1.0.0
License: GPL-2.0-or-later

Sends each Fluent Forms submission to your SunnyDay CRM the moment it happens.

== What it does ==

* After Fluent Forms has saved a submission, sends its answers, the form's name and the page to SunnyDay over a secure connection.
* Proves it is your site with a private key from SunnyDay's Settings.
* If SunnyDay cannot be reached, keeps the submission and tries again for up to a day.
* Shows one settings page: Settings, then SunnyDay Leads.

== What it never does ==

* Changes a page, a form or a setting.
* Reads or tracks visitors, or puts anything into a page a visitor sees.
* Publishes or schedules anything.
* Lets SunnyDay call your site.

Deactivating it leaves your forms and their notice emails working as before.

== Page caches ==

The add-on works on the server after a form has been saved, and puts nothing into your pages. A cached copy of a form page, however old, makes no difference to it.
