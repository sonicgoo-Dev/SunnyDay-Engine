<?php
// A stand-in WordPress and a stand-in Fluent Forms, just enough to run the
// add-on's own code on this computer: no real site, no real visitor,
// nothing sent anywhere. It plays made-up form submissions through the
// add-on and prints, as JSON, exactly what the add-on would have posted to
// SunnyDay and what it did when things went wrong.
//
// Usage: php wordpress/test/harness.php <key>
// Run by shared/test/addon.test.ts, which then hands what was "posted" to
// SunnyDay's real door to see that it is accepted.

namespace FluentForm\App\Modules\Form {
    // Like the real one: getEntryInputs is a real method, and other names are answered by magic
    // (so method_exists() says no to them, which once made the add-on miss every label).
    class FormFieldsParser
    {
        public static $asked = array();
        public static function getEntryInputs($form, $with = array('admin_label', 'raw'))
        {
            self::$asked[] = $with;
            // Her real Relocation inquiry form (form 5): the field names and questions as they are on her site.
            if (is_object($form) && (int) $form->id === 5) {
                $real = array('full_name' => array('input_text', 'Name'), 'email' => array('input_email', 'Email'), 'phone' => array('phone', 'Phone'), 'moving_from' => array('input_text', 'Where are you moving from?'), 'timeline' => array('input_text', 'Rough timeline or start date'), 'message' => array('textarea', 'Message'));
                $out = array();
                foreach ($real as $name => $f) {
                    $out[$name] = array('element' => $f[0], 'admin_label' => $f[1], 'raw' => array('element' => $f[0], 'settings' => array('label' => $f[1], 'admin_field_label' => '')));
                }
                return $out;
            }
            $field = function ($element, $label, $admin = '') {
                return array('element' => $element, 'admin_label' => $admin ?: ($label ?: $element), 'raw' => array('element' => $element, 'settings' => array('label' => $label, 'admin_field_label' => $admin)));
            };
            return array(
                'names'        => $field('input_name', ''),
                'email'        => $field('input_email', 'Email'),
                'phone'        => $field('phone', 'Phone'),
                'input_text'   => $field('input_text', 'Where are you moving from?'),
                'dropdown'     => $field('select', 'Timing', 'When do you plan to move?'),
                'description'  => $field('textarea', ''),
                'address_1'    => $field('address', 'Current address'),
                'secret_word'  => $field('input_password', 'Choose a word'),
                'checkbox'     => $field('input_checkbox', 'Interested in'),
            );
        }
        public static function __callStatic($method, $parameters)
        {
            return array();
        }
    }
}

namespace {
    define('ABSPATH', __DIR__ . '/');
    $GLOBALS['sd_options'] = array();
    $GLOBALS['sd_hooks'] = array();
    $GLOBALS['sd_posts'] = array();
    $GLOBALS['sd_scheduled'] = false;
    // What the pretend SunnyDay answers next: a status code, 'down' (cannot be reached) or 'throw'.
    $GLOBALS['sd_answer'] = 200;
    $GLOBALS['sd_date'] = null;
    $GLOBALS['sd_rows'] = array();
    $GLOBALS['sd_during_post'] = null;
    $GLOBALS['sd_admin'] = true;

