<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Aziz Bazar reseller integration. Server-only tables (never reachable through /rest/v1): the API key and webhook
 * secret are stored encrypted, buying prices and order money are staff-only.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('az_settings', function (Blueprint $t) {
            $t->string('key', 40)->primary();
            $t->text('value')->nullable();
            $t->dateTime('updated_at')->nullable();
        });
        // One row per imported Aziz Bazar product. product_id goes NULL when the shop's product is deleted.
        Schema::create('az_products', function (Blueprint $t) {
            $t->string('az_id', 64)->primary();
            $t->foreignUuid('product_id')->nullable()->unique()->constrained('products')->nullOnDelete();
            $t->longText('variants')->nullable();            // [{id,size,color}] as last seen
            $t->decimal('your_cost', 12, 2)->nullable();
            $t->decimal('min_price', 12, 2)->nullable();
            $t->decimal('set_price', 12, 2)->nullable();     // the price the sync last wrote (a staff change is kept)
            $t->string('content_hash', 40)->nullable();      // what the sync last wrote as name + description
            $t->string('images_hash', 40)->nullable();       // Aziz Bazar's image list
            $t->longText('images_set')->nullable();          // image URLs the sync wrote on the product
            $t->boolean('available')->default(true);
            $t->boolean('was_active')->default(false);       // published before the sync had to hide it
            $t->dateTime('synced_at')->nullable();
        });
        Schema::create('az_orders', function (Blueprint $t) {
            $t->foreignUuid('order_id')->primary()->constrained('orders')->cascadeOnDelete();
            $t->string('external_id', 100)->unique();
            $t->unsignedSmallInteger('attempt')->default(1);
            $t->string('az_order_id', 64)->nullable()->index(); // NULL = sent but no answer yet
            $t->string('az_number', 40)->nullable();
            $t->string('stage', 30)->nullable();
            $t->boolean('mixed')->default(false);            // the order also has the shop's own items
            $t->decimal('collect_amount', 12, 2)->nullable(); // what Aziz Bazar's courier collects
            $t->string('courier_name', 80)->nullable();
            $t->string('tracking_code', 100)->nullable();
            $t->longText('money')->nullable();
            $t->longText('notes')->nullable();
            $t->dateTime('cancel_requested_at')->nullable();
            $t->string('last_error', 255)->nullable();
            $t->char('sent_by', 36)->nullable();
            $t->dateTime('sent_at')->nullable();
            $t->dateTime('synced_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('az_orders');
        Schema::dropIfExists('az_products');
        Schema::dropIfExists('az_settings');
    }
};
