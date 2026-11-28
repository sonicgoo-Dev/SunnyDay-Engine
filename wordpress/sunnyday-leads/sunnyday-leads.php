<?php
/**
 * Plugin Name:       SunnyDay Leads
 * Description:       Sends submissions of the Fluent Forms you choose to your SunnyDay CRM the moment they happen, so each becomes a new lead. It only sends. It changes nothing on your site.
 * Version:           1.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            SunnyDay CRM
 * License:           GPL-2.0-or-later
 * Text Domain:       sunnyday-leads
 *
 * WHAT THIS ADD-ON DOES
 *  - After Fluent Forms has saved a submission of a form you have chosen
 *    on the settings page, it posts that submission's answers, the form's
 *    name and the page to SunnyDay over a secure connection, signed with
 *    the private key from SunnyDay's Settings. Forms you have not chosen
 *    (a newsletter sign-up, a demo form) are never sent. Until you choose,
 *    nothing is sent.
 *  - If SunnyDay cannot be reached, it keeps the submission in a short
 *    waiting list and tries again, for up to a day.
 *  - It shows one settings page: connected or not, which forms are sent,
 *    and when it last sent.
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
const SUNNYDAY_LEADS_OPTION_FORMS  = 'sunnyday_leads_forms';
const SUNNYDAY_LEADS_RETRY_HOOK    = 'sunnyday_leads_retry';
const SUNNYDAY_LEADS_DEFAULT_URL   = 'https://app.sunnydaycrm.com/api/forms/fluent';
const SUNNYDAY_LEADS_MAX_WAITING   = 50;
const SUNNYDAY_LEADS_GIVE_UP_AFTER = 86400; // One day, in seconds.
const SUNNYDAY_LEADS_MAX_ANSWERS   = 80;
const SUNNYDAY_LEADS_MAX_BYTES     = 90000;
// Never keep a visitor waiting long: a short try, and after a failed one, no more tries for two minutes.
const SUNNYDAY_LEADS_TIMEOUT       = 3;
const SUNNYDAY_LEADS_BACK_OFF      = 120;
const SUNNYDAY_LEADS_PER_RUN       = 10;
const SUNNYDAY_LEADS_MAX_TRIES     = 20;

/** Where submissions are sent. Always SunnyDay, always over a secure connection. */
function sunnyday_leads_endpoint()
{
    $url = defined('SUNNYDAY_LEADS_ENDPOINT') ? (string) SUNNYDAY_LEADS_ENDPOINT : SUNNYDAY_LEADS_DEFAULT_URL;
    return strpos($url, 'https://') === 0 ? $url : SUNNYDAY_LEADS_DEFAULT_URL;
}

/** A key in its two parts, or null when it is not a SunnyDay key. */
function sunnyday_leads_split_key($key)
{
    $parts = explode('.', trim((string) $key));
    if (count($parts) !== 3 || $parts[0] !== 'sd1' || $parts[1] === '' || strlen($parts[2]) < 32) {
        return null;
    }
    return array('id' => $parts[1], 'secret' => $parts[2]);
}

