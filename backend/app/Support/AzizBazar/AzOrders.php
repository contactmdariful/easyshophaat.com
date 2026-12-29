<?php

namespace App\Support\AzizBazar;

use App\Support\Db\Rows;
use App\Support\Sms\OrderNotifier;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Sending a shop order to Aziz Bazar and following it.
 *  - Only Aziz Bazar items are sent. An order that also has the shop's own items is "mixed": two parcels, and the
 *    shop's order status is left to staff.
 *  - external_id ("easyshophaat.com#1234") makes a repeated send harmless: Aziz Bazar returns the first order.
 *  - Two ways: Aziz Bazar books its own courier, or the shop has booked already and sends the parcel ID
 *    ("own"): Aziz Bazar only packs and hands over, the shop's courier collects and the shop tracks it.
 *  - A send without an answer keeps its row (az_order_id NULL), so the parcel cannot also be booked elsewhere.
 */
final class AzOrders
{
    public const FINAL = ['delivered', 'returned', 'cancelled'];

    private const RANK = ['pending' => 0, 'confirmed' => 1, 'shipped' => 2, 'delivered' => 3, 'returned' => 3, 'cancelled' => 3];

    private const STAGE_STATUS = ['confirmed' => 'confirmed', 'ready_to_ship' => 'confirmed', 'pickup_pending' => 'confirmed', 'in_transit' => 'shipped',
        'delivery_pending' => 'shipped', 'return_in_transit' => 'shipped', 'delivered' => 'delivered', 'returned' => 'returned', 'cancelled' => 'cancelled'];

    /**
     * @return array{items: list<array>, lines: list<array>, own: int, errors: list<string>, az_subtotal: float}
     */
    public static function lines(string $orderId): array
    {
        $rows = DB::table('order_items as oi')->leftJoin('az_products as ap', 'ap.product_id', '=', 'oi.product_id')
            ->where('oi.order_id', $orderId)->orderBy('oi.created_at')
            ->get(['oi.product_name', 'oi.size', 'oi.color', 'oi.quantity', 'oi.total', 'ap.az_id', 'ap.variants', 'ap.available']);
        $items = $lines = $errors = [];
        $own = 0;
        $subtotal = 0.0;
        foreach ($rows as $r) {
            if ($r->az_id === null) {
                $own++;

                continue;
            }
            $label = trim($r->product_name.' '.implode(' / ', array_filter([$r->size, $r->color])));
            $lines[] = ['name' => $label, 'quantity' => (int) $r->quantity, 'total' => (float) $r->total];
            $subtotal += (float) $r->total;
            if (! $r->available) {
                $errors[] = "$label: Aziz Bazar no longer offers this product";
            }
            $variant = self::matchVariant(json_decode((string) $r->variants, true) ?: [], (string) $r->size, (string) $r->color);
            if ($variant === false) {
                $errors[] = "$label: choose a size/colour that Aziz Bazar has (edit the order item)";

                continue;
            }
            $items[] = ['product_id' => $r->az_id] + ($variant !== null ? ['variant_id' => $variant] : []) + ['quantity' => (int) $r->quantity];
        }

        return ['items' => $items, 'lines' => $lines, 'own' => $own, 'errors' => $errors, 'az_subtotal' => round($subtotal, 2)];
    }

    /** @return string|null|false Aziz Bazar variant id; null when the product has none; false when nothing fits */
    public static function matchVariant(array $variants, string $size, string $color): string|null|false
    {
        $variants = array_values(array_filter($variants, fn ($v) => ($v['id'] ?? null) !== null));
        if ($variants === []) {
            return null;
        }
        $norm = fn (?string $s) => mb_strtolower(trim((string) $s));
        $size = $norm($size) === 'default' ? '' : $norm($size);
        $fit = array_values(array_filter($variants, fn ($v) => $norm($v['size'] ?? '') === $size && $norm($v['color'] ?? '') === $norm($color)));
        if (count($fit) >= 1) {
            return (string) $fit[0]['id'];
        }

        return count($variants) === 1 ? (string) $variants[0]['id'] : false;
    }

    /** Is this order (still) being handled by Aziz Bazar? */
    public static function active(string $orderId): ?object
    {
        $row = DB::table('az_orders')->where('order_id', $orderId)->first();

        return $row && $row->stage !== 'cancelled' ? $row : null;
    }

