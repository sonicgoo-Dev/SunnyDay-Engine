<?php
// Runs when the add-on is deleted from the site. It takes its own three
// settings with it and nothing else: no form, entry, page or other setting
// is touched.
if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}
delete_option('sunnyday_leads_key');
delete_option('sunnyday_leads_status');
delete_option('sunnyday_leads_queue');
delete_option('sunnyday_leads_forms');
wp_clear_scheduled_hook('sunnyday_leads_retry');
