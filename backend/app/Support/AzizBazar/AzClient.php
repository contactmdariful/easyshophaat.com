<?php

namespace App\Support\AzizBazar;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;

/** Aziz Bazar Reseller API v1. The key stays on the server. */
final class AzClient
{
    public const BASE = 'https://azizbazar.com/api/reseller/v1';

    public static function hasKey(): bool
    {
        return AzSettings::secret('api_key') !== null;
    }

    /** @return array the whole decoded answer ({data, meta}) */
    public static function call(string $method, string $path, array $query = [], ?array $body = null, ?string $key = null): array
    {
        $key ??= AzSettings::secret('api_key');
        if ($key === null) {
            throw new AzException('Add your Aziz Bazar API key first (Settings → Aziz Bazar API)', 'missing_api_key');
        }
        $req = Http::withToken($key)->acceptJson()->connectTimeout(10)->timeout(30)->withOptions(['allow_redirects' => false]);
        $url = self::BASE.$path.($query === [] ? '' : '?'.http_build_query($query));
        try {
            $res = match ($method) {
                'GET' => $req->get($url),
                'PUT' => $req->put($url, $body ?? []),
                'DELETE' => $req->delete($url),
                default => $req->post($url, $body ?? (object) []),
            };
        } catch (ConnectionException) {
            throw new AzException('Aziz Bazar did not answer. Try again in a moment.', 'no_answer', 0);
        }
        $json = $res->json();
        if (! $res->successful() || ! is_array($json)) {
            $e = is_array($json) && is_array($json['error'] ?? null) ? $json['error'] : [];
            $details = is_array($e['details'] ?? null) ? $e['details'] : [];
            $message = (string) ($e['message'] ?? 'Aziz Bazar answered with an error ('.$res->status().')');
            foreach ($details as $field => $why) {
                is_string($why) && ($message .= " — $field: $why");
            }
            throw new AzException(mb_substr($message, 0, 500), (string) ($e['code'] ?? 'http_error'), $res->successful() ? 0 : $res->status(), $details);
        }

        return $json;
    }

    public static function data(string $method, string $path, array $query = [], ?array $body = null): array
    {
        $d = self::call($method, $path, $query, $body)['data'] ?? [];

        return is_array($d) ? $d : [];
    }
}
