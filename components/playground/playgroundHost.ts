import { createContext, useContext, type ReactNode } from 'react';
import {
  lazyComponentLibrary,
  type ComponentLibrary,
} from './componentLibrary';

export interface PlaygroundHost {
  widgetSrc: (path: string) => string;
  widgetOrigin: () => string;
  savesPicture: boolean;
  canUnpack: boolean;
  components: ComponentLibrary;
  graduatedPreviews?: () => Promise<ReadonlySet<string>>;
  toolbarEnd?: ReactNode;
}

export const PAGE_HOST: PlaygroundHost = {
  widgetSrc: (path) => path,
  widgetOrigin: () => window.location.origin,
  savesPicture: true,
  canUnpack: true,
  graduatedPreviews: () =>
    import('./graduatedPreviews').then((m) => m.loadGraduatedPreviews()),
  components: lazyComponentLibrary(() =>
    import('./firestoreComponentLibrary').then(
      (m) => m.firestoreComponentLibrary
    )
  ),
};

export const PlaygroundHostContext = createContext<PlaygroundHost>(PAGE_HOST);

export const usePlaygroundHost = (): PlaygroundHost =>
  useContext(PlaygroundHostContext);