    class WP_Error {}
    // Fluent Forms' own tables: its saved submissions, and its list of forms (the first tester's real six).
    $GLOBALS['sd_forms'] = array(1 => 'Contact Form Demo', 2 => 'Subscription Form', 3 => 'Contact', 4 => 'Home value request', 5 => 'Relocation inquiry', 6 => 'Buyer inquiry');
    class SdTable {
        private $name = '';
        public function table($name) { $this->name = $name; return $this; }
        public function select($columns) { return $this; }
        public function find($id) { return isset($GLOBALS['sd_rows'][$id]) ? (object) $GLOBALS['sd_rows'][$id] : null; }
        public function get() { $out = array(); if ($this->name === 'fluentform_forms') { foreach ($GLOBALS['sd_forms'] as $id => $title) { $out[] = (object) array('id' => (string) $id, 'title' => $title); } } return new \ArrayObject($out); }
    }
    function wpFluent() { return new SdTable(); }
    function add_action($hook, $fn, $priority = 10, $args = 1) { $GLOBALS['sd_hooks'][$hook][] = $fn; }
    function add_filter($hook, $fn, $priority = 10, $args = 1) { $GLOBALS['sd_hooks'][$hook][] = $fn; }
    function register_deactivation_hook($file, $fn) {}
    function get_option($name, $default = false) { return array_key_exists($name, $GLOBALS['sd_options']) ? $GLOBALS['sd_options'][$name] : $default; }
    function update_option($name, $value, $autoload = null) { $GLOBALS['sd_options'][$name] = $value; return true; }
    function delete_option($name) { unset($GLOBALS['sd_options'][$name]); return true; }
    // WordPress's own version repairs text that is not valid; plain json_encode gives up. The stricter one is used here.
    function wp_json_encode($data) { return json_encode($data); }
    function wp_strip_all_tags($text) { return trim(strip_tags($text)); }
    function wp_specialchars_decode($text, $quotes = ENT_QUOTES) { return htmlspecialchars_decode($text, $quotes); }
    function home_url($path = '') { return 'https://amysite.example' . $path; }
    function wp_next_scheduled($hook) { return $GLOBALS['sd_scheduled']; }
    function wp_schedule_event($when, $every, $hook) { $GLOBALS['sd_scheduled'] = true; }
    function wp_clear_scheduled_hook($hook) { $GLOBALS['sd_scheduled'] = false; }
    function is_wp_error($thing) { return $thing instanceof WP_Error; }
    function wp_remote_retrieve_response_code($response) { return $response['response']['code']; }
    function wp_remote_retrieve_header($response, $name) { return isset($response['headers'][$name]) ? $response['headers'][$name] : ''; }
    function current_user_can($what) { return $GLOBALS['sd_admin']; }
    function check_admin_referer($action) { return true; }
    function sanitize_key($key) { return strtolower(preg_replace('/[^a-z0-9_\-]/i', '', $key)); }
    function sanitize_text_field($text) { return trim(strip_tags($text)); }
    function wp_unslash($value) { return $value; }
    function esc_html($text) { return htmlspecialchars((string) $text); }
    function esc_attr($text) { return htmlspecialchars((string) $text); }
    function wp_nonce_field($action) { echo '<input type="hidden" name="_wpnonce" value="admin-only" />'; }
    function submit_button($text, $type = 'primary', $name = 'submit', $wrap = true) { echo '<button>' . htmlspecialchars($text) . '</button>'; }
    function wp_date($format, $when) { return gmdate('Y-m-d H:i', $when); }
    function sunnyday_leads_page_html_safe() { sunnyday_leads_page_html(); }
    function wp_remote_post($url, $args) {
        $GLOBALS['sd_posts'][] = array('url' => $url, 'headers' => $args['headers'], 'body' => $args['body'], 'timeout' => $args['timeout'], 'sslverify' => $args['sslverify']);
        if ($GLOBALS['sd_during_post']) { $during = $GLOBALS['sd_during_post']; $GLOBALS['sd_during_post'] = null; $during(); }
        if ($GLOBALS['sd_answer'] === 'throw') { throw new RuntimeException('the network fell over'); }
        if ($GLOBALS['sd_answer'] === 'down') { return new WP_Error(); }
        return array('response' => array('code' => $GLOBALS['sd_answer']), 'headers' => array('date' => $GLOBALS['sd_date'] ?: gmdate('D, d M Y H:i:s') . ' GMT'));
    }

    require __DIR__ . '/../sunnyday-leads/sunnyday-leads.php';

    $submit = function ($entry, $title, $data, $row = array(), $form_id = 3) {
        $GLOBALS['sd_rows'][$entry] = array_merge(array('status' => 'unread', 'created_at' => '2026-11-28 15:00:0' . ($entry % 10), 'source_url' => ''), $row);
        $form = new stdClass();
        $form->id = $form_id;
        $form->title = $title;
        foreach ($GLOBALS['sd_hooks']['fluentform/submission_inserted'] as $fn) { $fn($entry, $data, $form); }
    };
    $take = function () { $posts = $GLOBALS['sd_posts']; $GLOBALS['sd_posts'] = array(); return $posts; };
    $rest = function () { sunnyday_leads_note(array('last_result' => 'ok', 'last_try' => 0)); };
    $who = function ($last, $email) { return array('names' => array('first_name' => 'Test', 'last_name' => $last), 'email' => $email); };
    $out = array();

    // 1. No key saved: nothing is sent at all.
    $submit(1, 'Contact', $who('Nokey', 'nobody@example.com'));
    $out['without_key'] = $take();

    update_option('sunnyday_leads_key', $argv[1]);

    // 1b. A key, but no forms chosen yet: still nothing is sent. The page offers a first guess, unsaved.
    $submit(2, 'Contact', $who('Nochoice', 'nochoice@example.com'));
    $_POST = array();
    ob_start();
    sunnyday_leads_page_html();
    $html = ob_get_clean();
    preg_match_all('/value="(\d+)" checked/', $html, $guess);
    $out['before_choosing'] = array('posts' => count($take()), 'guess' => array_map('intval', $guess[1]), 'says_none_yet' => strpos($html, 'None yet.') !== false);

