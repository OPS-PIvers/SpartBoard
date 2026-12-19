import { Z_INDEX } from '@/config/zIndex';

type MathLive = typeof import('mathlive');

let loading: Promise<MathLive> | null = null;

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

function applyOverrides(): void {
  const root = document.documentElement.style;
  root.setProperty('--keyboard-zindex', String(Z_INDEX.mathKeyboard));
  root.setProperty('--scrim-zindex', String(Z_INDEX.mathKeyboardPopup));
  document.body.setAttribute('theme', 'light');
  if (document.querySelector('style[data-mathlive-overrides]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-mathlive-overrides', '');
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
