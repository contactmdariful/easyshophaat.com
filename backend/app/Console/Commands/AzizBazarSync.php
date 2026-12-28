<?php

namespace App\Console\Commands;

use App\Support\AzizBazar\AzSync;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;

/** Every 5 minutes: orders and cancellations; every 15 minutes also stock and prices. */
class AzizBazarSync extends Command
{
    protected $signature = 'zabely:sync-azizbazar';

    protected $description = 'Sync Aziz Bazar orders, stock and prices';

    public function handle(): int
    {
        $stock = Cache::add('azizbazar-stock-sync', true, now()->addMinutes(14));
        $this->line(json_encode(AzSync::run($stock)));

        return self::SUCCESS;
    }
}