    // 1c. The choice is saved from the settings page: her four lead forms. A number that is no form of this site is not kept.
    $_POST = array('sunnyday_leads_action' => 'forms', 'sunnyday_leads_forms' => array('3', '4', '5', '6', '99'));
    $said = sunnyday_leads_handle_post();
    $out['choice'] = array('good' => $said['good'], 'saved' => get_option('sunnyday_leads_forms'));
    $_POST = array();

    // 1d. A form that was not chosen (her newsletter sign-up, form 2) is never sent; a chosen one is.
    $submit(3, 'Subscription Form', $who('Subscriber', 'subscriber@example.com'), array(), 2);
    $out['not_chosen'] = count($take());
    // Her real Relocation inquiry form, with its real field names and questions.
    $submit(51, 'Relocation inquiry', array('full_name' => 'Test Realmover', 'email' => 'test.realmover@example.com', 'phone' => '', 'moving_from' => 'Denver, Colorado', 'timeline' => 'June 2027', 'message' => "Two of us\nand a dog.", '_wp_http_referer' => '/relocation/'), array('source_url' => 'https://amysite.example/relocation/'), 5);
    $out['real_form'] = $take();

    // 2. A form filled in on a page copy saved days ago: the page's own token and time are stale,
    //    and the add-on neither reads nor needs them. Field names are Fluent Forms' own ("input_text",
    //    "dropdown", "description"); the questions' real wording comes from the form itself.
    $submit(41, 'Relocation inquiry', array(
        'names' => array('first_name' => 'Test', 'last_name' => 'Mover'),
        'email' => 'test.mover@example.com',
        'phone' => '360-555-0101',
        'input_text' => 'Denver, Colorado',
        'dropdown' => 'June 2027',
        'description' => "We are <b>moving</b> in June &amp; need 3 beds.",
        'address_1' => array('address_line_1' => '5 Oak St', 'city' => 'Denver', 'state' => 'CO'),
        'checkbox' => array('Video tours', 'Schools'),
        'secret_word' => 'never-sent',
        'apbct_visible_fields' => 'another-plugins-field',
        '_fluentform_3_fluentformnonce' => 'a-token-from-a-six-day-old-cached-page',
        '_wp_http_referer' => '/relocation/',
        '__fluent_form_embded_post_id' => '77',
        'item__3__fluent_checkme_' => '',
        'ff_ct_form_load_time' => '1763856000',
        'g-recaptcha-response' => 'xyz',
    ), array('source_url' => 'https://amysite.example/relocation/'));
    $out['stale_page'] = $take();
    // The form's fields were asked for exactly as Fluent Forms itself asks, so its remembered copy is shared, not replaced.
    $out['asked_fluent_forms_for'] = \FluentForm\App\Modules\Form\FormFieldsParser::$asked;

    // 3. What the site's own spam check marked as spam is not sent.
    $submit(40, 'Contact', $who('Spam', 'spam@example.com'), array('status' => 'spam'));
    $out['spam'] = $take();

    // 4. SunnyDay cannot be reached: the submission is kept and a retry is planned. The next visitor,
    //    a moment later, is not made to wait at all: no try is made, and theirs is kept too.
    $GLOBALS['sd_answer'] = 'down';
    $submit(42, 'Buyer inquiry', $who('Later', 'test.later@example.com'));
    $first = $take();
    $submit(45, 'Buyer inquiry', $who('Nowait', 'test.nowait@example.com'));
    $out['down'] = array('posts' => $first, 'tries_for_the_next_visitor' => count($take()), 'waiting' => count(sunnyday_leads_waiting()), 'retry_planned' => $GLOBALS['sd_scheduled'], 'status' => sunnyday_leads_status()['last_result']);

    // 5. Back up: the site's own timer sends what was kept. A submission that joins the list while that
    //    is happening is kept, not written over. A visitor's own request never works through the list.
    $GLOBALS['sd_answer'] = 200;
    $GLOBALS['sd_during_post'] = function () { sunnyday_leads_keep_for_later('{"joined":"meanwhile"}'); };
    foreach ($GLOBALS['sd_hooks']['sunnyday_leads_retry'] as $fn) { $fn(); }
    $out['retry'] = array('posts' => $take(), 'waiting_bodies' => array_column(sunnyday_leads_waiting(), 'body'), 'status' => sunnyday_leads_status()['last_result']);
    $submit(46, 'Buyer inquiry', $who('Quick', 'test.quick@example.com'));
    $out['posts_in_a_visitors_request_with_one_waiting'] = count($take());
    update_option('sunnyday_leads_queue', array());

    // 6. The key is not accepted: kept, and the settings page will say so.
    $GLOBALS['sd_answer'] = 401;
    $submit(43, 'Contact', $who('Refused', 'test.refused@example.com'));
    $out['refused'] = array('waiting' => count(sunnyday_leads_waiting()), 'status' => sunnyday_leads_status()['last_result']);
    $take();
    update_option('sunnyday_leads_queue', array());

