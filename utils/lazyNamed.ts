import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';

type PropsOf<C> = C extends ComponentType<infer P> ? P : never;

export const lazyNamed = <M, K extends keyof M>(
  load: () => Promise<M>,
  name: K
): LazyExoticComponent<ComponentType<PropsOf<M[K]>>> =>
  lazy(() =>
    load().then((module) => ({
      default: module[name] as ComponentType<PropsOf<M[K]>>,
    }))
  );