/** The saved key in its two parts, or null when none is saved. */
function sunnyday_leads_key_parts()
{
    return sunnyday_leads_split_key(get_option(SUNNYDAY_LEADS_OPTION_KEY, ''));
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

/** The forms chosen on the settings page, by Fluent Forms' own number. Null until a choice has been saved. */
function sunnyday_leads_chosen_forms()
{
    $chosen = get_option(SUNNYDAY_LEADS_OPTION_FORMS, null);
    return is_array($chosen) ? array_map('intval', $chosen) : null;
}

/** The site's Fluent Forms, as number and name. A look-up only. Empty when Fluent Forms cannot say. */
function sunnyday_leads_all_forms()
{
    $forms = array();
    try {
        if (function_exists('wpFluent')) {
            // Fluent Forms may hand back a plain list or a collection: either is walked the same way.
            $rows = wpFluent()->table('fluentform_forms')->select(array('id', 'title'))->get();
            foreach ((is_array($rows) || $rows instanceof \Traversable) ? $rows : array() as $row) {
                if (is_object($row) && isset($row->id)) {
                    $forms[(int) $row->id] = isset($row->title) ? trim(wp_strip_all_tags((string) $row->title)) : '';
                }
            }
        }
    } catch (\Throwable $e) {
        return array();
    }
    ksort($forms);
    return $forms;
}

/** A first guess at which forms bring leads: not a demo form, and not a newsletter sign-up. Only a suggestion; nothing is sent until it is saved. */
function sunnyday_leads_looks_like_lead_form($title)
{
    return !preg_match('/demo|subscri|newsletter|sign\s*-?up|unsubscribe|test\b/i', (string) $title);
}

/**
 * Runs on the server after Fluent Forms has saved a submission. Nothing
 * here can stop or change the submission: every failure is caught, and the
 * visitor sees the form's own thank-you message either way.
 *
 * The visitor is never kept waiting long. One short try is made. If
 * SunnyDay did not answer a moment ago, no try is made at all: the
 * submission goes on the waiting list, which is worked through later and
 * never while a visitor waits.
 */
function sunnyday_leads_on_submission($entry_id, $form_data, $form)
{
    try {
        if (sunnyday_leads_key_parts() === null) {
            return;
        }
        // Only the forms chosen on the settings page. Until a choice is saved, none.
        $chosen  = sunnyday_leads_chosen_forms();
        $form_id = (is_object($form) && isset($form->id)) ? (int) $form->id : 0;
        if ($chosen === null || !in_array($form_id, $chosen, true)) {
            return;
        }
        $body = sunnyday_leads_body($entry_id, $form_data, $form);
        if ($body === null) {
            return;
        }
        $status = sunnyday_leads_status();
        $last   = isset($status['last_result']) ? (string) $status['last_result'] : '';
        $tried  = isset($status['last_try']) ? (int) $status['last_try'] : 0;
        if (in_array($last, array('unreachable', 'refused', 'clock'), true) && time() - $tried < SUNNYDAY_LEADS_BACK_OFF) {
            sunnyday_leads_keep_for_later($body);
            return;
        }
        $result = sunnyday_leads_send($body);
        if ($result === 'later' || $result === 'refused') {
            sunnyday_leads_keep_for_later($body);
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
    // Fluent Forms has already made the text safe for a page; SunnyDay wants the words as typed.
    return is_scalar($value) ? trim(wp_specialchars_decode(wp_strip_all_tags((string) $value), ENT_QUOTES)) : '';
}

/** Cut to a length SunnyDay accepts whatever the letters are (some count double there). */
function sunnyday_leads_cut($text, $max)
{
    return mb_substr((string) $text, 0, $max);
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

/** What a field is called when the form gives it no label, by the kind of field it is. */
function sunnyday_leads_label_for_kind($element)
{
    $names = array(
        'input_name'   => 'Name',
        'input_email'  => 'Email',
        'phone'        => 'Phone',
        'textarea'     => 'Message',
        'address'      => 'Address',
        'input_url'    => 'Website',
        'input_date'   => 'Date',
    );
    return isset($names[$element]) ? $names[$element] : '';
}

/**
 * The form's own fields, by field name: the label each was given, and the
 * kind of field it is. Empty when Fluent Forms cannot say.
 *
 * Asked for in exactly the way Fluent Forms itself asks when it saves a
 * submission, so its own remembered copy is shared, never replaced by a
 * narrower one.
 */
function sunnyday_leads_fields($form)
{
    $fields = array();
    try {
        $parser = '\FluentForm\App\Modules\Form\FormFieldsParser';
        if (!class_exists($parser) || !is_callable(array($parser, 'getEntryInputs'))) {
            return array();
        }
        $inputs = call_user_func(array($parser, 'getEntryInputs'), $form, array('admin_label', 'raw'));
        if (!is_array($inputs)) {
            return array();
        }
        foreach ($inputs as $name => $input) {
            if (!is_array($input)) {
                continue;
            }
            $settings = (isset($input['raw']['settings']) && is_array($input['raw']['settings'])) ? $input['raw']['settings'] : array();
            $element  = isset($input['element']) ? (string) $input['element'] : '';
            $label    = !empty($settings['admin_field_label']) ? $settings['admin_field_label'] : (!empty($settings['label']) ? $settings['label'] : '');
            $label    = trim(wp_strip_all_tags((string) $label));
            $fields[(string) $name] = array('label' => $label !== '' ? $label : sunnyday_leads_label_for_kind($element), 'element' => $element);
        }
    } catch (\Throwable $e) {
        return array();
    }
    return $fields;
}

/** Fluent Forms' own record of the submission, or null. A look-up only. */
function sunnyday_leads_row($entry_id)
{
    try {
        if (function_exists('wpFluent')) {
            $row = wpFluent()->table('fluentform_submissions')->find((int) $entry_id);
            return is_object($row) ? $row : null;
        }
    } catch (\Throwable $e) {
        return null;
    }
    return null;
}

/** The page the form was filled in on, as Fluent Forms recorded it. */
function sunnyday_leads_page($row, $form_data)
{
    $url = null;
    if ($row && !empty($row->source_url)) {
        $url = (string) $row->source_url;
    } elseif (is_array($form_data) && !empty($form_data['_wp_http_referer'])) {
        $url = home_url((string) $form_data['_wp_http_referer']);
    }
    return $url !== null && strlen($url) <= 2000 ? $url : null;
}

/** The message as SunnyDay receives it, or false when the words cannot be written down. */
function sunnyday_leads_encode($entry_key, $title, $page, $answers)
{
    return wp_json_encode(array(
        'type'        => 'submission',
        'entryId'     => $entry_key,
        'formName'    => $title,
        'pageUrl'     => $page,
        'siteUrl'     => home_url(),
        'submittedAt' => time(),
        'answers'     => $answers,
    ));
}

/** The message SunnyDay receives for one submission, or null when there is nothing to send. */
function sunnyday_leads_body($entry_id, $form_data, $form)
{
    if (!is_array($form_data)) {
        return null;
    }
    $row = sunnyday_leads_row($entry_id);
    // What the site's own spam check has marked as spam is not a lead.
    if ($row && isset($row->status) && (string) $row->status === 'spam') {
        return null;
    }
    $fields  = sunnyday_leads_fields($form);
    $answers = array();
    foreach ($form_data as $key => $value) {
        $key = (string) $key;
        if (sunnyday_leads_is_internal($key)) {
            continue;
        }
        // When the form names its own fields, only those are sent, and never a password.
        if ($fields && !isset($fields[$key])) {
            continue;
        }
        if (isset($fields[$key]) && $fields[$key]['element'] === 'input_password') {
            continue;
        }
        $text = sunnyday_leads_flatten($value, $key === 'names' ? ' ' : ', ');
        if ($text === '') {
            continue;
        }
        $label = (isset($fields[$key]) && $fields[$key]['label'] !== '') ? $fields[$key]['label'] : sunnyday_leads_plain_label($key);
        $answers[] = array('label' => sunnyday_leads_cut($label, 100), 'value' => sunnyday_leads_cut($text, 2000));
        if (count($answers) >= SUNNYDAY_LEADS_MAX_ANSWERS) {
            break;
        }
    }
    if (!$answers) {
        return null;
    }
    $title = is_object($form) && !empty($form->title) ? trim(wp_strip_all_tags((string) $form->title)) : '';
    $title = $title !== '' ? sunnyday_leads_cut($title, 100) : 'Website form';
    // One site's entry 12 is not another's: the number is tied to this site and to when it was made.
    $made      = ($row && !empty($row->created_at)) ? (string) $row->created_at : '';
    $entry_key = sunnyday_leads_cut((string) $entry_id, 40) . '-' . substr(md5(home_url() . '|' . $made), 0, 10);
    $page      = sunnyday_leads_page($row, $form_data);

    // A very long submission is shortened rather than lost.
    foreach (array(2000, 600, 150) as $longest) {
        foreach ($answers as $i => $answer) {
            $answers[$i]['value'] = sunnyday_leads_cut($answer['value'], $longest);
        }
        $body = sunnyday_leads_encode($entry_key, $title, $page, $answers);
        if (is_string($body) && strlen($body) <= SUNNYDAY_LEADS_MAX_BYTES) {
            return $body;
        }
    }
    sunnyday_leads_note(array('last_unreadable' => time()));
    return null;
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
        'timeout'     => SUNNYDAY_LEADS_TIMEOUT,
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
        // SunnyDay also refuses a message whose time is far off. If this site's clock is wrong, a new key would not help: say so.
        $theirs = strtotime((string) wp_remote_retrieve_header($response, 'date'));
        $clock  = $theirs && abs($theirs - time()) > 240;
        sunnyday_leads_note(array('last_try' => time(), 'last_result' => $clock ? 'clock' : 'refused'));
        return 'refused';
    }
    if ($code === 422) {
        sunnyday_leads_note(array('last_try' => time(), 'last_result' => 'ok', 'last_unreadable' => time()));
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
    $queue[] = array('body' => $body, 'since' => time(), 'tries' => 0);
    // The newest are kept if far too many pile up. The forms' own entries and notice emails are untouched either way.
    sunnyday_leads_save_waiting(array_slice($queue, -SUNNYDAY_LEADS_MAX_WAITING));
}

/**
 * Tries what is waiting, a few at a time, and never while a visitor waits:
 * only from the site's own timer and from the settings page. Stops at the
 * first that cannot go, so SunnyDay is not hammered while it is down.
 */
function sunnyday_leads_send_waiting()
{
    $gone  = array();
    $tried = array();
    $sent  = 0;
    foreach (sunnyday_leads_waiting() as $item) {
        if (!is_array($item) || empty($item['body']) || $sent >= SUNNYDAY_LEADS_PER_RUN) {
            continue;
        }
        if (empty($item['since']) || time() - (int) $item['since'] > SUNNYDAY_LEADS_GIVE_UP_AFTER) {
            continue;
        }
        $mark   = md5((string) $item['body']);
        $result = sunnyday_leads_send((string) $item['body']);
        $sent++;
        if ($result === 'sent' || $result === 'dropped') {
            $gone[$mark] = true;
            continue;
        }
        $tried[$mark] = true;
        break;
    }
    // The list is read again before it is saved: a submission that joined it meanwhile is kept, not written over.
    $still = array();
    foreach (sunnyday_leads_waiting() as $item) {
        if (!is_array($item) || empty($item['body']) || empty($item['since'])) {
            continue;
        }
        $mark = md5((string) $item['body']);
        if (isset($gone[$mark]) || time() - (int) $item['since'] > SUNNYDAY_LEADS_GIVE_UP_AFTER) {
            continue;
        }
        if (isset($tried[$mark])) {
            $item['tries'] = (isset($item['tries']) ? (int) $item['tries'] : 0) + 1;
            // One that will not go after many tries must not hold up the rest for a day.
            if ($item['tries'] >= SUNNYDAY_LEADS_MAX_TRIES) {
                continue;
            }
        }
        $still[] = $item;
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
    // Nothing a visitor typed is left behind by a switched-off add-on.
    delete_option(SUNNYDAY_LEADS_OPTION_QUEUE);
}

// ---- The one settings page (in the site's admin only) --------------------------

add_action('admin_menu', 'sunnyday_leads_menu');
function sunnyday_leads_menu()
{
    add_options_page('SunnyDay Leads', 'SunnyDay Leads', 'manage_options', 'sunnyday-leads', 'sunnyday_leads_page_html');
}

/** Saving the key or the choice of forms, or checking the connection. Only a site administrator, and only from this page's own form. */
function sunnyday_leads_handle_post()
{
    if (!current_user_can('manage_options') || empty($_POST['sunnyday_leads_action'])) {
        return null;
    }
    check_admin_referer('sunnyday_leads_settings');
    $action = sanitize_key(wp_unslash($_POST['sunnyday_leads_action']));
    if ($action === 'forms') {
        // Only forms that really exist on this site are kept.
        $known  = sunnyday_leads_all_forms();
        $ticked = (isset($_POST['sunnyday_leads_forms']) && is_array($_POST['sunnyday_leads_forms'])) ? array_map('intval', wp_unslash($_POST['sunnyday_leads_forms'])) : array();
        $chosen = array_values(array_unique(array_filter($ticked, function ($id) use ($known) {
            return isset($known[$id]);
        })));
        update_option(SUNNYDAY_LEADS_OPTION_FORMS, $chosen, false);
        return array('good' => true, 'text' => $chosen ? 'Saved. Only the forms you ticked are sent to SunnyDay.' : 'Saved. No form is ticked, so nothing is sent to SunnyDay.');
    }
    if ($action === 'save') {
        $key = isset($_POST['sunnyday_leads_new_key']) ? trim(sanitize_text_field(wp_unslash($_POST['sunnyday_leads_new_key']))) : '';
        if ($key === '') {
            return array('good' => false, 'text' => 'Paste the key from SunnyDay first.');
        }
        // Checked before it is saved, so a slip of the paste never replaces a key that works.
        if (sunnyday_leads_split_key($key) === null) {
            return array('good' => false, 'text' => 'That does not look like a SunnyDay key. Copy it again from Settings in SunnyDay and paste the whole of it. The key saved before is unchanged.');
        }
        update_option(SUNNYDAY_LEADS_OPTION_KEY, $key, false);
    } elseif ($action === 'forget') {
        delete_option(SUNNYDAY_LEADS_OPTION_KEY);
        delete_option(SUNNYDAY_LEADS_OPTION_QUEUE);
        wp_clear_scheduled_hook(SUNNYDAY_LEADS_RETRY_HOOK);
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
    $status = sunnyday_leads_status();
    if ($result === 'refused' && isset($status['last_result']) && $status['last_result'] === 'clock') {
        return array('good' => false, 'text' => 'SunnyDay turned the message away because this website\'s clock is wrong by several minutes. Ask your web host to correct the server\'s time. A new key will not help.');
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
    $all     = sunnyday_leads_all_forms();
    $chosen  = sunnyday_leads_chosen_forms();
    $sent    = array();
    foreach ((array) $chosen as $id) {
        if (isset($all[$id])) {
            $sent[] = $all[$id] !== '' ? $all[$id] : ('Form ' . $id);
        }
    }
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
                    <?php elseif ($result === 'clock') : ?>
                        <strong>Not connected.</strong> This website's clock is wrong by several minutes, so SunnyDay turns its messages away. Ask your web host to correct the server's time.
                    <?php elseif ($result === 'unreachable') : ?>
                        <strong>Not reaching SunnyDay just now.</strong> Submissions are being kept and tried again.
                    <?php else : ?>
                        <strong>A key is saved.</strong> Use "Check the connection" to try it.
                    <?php endif; ?>
                </td>
            </tr>
            <tr>
                <th scope="row">Forms sent</th>
                <td>
                    <?php if ($chosen === null) : ?>
                        <strong>None yet.</strong> Choose your forms below and save. Until then nothing is sent.
                    <?php elseif (!$sent) : ?>
                        <strong>None.</strong> No form is ticked below, so nothing is sent.
                    <?php else : ?>
                        <?php echo esc_html(implode(', ', $sent)); ?>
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
                <td><?php echo esc_html((string) $waiting); ?> (tried again when the site is next busy, and each time you press "Check the connection", for up to a day)</td>
            </tr>
            <?php endif; ?>
            <?php if (!empty($status['last_unreadable'])) : ?>
            <tr>
                <th scope="row">Could not be sent</th>
                <td>A submission on <?php echo esc_html(sunnyday_leads_when($status['last_unreadable'])); ?> was too large or unusual for SunnyDay to take. It is still in Fluent Forms, and its notice email was sent as usual.</td>
            </tr>
            <?php endif; ?>
        </table>

        <h2>Which forms to send</h2>
        <p>Tick the forms that bring you leads. Leave out anything else, such as a newsletter sign-up or a demo form. Only ticked forms are sent to SunnyDay.<?php echo $chosen === null ? ' The ticks below are a first guess: check them, then save. Nothing is sent until you do.' : ''; ?></p>
        <?php if (!$all) : ?>
            <p><em>No Fluent Forms were found on this site.</em></p>
        <?php else : ?>
        <form method="post">
            <?php wp_nonce_field('sunnyday_leads_settings'); ?>
            <input type="hidden" name="sunnyday_leads_action" value="forms" />
            <?php foreach ($all as $id => $title) : ?>
                <?php $ticked = $chosen === null ? sunnyday_leads_looks_like_lead_form($title) : in_array($id, $chosen, true); ?>
                <p style="margin:.3em 0;">
                    <label>
                        <input type="checkbox" name="sunnyday_leads_forms[]" value="<?php echo esc_attr((string) $id); ?>"<?php echo $ticked ? ' checked="checked"' : ''; ?> />
                        <?php echo esc_html($title !== '' ? $title : ('Form ' . $id)); ?>
                    </label>
                </p>
            <?php endforeach; ?>
            <?php submit_button('Save these forms', 'primary', 'submit', false); ?>
        </form>
        <?php endif; ?>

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
