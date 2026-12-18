import { Copy } from 'lucide-react';
import type { LibraryMenuAction } from './types';

interface DuplicableItem {
  id: string;
  title?: string;
}

interface BuildDuplicateActionOptions {
  label?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export function buildDuplicateAction(
  item: DuplicableItem,
  onDuplicate: () => void | Promise<void>,
  options: BuildDuplicateActionOptions = {}
): LibraryMenuAction {
  return {
    id: `duplicate-${item.id}`,
    label: options.label ?? 'Duplicate',
    icon: Copy,
    onClick: () => {
      void onDuplicate();
    },
    disabled: options.disabled,
    disabledReason: options.disabledReason,
  };
}

export function suggestDuplicateTitle(title: string): string {
  const trimmed = title.trim();
  if (trimmed === '') return 'Copy';
  const match = trimmed.match(/^(.*?) \(Copy(?: (\d+))?\)$/);
  if (!match) {
    return `${trimmed} (Copy)`;
  }
  const base = match[1] ?? trimmed;
  const counter = match[2] ? parseInt(match[2], 10) : 1;
  return `${base} (Copy ${counter + 1})`;
}
