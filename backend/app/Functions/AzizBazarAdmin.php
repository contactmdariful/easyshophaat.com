<?php

namespace App\Functions;

use App\Support\AzizBazar\AzCatalog;
use App\Support\AzizBazar\AzClient;
use App\Support\AzizBazar\AzException;
use App\Support\AzizBazar\AzOrders;
use App\Support\AzizBazar\AzSettings;
use App\Support\AzizBazar\AzSync;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Aziz Bazar for the admin (/functions/v1/azizbazar).
 *  Settings (Admin, Super Admin): status, save, webhook.
 *  Catalogue and orders (also Manager): status, browse, import, sync, order*, and prepaid money is only spent here.
 */
final class AzizBazarAdmin extends EdgeFunction
{
    private const ADMIN_ONLY = ['save', 'webhook'];

    private const IMPORT_BATCH = 10;

    public function handle(Request $request, string $subpath): Response
    {
        $user = $request->user();
        $acc = $user?->access();
        if (! $acc || ! $acc->hasRole('super_admin', 'admin', 'manager')) {
            return $this->json(['error' => 'Not allowed'], $user ? 403 : 401);
        }
        if (! $request->isMethod('POST')) {
            return $this->json(['error' => 'Method not allowed'], 405);
        }
        $b = json_decode($request->getContent() ?: '{}', true);
        $b = is_array($b) ? $b : [];
        $action = (string) ($b['action'] ?? '');
        if (in_array($action, self::ADMIN_ONLY, true) && ! $acc->hasRole('super_admin', 'admin')) {
            return $this->json(['error' => 'Only an admin can change these settings'], 403);
        }
        $orderId = (string) ($b['order_id'] ?? '');
        if (str_starts_with($action, 'order') && ! Str::isUuid($orderId)) {
            return $this->json(['error' => 'Order not found'], 422);
        }
        try {
            return match ($action) {
                'status' => $this->json($this->status()),
                'list' => $this->json(['orders' => (object) AzOrders::listState((array) ($b['order_ids'] ?? []))]),
                'save' => $this->save($b),
                'webhook' => $this->json($this->connectWebhook()),
                'browse' => $this->json($this->browse($b)),
                'import' => $this->json($this->import($b)),
                'sync' => $this->json(AzSync::run()),
                'order' => $this->json(AzOrders::view($orderId)),
                'order_preview' => $this->json(AzOrders::preview($orderId, $b)),
                'order_send' => $this->json(AzOrders::send($orderId, $b, $user->id)),
                'order_refresh' => $this->json(AzOrders::refresh($orderId)),
                'order_cancel' => $this->json(AzOrders::cancel($orderId, (string) ($b['reason'] ?? ''), $user->id)),
                'order_note' => $this->json(AzOrders::note($orderId, (string) ($b['text'] ?? ''))),
                default => $this->json(['error' => 'Invalid action'], 400),
            };
        } catch (\InvalidArgumentException $e) {
            return $this->json(['error' => $e->getMessage()], 422);
        } catch (AzException $e) {
            // Always 422 to our own page: Aziz Bazar's 401 must not look like the admin being signed out.
            return $this->json(['error' => $e->getMessage(), 'code' => $e->azCode], 422);
        }
    }

    private function save(array $b): Response
    {
        $key = trim((string) ($b['api_key'] ?? ''));
        if (! empty($b['remove_key'])) {
            AzSettings::putSecret('api_key', null);
            AzSettings::putSecret('webhook_secret', null);
        } elseif ($key !== '') {
            if (! preg_match('/^rsk_[A-Za-z0-9_\-]{8,200}$/', $key)) {
                throw new \InvalidArgumentException('That does not look like an Aziz Bazar API key (it starts with rsk_)');
            }
            AzClient::call('GET', '/me', [], null, $key); // refused keys are not saved
            AzSettings::putSecret('api_key', $key);
        }
        AzSettings::saveRules($b);

        return $this->json($this->status());
    }

    private function status(): array
    {
        $key = AzSettings::secret('api_key');
        $me = $error = null;
        if ($key !== null) {
            try {
                $d = AzClient::data('GET', '/me');
                $me = array_intersect_key($d, array_flip(['business_name', 'plan', 'balances', 'rules']));
            } catch (AzException $e) {
                $error = $e->getMessage();
            }
        }

        return ['has_key' => $key !== null, 'key_hint' => $key === null ? null : substr($key, 0, 8).'…', 'me' => $me, 'error' => $error,
            'rules' => AzSettings::rules(), 'webhook' => ['url' => $this->webhookUrl(), 'connected' => AzSettings::secret('webhook_secret') !== null,
                'last_event_at' => AzSettings::get('last_webhook')],
            'imported' => DB::table('az_products')->whereNotNull('product_id')->count(),
            'open_orders' => DB::table('az_orders')->where(fn ($q) => $q->whereNull('stage')->orWhereNotIn('stage', AzOrders::FINAL))->count(),
            'last_sync' => json_decode((string) AzSettings::get('last_sync'), true)];
    }

