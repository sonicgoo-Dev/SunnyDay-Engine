<?php
/**
 * Plugin Name:       SunnyDay Leads
 * Description:       Sends each Fluent Forms submission to your SunnyDay CRM the moment it happens, so it becomes a new lead. It only sends. It changes nothing on your site.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            SunnyDay CRM
 * License:           GPL-2.0-or-later
 * Text Domain:       sunnyday-leads
 *
 * WHAT THIS ADD-ON DOES
 *  - After Fluent Forms has saved a submission, it posts that submission's
 *    answers, the form's name and the page to SunnyDay over a secure
 *    connection, signed with the private key from SunnyDay's Settings.
 *  - If SunnyDay cannot be reached, it keeps the submission in a short
 *    waiting list and tries again, for up to a day.
 *  - It shows one settings page: connected or not, and when it last sent.
 *
 * WHAT IT NEVER DOES
 *  - It never changes a page, a form or a setting of the site or of Fluent Forms.
 *  - It never reads or tracks visitors, and puts nothing into any page a
 *    visitor sees: no script, no cookie, no token, no hidden field. It works
 *    on the server only, after the form has been saved. So a page cache
 *    (Varnish, Cloudways, a caching plugin) can serve a days-old copy of a
 *    form page and this add-on works exactly the same.
 *  - It never publishes or schedules anything.
 *  - It gives SunnyDay no way to call the site: it adds no address that
 *    answers from outside.
 *  - Deactivating it leaves the forms and their notice emails working as before.
 */

if (!defined('ABSPATH')) {
    exit;
}

const SUNNYDAY_LEADS_OPTION_KEY    = 'sunnyday_leads_key';
const SUNNYDAY_LEADS_OPTION_STATUS = 'sunnyday_leads_status';
const SUNNYDAY_LEADS_OPTION_QUEUE  = 'sunnyday_leads_queue';
const SUNNYDAY_LEADS_RETRY_HOOK    = 'sunnyday_leads_retry';
const SUNNYDAY_LEADS_DEFAULT_URL   = 'https://app.sunnydaycrm.com/api/forms/fluent';
const SUNNYDAY_LEADS_MAX_WAITING   = 50;
const SUNNYDAY_LEADS_GIVE_UP_AFTER = 86400; // One day, in seconds.
const SUNNYDAY_LEADS_MAX_ANSWERS   = 80;
const SUNNYDAY_LEADS_MAX_BYTES     = 90000;

/** Where submissions are sent. Always SunnyDay, always over a secure connection. */
function sunnyday_leads_endpoint()
{
    $url = defined('SUNNYDAY_LEADS_ENDPOINT') ? (string) SUNNYDAY_LEADS_ENDPOINT : SUNNYDAY_LEADS_DEFAULT_URL;
    return strpos($url, 'https://') === 0 ? $url : SUNNYDAY_LEADS_DEFAULT_URL;
}

/** The saved key in its two parts, or null when none is saved or it is not a SunnyDay key. */
function sunnyday_leads_key_parts()
{
    $key = trim((string) get_option(SUNNYDAY_LEADS_OPTION_KEY, ''));
    $parts = explode('.', $key);
    if (count($parts) !== 3 || $parts[0] !== 'sd1' || $parts[1] === '' || strlen($parts[2]) < 32) {
        return null;
    }
    return array('id' => $parts[1], 'secret' => $parts[2]);
}

function sunnyday_leads_status()
{
    $status = get_option(SUNNYDAY_LEADS_OPTION_STATUS, array());
    return is_array($status) ? $status : array();
}

function sunnyday_leads_note($changes)
{
    update_option(SUNNYDAY_LEADS_OPTION_STATUS, array_merge(sunnyday_leads_status(), $changes), false);
}

// ---- A submission --------------------------------------------------------------

// Only the current name of this action is used. Fluent Forms also fires an
// older name for the same moment; listening to both would send twice.
add_action('fluentform/submission_inserted', 'sunnyday_leads_on_submission', 20, 3);

/**
 * Runs on the server after Fluent Forms has saved a submission. Nothing
 * here can stop or change the submission: every failure is caught, and the
 * visitor sees the form's own thank-you message either way.
 */