    /**
     * For the orders list: only orders with an Aziz Bazar item are returned.
     * state: send (can be sent now), sent, closed (status does not allow it). booked: the shop has a parcel ID.
     *
     * @return array<string, array{state: string, booked: bool, number: ?string, stage: ?string}>
     */
    public static function listState(array $ids): array
    {
        $ids = array_slice(array_values(array_filter($ids, fn ($i) => is_string($i) && Str::isUuid($i))), 0, 200);
        if ($ids === []) {
            return [];
        }
        $with = DB::table('order_items as oi')->join('az_products as ap', 'ap.product_id', '=', 'oi.product_id')
            ->whereIn('oi.order_id', $ids)->distinct()->pluck('oi.order_id')->all();
        if ($with === []) {
            return [];
        }
        $links = DB::table('az_orders')->whereIn('order_id', $with)->get()->keyBy('order_id');
        $out = [];
        foreach (DB::table('orders')->whereIn('id', $with)->get(['id', 'status', 'is_deleted', 'consignment_id', 'pickup_status']) as $o) {
            $link = $links[$o->id] ?? null;
            $link = $link && $link->stage !== 'cancelled' ? $link : null;
            $state = match (true) {
                $link !== null && $link->az_order_id !== null => 'sent',
                self::sendable($o) => 'send',
                default => 'closed',
            };
            $out[$o->id] = ['state' => $state, 'booked' => $o->consignment_id !== null, 'number' => $link->az_number ?? null, 'stage' => $link->stage ?? null];
        }

        return $out;
    }

    /** Still with the shop: Pending or Confirmed, or booked with its own courier and not picked up yet. */
    private static function sendable(object $o): bool
    {
        if ($o->is_deleted) {
            return false;
        }
        if (in_array($o->status, ['pending', 'confirmed'], true)) {
            return true;
        }

        // Booking can already say "shipped"; only the courier's own update proves the parcel has left.
        return $o->status === 'shipped' && $o->consignment_id !== null && ($o->pickup_status ?? 'not_picked') === 'not_picked'
            && ! DB::table('courier_status_events')->where('order_id', $o->id)->whereNotNull('target_status')->exists();
    }

    /** What would be sent, with the amounts staff may change. */
    public static function draft(string $orderId, array $in = []): array
    {
        $o = DB::table('orders')->where('id', $orderId)->first();
        if (! $o) {
            throw new \InvalidArgumentException('Order not found');
        }
        $l = self::lines($orderId);
        if ($l['lines'] === []) {
            throw new \InvalidArgumentException('This order has no Aziz Bazar product');
        }
        if (! self::sendable($o)) {
            throw new \InvalidArgumentException('This order has already left the shop (or is cancelled), so it cannot be sent');
        }
        $mixed = $l['own'] > 0;
        $phone = preg_replace('/\D/', '', (string) $o->customer_phone);
        $phone = str_starts_with($phone, '880') ? substr($phone, 2) : $phone;
        $paid = 0.0;
        if ($o->payment_status === 'paid') {
            $paid = (float) $o->total;
        } elseif (($o->advance_payment_status ?? '') === 'paid') {
            $paid = (float) $o->advance_payment_amount;
        }
        if ($mixed) {
            // Own items travel separately, so only the Aziz Bazar part (less its share of any discount) is collected there.
            $sub = (float) $o->subtotal;
            $share = $sub > 0 ? (float) ($o->discount_amount ?? 0) * $l['az_subtotal'] / $sub : 0.0;
            $default = max(0.0, round($l['az_subtotal'] - $share));
            $paid = 0.0;
        } else {
            $default = (float) $o->total;
        }
        $num = function (string $key, float $fallback) use ($in): float {
            $v = $in[$key] ?? null;
            if ($v === null || $v === '') {
                return $fallback;
            }
            if (! is_numeric($v) || (float) $v < 0 || (float) $v > 10_000_000) {
                throw new \InvalidArgumentException('Amounts must be numbers of 0 or more');
            }

            return round((float) $v, 2);
        };
        $amount = $num('amount', $default);
        $paid = min($num('customer_paid', $paid), $mixed ? PHP_FLOAT_MAX : $amount);
        $key = $mixed ? 'sale_amount' : 'customer_total';
        $host = preg_replace('/^www\./', '', (string) parse_url((string) config('app.url'), PHP_URL_HOST)) ?: 'easyshophaat.com';
        $prior = DB::table('az_orders')->where('order_id', $orderId)->first();
        $attempt = $prior ? ($prior->stage === 'cancelled' ? $prior->attempt + 1 : $prior->attempt) : 1;
        $note = mb_substr(trim((string) ($in['notes'] ?? '')), 0, 1000);
        [$mode, $courier, $courierErrors] = self::parcel($o, $mixed, $in);
        $body = ['external_id' => $host.'#'.($o->order_number ?? $o->id).($attempt > 1 ? '-'.$attempt : ''),
            'external_number' => (string) ($o->order_number ?? ''), 'source_site' => $host,
            'customer' => ['name' => (string) $o->customer_name, 'phone' => $phone, 'address' => (string) $o->customer_address],
            'shipping_zone' => $o->shipping_zone === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka',
            'items' => $l['items'], $key => $amount] + ($paid > 0 ? ['customer_paid' => $paid] : []) + ($note !== '' ? ['notes' => $note] : [])
            + ($mode === 'own' ? ['courier' => array_filter($courier, fn ($v) => $v !== '')] : []);

        return ['body' => $body, 'attempt' => $attempt, 'mixed' => $mixed, 'amount' => $amount, 'amount_type' => $key, 'customer_paid' => $paid,
            'lines' => $l['lines'], 'own_items' => $l['own'], 'errors' => array_merge($l['errors'], $courierErrors), 'phone' => $phone,
            'mode' => $mode, 'courier' => $courier, 'booked' => $o->consignment_id !== null];
    }

