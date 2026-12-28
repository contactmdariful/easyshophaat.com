import { describe, expect, it } from 'vitest';
import { parseCheckoutStyle } from './useCheckoutStyle';

describe('checkout style setting', () => {
  it('is the pop-up unless the page is chosen', () => {
    expect(parseCheckoutStyle({ style: 'page' })).toBe('page');
    for (const v of [null, undefined, {}, 'page', { style: 'other' }]) expect(parseCheckoutStyle(v)).toBe('popup');
  });
});