function sunnyday_leads_on_submission($entry_id, $form_data, $form)
{
    try {
        if (sunnyday_leads_key_parts() === null) {
            return;
        }
        $body = sunnyday_leads_body($entry_id, $form_data, $form);
        if ($body === null) {
            return;
        }
        $result = sunnyday_leads_send($body);
        if ($result === 'later' || $result === 'refused') {
            sunnyday_leads_keep_for_later($body);
        }
        // Anything that was waiting from an earlier hiccup goes along now.
        if ($result === 'sent') {
            sunnyday_leads_send_waiting();
        }
    } catch (\Throwable $e) {
        // Never let a fault here reach the visitor or the form.
    }
}

/** Words a field's answer is made of, whatever shape Fluent Forms stored it in. */
function sunnyday_leads_flatten($value, $glue)
{
    if (is_array($value)) {
        $parts = array();
        foreach ($value as $part) {
            $text = sunnyday_leads_flatten($part, $glue);
            if ($text !== '') {
                $parts[] = $text;
            }
        }
        return implode($glue, $parts);
    }
    if (is_bool($value)) {
        return $value ? 'Yes' : 'No';
    }
    return is_scalar($value) ? trim(wp_strip_all_tags((string) $value)) : '';
}

/** "first_name" becomes "First name": used only when the form gives a field no label. */
function sunnyday_leads_plain_label($key)
{
    if ($key === 'names') {
        return 'Name';
    }
    return ucfirst(trim(str_replace(array('_', '-'), ' ', (string) $key)));
}

/** Fields that are part of how a form works, not something the visitor answered. */
function sunnyday_leads_is_internal($key)
{
    $key = (string) $key;
    if ($key === '' || $key[0] === '_') {
        return true;
    }
    foreach (array('ff_', 'ct_', 'item__', 'g-recaptcha', 'h-captcha', 'cf-turnstile', 'fluent_', 'payment_', 'cc_') as $start) {
        if (strpos($key, $start) === 0) {
            return true;
        }
    }
    return (bool) preg_match('/password|passwd|card_number|cvc|cvv/i', $key);
}

/** The label each field was given in the form, by field name. Empty when Fluent Forms cannot say. */
function sunnyday_leads_labels($form)
{
    $labels = array();
    try {
        if (class_exists('\FluentForm\App\Modules\Form\FormFieldsParser') && method_exists('\FluentForm\App\Modules\Form\FormFieldsParser', 'getShortCodeInputs')) {
            $inputs = \FluentForm\App\Modules\Form\FormFieldsParser::getShortCodeInputs($form, array('admin_label', 'label'));
            if (is_array($inputs)) {
                foreach ($inputs as $name => $input) {
                    $label = '';
                    if (is_array($input)) {
                        $label = !empty($input['admin_label']) ? $input['admin_label'] : (!empty($input['label']) ? $input['label'] : '');
                    }
                    $labels[(string) $name] = trim(wp_strip_all_tags((string) $label));
                }
            }
        }
    } catch (\Throwable $e) {
        return array();
    }
    return $labels;
}

/** The page the form was filled in on, as Fluent Forms recorded it. */
function sunnyday_leads_page($entry_id, $form_data)
{
    try {
        if (function_exists('wpFluent')) {
            $row = wpFluent()->table('fluentform_submissions')->find((int) $entry_id);
            if ($row && !empty($row->source_url)) {
                return (string) $row->source_url;
            }
        }
    } catch (\Throwable $e) {
        // Fall through to the form's own note of the page.
    }
    if (is_array($form_data) && !empty($form_data['_wp_http_referer'])) {
        return home_url((string) $form_data['_wp_http_referer']);
    }
    return null;
}

