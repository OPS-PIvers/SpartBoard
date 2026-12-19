import { useEffect } from 'react';
import i18n from '@/i18n';

const applied = new Set<string>();
let listening = false;

export function applyStaffCopy(lng: string): boolean {
  if (applied.has(lng) || !i18n.hasResourceBundle(lng, 'translation'))
    return false;
  const bundle: unknown = i18n.getResourceBundle(lng, 'translation');
  const staff =
    bundle && typeof bundle === 'object' && 'staffCopy' in bundle
      ? bundle.staffCopy
      : null;
  if (!staff || typeof staff !== 'object') return false;
  i18n.addResourceBundle(lng, 'translation', staff, true, true);
  applied.add(lng);
  return true;
}

export function useStaffCopy(on: boolean): void {
  useEffect(() => {
    if (!on || listening) return;
    listening = true;
    const rerender = () => i18n.emit('languageChanged', i18n.language);
    i18n.on('languageChanged', (lng: string) => {
      if (applyStaffCopy(lng)) rerender();
    });
    const base = applyStaffCopy('en');
    const picked = applyStaffCopy(i18n.resolvedLanguage ?? 'en');
    if (base || picked) rerender();
  }, [on]);
}
