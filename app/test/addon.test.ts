// The WordPress add-on, held to its promises by reading its code.
//
// Pages with forms are served from a page cache (Cloudways' Varnish on the
// first tester's site, and likely on other testers' sites). So the add-on
// must not depend on anything that expires inside a cached page: no nonce
// or token baked into a page's HTML, no script, no cookie. Learned Nov 28,
// 2026, when a six-day-old cached page made Fluent Forms' own token check
// block every visitor.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const DIR = fileURLToPath(new URL('../../wordpress/sunnyday-leads', import.meta.url))
const files = readdirSync(DIR).filter((f) => f.endsWith('.php'))
/** The code with its comments taken out, so a promise written in a comment does not count as keeping it. */
const code = (file: string) => readFileSync(`${DIR}/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const main = code('sunnyday-leads.php')

describe('the SunnyDay add-on for WordPress', () => {
  it('exists (so this test is looking at something)', () => {
    expect(files.sort()).toEqual(['sunnyday-leads.php', 'uninstall.php'])
  })

  it('puts nothing into any page a visitor sees, so a cached page can never break it', () => {
    for (const f of files) {
      const text = code(f)
      // No script or style, no hook into a page's head, foot or content, no shortcode or block, no widget.
      expect(text, f).not.toMatch(/wp_enqueue_|wp_register_script|wp_localize_script|wp_add_inline_script|wp_head|wp_footer|wp_body_open|the_content|add_shortcode|register_block_type|template_redirect|widgets_init|login_|wp_print_/)
      // No cookie and nothing that tracks or reads a visitor.
      expect(text, f).not.toMatch(/setcookie|\$_COOKIE|\$_SESSION|session_start|REMOTE_ADDR|HTTP_USER_AGENT|HTTP_X_FORWARDED/)
      // No token made for a page. (The settings form in the site's admin has WordPress's own, and admin pages are never cached.)
      expect(text, f).not.toMatch(/wp_create_nonce|wp_verify_nonce|check_ajax_referer|wp_ajax_|admin-ajax|admin_post_nopriv/)
    }
    // The only tokens anywhere are on the one admin settings form.
    expect(main.match(/wp_nonce_field\('sunnyday_leads_settings'\)/g)).toHaveLength(4)
    expect(main.match(/check_admin_referer\('sunnyday_leads_settings'\)/g)).toHaveLength(1)
    expect(main.match(/nonce/g)).toHaveLength(4)
  })

  it('works on the server only, after Fluent Forms has saved the submission, and listens once', () => {
    const hooks = [...main.matchAll(/add_(?:action|filter)\(\s*([^,]+),/g)].map((m) => m[1]!.trim()).sort()
    expect(hooks).toEqual(["'admin_menu'", "'cron_schedules'", "'fluentform/submission_inserted'", 'SUNNYDAY_LEADS_RETRY_HOOK'])
    // The older name fires at the same moment; listening to it too would send every form twice.
    expect(main).not.toMatch(/fluentform_submission_inserted|before_insert_submission|fluentform\/validation|fluentform\/rendering/)
  })

  it('sends only the forms chosen on its settings page, and none until a choice is saved', () => {
    const handler = main.slice(main.indexOf('function sunnyday_leads_on_submission'), main.indexOf('function sunnyday_leads_flatten'))
    // The choice is asked before anything of the submission is read or sent.
    expect(handler.indexOf('sunnyday_leads_chosen_forms()')).toBeGreaterThan(-1)
    expect(handler.indexOf('sunnyday_leads_chosen_forms()')).toBeLessThan(handler.indexOf('sunnyday_leads_body('))
    expect(handler).toMatch(/\$chosen === null \|\| !in_array\(\$form_id, \$chosen, true\)/)
  })

  it('never lets a fault of its own reach the visitor or the form, and never keeps a visitor waiting', () => {
    const handler = main.slice(main.indexOf('function sunnyday_leads_on_submission'), main.indexOf('function sunnyday_leads_flatten'))
    expect(handler).toMatch(/try \{[\s\S]+\} catch \(\\Throwable \$e\) \{\s*\}/)
    // One short try in the visitor's request. The waiting list is never worked through there.
    expect(handler.match(/sunnyday_leads_send\(/g)).toHaveLength(1)
    expect(handler).not.toMatch(/sunnyday_leads_send_waiting/)
    expect(handler).toMatch(/SUNNYDAY_LEADS_BACK_OFF/)
    expect(main).toMatch(/const SUNNYDAY_LEADS_TIMEOUT\s*= 3;/)
    expect(main).toMatch(/'timeout'\s*=> SUNNYDAY_LEADS_TIMEOUT/)
    expect(main).not.toMatch(/wp_die|wp_send_json|exit\(|die\(|throw new|wp_redirect/)
  })

  it('only sends, and only to SunnyDay over a secure connection', () => {
    expect(main.match(/wp_remote_post\(/g)).toHaveLength(1)
    expect(main).toMatch(/wp_remote_post\(sunnyday_leads_endpoint\(\)/)
    expect(main).toMatch(/'sslverify'\s*=> true/)
    expect(main).toMatch(/strpos\(\$url, 'https:\/\/'\) === 0 \? \$url : SUNNYDAY_LEADS_DEFAULT_URL/)
    expect(main).toMatch(/const SUNNYDAY_LEADS_DEFAULT_URL\s*= 'https:\/\/app\.sunnydaycrm\.com\/api\/forms\/fluent'/)
    expect(main).not.toMatch(/wp_remote_get|wp_remote_request|wp_safe_remote|curl_|fsockopen|file_get_contents\(\s*['"]https?:|mail\(|wp_mail/)
  })

  it('gives SunnyDay, and anyone else, no way to call the site', () => {
    for (const f of files) expect(code(f), f).not.toMatch(/register_rest_route|rest_api_init|add_rewrite_rule|xmlrpc|wp_ajax|admin_post/)
  })

  it('changes no page, form or setting but its own four, and publishes nothing', () => {
    for (const f of files) {
      const text = code(f)
      const written = [...text.matchAll(/(?:update|add|delete)_option\(\s*([^,)]+)/g)].map((m) => m[1]!.trim())
      for (const name of written) expect(name, f).toMatch(/^(SUNNYDAY_LEADS_OPTION_(KEY|STATUS|QUEUE|FORMS)|'sunnyday_leads_(key|status|queue|forms)')$/)
      expect(text, f).not.toMatch(/wp_insert_post|wp_update_post|wp_publish_post|wp_delete_post|wp_schedule_single_event|\$wpdb|->insert\(|->update\(|->delete\(|update_post_meta|update_user_meta|wp_insert_user|file_put_contents|fwrite|unlink|eval\(|base64_decode|update_site_option/)
    }
    // Reading Fluent Forms' own record of a submission is a look-up, nothing more.
    // Two look-ups of Fluent Forms' own tables, and no more: one saved submission, and the list of forms for the settings page.
    expect(main.match(/wpFluent\(\)/g)).toHaveLength(2)
    expect(main).not.toMatch(/wpFluent\(\)->table\([^)]*\)->(insert|update|delete|where)/)
    // The form's fields are asked for the way Fluent Forms itself asks, so its remembered copy is never replaced by a narrower one.
    expect(main).toMatch(/call_user_func\(array\(\$parser, 'getEntryInputs'\), \$form, array\('admin_label', 'raw'\)\)/)
    expect(main).not.toMatch(/getShortCodeInputs|method_exists/)
    expect(main).toMatch(/wpFluent\(\)->table\('fluentform_submissions'\)->find\(/)
  })

  it('never shows a saved key again, and never writes it to a log', () => {
    expect(main).not.toMatch(/error_log|var_dump|print_r|var_export|wp_debug_log|trigger_error/)
    // The key field always comes up empty; the stored key is read only to sign with.
    expect(main).toMatch(/name="sunnyday_leads_new_key" class="regular-text" value=""/)
    const page = main.slice(main.indexOf('function sunnyday_leads_page_html'))
    expect(page).not.toMatch(/get_option\(SUNNYDAY_LEADS_OPTION_KEY|\$key\b/)
    expect(main.match(/get_option\(SUNNYDAY_LEADS_OPTION_KEY/g)).toHaveLength(1)
  })

  it('its settings page is for a site administrator only', () => {
    expect(main).toMatch(/add_options_page\('SunnyDay Leads', 'SunnyDay Leads', 'manage_options'/)
    expect(main.match(/current_user_can\('manage_options'\)/g)).toHaveLength(2)
  })

  it('signs the way SunnyDay checks: the moment, a dot, then the exact message', () => {
    expect(main).toMatch(/hash_hmac\('sha256', \$time \. '\.' \. \$body, \$key\['secret'\]\)/)
    expect(main).toMatch(/'X-SunnyDay-Key'\s*=> \$key\['id'\]/)
  })

  it('removes its own settings, and nothing else, when deleted', () => {
    const gone = code('uninstall.php')
    expect(gone).toMatch(/WP_UNINSTALL_PLUGIN/)
    expect(gone.match(/delete_option\(/g)).toHaveLength(4)
  })
})
