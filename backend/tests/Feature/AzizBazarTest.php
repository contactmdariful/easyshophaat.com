<?php

namespace Tests\Feature;

use App\Support\AzizBazar\AzOrders;
use App\Support\AzizBazar\AzSettings;
use App\Support\AzizBazar\AzSync;
use App\Support\Rest\TableMeta;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Aziz Bazar reseller: import, stock and price sync, sending orders, webhooks. Aziz Bazar itself is faked. */
class AzizBazarTest extends TestCase
{
    use RefreshDatabase;

    private const PID = '9b2f6c1e-5a3d-4f0e-9d8a-2c1b7e4f5a60';

    /** @var array<string, mixed> what the fake Aziz Bazar answers now */
    private array $remote = [];

    protected function setUp(): void
    {
        parent::setUp();
        TableMeta::flush();
        Cache::flush();
        Storage::fake('public');
        config(['app.url' => 'https://easyshophaat.com']);
        DB::table('storefront_revision')->updateOrInsert(['id' => 1], ['rev' => 1]);
        AzSettings::putSecret('api_key', 'rsk_test_0123456789');
        $this->remote = ['product' => $this->product(), 'order' => null];
        Http::fake(function ($request) {
            $path = parse_url($request->url(), PHP_URL_PATH);
            if (str_ends_with($path, '.png')) {
                return Http::response(base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), 200);
            }
            if (str_contains($path, '/products/')) {
                return Http::response(['data' => $this->remote['product']], 200);
            }
            if (str_ends_with($path, '/orders') || str_contains($path, '/orders/')) {
                return is_int($this->remote['order']) ? Http::response(['error' => ['code' => 'out_of_stock', 'message' => 'Not enough stock']], $this->remote['order'])
                    : Http::response(['data' => $this->remote['order']], 201);
            }

            return Http::response(['data' => []], 200);
        });
    }

    private function product(array $over = []): array
    {
        return array_merge(['id' => self::PID, 'sku' => 'SH-1', 'slug' => 'cotton-shirt', 'name' => 'Cotton Shirt', 'description_html' => '<p onclick="x()">Soft <b>cotton</b></p><script>bad()</script>',
            'highlights' => ['Easy wash'], 'categories' => [['id' => 'c1', 'name' => 'Men', 'slug' => 'men', 'parent_id' => null]],
            'images' => [['url' => 'https://azizbazar.com/storage/products/shirt-1.png', 'position' => 1]],
            'retail_price' => 800, 'compare_price' => 1000, 'your_cost' => 500, 'suggested_price' => 750, 'min_selling_price' => 510,
            'variants' => [['id' => 'vm', 'size' => 'M', 'color' => null, 'stock' => 5, 'in_stock' => true], ['id' => 'vl', 'size' => 'L', 'color' => null, 'stock' => 0, 'in_stock' => false]],
            'total_stock' => 5, 'in_stock' => true], $over);
    }

    private function login(string $role): array
    {
        $id = (string) Str::uuid();
        $email = $role.'-'.Str::random(6).'@easyshophaat.com';
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'password' => bcrypt('Secret123')]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'user_id' => $id, 'role' => $role]);
        $this->app['auth']->forgetGuards();
        $token = $this->postJson('/auth/v1/token?grant_type=password', ['email' => $email, 'password' => 'Secret123'])->json('access_token');
        $this->app['auth']->forgetGuards();

        return ['Authorization' => 'Bearer '.$token];
    }

    private function api(array $body, array $headers)
    {
        $this->app['auth']->forgetGuards();

        return $this->postJson('/functions/v1/azizbazar', $body, $headers);
    }

    private function import(): object
    {
        $this->api(['action' => 'import', 'ids' => [self::PID]], $this->login('admin'))->assertOk()->assertJsonPath('created', 1);

        return DB::table('products')->first();
    }

    private function stock(string $size): int
    {
        return (int) DB::table('product_variants as v')->join('sizes as s', 's.id', '=', 'v.size_id')->where('s.name', $size)->value('v.stock');
    }

    private function order(string $productId, string $status = 'confirmed'): string
    {
        $customer = (string) Str::uuid();
        DB::table('customers')->insert(['id' => $customer, 'name' => 'Karim', 'phone' => '8801712345678']);
        $id = (string) Str::uuid();
        DB::table('orders')->insert(['id' => $id, 'order_number' => '1001', 'customer_id' => $customer, 'customer_name' => 'Karim', 'customer_phone' => '8801712345678',
            'customer_address' => 'House 5, Road 2, Mirpur, Dhaka', 'status' => $status, 'shipping_zone' => 'inside_dhaka', 'subtotal' => 1500, 'shipping_cost' => 60, 'total' => 1560]);
        DB::table('order_items')->insert(['id' => (string) Str::uuid(), 'order_id' => $id, 'product_id' => $productId, 'product_name' => 'Cotton Shirt',
            'product_price' => 750, 'size' => 'M', 'quantity' => 2, 'total' => 1500]);

        return $id;
    }

    private function remoteOrder(string $stage): array
    {
        return ['id' => 'az-1', 'order_number' => 'RS-1', 'external_id' => 'easyshophaat.com#1001', 'stage' => $stage,
            'courier' => ['name' => null, 'tracking_code' => null], 'money' => ['customer_pays' => 1560, 'delivery' => 60, 'packaging' => 10]];
    }

    public function test_import_makes_a_draft_with_cost_variants_categories_and_local_photos(): void
    {
        $p = $this->import();
        $this->assertSame([0, '750.00', '500.00'], [(int) $p->is_active, (string) $p->price, (string) $p->cost_price]);
        $this->assertStringNotContainsString('script', $p->description_html);
        $this->assertStringNotContainsString('onclick', $p->description_html);
        $this->assertSame([5, 0], [$this->stock('M'), $this->stock('L')]);
        $this->assertStringStartsWith('https://easyshophaat.com/storage/v1/object/public/product-images/azizbazar/', DB::table('product_images')->value('image_url'));
        $this->assertSame(1, DB::table('product_categories')->count());
        $this->api(['action' => 'import', 'ids' => [self::PID]], $this->login('manager'))->assertOk()->assertJsonPath('updated', 1);
        $this->assertSame(1, DB::table('products')->count());
        $this->assertSame(2, DB::table('product_variants')->count());
    }

    public function test_sync_keeps_staff_price_but_never_below_the_minimum_and_hides_removed_products(): void
    {
        $p = $this->import();
        DB::table('products')->where('id', $p->id)->update(['price' => 900, 'is_active' => 1]);
        $item = ['product_id' => self::PID, 'available' => true, 'your_cost' => 600, 'suggested_price' => 700, 'min_selling_price' => 610,
            'variants' => [['id' => 'vm', 'stock' => 2, 'in_stock' => true], ['id' => 'vl', 'stock' => 3, 'in_stock' => true]]];
        $out = ['products' => 0, 'errors' => []];
        AzSync::applyItems([$item], $out);
        $this->assertSame(['900.00', '600.00'], [(string) DB::table('products')->value('price'), (string) DB::table('products')->value('cost_price')]);
        $this->assertSame([2, 3], [$this->stock('M'), $this->stock('L')]);

        AzSync::applyItems([['min_selling_price' => 950, 'your_cost' => 940] + $item], $out);
        $this->assertSame('950.00', (string) DB::table('products')->value('price'));

        AzSync::applyItems([['product_id' => self::PID, 'available' => false]], $out);
        $this->assertSame(0, (int) DB::table('products')->value('is_active'));
        $this->assertSame(0, $this->stock('M'));
        AzSync::applyItems([$item], $out);
        $this->assertSame(1, (int) DB::table('products')->value('is_active'));
    }

    public function test_stock_leaves_out_orders_not_yet_sent(): void
    {
        $p = $this->import();
        $this->order($p->id);
        $out = ['products' => 0, 'errors' => []];
        AzSync::applyItems([['product_id' => self::PID, 'available' => true, 'variants' => [['id' => 'vm', 'stock' => 5, 'in_stock' => true]]]], $out);
        $this->assertSame(3, $this->stock('M'));
    }

    public function test_the_orders_list_says_which_orders_can_be_sent(): void
    {
        $id = $this->order($this->import()->id);
        $other = (string) Str::uuid();
        $admin = $this->login('admin');
        $ask = fn () => $this->api(['action' => 'list', 'order_ids' => [$id, $other, 'x']], $admin)->assertOk();
        $ask()->assertJsonPath("orders.$id.state", 'send')->assertJsonMissingPath("orders.$other");
        DB::table('orders')->where('id', $id)->update(['consignment_id' => 'C1']);
        $ask()->assertJsonPath("orders.$id.state", 'send')->assertJsonPath("orders.$id.booked", true);
        DB::table('orders')->where('id', $id)->update(['status' => 'shipped']);
        $ask()->assertJsonPath("orders.$id.state", 'send'); // booked, not picked up yet
        DB::table('orders')->where('id', $id)->update(['status' => 'delivered']);
        $ask()->assertJsonPath("orders.$id.state", 'closed');
    }

    public function test_send_blocks_own_courier_and_follows_the_stages(): void
    {
        $p = $this->import();
        $id = $this->order($p->id);
        $h = $this->login('admin');
        $this->remote['order'] = $this->remoteOrder('pending_confirmation');
        $this->api(['action' => 'order_send', 'order_id' => $id], $h)->assertOk()->assertJsonPath('sent.number', 'RS-1');
        Http::assertSent(fn ($r) => str_ends_with($r->url(), '/orders') && $r['external_id'] === 'easyshophaat.com#1001' && $r['customer']['phone'] === '01712345678'
            && $r['customer_total'] == 1560 && $r['items'] === [['product_id' => self::PID, 'variant_id' => 'vm', 'quantity' => 2]]);
        $this->assertSame(70.0, (float) DB::table('orders')->value('courier_charge'));
        $this->api(['action' => 'order_send', 'order_id' => $id], $h)->assertStatus(422);
        $this->app['auth']->forgetGuards();
        $this->postJson('/functions/v1/courier/create-consignment', ['order_id' => $id, 'courier_code' => 'steadfast'], $h)->assertStatus(422)->assertJsonPath('error', 'Aziz Bazar is delivering this order. Do not book it with your courier.');

        AzOrders::applyRemote($id, $this->remoteOrder('delivered'));
        $this->assertSame('delivered', DB::table('orders')->value('status'));
        AzOrders::applyRemote($id, $this->remoteOrder('confirmed')); // never backwards
        $this->assertSame('delivered', DB::table('orders')->value('status'));
    }

    public function test_a_parcel_the_shop_booked_goes_with_its_id_and_keeps_the_shops_status(): void
    {
        $id = $this->order($this->import()->id);
        $courier = DB::table('couriers')->where('code', 'steadfast')->value('id');
        if ($courier === null) {
            $courier = (string) Str::uuid();
            DB::table('couriers')->insert(['id' => $courier, 'name' => 'Steadfast', 'code' => 'steadfast']);
        }
        DB::table('orders')->where('id', $id)->update(['courier_id' => $courier, 'consignment_id' => 'CN-555', 'tracking_code' => 'TR-555', 'status' => 'shipped']);
        $h = $this->login('admin');
        $this->remote['order'] = $this->remoteOrder('pending_confirmation');

        // Letting Aziz Bazar book as well would make a second parcel.
        $this->api(['action' => 'order_send', 'order_id' => $id, 'mode' => 'aziz'], $h)->assertStatus(422);
        $this->api(['action' => 'order_send', 'order_id' => $id, 'courier' => ['consignment_id' => 'OTHER-1']], $h)->assertOk()
            ->assertJsonPath('sent.self_booked', true)->assertJsonPath('sent.parcel_id', 'CN-555');
        Http::assertSent(fn ($r) => str_ends_with($r->url(), '/orders') && $r['courier'] === ['provider' => 'steadfast', 'consignment_id' => 'CN-555', 'tracking_code' => 'TR-555']);
        $this->assertNull(DB::table('orders')->value('courier_charge'));

        AzOrders::applyRemote($id, $this->remoteOrder('delivered'));
        $this->assertSame('shipped', DB::table('orders')->value('status'));

        DB::table('orders')->where('id', $id)->update(['status' => 'delivered']);
        AzOrders::reportCourier();
        AzOrders::reportCourier(); // told once
        $this->assertCount(1, Http::recorded(fn ($r) => str_ends_with($r->url(), '/courier-status') && $r['status'] === 'delivered'));
    }

    public function test_an_unbooked_order_can_go_with_a_parcel_id_typed_by_staff(): void
    {
        $id = $this->order($this->import()->id);
        if (! DB::table('couriers')->where('code', 'steadfast')->exists()) {
            DB::table('couriers')->insert(['id' => (string) Str::uuid(), 'name' => 'Steadfast', 'code' => 'steadfast']);
        }
        $h = $this->login('admin');
        $this->remote['order'] = $this->remoteOrder('pending_confirmation');
        $this->api(['action' => 'order_send', 'order_id' => $id, 'mode' => 'own'], $h)->assertStatus(422);
        $this->api(['action' => 'order_send', 'order_id' => $id, 'mode' => 'own', 'courier' => ['provider' => 'steadfast', 'consignment_id' => 'CN-9']], $h)->assertOk();
        $this->assertSame('CN-9', DB::table('orders')->value('consignment_id'));
    }

    public function test_a_refused_order_leaves_nothing_and_no_answer_keeps_it_marked(): void
    {
        $p = $this->import();
        $id = $this->order($p->id);
        $h = $this->login('admin');
        $this->remote['order'] = 422;
        $this->api(['action' => 'order_send', 'order_id' => $id], $h)->assertStatus(422);
        $this->assertSame(0, DB::table('az_orders')->count());
        $this->remote['order'] = 500;
        $this->api(['action' => 'order_send', 'order_id' => $id], $h)->assertStatus(422);
        $this->assertNull(DB::table('az_orders')->value('az_order_id'));
        $this->assertSame(1, DB::table('az_orders')->count());
    }

    public function test_webhook_needs_a_valid_recent_signature(): void
    {
        $this->import();
        AzSettings::putSecret('webhook_secret', 'whsec_test');
        $body = json_encode(['id' => 'd1', 'event' => 'inventory.updated', 'data' => ['items' => [['product_id' => self::PID, 'available' => true,
            'variants' => [['id' => 'vm', 'stock' => 1, 'in_stock' => true]]]]]]);
        $call = function (int $t, string $secret) use ($body) {
            return $this->call('POST', '/functions/v1/azizbazar-webhook', [], [], [],
                ['CONTENT_TYPE' => 'application/json', 'HTTP_X_AZIZBAZAR_SIGNATURE' => "t=$t,v1=".hash_hmac('sha256', "$t.$body", $secret)], $body);
        };
        $call(time(), 'wrong')->assertStatus(401);
        $call(time() - 3600, 'whsec_test')->assertStatus(401);
        $this->assertSame(5, $this->stock('M'));
        $call(time(), 'whsec_test')->assertOk();
        \App\Support\Background::drain();
        $this->assertSame(1, $this->stock('M'));
    }

    public function test_only_admins_touch_the_key_and_it_is_never_readable(): void
    {
        $this->api(['action' => 'save', 'api_key' => 'rsk_abcdefgh12345'], $this->login('manager'))->assertStatus(403);
        $this->api(['action' => 'status'], $this->login('staff'))->assertStatus(403);
        $this->api(['action' => 'status'], [])->assertStatus(401);
        $this->assertStringNotContainsString('rsk_test_0123456789', (string) DB::table('az_settings')->where('key', 'api_key')->value('value'));
        $this->assertStringNotContainsString('rsk_test_0123456789', $this->api(['action' => 'status'], $this->login('admin'))->getContent());
        foreach (['az_settings', 'az_orders', 'az_products'] as $t) {
            $this->getJson("/rest/v1/$t?select=*", $this->login('admin'))->assertStatus(404);
        }
    }
}
