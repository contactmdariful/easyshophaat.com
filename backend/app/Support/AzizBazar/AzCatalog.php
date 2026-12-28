<?php

namespace App\Support\AzizBazar;

use App\Support\Db\Rows;
use App\Support\Orders\OrderStock;
use App\Support\Rest\Hooks\WriteHooks;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Aziz Bazar products in this shop: import, then keep stock, price and availability right.
 * Names, descriptions and photos staff have changed here are left alone; so is a price staff have set
 * (unless it falls below Aziz Bazar's minimum).
 */
final class AzCatalog
{
    /** Shop stock for a product Aziz Bazar does not count (no sizes/colours) while it says "in stock". */
    public const UNTRACKED_STOCK = 999;

    private const MAX_IMAGES = 8;

    private const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

    /** Create or refresh the shop product for one full Aziz Bazar product. @return 'created'|'updated' */
    public static function upsert(array $p, bool $publishNew = false): string
    {
        $azId = (string) ($p['id'] ?? '');
        if ($azId === '' || strlen($azId) > 64 || trim((string) ($p['name'] ?? '')) === '') {
            throw new \InvalidArgumentException('Aziz Bazar sent a product without an id or name');
        }
        $lock = 'az:'.md5($azId);
        if ((int) DB::scalar('SELECT GET_LOCK(?, 30)', [$lock]) !== 1) {
            throw new \RuntimeException('This product is being imported already');
        }
        try {
            $link = DB::table('az_products')->where('az_id', $azId)->first();
            $images = self::sourceImages($p);
            $imagesHash = sha1(json_encode($images));
            $localImages = null;
            if (! $link || ! $link->product_id || $link->images_hash !== $imagesHash) {
                $localImages = self::storeImages($azId, $images); // downloads happen outside the transaction
            }
            $result = DB::transaction(function () use ($p, $azId, $link, $publishNew, $imagesHash, $localImages) {
                $name = mb_substr(trim((string) $p['name']), 0, 255);
                $html = self::description($p);
                $short = mb_substr(trim((string) ($p['short_description'] ?? '')), 0, 500) ?: null;
                $contentHash = sha1($name."\n".$html);
                $product = $link && $link->product_id ? DB::table('products')->where('id', $link->product_id)->first() : null;
                $variants = self::variantList($p);
                if (! $product) {
                    $id = (string) Str::uuid();
                    $price = AzSettings::price($p);
                    Rows::insert('products', ['id' => $id, 'name_en' => $name, 'slug' => self::slug($p), 'sku' => mb_substr((string) ($p['sku'] ?? ''), 0, 100) ?: null,
                        'price' => $price, 'compare_price' => self::compare($p, $price), 'cost_price' => $p['your_cost'] ?? null, 'is_active' => $publishNew,
                        'is_featured' => false, 'brand_id' => self::brand($p['brand'] ?? null), 'short_description' => $short, 'description_html' => $html ?: null]);
                    foreach (self::categories($p['categories'] ?? []) as $cid) {
                        DB::table('product_categories')->insert(['id' => (string) Str::uuid(), 'product_id' => $id, 'category_id' => $cid]);
                    }
                    self::writeImages($id, $name, $localImages ?? []);
                    foreach ($variants as $v) {
                        self::createVariant($id, $v);
                    }
                    DB::table('az_products')->updateOrInsert(['az_id' => $azId], ['product_id' => $id, 'variants' => json_encode($variants, JSON_UNESCAPED_UNICODE),
                        'set_price' => $price, 'content_hash' => $contentHash, 'images_hash' => $imagesHash, 'images_set' => json_encode($localImages ?? []),
                        'available' => true, 'was_active' => false]);
                    $out = 'created';
                } else {
                    $set = [];
                    // Unchanged since the last sync → follow Aziz Bazar; edited here → keep the shop's text.
                    if ($link->content_hash !== $contentHash && sha1($product->name_en."\n".(string) $product->description_html) === $link->content_hash) {
                        $set += ['name_en' => $name, 'description_html' => $html ?: null, 'short_description' => $short];
                    }
                    $set === [] || Rows::update('products', ['id' => $product->id], $set);
                    $meta = ['variants' => json_encode($variants, JSON_UNESCAPED_UNICODE)];
                    isset($set['name_en']) && ($meta['content_hash'] = $contentHash);
                    if ($localImages !== null) {
                        $current = DB::table('product_images')->where('product_id', $product->id)->orderBy('sort_order')->pluck('image_url')->all();
                        if ($current === (json_decode((string) $link->images_set, true) ?: []) && ($localImages !== [] || self::sourceImages($p) === [])) {
                            DB::table('product_images')->where('product_id', $product->id)->delete();
                            self::writeImages($product->id, $name, $localImages);
                            $meta['images_set'] = json_encode($localImages);
                        }
                        $meta['images_hash'] = $imagesHash;
                    }
                    foreach ($variants as $v) {
                        self::findVariant($product->id, $v) ?? self::createVariant($product->id, $v);
                    }
                    DB::table('az_products')->where('az_id', $azId)->update($meta);
                    $out = 'updated';
                }
                WriteHooks::afterWrite('product_images');
                WriteHooks::afterWrite('product_variants');

                return $out;
            });
            self::applyInventory(['product_id' => $azId, 'available' => true] + $p);

            return $result;
        } finally {
            DB::scalar('SELECT RELEASE_LOCK(?)', [$lock]);
        }
    }

    /**
     * One row of the /inventory feed (also the webhook's items).
     * @return bool false when the product is not imported here; true when applied
     */
    public static function applyInventory(array $item, ?array $held = null): bool
    {
        $azId = (string) ($item['product_id'] ?? '');
        $link = $azId === '' ? null : DB::table('az_products')->where('az_id', $azId)->first();
        if (! $link || ! $link->product_id) {
            return false;
        }

        return DB::transaction(function () use ($item, $link, $held) {
            $product = DB::table('products')->where('id', $link->product_id)->lockForUpdate()->first();
            if (! $product) {
                return false;
            }
            $now = now('UTC')->format('Y-m-d H:i:s');
            if (($item['available'] ?? true) === false) {
                if ($link->available) {
                    DB::table('az_products')->where('az_id', $link->az_id)->update(['available' => false, 'was_active' => (bool) $product->is_active, 'synced_at' => $now]);
                    Rows::update('products', ['id' => $product->id], ['is_active' => false]);
                }
                self::setStock($product->id, [], $held);

                return true;
            }
            $meta = ['synced_at' => $now, 'available' => true];
            $set = [];
            if (! $link->available && $link->was_active) {
                $set['is_active'] = true;
            }
            if (isset($item['your_cost'])) {
                $meta['your_cost'] = $item['your_cost'];
                $meta['min_price'] = $item['min_selling_price'] ?? null;
                if ((float) $product->cost_price !== (float) $item['your_cost']) {
                    $set['cost_price'] = $item['your_cost'];
                }
                $price = AzSettings::price($item);
                $current = (float) $product->price;
                $floor = (float) ($item['min_selling_price'] ?? $item['your_cost']);
                if ($link->set_price === null || abs($current - (float) $link->set_price) < 0.01) {
                    $meta['set_price'] = $price;
                } elseif ($current < $floor) {
                    $price = $floor; // still the staff's price: set_price stays, so later syncs keep it
                } else {
                    $price = $current;
                }
                if (abs($price - $current) >= 0.01) {
                    $set['price'] = $price;
                    $set['compare_price'] = self::compare($item + ['compare_price' => $product->compare_price], $price);
                }
            }
            $set === [] || Rows::update('products', ['id' => $product->id], $set);

            $known = collect(json_decode((string) $link->variants, true) ?: [])->keyBy('id');
            $stock = [];
            $sent = is_array($item['variants'] ?? null) ? $item['variants'] : [];
            if ($sent === []) {
                $stock[] = [['size' => null, 'color' => null], ($item['in_stock'] ?? true)
                    ? (int) ($item['total_stock'] ?? self::UNTRACKED_STOCK) : 0];
            }
            foreach ($sent as $v) {
                if ($known->has($v['id'] ?? '')) {
                    $stock[] = [$known[$v['id']], ($v['in_stock'] ?? true) ? max(0, (int) ($v['stock'] ?? 0)) : 0];
                }
            }
            DB::table('az_products')->where('az_id', $link->az_id)->update($meta);
            self::setStock($product->id, $stock, $held);

            return true;
        });
    }

    /** True when the feed names a size/colour this shop has not seen: the whole product must be read again. */
    public static function hasNewVariant(array $item): bool
    {
        $link = DB::table('az_products')->where('az_id', (string) ($item['product_id'] ?? ''))->first(['variants', 'product_id']);
        if (! $link || ! $link->product_id) {
            return false;
        }
        $known = array_column(json_decode((string) $link->variants, true) ?: [], 'id');
        foreach ((array) ($item['variants'] ?? []) as $v) {
            if (! in_array($v['id'] ?? '', $known, true)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Units held by shop orders that are placed but not yet sent to Aziz Bazar: its stock figure does not know
     * about them yet, so they come off what the shop may still sell. @return array<string, int> variant id → units
     */
    public static function unsentHeld(): array
    {
        $items = DB::table('order_items as oi')->join('orders as o', 'o.id', '=', 'oi.order_id')
            ->join('az_products as ap', 'ap.product_id', '=', 'oi.product_id')
            ->leftJoin('az_orders as ao', 'ao.order_id', '=', 'o.id')
            ->where(fn ($q) => $q->whereNull('ao.order_id')->orWhere('ao.stage', 'cancelled'))
            ->whereNotIn('o.status', ['abandoned', 'cancelled', ...OrderStock::OUT])
            ->whereNull('o.stock_out_at')->whereNull('o.stock_released_at')
            ->get(['oi.product_id', 'oi.size', 'oi.color', 'oi.quantity']);
        $out = [];
        foreach ($items as $item) {
            if ($v = OrderStock::variantFor($item)) {
                $out[$v->id] = ($out[$v->id] ?? 0) + max(0, (int) $item->quantity);
            }
        }

        return $out;
    }

    /** @param list<array{0: array{size: ?string, color: ?string}, 1: int}> $stock sizes/colours not listed become 0 */
    private static function setStock(string $productId, array $stock, ?array $held): void
    {
        $held ??= self::unsentHeld();
        $target = [];
        foreach ($stock as [$v, $n]) {
            if ($row = self::findVariant($productId, $v)) {
                $target[$row->id] = max(0, $n - ($held[$row->id] ?? 0));
            }
        }
        $changed = false;
        foreach (DB::table('product_variants')->where('product_id', $productId)->lockForUpdate()->get(['id', 'stock']) as $row) {
            $n = $target[$row->id] ?? 0;
            if ((int) $row->stock !== $n) {
                DB::table('product_variants')->where('id', $row->id)->update(['stock' => $n]);
                $changed = true;
            }
        }
        $changed && WriteHooks::afterWrite('product_variants');
    }

    /** @return list<array{id: ?string, size: ?string, color: ?string, hex: ?string, sku: ?string}> */
    private static function variantList(array $p): array
    {
        $out = [];
        foreach ((array) ($p['variants'] ?? []) as $v) {
            $out[] = ['id' => (string) ($v['id'] ?? ''), 'size' => self::label($v['size'] ?? null), 'color' => self::label($v['color'] ?? null),
                'hex' => is_string($v['color_hex'] ?? null) ? $v['color_hex'] : null, 'sku' => is_string($v['sku'] ?? null) ? $v['sku'] : null];
        }

        return $out === [] ? [['id' => null, 'size' => null, 'color' => null, 'hex' => null, 'sku' => null]] : $out;
    }

    private static function label(mixed $v): ?string
    {
        $v = is_scalar($v) ? mb_substr(trim((string) $v), 0, 100) : '';

        return $v === '' ? null : $v;
    }

    /** The shop variant for an Aziz Bazar size/colour (by name, so editing the product does not lose the link). */
    private static function findVariant(string $productId, array $v): ?object
    {
        $q = DB::table('product_variants as pv')->leftJoin('sizes as s', 's.id', '=', 'pv.size_id')->leftJoin('colors as c', 'c.id', '=', 'pv.color_id')
            ->where('pv.product_id', $productId);
        foreach (['size' => ['s', 'pv.size_id'], 'color' => ['c', 'pv.color_id']] as $k => [$alias, $fk]) {
            ($v[$k] ?? null) === null ? $q->whereNull($fk) : $q->whereRaw("lower($alias.name) = lower(?)", [$v[$k]]);
        }

        return $q->orderBy('pv.created_at')->first(['pv.id', 'pv.stock']);
    }

    private static function createVariant(string $productId, array $v): object
    {
        $sizeId = $colorId = null;
        if ($v['size'] !== null) {
            $sizeId = DB::table('sizes')->whereRaw('lower(name) = lower(?)', [$v['size']])->value('id')
                ?? Rows::insert('sizes', ['name' => $v['size']])['id'];
        }
        if ($v['color'] !== null) {
            $hex = preg_match('/^#[0-9a-fA-F]{6}$/', (string) $v['hex']) ? $v['hex'] : '#000000';
            $colorId = DB::table('colors')->whereRaw('lower(name) = lower(?)', [$v['color']])->value('id')
                ?? Rows::insert('colors', ['name' => $v['color'], 'hex_code' => $hex])['id'];
        }
        $row = Rows::insert('product_variants', ['id' => (string) Str::uuid(), 'product_id' => $productId, 'size_id' => $sizeId, 'color_id' => $colorId, 'stock' => 0]);

        return (object) ['id' => $row['id'], 'stock' => 0];
    }

    private static function compare(array $p, float $price): ?float
    {
        $c = (float) ($p['compare_price'] ?? 0);

        return $c > $price ? $c : null;
    }

    private static function slug(array $p): string
    {
        $base = mb_substr(Str::slug((string) ($p['slug'] ?? $p['name']), '-'), 0, 180) ?: 'item-'.Str::lower(Str::random(6));
        $slug = $base;
        for ($i = 2; DB::table('products')->where('slug', $slug)->exists(); $i++) {
            $slug = $base.'-'.$i;
        }

        return $slug;
    }

    private static function brand(mixed $b): ?string
    {
        $name = is_array($b) ? trim((string) ($b['name'] ?? '')) : '';
        if ($name === '') {
            return null;
        }
        $slug = Str::slug((string) ($b['slug'] ?? $name)) ?: 'brand-'.substr(sha1($name), 0, 8);

        return DB::table('brands')->where('slug', $slug)->value('id') ?? Rows::insert('brands', ['name' => mb_substr($name, 0, 190), 'slug' => $slug])['id'];
    }

    /** Aziz Bazar's categories, matched by slug or name, created (with their parents) when missing. */
    private static function categories(mixed $list): array
    {
        $list = array_values(array_filter((array) $list, fn ($c) => is_array($c) && trim((string) ($c['name'] ?? '')) !== ''));
        usort($list, fn ($a, $b) => (int) ! empty($a['parent_id']) <=> (int) ! empty($b['parent_id']));
        $map = [];
        foreach ($list as $c) {
            $name = mb_substr(trim((string) $c['name']), 0, 190);
            $slug = Str::slug((string) ($c['slug'] ?? $name)) ?: 'category-'.substr(sha1($name), 0, 8);
            $id = DB::table('categories')->where('slug', $slug)->value('id')
                ?? DB::table('categories')->whereRaw('lower(name_en) = lower(?)', [$name])->value('id')
                ?? Rows::insert('categories', ['name_en' => $name, 'slug' => $slug, 'parent_id' => $map[$c['parent_id'] ?? ''] ?? null])['id'];
            $map[(string) ($c['id'] ?? $slug)] = $id;
        }

        return array_values(array_unique($map));
    }

    /** Only a plain list of tags, with no attributes except safe link targets: the text comes from another site. */
    public static function cleanHtml(string $html): string
    {
        $html = preg_replace('#<(script|style|iframe|object|embed)\b[^>]*>.*?</\1\s*>#is', '', $html) ?? '';
        $html = strip_tags($html, '<p><br><b><strong><i><em><u><ul><ol><li><h2><h3><h4><table><thead><tbody><tr><th><td><blockquote>');

        return trim(preg_replace('#<([a-z0-9]+)\b[^>]*?(/?)>#i', '<$1$2>', $html) ?? '');
    }

    private static function description(array $p): string
    {
        $html = self::cleanHtml((string) ($p['description_html'] ?? ''));
        if ($html === '' && trim((string) ($p['description_text'] ?? '')) !== '') {
            $html = '<p>'.nl2br(e(trim((string) $p['description_text']))).'</p>';
        }
        $points = array_filter(array_map(fn ($h) => is_string($h) ? trim($h) : '', (array) ($p['highlights'] ?? [])));
        if ($points !== []) {
            $html .= '<ul>'.implode('', array_map(fn ($h) => '<li>'.e($h).'</li>', $points)).'</ul>';
        }

        return $html;
    }

    /** @return list<string> */
    private static function sourceImages(array $p): array
    {
        $images = array_filter((array) ($p['images'] ?? []), fn ($i) => is_array($i) && is_string($i['url'] ?? null) && str_starts_with($i['url'], 'https://'));
        usort($images, fn ($a, $b) => (int) ($a['position'] ?? 99) <=> (int) ($b['position'] ?? 99));

        return array_slice(array_values(array_column($images, 'url')), 0, self::MAX_IMAGES);
    }

    /**
     * Copy photos into the shop's own storage. Only Aziz Bazar's own host is fetched (never an address of someone
     * else's choosing); a photo that cannot be copied stays linked to the original.
     * @param list<string> $urls @return list<string>
     */
    private static function storeImages(string $azId, array $urls): array
    {
        $host = parse_url(AzClient::BASE, PHP_URL_HOST);
        $dir = 'product-images/azizbazar/'.substr(sha1($azId), 0, 16);
        $out = [];
        foreach ($urls as $url) {
            $out[] = $url;
            if (parse_url($url, PHP_URL_HOST) !== $host) {
                continue;
            }
            try {
                $res = Http::connectTimeout(5)->timeout(15)->withOptions(['allow_redirects' => false])->get($url);
                $bytes = $res->successful() ? $res->body() : '';
                $info = $bytes !== '' && strlen($bytes) <= self::MAX_IMAGE_BYTES ? @getimagesizefromstring($bytes) : false;
                $ext = $info ? ([IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp', IMAGETYPE_GIF => 'gif'][$info[2]] ?? null) : null;
                if ($ext === null) {
                    continue;
                }
                $path = $dir.'/'.substr(sha1($url), 0, 16).'.'.$ext;
                Storage::disk('public')->put($path, $bytes);
                $out[array_key_last($out)] = rtrim((string) config('app.url'), '/').'/storage/v1/object/public/'.$path;
            } catch (\Throwable) {
                // keep the original link
            }
        }

        return $out;
    }

    private static function writeImages(string $productId, string $alt, array $urls): void
    {
        foreach ($urls as $i => $url) {
            DB::table('product_images')->insert(['id' => (string) Str::uuid(), 'product_id' => $productId, 'image_url' => $url, 'alt_text' => mb_substr($alt, 0, 200), 'sort_order' => $i]);
        }
    }
}
