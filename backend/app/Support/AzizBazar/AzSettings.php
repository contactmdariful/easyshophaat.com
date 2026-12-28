<?php

namespace App\Support\AzizBazar;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

final class AzSettings
{
    public const DEFAULTS = ['price_mode' => 'suggested', 'price_value' => 0, 'auto_new' => false];

    public const PRICE_MODES = ['suggested', 'retail', 'markup_percent', 'markup_fixed'];

    public static function get(string $key): ?string
    {
        $v = DB::table('az_settings')->where('key', $key)->value('value');

        return $v === null ? null : (string) $v;
    }

    public static function put(string $key, ?string $value): void
    {
        DB::table('az_settings')->updateOrInsert(['key' => $key], ['value' => $value, 'updated_at' => now('UTC')->format('Y-m-d H:i:s')]);
    }

    public static function secret(string $key): ?string
    {
        $v = self::get($key);
        if ($v === null || $v === '') {
            return null;
        }
        try {
            return Crypt::decryptString($v);
        } catch (\Throwable) {
            return null;
        }
    }

    public static function putSecret(string $key, ?string $value): void
    {
        self::put($key, $value === null || $value === '' ? null : Crypt::encryptString($value));
    }

    /** @return array{price_mode: string, price_value: float, auto_new: bool} */
    public static function rules(): array
    {
        $v = json_decode((string) self::get('rules'), true);
        $v = (is_array($v) ? $v : []) + self::DEFAULTS;

        return ['price_mode' => in_array($v['price_mode'], self::PRICE_MODES, true) ? $v['price_mode'] : 'suggested',
            'price_value' => max(0.0, (float) $v['price_value']), 'auto_new' => (bool) $v['auto_new']];
    }

    public static function saveRules(array $in): void
    {
        $cur = self::rules();
        $mode = (string) ($in['price_mode'] ?? $cur['price_mode']);
        $value = $in['price_value'] ?? $cur['price_value'];
        if (! in_array($mode, self::PRICE_MODES, true)) {
            throw new \InvalidArgumentException('Unknown price rule');
        }
        if (! is_numeric($value) || (float) $value < 0 || (float) $value > 100000) {
            throw new \InvalidArgumentException('The markup must be a number from 0 to 100000');
        }
        self::put('rules', json_encode(['price_mode' => $mode, 'price_value' => (float) $value, 'auto_new' => (bool) ($in['auto_new'] ?? $cur['auto_new'])]));
    }

    /** Selling price for a product under the chosen rule. Never below Aziz Bazar's minimum. */
    public static function price(array $p): float
    {
        $r = self::rules();
        $cost = (float) ($p['your_cost'] ?? 0);
        $price = match ($r['price_mode']) {
            'retail' => (float) ($p['retail_price'] ?? 0),
            'markup_percent' => ceil($cost * (1 + $r['price_value'] / 100)),
            'markup_fixed' => $cost + $r['price_value'],
            default => (float) ($p['suggested_price'] ?? $p['retail_price'] ?? 0),
        };
        if ($price <= 0) {
            $price = (float) ($p['retail_price'] ?? 0);
        }

        return round(max($price, (float) ($p['min_selling_price'] ?? $cost)), 2);
    }
}
