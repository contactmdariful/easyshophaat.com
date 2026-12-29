import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveSettingFields } from '@/lib/saveSettingFields';

const db = vi.hoisted(() => ({ value: null as unknown, readError: null as unknown, written: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.value ? { value: db.value } : null, error: db.readError }) }) }),
      upsert: async (row: unknown) => { db.written.push(row); return { error: null }; },
    }),
  },
}));

beforeEach(() => { db.value = null; db.readError = null; db.written = []; });

describe('saveSettingFields', () => {
  it('keeps the logos when only the contact details are saved', async () => {
    db.value = { name_en: 'Old', header_logo_url: '/h.webp', favicon_url: '/f.webp' };
    await saveSettingFields('site_info', { name_en: 'New', phone: '1' });
    expect(db.written).toEqual([{ key: 'site_info', value: { name_en: 'New', phone: '1', header_logo_url: '/h.webp', favicon_url: '/f.webp' } }]);
  });
  it('removes a field given as undefined', async () => {
    db.value = { name_en: 'A', header_logo_url: '/h.webp' };
    await saveSettingFields('site_info', { header_logo_url: undefined });
    expect(db.written).toEqual([{ key: 'site_info', value: { name_en: 'A' } }]);
  });
  it('writes nothing when the current row cannot be read', async () => {
    db.readError = new Error('down');
    await expect(saveSettingFields('site_info', { name_en: 'x' })).rejects.toThrow('down');
    expect(db.written).toEqual([]);
  });
});
