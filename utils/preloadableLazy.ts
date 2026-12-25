import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

interface PageModule<P> {
  default: ComponentType<P>;
}

const settledModule = <P>(module: PageModule<P>): Promise<PageModule<P>> =>
  ({
    then: (resolve: (value: PageModule<P>) => void) => resolve(module),
  }) as unknown as Promise<PageModule<P>>;

export function preloadableLazy<P extends object>(
  load: () => Promise<ComponentType<P>>
): {
  Component: LazyExoticComponent<ComponentType<P>>;
  preload: () => Promise<unknown>;
} {
  let loaded: PageModule<P> | null = null;

  const preload = async (): Promise<PageModule<P>> => {
    const module = { default: await load() };
    loaded = module;
    return module;
  };

  return {
    Component: lazy(() => (loaded ? settledModule(loaded) : preload())),
    preload,
  };
}