    private function webhookUrl(): string
    {
        return rtrim((string) config('app.url'), '/').'/functions/v1/azizbazar-webhook';
    }

    private function connectWebhook(): array
    {
        $url = $this->webhookUrl();
        if (! str_starts_with($url, 'https://')) {
            throw new \InvalidArgumentException('Instant updates need an https site address');
        }
        $res = AzClient::call('PUT', '/webhook', [], ['url' => $url, 'rotate_secret' => true]);
        $secret = self::findSecret($res);
        if ($secret === null) {
            throw new AzException('Aziz Bazar did not return a webhook secret', 'bad_answer');
        }
        AzSettings::putSecret('webhook_secret', $secret);
        try {
            AzClient::call('POST', '/webhook/test', ['url' => $url]);
        } catch (AzException) {
            // connected all the same; the page shows when the first message arrives
        }

        return $this->status();
    }

    private static function findSecret(array $a): ?string
    {
        foreach ($a as $v) {
            if (is_string($v) && str_starts_with($v, 'whsec_')) {
                return $v;
            }
            if (is_array($v) && ($s = self::findSecret($v)) !== null) {
                return $s;
            }
        }

        return null;
    }

    private function browse(array $b): array
    {
        $q = array_filter(['page' => max(1, (int) ($b['page'] ?? 1)), 'per_page' => max(1, min(100, (int) ($b['per_page'] ?? 40))),
            'search' => mb_substr(trim((string) ($b['search'] ?? '')), 0, 100), 'category' => mb_substr((string) ($b['category'] ?? ''), 0, 100),
            'in_stock' => empty($b['in_stock']) ? '' : 'true'], fn ($v) => $v !== '');
        $res = AzClient::call('GET', '/products', $q);
        $list = $res['data'] ?? [];
        $links = DB::table('az_products as a')->join('products as p', 'p.id', '=', 'a.product_id')->whereIn('a.az_id', array_column($list, 'id'))
            ->get(['a.az_id', 'p.id', 'p.price', 'p.is_active'])->keyBy('az_id');
        $items = array_map(function ($p) use ($links) {
            $l = $links[$p['id'] ?? ''] ?? null;
            $images = $p['images'] ?? [];

            return ['id' => $p['id'] ?? '', 'name' => $p['name'] ?? '', 'sku' => $p['sku'] ?? '', 'image' => $images[0]['url'] ?? null,
                'cost' => $p['your_cost'] ?? null, 'sell_price' => AzSettings::price($p), 'stock' => $p['total_stock'] ?? null,
                'in_stock' => (bool) ($p['in_stock'] ?? false), 'variants' => count($p['variants'] ?? []),
                'product_id' => $l->id ?? null, 'price' => $l ? (float) $l->price : null, 'published' => $l ? (bool) $l->is_active : null];
        }, $list);
        $categories = [];
        if (! empty($b['with_categories'])) {
            $categories = array_map(fn ($c) => ['id' => $c['id'] ?? '', 'name' => $c['name'] ?? '', 'count' => $c['product_count'] ?? 0], AzClient::data('GET', '/categories'));
        }

        return ['items' => $items, 'meta' => $res['meta'] ?? [], 'categories' => $categories];
    }

    /** A few products per request (photos are copied too); the page sends the next batch. */
    private function import(array $b): array
    {
        $ids = array_values(array_unique(array_filter((array) ($b['ids'] ?? []), fn ($i) => is_string($i) && preg_match('/^[A-Za-z0-9\-]{1,64}$/', $i))));
        if ($ids === [] || count($ids) > self::IMPORT_BATCH) {
            throw new \InvalidArgumentException('Choose 1 to '.self::IMPORT_BATCH.' products per request');
        }
        @set_time_limit(300);
        $publish = ! empty($b['publish']);
        $out = ['created' => 0, 'updated' => 0, 'failed' => []];
        foreach ($ids as $id) {
            try {
                $out[AzCatalog::upsert(AzClient::data('GET', '/products/'.$id), $publish)]++;
            } catch (\Throwable $e) {
                $out['failed'][] = ['id' => $id, 'error' => mb_substr($e->getMessage(), 0, 200)];
                if ($e instanceof AzException && in_array($e->status, [401, 403, 429], true)) {
                    throw $e;
                }
            }
        }

        return $out;
    }
}
