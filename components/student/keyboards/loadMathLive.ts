// MathLive is loaded only when a quiz turns the math keyboard on; fonts are self-hosted under /mathlive.
import { Z_INDEX } from '@/config/zIndex';

type MathLive = typeof import('mathlive');

let loading: Promise<MathLive> | null = null;

// Claude's preview card runs on another origin, so /mathlive paths start from where this script was served.
const assetOrigin = /^https?:/.test(import.meta.url)
  ? new URL(import.meta.url).origin
  : '';

function linkFonts(): void {
  if (document.querySelector('link[data-mathlive-fonts]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `${assetOrigin}/mathlive/mathlive-fonts.css`;
  link.setAttribute('data-mathlive-fonts', '');
  document.head.append(link);
}

// MathLive defaults its keyboard (105) and popup scrim (10099) below our modals, and follows dark mode.
function applyOverrides(): void {
  const root = document.documentElement.style;
  root.setProperty('--keyboard-zindex', String(Z_INDEX.mathKeyboard));
  root.setProperty('--scrim-zindex', String(Z_INDEX.mathKeyboardPopup));
  // Keep MathLive's keyboard light on dark-mode devices, matching our light UI.
  document.body.setAttribute('theme', 'light');
  if (document.querySelector('style[data-mathlive-overrides]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-mathlive-overrides', '');
  // Hide the menu button (MathLive re-shows it each render) and undo dark-mode keyboard leftovers.
  style.textContent =
    'math-field::part(menu-toggle){display:none !important}' +
    'body[theme=light] .ML__keyboard{--keyboard-toolbar-background-hover:#eee;--keycap-secondary-border:#c5c9d0;--keycap-secondary-border-bottom:#989da6}';
  document.head.append(style);
}

export function loadMathLive(): Promise<MathLive> {
  loading ??= Promise.all([
    import('mathlive'),
    import('mathlive/static.css'),
  ]).then(([ml]) => {
    linkFonts();
    applyOverrides();
    ml.MathfieldElement.fontsDirectory = `${assetOrigin}/mathlive/fonts`;
    ml.MathfieldElement.soundsDirectory = null;
    return ml;
  });
  return loading;
}
