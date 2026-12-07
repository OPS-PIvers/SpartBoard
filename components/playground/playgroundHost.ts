// Where the Playground editor runs: its own page in SpartBoard, or the canvas in a Claude chat.
import { createContext, useContext, type ReactNode } from 'react';
import {
  lazyComponentLibrary,
  type ComponentLibrary,
} from './componentLibrary';

export interface PlaygroundHost {
  /** Turns a working widget page path (`/playground-widget?…`) into the URL its Frame loads. */
  widgetSrc: (path: string) => string;
  /** The origin working widget pages post their messages from. */
  widgetOrigin: () => string;
  /** False in a Claude chat, which has no SpartBoard sign-in to store the picture. */
  savesPicture: boolean;
  /** False where the widget page is on another origin, so its DOM can't be read. */
  canUnpack: boolean;
  /** Where My components are listed and saved. */
  components: ComponentLibrary;
  /** Previews an admin graduated to Features; absent where Firestore can't be read. */
  graduatedPreviews?: () => Promise<ReadonlySet<string>>;
  /** Replaces the Admin Settings link and Copy for Claude in the top bar. */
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
