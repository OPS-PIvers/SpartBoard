import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import type {
  OverflowMenuItem,
  OverflowMenuProps,
} from '@/components/common/OverflowMenu';

const keyPart = (item: OverflowMenuItem, path: string) =>
  item.id?.replace(/[^A-Za-z0-9_-]/g, '_') ?? path;

export function libraryMenuProps({
  rowKey,
  widgetType,
  archive = false,
  anchor,
}: {
  rowKey?: string;
  widgetType: string;
  archive?: boolean;
  anchor?: TourAnchorAttrs;
}): Partial<OverflowMenuProps> {
  const rowKeyOfItem = (
    path: string,
    item: OverflowMenuItem,
    parent?: OverflowMenuItem
  ) =>
    `${rowKey}-item-${
      parent
        ? `${keyPart(parent, path)}.${keyPart(item, path)}`
        : keyPart(item, path)
    }`;
  const box = archive ? 'min(30px, 8cqmin)' : 'min(32px, 9cqmin)';
  return {
    triggerAnchor: !rowKey
      ? anchor
      : archive
        ? tourFieldAttr('library-shell.archive-menu', widgetType, rowKey)
        : tourFieldAttr('library-shell.card-menu', widgetType, rowKey),
    itemAnchor: !rowKey
      ? undefined
      : (path, item, parent) => {
          const key = rowKeyOfItem(path, item, parent);
          if (archive)
            return tourFieldAttr(
              'library-shell.archive-menu-item',
              widgetType,
              key
            );
          if (parent)
            return tourFieldAttr(
              'library-shell.card-side-menu-item',
              widgetType,
              key
            );
          return item.submenu?.length
            ? tourFieldAttr('library-shell.card-side-menu', widgetType, key)
            : tourFieldAttr('library-shell.card-menu-item', widgetType, key);
        },
    itemAlias: !rowKey
      ? undefined
      : (path, item, parent) => {
          if (!item.anchor) {
            const id = archive
              ? 'library-shell.archive-menu-item'
              : 'library-shell.card-menu-item';
            return `${id}#${rowKey}-item-${path}`;
          }
          if (archive || !(parent ?? item.submenu?.length)) return undefined;
          const id = parent
            ? 'library-shell.card-side-menu-item'
            : 'library-shell.card-side-menu';
          return `${id}#${rowKeyOfItem(path, item, parent)}`;
        },
    triggerClassName:
      'rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-700',
    triggerStyle: { width: box, height: box },
    iconStyle: { width: 'min(16px, 4.5cqmin)', height: 'min(16px, 4.5cqmin)' },
  };
}
