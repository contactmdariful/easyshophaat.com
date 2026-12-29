<?php

namespace App\Support\AzizBazar;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/** The safety net behind the webhooks: stock and prices, open orders, and cancellations made in the shop. */
final class AzSync
{
    /** @return array{products: int, orders: int, cancelled: int, imported: int, errors: list<string>} */
    public static function run(bool $stock = true): array
    {
        $out = ['products' => 0, 'orders' => 0, 'cancelled' => 0, 'imported' => 0, 'errors' => []];
        if (! AzClient::hasKey()) {
            return $out;
        }
        self::cancellations($out);
        self::orders($out);
        try {
            AzOrders::reportCourier();
        } catch (\Throwable $e) {
            self::fail($out, 'Courier status', $e);
        }
        if ($stock) {
            self::stock($out);
            self::newProducts($out);
        }
        AzSettings::put('last_sync', json_encode(['at' => now('UTC')->toIso8601ZuluString()] + $out));

        return $out;
    }

    private static function fail(array &$out, string $what, \Throwable $e): void
    {
        Log::warning('AZIZBAZAR_SYNC', ['step' => $what, 'error' => $e->getMessage()]);
        count($out['errors']) < 5 && ($out['errors'][] = "$what: ".mb_substr($e->getMessage(), 0, 160));
    }

    private static function stock(array &$out): void
    {
        foreach (DB::table('az_products')->whereNotNull('product_id')->pluck('az_id')->chunk(100) as $chunk) {
            try {
                $items = AzClient::data('GET', '/inventory', ['ids' => $chunk->implode(',')]);
            } catch (AzException $e) {
                self::fail($out, 'Stock', $e);

                return;
            }
            self::applyItems($items, $out);
        }
    }

    /** Inventory rows from the feed or a webhook. */
    public static function applyItems(array $items, array &$out): void
    {
        $held = AzCatalog::unsentHeld();
        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }
            try {
                if (($item['available'] ?? true) !== false && AzCatalog::hasNewVariant($item)) {
                    AzCatalog::upsert(AzClient::data('GET', '/products/'.rawurlencode((string) $item['product_id'])));
                    $held = AzCatalog::unsentHeld();
                }
                AzCatalog::applyInventory($item, $held) && $out['products']++;
            } catch (\Throwable $e) {
                self::fail($out, 'Product', $e);
            }
        }
    }

    private static function orders(array &$out): void
    {
        $open = DB::table('az_orders')->where(fn ($q) => $q->whereNull('stage')->orWhereNotIn('stage', AzOrders::FINAL))
            ->orderByRaw('synced_at is null desc')->orderBy('synced_at')->limit(60)->pluck('order_id');
        foreach ($open as $orderId) {
            try {
                AzOrders::refresh($orderId);
                $out['orders']++;
            } catch (\Throwable $e) {
                self::fail($out, 'Order', $e);
                if ($e instanceof AzException && in_array($e->status, [0, 401, 403, 429], true)) {
                    return;
                }
                DB::table('az_orders')->where('order_id', $orderId)->update(['synced_at' => now('UTC')->format('Y-m-d H:i:s')]);
            }
        }
    }

    /** An order cancelled or trashed in the shop is cancelled at Aziz Bazar too (or the team is asked to). */
    public static function cancellations(array &$out): void
    {
        $ids = DB::table('az_orders as a')->join('orders as o', 'o.id', '=', 'a.order_id')
            ->whereNotNull('a.az_order_id')->whereNull('a.cancel_requested_at')
            ->where(fn ($q) => $q->whereNull('a.stage')->orWhereNotIn('a.stage', AzOrders::FINAL))
            ->where(fn ($q) => $q->where('o.status', 'cancelled')->orWhere('o.is_deleted', 1))
            ->limit(20)->pluck('a.order_id');
        foreach ($ids as $orderId) {
            try {
                AzOrders::cancel($orderId, 'Cancelled in the shop', null);
                $out['cancelled']++;
            } catch (\Throwable $e) {
                self::fail($out, 'Cancel', $e);
                DB::table('az_orders')->where('order_id', $orderId)->update(['last_error' => mb_substr($e->getMessage(), 0, 255)]);
            }
        }
    }

    private static function newProducts(array &$out): void
    {
        if (! AzSettings::rules()['auto_new']) {
            return;
        }
        $since = AzSettings::get('new_since') ?? now('UTC')->subHour()->toIso8601ZuluString();
        $started = now('UTC')->toIso8601ZuluString();
        try {
            $list = AzClient::call('GET', '/products', ['updated_since' => $since, 'per_page' => 100]);
            $known = DB::table('az_products')->whereIn('az_id', array_column($list['data'] ?? [], 'id'))->pluck('az_id')->flip();
            $left = 10;
            foreach ($list['data'] ?? [] as $p) {
                if ($known->has($p['id'] ?? '')) {
                    continue;
                }
                if ($left-- <= 0) {
                    return; // the rest next time: the start time is not moved
                }
                AzCatalog::upsert($p);
                $out['imported']++;
            }
            AzSettings::put('new_since', $started);
        } catch (\Throwable $e) {
            self::fail($out, 'New products', $e);
        }
    }
}