    /**
     * Who books the courier. An order the shop has booked (and whose parcel holds only Aziz Bazar items) must go
     * with that parcel ID: letting Aziz Bazar book too would make two parcels.
     *
     * @return array{0: string, 1: array{provider: string, consignment_id: string, tracking_code: string}, 2: list<string>}
     */
    private static function parcel(object $o, bool $mixed, array $in): array
    {
        $given = (array) ($in['courier'] ?? []);
        $text = fn (string $k) => mb_substr(trim((string) ($given[$k] ?? '')), 0, 100);
        $courier = ['provider' => mb_strtolower($text('provider')), 'consignment_id' => $text('consignment_id'), 'tracking_code' => $text('tracking_code')];
        $booked = (string) $o->consignment_id;
        $mode = in_array($in['mode'] ?? '', ['own', 'aziz'], true) ? $in['mode'] : ($booked !== '' ? 'own' : 'aziz');
        $errors = [];
        if ($booked !== '' && ! $mixed) {
            if ($mode !== 'own') {
                $errors[] = 'This order is already booked with your courier: send it with that parcel ID, or cancel the booking first';
                $mode = 'own';
            }
            $courier['consignment_id'] = $booked;
            $courier['tracking_code'] = (string) $o->tracking_code;
            $courier['provider'] = (string) (DB::table('couriers')->where('id', $o->courier_id)->value('code') ?? $courier['provider']);
        }
        if ($mode === 'own') {
            if ($courier['provider'] === '') {
                $errors[] = 'Choose the courier you booked';
            }
            if (! preg_match('/^[A-Za-z0-9_\-]{3,100}$/', $courier['consignment_id'])) {
                $errors[] = 'Enter the parcel ID from your courier';
            }
            if ($mixed && $booked !== '' && $courier['consignment_id'] === $booked) {
                $errors[] = 'That parcel also holds your own products. Book a separate parcel for the Aziz Bazar items';
            }
        }

        return [$mode, $courier, $errors];
    }

    public static function preview(string $orderId, array $in): array
    {
        $d = self::draft($orderId, $in);
        $preview = $risk = null;
        if ($d['errors'] === []) {
            $preview = AzClient::data('POST', '/orders/preview', [], $d['body']);
            try {
                $risk = AzClient::data('GET', '/customers/risk', ['phone' => $d['phone']]);
            } catch (AzException) {
                // the record is a help, not a condition
            }
        }

        return array_diff_key($d, ['body' => 1, 'phone' => 1, 'attempt' => 1])
            + ['preview' => $preview, 'risk' => $risk, 'couriers' => DB::table('couriers')->where('is_active', 1)->orderBy('name')->pluck('code')->all()];
    }

