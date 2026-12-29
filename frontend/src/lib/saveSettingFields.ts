import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';

/**
 * Change only the given fields of one site_settings row. Several pages share a row (site_info holds both
 * the contact details and the logos), so the row is read again first: a save must never drop or roll back
 * what another page wrote. A field given as undefined is removed. A failed read stops the save.
 */
export async function saveSettingFields(key: string, fields: object) {
  const { data, error } = await supabase.from('site_settings').select('value').eq('key', key).maybeSingle();
  if (error) throw error;
  const value = JSON.parse(JSON.stringify({ ...((data?.value as object | null) ?? {}), ...fields })) as Json;
  const { error: saveError } = await supabase.from('site_settings').upsert({ key, value }, { onConflict: 'key' });
  if (saveError) throw saveError;
}
