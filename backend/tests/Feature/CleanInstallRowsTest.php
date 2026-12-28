<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class CleanInstallRowsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_clean_install_has_the_rows_the_site_needs(): void
    {
        $this->assertSame(1, DB::table('storefront_revision')->where('id', 1)->count());
        $this->assertEqualsCanonicalizing(['category_showcase', 'featured_products', 'new_arrivals'],
            DB::table('homepage_sections')->pluck('section_key')->all());
        $this->assertTrue(DB::table('permissions')->where('key', 'content.view')->exists());
        // naming a permission grants it to nobody
        $this->assertFalse(DB::table('role_permissions')->where('permission_key', 'content.view')->exists());
    }
}