    public static function send(string $orderId, array $in, ?string $userId): array
    {
        $lock = 'azo:'.md5($orderId);
        if ((int) DB::scalar('SELECT GET_LOCK(?, 10)', [$lock]) !== 1) {
            throw new \InvalidArgumentException('This order is being sent already');
        }
        try {
            $prior = self::active($orderId);
            if ($prior && $prior->az_order_id !== null) {
                throw new \InvalidArgumentException('This order was already sent to Aziz Bazar ('.$prior->az_number.')');
            }
            $d = self::draft($orderId, $in);
            if ($d['errors'] !== []) {
                throw new \InvalidArgumentException(implode('. ', $d['errors']));
            }
            $body = $d['body'];
            $before = DB::table('az_orders')->where('order_id', $orderId)->first(); // an earlier cancelled attempt
            DB::table('az_orders')->updateOrInsert(['order_id' => $orderId], ['external_id' => $body['external_id'], 'attempt' => $d['attempt'],
                'az_order_id' => null, 'az_number' => null, 'stage' => null, 'mixed' => $d['mixed'], 'courier_name' => null, 'tracking_code' => null,
                'money' => null, 'notes' => null, 'cancel_requested_at' => null,
                'self_booked' => $d['mode'] === 'own', 'parcel_id' => $d['mode'] === 'own' ? $d['courier']['consignment_id'] : null, 'reported_status' => null, 'last_error' => null, 'sent_by' => $userId, 'sent_at' => now('UTC')->format('Y-m-d H:i:s')]);
            try {
                $data = AzClient::data('POST', '/orders', [], $body);
                if (($data['id'] ?? '') === '') {
                    throw new AzException('Aziz Bazar sent an unexpected answer', 'bad_answer', 0);
                }
            } catch (AzException $e) {
                // A refusal of a repeat says nothing about the first try: ask what Aziz Bazar really has.
                if ($e->isRefusal() && ($e->azCode === 'idempotency_conflict' || ($before && $before->stage !== 'cancelled'))) {
                    try {
                        self::applyRemote($orderId, AzClient::data('GET', '/orders/'.rawurlencode('ext:'.$body['external_id'])));

                        return self::view($orderId);
                    } catch (AzException $lookup) {
                        if ($lookup->status !== 404) {
                            throw $e; // the unconfirmed row stays
                        }
                    }
                }
                if ($e->isRefusal()) {
                    // Nothing was created. An earlier cancelled attempt stays on record, so the next try gets a new number.
                    DB::table('az_orders')->where('order_id', $orderId)->delete();
                    if ($before && $before->stage === 'cancelled') {
                        DB::table('az_orders')->insert((array) $before);
                    }
                } else {
                    DB::table('az_orders')->where('order_id', $orderId)->update(['last_error' => mb_substr($e->getMessage(), 0, 255)]);
                    throw new AzException('No clear answer from Aziz Bazar. Press Send again: it cannot create a second order. ('.$e->getMessage().')', $e->azCode, 0);
                }
                throw $e;
            }
            self::applyRemote($orderId, $data);
            if ($d['mode'] === 'own' && ! $d['booked'] && ! $d['mixed']) {
                self::keepParcel($orderId, $d['courier']);
            }
            self::event($orderId, 'azizbazar_sent', (string) ($data['order_number'] ?? ''), $userId);

            return self::view($orderId);
        } finally {
            DB::scalar('SELECT RELEASE_LOCK(?)', [$lock]);
        }
    }

    /** A parcel booked in the courier's own panel: note it on the order, so the shop's courier sync follows it. */
    private static function keepParcel(string $orderId, array $courier): void
    {
        $id = DB::table('couriers')->where('code', $courier['provider'])->value('id');
        if ($id !== null) {
            Rows::update('orders', ['id' => $orderId], ['courier_id' => $id, 'consignment_id' => $courier['consignment_id'],
                'tracking_code' => $courier['tracking_code'] ?: $courier['consignment_id']]);
        }
    }