/** The message SunnyDay receives for one submission, or null when there is nothing to send. */
function sunnyday_leads_body($entry_id, $form_data, $form)
{
    if (!is_array($form_data)) {
        return null;
    }
    $labels = sunnyday_leads_labels($form);
    $answers = array();
    foreach ($form_data as $key => $value) {
        if (sunnyday_leads_is_internal($key)) {
            continue;
        }
        // When the form names its own fields, only those are sent.
        if ($labels && !array_key_exists((string) $key, $labels)) {
            continue;
        }
        $text = sunnyday_leads_flatten($value, $key === 'names' ? ' ' : ', ');
        if ($text === '') {
            continue;
        }
        $label = !empty($labels[(string) $key]) ? $labels[(string) $key] : sunnyday_leads_plain_label($key);
        $answers[] = array('label' => mb_substr($label, 0, 200), 'value' => mb_substr($text, 0, 4000));
        if (count($answers) >= SUNNYDAY_LEADS_MAX_ANSWERS) {
            break;
        }
    }
    if (!$answers) {
        return null;
    }
    $title = is_object($form) && !empty($form->title) ? (string) $form->title : 'Website form';
    $body = wp_json_encode(array(
        'type'        => 'submission',
        'entryId'     => (string) $entry_id,
        'formName'    => mb_substr(trim(wp_strip_all_tags($title)), 0, 200),
        'pageUrl'     => sunnyday_leads_page($entry_id, $form_data),
        'siteUrl'     => home_url(),
        'submittedAt' => time(),
        'answers'     => $answers,
    ));
    return is_string($body) && strlen($body) <= SUNNYDAY_LEADS_MAX_BYTES ? $body : null;
}

// ---- Sending -------------------------------------------------------------------

/**
 * Posts one message to SunnyDay, signed with the key.
 * Returns 'sent', 'later' (could not be reached or busy: try again),
 * 'refused' (the key was not accepted) or 'dropped' (SunnyDay cannot read it; trying again will not help).
 */
function sunnyday_leads_send($body)
{
    $key = sunnyday_leads_key_parts();
    if ($key === null) {
        return 'refused';
    }
    $time = (string) time();
    $response = wp_remote_post(sunnyday_leads_endpoint(), array(
        // Short, so a slow moment at SunnyDay never keeps a visitor waiting on the form.
        'timeout'     => 5,
        'redirection' => 0,
        'sslverify'   => true,
        'headers'     => array(
            'Content-Type'         => 'application/json',
            'X-SunnyDay-Key'       => $key['id'],
            'X-SunnyDay-Time'      => $time,
            'X-SunnyDay-Signature' => hash_hmac('sha256', $time . '.' . $body, $key['secret']),
        ),
        'body'        => $body,
    ));
    if (is_wp_error($response)) {
        sunnyday_leads_note(array('last_try' => time(), 'last_result' => 'unreachable'));
        return 'later';
    }
    $code = (int) wp_remote_retrieve_response_code($response);
    if ($code === 200) {
        sunnyday_leads_note(array('last_try' => time(), 'last_sent' => time(), 'last_result' => 'ok'));
        return 'sent';
    }
    if ($code === 401) {
        sunnyday_leads_note(array('last_try' => time(), 'last_result' => 'refused'));
        return 'refused';
    }
    if ($code === 422) {
        sunnyday_leads_note(array('last_try' => time(), 'last_result' => 'ok'));
        return 'dropped';
    }
    sunnyday_leads_note(array('last_try' => time(), 'last_result' => 'unreachable'));
    return 'later';
}

// ---- The short waiting list ----------------------------------------------------

function sunnyday_leads_waiting()
{
    $queue = get_option(SUNNYDAY_LEADS_OPTION_QUEUE, array());
    return is_array($queue) ? $queue : array();
}

function sunnyday_leads_save_waiting($queue)
{
    // Not loaded with every page: only when this add-on asks for it.
    update_option(SUNNYDAY_LEADS_OPTION_QUEUE, array_values($queue), false);
    if ($queue) {
        if (!wp_next_scheduled(SUNNYDAY_LEADS_RETRY_HOOK)) {
            wp_schedule_event(time() + 300, 'sunnyday_leads_five_minutes', SUNNYDAY_LEADS_RETRY_HOOK);
        }
    } else {
        wp_clear_scheduled_hook(SUNNYDAY_LEADS_RETRY_HOOK);
    }
}

function sunnyday_leads_keep_for_later($body)
{
    $queue = sunnyday_leads_waiting();
    $queue[] = array('body' => $body, 'since' => time());
    // The newest are kept if far too many pile up. The forms' own entries and notice emails are untouched either way.
    sunnyday_leads_save_waiting(array_slice($queue, -SUNNYDAY_LEADS_MAX_WAITING));
}

