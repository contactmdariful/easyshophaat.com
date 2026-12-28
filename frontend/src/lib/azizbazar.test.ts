import { describe, expect, it, vi } from 'vitest';
import { IMPORT_BATCH, chunk, importInBatches } from './azizbazar';

describe('Aziz Bazar import batches', () => {
  it('splits ids into server-sized requests', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });

  it('adds up every batch and reports progress', async () => {
    const ids = Array.from({ length: IMPORT_BATCH + 2 }, (_, i) => `p${i}`);
    const send = vi.fn(async (_a: string, extra: Record<string, unknown> = {}) => ({ created: (extra.ids as string[]).length, updated: 0, failed: [] }));
    const seen: number[] = [];
    const out = await importInBatches(ids, false, (n) => seen.push(n), send as never);
    expect(out.created).toBe(ids.length);
    expect(seen).toEqual([IMPORT_BATCH, ids.length]);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
