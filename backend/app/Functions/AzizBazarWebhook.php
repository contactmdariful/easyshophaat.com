<?php

namespace App\Functions;

use App\Support\AzizBazar\AzCatalog;
use App\Support\AzizBazar\AzClient;
use App\Support\AzizBazar\AzOrders;
use App\Support\AzizBazar\AzSettings;
use App\Support\AzizBazar\AzSync;
use App\Support\Background;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Aziz Bazar's webhook (/functions/v1/azizbazar-webhook). Public, so nothing is read before the signature
 * (HMAC-SHA256 of "<t>.<raw body>", at most 10 minutes old) is right. Payloads carry the current state, so a
 * repeat is harmless. The work runs after the answer has gone (Aziz Bazar waits 10 seconds).
 */
final class AzizBazarWebhook extends EdgeFunction
{
    public function handle(Request $request, string $subpath): Response
    {
        if (! $request->isMethod('POST')) {
            return $this->json(['error' => 'Method not allowed'], 405);
        }
        $secret = AzSettings::secret('webhook_secret');
        $body = $request->getContent();
        parse_str(str_replace(',', '&', (string) $request->header('X-AzizBazar-Signature')), $sig);
        $t = is_string($sig['t'] ?? null) ? $sig['t'] : '';
        $v1 = is_string($sig['v1'] ?? null) ? $sig['v1'] : '';
        if ($secret === null || $v1 === '' || ! ctype_digit($t) || abs(time() - (int) $t) > 600
            || ! hash_equals(hash_hmac('sha256', $t.'.'.$body, $secret), $v1)) {
            return $this->json(['error' => 'Bad signature'], 401);
        }
        $event = json_decode($body, true);
        if (! is_array($event)) {
            return $this->json(['error' => 'Bad request'], 400);
        }
        AzSettings::put('last_webhook', now('UTC')->toIso8601ZuluString());
        Background::run('AZIZBAZAR_WEBHOOK_E01', fn () => self::apply($event));

        return $this->json(['ok' => true]);
    }

    private static function apply(array $event): void
    {
        $data = (array) ($event['data'] ?? []);
        $out = ['products' => 0, 'errors' => []];
        switch ((string) ($event['event'] ?? '')) {
            case 'inventory.updated':
                AzSync::applyItems((array) ($data['items'] ?? []), $out);
                break;
            case 'product.created':
            case 'product.updated':
                $id = (string) ($data['product']['id'] ?? '');
                $here = DB::table('az_products')->where('az_id', $id)->whereNotNull('product_id')->exists();
                // An update must not add a product. The whole product is read again, never taken from the message.
                if (preg_match('/^[A-Za-z0-9\-]{1,64}$/', $id) && ($here || ($event['event'] === 'product.created' && AzSettings::rules()['auto_new']))) {
                    AzCatalog::upsert(AzClient::data('GET', '/products/'.$id));
                }
                break;
            case 'product.removed':
                AzCatalog::applyInventory(['product_id' => (string) ($data['product_id'] ?? ''), 'available' => false]);
                break;
            case 'order.created':
            case 'order.updated':
            case 'order.note_added':
                $o = (array) ($data['order'] ?? []);
                $ext = (string) ($o['external_id'] ?? '');
                if ($ext !== '' && ($id = DB::table('az_orders')->where('external_id', $ext)->value('order_id'))) {
                    AzOrders::applyRemote($id, $o);
                }
                break;
        }
    }
}