/** Tries everything that is waiting. Stops at the first that cannot go, so SunnyDay is not hammered while it is down. */
function sunnyday_leads_send_waiting()
{
    $queue = sunnyday_leads_waiting();
    if (!$queue) {
        return;
    }
    $still = array();
    $stopped = false;
    foreach ($queue as $item) {
        if (!is_array($item) || empty($item['body']) || empty($item['since']) || time() - (int) $item['since'] > SUNNYDAY_LEADS_GIVE_UP_AFTER) {
            continue;
        }
        if ($stopped) {
            $still[] = $item;
            continue;
        }
        $result = sunnyday_leads_send((string) $item['body']);
        if ($result === 'later' || $result === 'refused') {
            $still[] = $item;
            $stopped = true;
        }
    }
    sunnyday_leads_save_waiting($still);
}

add_action(SUNNYDAY_LEADS_RETRY_HOOK, 'sunnyday_leads_send_waiting');

add_filter('cron_schedules', 'sunnyday_leads_schedules');
function sunnyday_leads_schedules($schedules)
{
    if (!isset($schedules['sunnyday_leads_five_minutes'])) {
        $schedules['sunnyday_leads_five_minutes'] = array('interval' => 300, 'display' => 'Every five minutes (SunnyDay Leads)');
    }
    return $schedules;
}

register_deactivation_hook(__FILE__, 'sunnyday_leads_deactivate');
function sunnyday_leads_deactivate()
{
    wp_clear_scheduled_hook(SUNNYDAY_LEADS_RETRY_HOOK);
}

// ---- The one settings page (in the site's admin only) --------------------------

add_action('admin_menu', 'sunnyday_leads_menu');
function sunnyday_leads_menu()
{
    add_options_page('SunnyDay Leads', 'SunnyDay Leads', 'manage_options', 'sunnyday-leads', 'sunnyday_leads_page_html');
}

/** Saving the key, or checking the connection. Only a site administrator, and only from this page's own form. */
function sunnyday_leads_handle_post()
{
    if (!current_user_can('manage_options') || empty($_POST['sunnyday_leads_action'])) {
        return null;
    }
    check_admin_referer('sunnyday_leads_settings');
    $action = sanitize_key(wp_unslash($_POST['sunnyday_leads_action']));
    if ($action === 'save') {
        $key = isset($_POST['sunnyday_leads_new_key']) ? trim(sanitize_text_field(wp_unslash($_POST['sunnyday_leads_new_key']))) : '';
        if ($key === '') {
            return array('good' => false, 'text' => 'Paste the key from SunnyDay first.');
        }
        update_option(SUNNYDAY_LEADS_OPTION_KEY, $key, false);
        if (sunnyday_leads_key_parts() === null) {
            delete_option(SUNNYDAY_LEADS_OPTION_KEY);
            return array('good' => false, 'text' => 'That does not look like a SunnyDay key. Copy it again from Settings in SunnyDay and paste the whole of it.');
        }
    } elseif ($action === 'forget') {
        delete_option(SUNNYDAY_LEADS_OPTION_KEY);
        sunnyday_leads_note(array('last_result' => ''));
        return array('good' => true, 'text' => 'The key has been removed. Nothing is being sent to SunnyDay.');
    } elseif ($action !== 'check') {
        return null;
    }
    $result = sunnyday_leads_send(wp_json_encode(array('type' => 'ping', 'siteUrl' => home_url())));
    if ($result === 'sent') {
        sunnyday_leads_send_waiting();
        return array('good' => true, 'text' => 'Connected. SunnyDay accepted the key.');
    }
    if ($result === 'refused') {
        return array('good' => false, 'text' => 'SunnyDay did not accept this key. Make a new key in SunnyDay, under Settings, and paste it here.');
    }
    return array('good' => false, 'text' => 'SunnyDay could not be reached just now. The key is saved. Try "Check the connection" again in a few minutes.');
}

function sunnyday_leads_when($timestamp)
{
    return $timestamp ? wp_date(get_option('date_format') . ' ' . get_option('time_format'), (int) $timestamp) : '';
}

