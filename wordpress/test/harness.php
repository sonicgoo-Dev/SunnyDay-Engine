<?php
// A stand-in WordPress, just enough to run the add-on's own code on this
// computer: no real site, no real visitor, nothing sent anywhere. It plays
// a few made-up form submissions through the add-on and prints, as JSON,
// exactly what the add-on would have posted to SunnyDay.
//
// Usage: php wordpress/test/harness.php <key>
// Run by shared/test/addon.test.ts, which then hands what was "posted" to
// SunnyDay's real door to see that it is accepted.

define('ABSPATH', __DIR__ . '/');
$GLOBALS['sd_options'] = array();
$GLOBALS['sd_hooks'] = array();
$GLOBALS['sd_posts'] = array();
$GLOBALS['sd_scheduled'] = false;
// What the pretend SunnyDay answers next: a status code, 'down' (cannot be reached) or 'throw'.
$GLOBALS['sd_answer'] = 200;

class WP_Error {}
function add_action($hook, $fn, $priority = 10, $args = 1) { $GLOBALS['sd_hooks'][$hook][] = $fn; }
function add_filter($hook, $fn, $priority = 10, $args = 1) { $GLOBALS['sd_hooks'][$hook][] = $fn; }
function register_deactivation_hook($file, $fn) {}
function get_option($name, $default = false) { return array_key_exists($name, $GLOBALS['sd_options']) ? $GLOBALS['sd_options'][$name] : $default; }
function update_option($name, $value, $autoload = null) { $GLOBALS['sd_options'][$name] = $value; return true; }
function delete_option($name) { unset($GLOBALS['sd_options'][$name]); return true; }
function wp_json_encode($data) { return json_encode($data); }
function wp_strip_all_tags($text) { return trim(strip_tags($text)); }
function home_url($path = '') { return 'https://amysite.example' . $path; }
function wp_next_scheduled($hook) { return $GLOBALS['sd_scheduled']; }
function wp_schedule_event($when, $every, $hook) { $GLOBALS['sd_scheduled'] = true; }
function wp_clear_scheduled_hook($hook) { $GLOBALS['sd_scheduled'] = false; }
function is_wp_error($thing) { return $thing instanceof WP_Error; }
function wp_remote_retrieve_response_code($response) { return $response['response']['code']; }
function wp_remote_post($url, $args) {
    $GLOBALS['sd_posts'][] = array('url' => $url, 'headers' => $args['headers'], 'body' => $args['body'], 'timeout' => $args['timeout'], 'sslverify' => $args['sslverify']);
    if ($GLOBALS['sd_answer'] === 'throw') { throw new RuntimeException('the network fell over'); }
    if ($GLOBALS['sd_answer'] === 'down') { return new WP_Error(); }
    return array('response' => array('code' => $GLOBALS['sd_answer']));
}

require __DIR__ . '/../sunnyday-leads/sunnyday-leads.php';

$submit = function ($entry, $title, $data) {
    $form = new stdClass();
    $form->id = 3;
    $form->title = $title;
    foreach ($GLOBALS['sd_hooks']['fluentform/submission_inserted'] as $fn) { $fn($entry, $data, $form); }
};
$take = function () { $posts = $GLOBALS['sd_posts']; $GLOBALS['sd_posts'] = array(); return $posts; };
$out = array();

// 1. No key saved: nothing is sent at all.
$submit(1, 'Contact', array('email' => 'nobody@example.com'));
$out['without_key'] = $take();

update_option('sunnyday_leads_key', $argv[1]);

// 2. A form filled in on a page copy saved days ago: the page's own token and time are stale,
//    and the add-on neither reads nor needs them. Everything that is not an answer is left out.
$submit(41, 'Relocation inquiry', array(
    'names' => array('first_name' => 'Test', 'last_name' => 'Mover'),
    'email' => 'test.mover@example.com',
    'phone' => '360-555-0101',
    'moving_from' => 'Denver, Colorado',
    'when_do_you_plan_to_move' => 'June 2027',
    'message' => "We are <b>moving</b> in June.",
    'address_1' => array('address_line_1' => '5 Oak St', 'city' => 'Denver', 'state' => 'CO'),
    '_fluentform_3_fluentformnonce' => 'a-token-from-a-six-day-old-cached-page',
    '_wp_http_referer' => '/relocation/',
    '__fluent_form_embded_post_id' => '77',
    'item__3__fluent_checkme_' => '',
    'ff_ct_form_load_time' => '1763856000',
    'g-recaptcha-response' => 'xyz',
    'password' => 'never-sent',
));
$out['stale_page'] = $take();

// 3. SunnyDay cannot be reached: the submission is kept, and a retry is planned.
$GLOBALS['sd_answer'] = 'down';
$submit(42, 'Buyer inquiry', array('names' => array('first_name' => 'Test', 'last_name' => 'Later'), 'email' => 'test.later@example.com'));
$out['down'] = array('posts' => $take(), 'waiting' => count(sunnyday_leads_waiting()), 'retry_planned' => $GLOBALS['sd_scheduled'], 'status' => sunnyday_leads_status()['last_result']);

// 4. Back up: the retry sends what was kept, and the waiting list empties.
$GLOBALS['sd_answer'] = 200;
foreach ($GLOBALS['sd_hooks']['sunnyday_leads_retry'] as $fn) { $fn(); }
$out['retry'] = array('posts' => $take(), 'waiting' => count(sunnyday_leads_waiting()), 'retry_planned' => $GLOBALS['sd_scheduled'], 'status' => sunnyday_leads_status()['last_result']);

// 5. The key is not accepted: kept, and the settings page will say so.
$GLOBALS['sd_answer'] = 401;
$submit(43, 'Contact', array('email' => 'test.refused@example.com', 'message' => 'Hello'));
$out['refused'] = array('waiting' => count(sunnyday_leads_waiting()), 'status' => sunnyday_leads_status()['last_result']);
$take();

// 6. Even a fault inside the sending never reaches the form or the visitor.
$GLOBALS['sd_answer'] = 'throw';
$threw = false;
try { $submit(44, 'Contact', array('email' => 'test.fault@example.com')); } catch (\Throwable $e) { $threw = true; }
$out['fault_reached_the_form'] = $threw;

// 7. Something a day old is let go rather than tried for ever.
$GLOBALS['sd_answer'] = 'down';
update_option('sunnyday_leads_queue', array(array('body' => '{}', 'since' => time() - 90000)));
sunnyday_leads_send_waiting();
$out['old_let_go'] = count(sunnyday_leads_waiting()) === 0;

echo json_encode($out);