    /** Parcels the shop booked itself: tell Aziz Bazar how they went. It never moves money there. */
    public static function reportCourier(): void
    {
        $say = ['shipped' => 'in_transit', 'delivered' => 'delivered', 'returned' => 'returned'];
        $rows = DB::table('az_orders as a')->join('orders as o', 'o.id', '=', 'a.order_id')->where('a.self_booked', 1)->whereNotNull('a.az_order_id')
            ->whereIn('o.status', array_keys($say))->where('a.sent_at', '>', now('UTC')->subDays(60)->format('Y-m-d H:i:s'))
            ->where(fn ($q) => $q->whereNull('a.stage')->orWhere('a.stage', '!=', 'cancelled'))
            ->orderByDesc('a.sent_at')->limit(100)->get(['a.order_id', 'a.az_order_id', 'a.reported_status', 'o.status']);
        foreach ($rows as $r) {
            if ($r->reported_status === $say[$r->status]) {
                continue;
            }
            try {
                AzClient::call('POST', '/orders/'.rawurlencode($r->az_order_id).'/courier-status', [], ['status' => $say[$r->status]]);
                DB::table('az_orders')->where('order_id', $r->order_id)->update(['reported_status' => $say[$r->status]]);
            } catch (AzException $e) {
                if (! $e->isRefusal()) {
                    return; // Aziz Bazar is unreachable: next time
                }
                // usually not handed over yet: asked again at the next sync
            }
        }
    }

    /** Record Aziz Bazar's view of an order and move the shop's order forward to match (never backwards). */
    public static function applyRemote(string $orderId, array $data): void
    {
        $notify = null;
        DB::transaction(function () use ($orderId, $data, &$notify) {
            $link = DB::table('az_orders')->where('order_id', $orderId)->lockForUpdate()->first();
            $o = DB::table('orders')->where('id', $orderId)->lockForUpdate()->first();
            if (! $link || ! $o) {
                return;
            }
            // A late message about an earlier, cancelled attempt must not overwrite the current one.
            if (isset($data['external_id']) && $data['external_id'] !== $link->external_id) {
                return;
            }
            $stage = (string) ($data['stage'] ?? $link->stage);
            $courier = (array) ($data['courier'] ?? []);
            $money = (array) ($data['money'] ?? []);
            $tracking = mb_substr((string) ($courier['tracking_code'] ?? ''), 0, 100) ?: null;
            DB::table('az_orders')->where('order_id', $orderId)->update(['az_order_id' => (string) ($data['id'] ?? $link->az_order_id),
                'az_number' => mb_substr((string) ($data['order_number'] ?? $link->az_number), 0, 40), 'stage' => mb_substr($stage, 0, 30),
                'courier_name' => mb_substr((string) ($courier['name'] ?? ''), 0, 80) ?: null, 'tracking_code' => $tracking,
                'money' => json_encode($money, JSON_UNESCAPED_UNICODE), 'notes' => json_encode(array_slice((array) ($data['notes'] ?? []), -10), JSON_UNESCAPED_UNICODE),
                'collect_amount' => $data['courier_collects'] ?? $money['courier_collects'] ?? max(0, (float) ($money['customer_pays'] ?? 0)),
                'last_error' => null, 'synced_at' => now('UTC')->format('Y-m-d H:i:s')]);

            // With the shop's own courier, the order's status and courier cost stay the shop's.
            if ($link->mixed || $link->self_booked || $o->is_deleted) {
                return;
            }
            $set = [];
            // Finance: the delivery and packaging Aziz Bazar keeps are this order's courier cost.
            if (in_array($o->courier_charge_source, [null, 'azizbazar'], true)) {
                $charge = $stage === 'cancelled' ? null : (float) ($money['delivery'] ?? 0) + (float) ($money['packaging'] ?? 0);
                if ($charge !== null && $charge <= 0) {
                    $charge = null;
                }
                if (($charge === null) !== ($o->courier_charge === null) || ($charge !== null && abs($charge - (float) $o->courier_charge) >= 0.01)) {
                    $set += ['courier_charge' => $charge, 'courier_charge_source' => $charge === null ? null : 'azizbazar'];
                }
            }
            if ($tracking !== null && $o->consignment_id === null && $o->tracking_code !== $tracking) {
                $set['tracking_code'] = $tracking;
            }
            $status = self::STAGE_STATUS[$stage] ?? null;
            $from = self::RANK[$o->status] ?? null;
            if ($status !== null && $from !== null && $from < 3 && self::RANK[$status] > $from && ! ($status === 'cancelled' && $from > 1)) {
                $set['status'] = $status;
                if (in_array($status, ['returned', 'cancelled'], true)) {
                    $set['return_status'] = $status === 'returned' ? 'inspected' : $o->return_status; // goods go back to Aziz Bazar, not here
                }
                $notify = ['order_id' => $orderId, 'new_status' => $status] + ($tracking ? ['tracking_code' => $tracking] : []);
            }
            $set === [] || Rows::update('orders', ['id' => $orderId], $set);
        });
        if ($notify !== null) {
            try {
                OrderNotifier::handle($notify, false); // the same customer messages as any other status change
            } catch (\Throwable $e) {
                Log::error('AZIZBAZAR_SMS_E01', ['error' => $e->getMessage()]);
            }
        }
    }

