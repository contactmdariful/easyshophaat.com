import { describe, expect, it } from 'vitest';
import { azBangla } from './azBangla';

describe('azBangla', () => {
  it('translates known warnings and keeps the amount', () => {
    expect(azBangla('Prepaid balance is too low: ৳160.00 would be reserved.')).toContain('৳160.00 আটকে');
    expect(azBangla('Enter the parcel ID from your courier')).toContain('পার্সেল আইডি');
  });
  it('shows an unknown message as received', () => {
    expect(azBangla('Something new')).toBe('Something new');
  });
});
