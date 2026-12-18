import type { WritingEditKind } from '@/utils/writingLog';

export type InsertSource = 'inside' | 'own-unsent' | 'outside';

export type InsertKind = Extract<
  WritingEditKind,
  'typed' | 'pasted' | 'restored'
> | null;

export const clipboardKey = (text: string): string =>
  text.replace(/\s+/g, ' ').trim();

export class InsideClipboard {
  private inside: string | null = null;
  private unsent: string | null = null;

  noteCopy(text: string, source: Exclude<InsertSource, 'outside'>): void {
    const key = clipboardKey(text);
    if (!key) return;
    if (source === 'inside') this.inside = key;
    else this.unsent = key;
  }

  sourceOf(text: string): InsertSource {
    const key = clipboardKey(text);
    if (!key) return 'outside';
    if (key === this.inside) return 'inside';
    if (key === this.unsent) return 'own-unsent';
    if (this.unsent !== null && key.length >= 20 && this.unsent.includes(key))
      return 'own-unsent';
    return 'outside';
  }
}

export function insertKind(
  source: InsertSource,
  allowPaste: boolean
): InsertKind {
  if (source === 'inside') return 'typed';
  if (source === 'own-unsent') return 'restored';
  return allowPaste ? 'pasted' : null;
}
