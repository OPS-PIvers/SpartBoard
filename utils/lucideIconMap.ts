import React, { useSyncExternalStore } from 'react';
import { STATIC_LUCIDE_ICONS } from './lucideStaticIcons';

export type LucideIconMap = Readonly<Record<string, React.ElementType>>;

const EMPTY: LucideIconMap = {};
let loaded: LucideIconMap = EMPTY;
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

export const loadLucideIconMap = (): Promise<void> => {
  pending ??= import('lucide-react/dist/cjs/lucide-react.js')
    .then((mod) => {
      const ns = mod as unknown as LucideIconMap & { default?: LucideIconMap };
      const source = ns.default && 'Rocket' in ns.default ? ns.default : ns;
      loaded = Object.assign(
        Object.create(null) as object,
        source
      ) as LucideIconMap;
      listeners.forEach((notify) => notify());
    })
    .catch(() => {
      pending = null;
    });
  return pending;
};

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  void loadLucideIconMap();
  return () => {
    listeners.delete(notify);
  };
};

const getLoaded = () => loaded;
const getEmpty = () => EMPTY;
const subscribeToNothing = () => () => undefined;

export const useLucideIconMap = (): LucideIconMap =>
  useSyncExternalStore(subscribe, getLoaded, getEmpty);

export const useLucideIcon = (
  name: string | undefined
): React.ElementType | null => {
  const staticIcon = name ? STATIC_LUCIDE_ICONS[name] : undefined;
  const map = useSyncExternalStore(
    name && !staticIcon ? subscribe : subscribeToNothing,
    getLoaded,
    getEmpty
  );
  return staticIcon ?? (name ? map[name] : undefined) ?? null;
};

export const getLoadedLucideIconMap = (): LucideIconMap => loaded;

const namedIcons = new Map<React.ElementType, Map<string, React.ElementType>>();

export const getNamedLucideIcon = (
  name: string | undefined,
  fallback: React.ElementType
): React.ElementType => {
  if (!name) return fallback;
  let byName = namedIcons.get(fallback);
  if (!byName) {
    byName = new Map();
    namedIcons.set(fallback, byName);
  }
  let icon = byName.get(name);
  if (!icon) {
    const NamedIcon = (props: Record<string, unknown>) =>
      React.createElement(useLucideIcon(name) ?? fallback, props);
    NamedIcon.displayName = `LucideIcon(${name})`;
    icon = NamedIcon;
    byName.set(name, icon);
  }
  return icon;
};

const nameCache = new WeakMap<LucideIconMap, string[]>();

export const getLucideIconNames = (map: LucideIconMap): string[] => {
  let names = nameCache.get(map);
  if (!names) {
    const ignoredKeys = new Set(['createLucideIcon', 'Icon']);
    names = Object.keys(map)
      .filter((name) => /^[A-Z]/.test(name) && !ignoredKeys.has(name))
      .sort((a, b) => a.localeCompare(b));
    nameCache.set(map, names);
  }
  return names;
};

type NamedLucideIconProps = {
  name?: string;
  fallback: React.ElementType;
} & Record<string, unknown>;

export const NamedLucideIcon = ({
  name,
  fallback,
  ...props
}: NamedLucideIconProps) =>
  React.createElement(useLucideIcon(name) ?? fallback, props);
