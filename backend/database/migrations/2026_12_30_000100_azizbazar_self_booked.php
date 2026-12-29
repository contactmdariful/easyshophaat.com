<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Aziz Bazar v1.4: parcels the shop booked with its own courier, which Aziz Bazar only packs and hands over. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('az_orders', function (Blueprint $t) {
            $t->boolean('self_booked')->default(false);
            $t->string('parcel_id', 100)->nullable();
            $t->string('reported_status', 30)->nullable(); // the last courier status told to Aziz Bazar
        });
    }

    public function down(): void
    {
        Schema::table('az_orders', fn (Blueprint $t) => $t->dropColumn(['self_booked', 'parcel_id', 'reported_status']));
    }
};
