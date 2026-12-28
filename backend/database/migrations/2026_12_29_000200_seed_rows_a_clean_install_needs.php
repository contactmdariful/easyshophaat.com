<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Rows the old database had as data, which a clean install (no import) never got:
 *  - storefront_revision #1: without it no admin change was ever announced, so the server and browsers kept
 *    showing cached banners, announcement bar, prices…
 *  - the three built-in home page sections: without them Admin → Content → Homepage was empty, and adding one row
 *    would have replaced the whole built-in home page.
 *  - the permission names the admin menu checks, so Team → Permissions can list them. No role gets any of them here.
 * Only missing rows are added; nothing existing changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('storefront_revision')->insertOrIgnore(['id' => 1, 'rev' => 1]);

        foreach ([['category_showcase', 'Shop by Category', 0], ['featured_products', 'Featured Products', 1], ['new_arrivals', 'New Arrivals', 2]] as [$key, $title, $order]) {
            DB::table('homepage_sections')->insertOrIgnore([
                'id' => (string) Str::uuid(), 'section_key' => $key, 'title_en' => $title,
                'is_visible' => true, 'sort_order' => $order, 'config' => '{}', 'settings' => '{}',
            ]);
        }

        foreach ([
            ['orders.edit', 'Edit orders', 'orders'],
            ['content.view', 'Website content (home page, banners, footer, pages, menus)', 'content'],
            ['landing.view', 'View landing pages', 'landing'],
            ['landing.manage', 'Create and edit landing pages', 'landing'],
            ['accounting.view', 'Accounting, purchasing and reports', 'accounting'],
            ['settings.view', 'Settings', 'settings'],
            ['team.manage', 'Team members and permissions', 'team'],
            ['activity_log.view', 'Activity log', 'security'],
        ] as [$key, $label, $group]) {
            DB::table('permissions')->insertOrIgnore(['id' => (string) Str::uuid(), 'key' => $key, 'label' => $label, 'description' => $label, 'group_name' => $group]);
        }
    }

    public function down(): void
    {
        // Rows stay: they are data the site needs.
    }
};
