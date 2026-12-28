<?php

namespace App\Support\AzizBazar;

/** An error from (or on the way to) Aziz Bazar. status 0 = no answer at all. */
final class AzException extends \RuntimeException
{
    public function __construct(string $message, public readonly string $azCode = '', public readonly int $status = 0, public readonly array $details = [])
    {
        parent::__construct($message);
    }

    /** Aziz Bazar refused the request, so nothing was created there. */
    public function isRefusal(): bool
    {
        return $this->status >= 400 && $this->status < 500;
    }
}