function sunnyday_leads_page_html()
{
    if (!current_user_can('manage_options')) {
        return;
    }
    $said    = sunnyday_leads_handle_post();
    $has_key = sunnyday_leads_key_parts() !== null;
    $status  = sunnyday_leads_status();
    $result  = isset($status['last_result']) ? (string) $status['last_result'] : '';
    $waiting = count(sunnyday_leads_waiting());
    $forms   = defined('FLUENTFORM') || function_exists('wpFluentForm');
    ?>
    <div class="wrap">
        <h1>SunnyDay Leads</h1>
        <p>Each time a visitor fills in one of your Fluent Forms, this add-on sends the answers to your SunnyDay CRM, where they become a new lead. It only sends. It changes nothing on your site, and your forms and their notice emails work as before.</p>

        <?php if ($said) : ?>
            <div class="notice <?php echo $said['good'] ? 'notice-success' : 'notice-warning'; ?> inline"><p><?php echo esc_html($said['text']); ?></p></div>
        <?php endif; ?>
        <?php if (!$forms) : ?>
            <div class="notice notice-warning inline"><p>Fluent Forms does not seem to be active on this site. This add-on sends Fluent Forms submissions only.</p></div>
        <?php endif; ?>

        <h2>Connection</h2>
        <table class="form-table" role="presentation">
            <tr>
                <th scope="row">Status</th>
                <td>
                    <?php if (!$has_key) : ?>
                        <strong>Not connected.</strong> No key is saved yet.
                    <?php elseif ($result === 'ok') : ?>
                        <strong>Connected.</strong>
                    <?php elseif ($result === 'refused') : ?>
                        <strong>Not connected.</strong> SunnyDay did not accept the key. Make a new key in SunnyDay and paste it below.
                    <?php elseif ($result === 'unreachable') : ?>
                        <strong>Not reaching SunnyDay just now.</strong> Submissions are being kept and tried again.
                    <?php else : ?>
                        <strong>A key is saved.</strong> Use "Check the connection" to try it.
                    <?php endif; ?>
                </td>
            </tr>
            <tr>
                <th scope="row">Last sent</th>
                <td><?php echo !empty($status['last_sent']) ? esc_html(sunnyday_leads_when($status['last_sent'])) : 'Nothing has been sent yet.'; ?></td>
            </tr>
            <?php if ($waiting > 0) : ?>
            <tr>
                <th scope="row">Waiting to be sent</th>
                <td><?php echo esc_html((string) $waiting); ?> (tried again every few minutes, for up to a day)</td>
            </tr>
            <?php endif; ?>
        </table>

        <h2><?php echo $has_key ? 'Replace the key' : 'Your SunnyDay key'; ?></h2>
        <p>In SunnyDay, open Settings, find "Your website" and make a key. Copy it and paste it here. A saved key is never shown again on this page.</p>
        <form method="post" autocomplete="off">
            <?php wp_nonce_field('sunnyday_leads_settings'); ?>
            <input type="hidden" name="sunnyday_leads_action" value="save" />
            <p>
                <label for="sunnyday_leads_new_key" class="screen-reader-text">SunnyDay key</label>
                <input type="password" id="sunnyday_leads_new_key" name="sunnyday_leads_new_key" class="regular-text" value="" autocomplete="new-password" placeholder="<?php echo $has_key ? 'Paste a new key to replace the saved one' : 'Paste your key here'; ?>" />
            </p>
            <?php submit_button($has_key ? 'Save the new key' : 'Save the key', 'primary', 'submit', false); ?>
        </form>

        <?php if ($has_key) : ?>
        <form method="post" style="margin-top:1em;display:inline-block;margin-right:.5em;">
            <?php wp_nonce_field('sunnyday_leads_settings'); ?>
            <input type="hidden" name="sunnyday_leads_action" value="check" />
            <?php submit_button('Check the connection', 'secondary', 'submit', false); ?>
        </form>
        <form method="post" style="margin-top:1em;display:inline-block;">
            <?php wp_nonce_field('sunnyday_leads_settings'); ?>
            <input type="hidden" name="sunnyday_leads_action" value="forget" />
            <?php submit_button('Remove the key', 'delete', 'submit', false); ?>
        </form>
        <?php endif; ?>

        <h2>If your site uses a page cache</h2>
        <p>Many hosts (Cloudways, SiteGround, WP Engine and others) show visitors a saved copy of each page so it loads quickly. This add-on does not mind: it puts nothing into your pages and works after a form has been saved. One thing to know about Fluent Forms itself: its "Token Based Spam Protection" needs a fresh code in the page, so on a cached page it can block every visitor with "Suspicious activity detected". If your forms sit on cached pages, leave that setting off and keep Honeypot on.</p>
    </div>
    <?php
}