    public static function refresh(string $orderId): array
    {
        $link = DB::table('az_orders')->where('order_id', $orderId)->first();
        if (! $link) {
            throw new \InvalidArgumentException('This order was not sent to Aziz Bazar');
        }
        $ref = $link->az_order_id ?? 'ext:'.$link->external_id;
        try {
            self::applyRemote($orderId, AzClient::data('GET', '/orders/'.rawurlencode($ref)));
        } catch (AzException $e) {
            // A send still on its way also looks like 404, so only an older attempt is given up.
            if ($link->az_order_id === null && $e->status === 404 && $link->sent_at < now('UTC')->subMinutes(3)->format('Y-m-d H:i:s')) {
                DB::table('az_orders')->where('order_id', $orderId)->delete(); // it never arrived
            } else {
                throw $e;
            }
        }

        return self::view($orderId);
    }

    public static function cancel(string $orderId, string $reason, ?string $userId): array
    {
        $link = self::active($orderId);
        if (! $link || $link->az_order_id === null) {
            throw new \InvalidArgumentException('Nothing to cancel at Aziz Bazar (refresh the status first)');
        }
        $res = AzClient::call('POST', '/orders/'.rawurlencode($link->az_order_id).'/cancel', [], ['reason' => mb_substr($reason ?: 'Cancelled by the shop', 0, 300)]);
        DB::table('az_orders')->where('order_id', $orderId)->update(['cancel_requested_at' => now('UTC')->format('Y-m-d H:i:s')]);
        self::event($orderId, 'azizbazar_cancel', (string) ($res['meta']['result'] ?? 'requested'), $userId);
        if (is_array($res['data'] ?? null) && isset($res['data']['stage'])) {
            self::applyRemote($orderId, $res['data']);
        } else {
            self::refresh($orderId);
        }

        return self::view($orderId) + ['result' => (string) ($res['meta']['result'] ?? 'requested')];
    }

    public static function note(string $orderId, string $text): array
    {
        $link = self::active($orderId);
        $text = trim($text);
        if (! $link || $link->az_order_id === null || $text === '') {
            throw new \InvalidArgumentException('Write a message for an order that is at Aziz Bazar');
        }
        AzClient::call('POST', '/orders/'.rawurlencode($link->az_order_id).'/notes', [], ['text' => mb_substr($text, 0, 1000), 'for' => 'team']);

        return self::refresh($orderId);
    }

    /** For the order page. */
    public static function view(string $orderId): array
    {
        $l = self::lines($orderId);
        $r = DB::table('az_orders')->where('order_id', $orderId)->first();

        return ['has_items' => $l['lines'] !== [], 'mixed' => $l['own'] > 0, 'lines' => $l['lines'], 'sent' => $r === null ? null : [
            'number' => $r->az_number, 'stage' => $r->stage, 'unconfirmed' => $r->az_order_id === null, 'courier' => $r->courier_name,
            'tracking_code' => $r->tracking_code, 'money' => json_decode((string) $r->money, true), 'notes' => json_decode((string) $r->notes, true) ?: [],
            'self_booked' => (bool) $r->self_booked, 'parcel_id' => $r->parcel_id,
            'error' => $r->last_error, 'cancel_requested' => $r->cancel_requested_at !== null, 'external_id' => $r->external_id,
        ]];
    }

    private static function event(string $orderId, string $type, string $value, ?string $userId): void
    {
        \App\Support\Rest\Hooks\OrderTriggers::event($orderId, $type, null, null, $value, $userId ? 'admin' : 'system', $userId);
    }
}
