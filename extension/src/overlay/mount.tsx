import { createRoot, type Root } from 'react-dom/client';
import { createOverlayI18n, overlayLanguageFor } from './i18n';
import { OverlayRoot } from './OverlayRoot';
import { loadLexend } from '../fonts';
import type { OverlayAction, OverlayState } from './overlayState';

export const OVERLAY_HOST_SELECTOR = 'div[data-spartboard-tour-overlay]';

const HOST_STYLE = [
  'all: initial !important',
  'position: fixed !important',
  'top: 0 !important',
  'left: 0 !important',
  'width: 0 !important',
  'height: 0 !important',
  'overflow: visible !important',
  'z-index: 2147483647 !important',
  'display: block !important',
].join(';');

export interface OverlayHandle {
  render: (state: OverlayState) => void;
  unmount: () => void;
}

function adoptCss(shadow: ShadowRoot, css: string) {
  if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in shadow) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      shadow.adoptedStyleSheets = [sheet];
      return;
    } catch {
      // Constructable sheets unavailable: fall through to a <style> element.
    }
  }
  const style = shadow.ownerDocument.createElement('style');
  style.textContent = css;
  shadow.appendChild(style);
}

function sheetApplied(shadow: ShadowRoot, doc: Document): boolean {
  const probe = doc.createElement('div');
  probe.className = 'hidden';
  shadow.appendChild(probe);
  const applied = doc.defaultView?.getComputedStyle(probe).display === 'none';
  probe.remove();
  return applied;
}

function chromeUiLanguage(): string | undefined {
  try {
    return chrome.i18n.getUILanguage();
  } catch {
    return undefined;
  }
}

export function mountOverlay(
  css: string,
  onAction: (action: OverlayAction) => void,
  doc: Document = document
): OverlayHandle {
  const host = doc.createElement('div');
  host.setAttribute('data-spartboard-tour-overlay', '');
  host.setAttribute('style', HOST_STYLE);
  host.setAttribute('data-tour-ignore', '');
  const shadow = host.attachShadow({ mode: 'closed' });
  adoptCss(shadow, css);
  loadLexend(doc);
  const container = doc.createElement('div');
  container.className = 'font-sans leading-normal antialiased';
  shadow.appendChild(container);
  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    onAction('exit');
  });
  doc.documentElement.appendChild(host);
  const styled = sheetApplied(shadow, doc);
  const i18n = createOverlayI18n(overlayLanguageFor(chromeUiLanguage()));
  let root: Root | null = createRoot(container);
  return {
    render: (state) =>
      root?.render(
        <OverlayRoot
          i18n={i18n}
          state={state}
          styled={styled}
          onAction={onAction}
        />
      ),
    unmount: () => {
      root?.unmount();
      root = null;
      host.remove();
    },
  };
}