    // 7. The site's clock is wrong: said as that, not as a wrong key.
    $rest();
    $GLOBALS['sd_date'] = gmdate('D, d M Y H:i:s', time() + 1800) . ' GMT';
    $submit(47, 'Contact', $who('Clock', 'test.clock@example.com'));
    $out['clock'] = sunnyday_leads_status()['last_result'];
    $GLOBALS['sd_date'] = null;
    $take();
    update_option('sunnyday_leads_queue', array());

    // 8. Even a fault inside the sending never reaches the form or the visitor.
    $rest();
    $GLOBALS['sd_answer'] = 'throw';
    $threw = false;
    try { $submit(44, 'Contact', $who('Fault', 'test.fault@example.com')); } catch (\Throwable $e) { $threw = true; }
    $out['fault_reached_the_form'] = $threw;
    $take();

    // 9. Something a day old is let go rather than tried for ever; one that will not go stops holding up the rest.
    $GLOBALS['sd_answer'] = 'down';
    update_option('sunnyday_leads_queue', array(array('body' => '{}', 'since' => time() - 90000)));
    sunnyday_leads_send_waiting();
    $out['old_let_go'] = count(sunnyday_leads_waiting()) === 0;
    update_option('sunnyday_leads_queue', array(array('body' => '{"stuck":1}', 'since' => time(), 'tries' => 19), array('body' => '{"behind":1}', 'since' => time(), 'tries' => 0)));
    sunnyday_leads_send_waiting();
    $out['after_many_tries'] = array_column(sunnyday_leads_waiting(), 'body');
    $take();
    update_option('sunnyday_leads_queue', array());

    // 10. Very long answers, and letters that count double, are shortened to what SunnyDay accepts, not lost.
    $rest();
    $GLOBALS['sd_answer'] = 200;
    $submit(48, str_repeat('Long title ', 40), array_merge($who('Long', 'test.long@example.com'), array('description' => str_repeat("\u{1F3E1}", 5000))));
    $long = $take();
    $sent = json_decode($long[0]['body'], true);
    $out['long'] = array('post' => $long[0], 'longest_answer_in_utf16_units' => max(array_map(function ($a) { return strlen(mb_convert_encoding($a['value'], 'UTF-16LE', 'UTF-8')) / 2; }, $sent['answers'])), 'title_length' => mb_strlen($sent['formName']));
    $rest();
    $submit(49, 'Contact', array_merge($who('Huge', 'test.huge@example.com'), array('description' => str_repeat('я', 2000), 'input_text' => str_repeat('я', 2000), 'dropdown' => str_repeat('я', 2000), 'address_1' => str_repeat('я', 2000), 'checkbox' => str_repeat('я', 2000), 'phone' => str_repeat('я', 2000))));
    $huge = $take();
    $out['huge'] = array('sent' => count($huge), 'bytes' => strlen($huge[0]['body']));

    // 11. The settings page's own actions: a slip of the paste never replaces a key that works.
    $before = get_option('sunnyday_leads_key');
    $_POST = array('sunnyday_leads_action' => 'save', 'sunnyday_leads_new_key' => 'sd1.cut-short');
    $said = sunnyday_leads_handle_post();
    $out['bad_paste'] = array('good' => $said['good'], 'key_unchanged' => get_option('sunnyday_leads_key') === $before);
    $GLOBALS['sd_admin'] = false;
    $_POST = array('sunnyday_leads_action' => 'forget');
    $out['not_an_admin'] = array('answer' => sunnyday_leads_handle_post(), 'key_unchanged' => get_option('sunnyday_leads_key') === $before);
    $GLOBALS['sd_admin'] = true;
    $_POST = array('sunnyday_leads_action' => 'check');
    $said = sunnyday_leads_handle_post();
    $ping = $take();
    $out['check'] = array('good' => $said['good'], 'body' => $ping[0]['body']);
    update_option('sunnyday_leads_queue', array(array('body' => '{}', 'since' => time())));
    $_POST = array('sunnyday_leads_action' => 'forget');
    sunnyday_leads_handle_post();
    $out['forget'] = array('key_gone' => get_option('sunnyday_leads_key', null) === null, 'waiting' => count(sunnyday_leads_waiting()));
    // The page itself never prints the key.
    update_option('sunnyday_leads_key', $before);
    $_POST = array();
    ob_start();
    sunnyday_leads_page_html_safe();
    $html = ob_get_clean();
    $out['page_shows_key'] = strpos($html, explode('.', $before)[2]) !== false;

    echo json_encode($out);
}
