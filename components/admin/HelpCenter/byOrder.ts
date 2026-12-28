import { type HelpResourceItem } from '@/types/helpCenter';

export const byOrder = (a: HelpResourceItem, b: HelpResourceItem) =>
  a.order - b.order || a.title.localeCompare(b.title);
