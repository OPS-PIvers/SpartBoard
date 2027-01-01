import type {
  ImportBlock,
  ImportInboxItem,
} from '@/functions/src/shared/import/contract';
import type { PendingSource } from './importHandoff';

const blockText = (block: ImportBlock): string =>
  block.type === 'table'
    ? block.rows.map((r) => r.cells.join('\t')).join('\n')
    : block.text;

export function sourceFromInboxItem(item: ImportInboxItem): PendingSource {
  return {
    text: item.blocks.map(blockText).join('\n'),
    url: item.url,
    title: item.title,
    sourceUrl: item.url,
    platform: item.platform,
    inboxItem: item,
  };
}
