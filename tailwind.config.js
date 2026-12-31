import tailwindcssAnimate from 'tailwindcss-animate';
import plugin from 'tailwindcss/plugin';
import { Z_INDEX } from './config/zIndex';

const reducedMotionPlugin = plugin(({ addBase }) => {
  addBase({
    '@media (prefers-reduced-motion: reduce)': {
      [[
        '.animate-spin-slow',
        '.animate-pulse',
        '.animate-ping',
        '.animate-bounce',
        '.animate-jiggle',
        '.animate-shimmer',
        '.animate-marquee',
        '.animate-gl-pulse-reminder',
        '.animate-confetti-fall',
        '.animate-tour-breathe',
        '.animate-pl-sweep',
      ].join(', ')]: {
        animation: 'none !important',
      },
    },
  });
});

// Google Picker mounts its own dialog on <body> with an inline z-index of ~1001,
// so it renders behind any app modal. Generated from the Z_INDEX registry rather
// than hand-written in index.css so raising a modal layer can't strand it again.
const googlePickerPlugin = plugin(({ addBase }) => {
  addBase({
    '.picker-dialog-bg': {
      zIndex: `${Z_INDEX.googlePickerBackdrop} !important`,
    },
    '.picker-dialog': { zIndex: `${Z_INDEX.googlePicker} !important` },
  });
});

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './components/**/*.{js,ts,jsx,tsx}',
    './context/**/*.{js,ts,jsx,tsx}',
    './hooks/**/*.{js,ts,jsx,tsx}',
    './utils/**/*.{js,ts,jsx,tsx}',
    './*.{js,ts,jsx,tsx}',
    './config/**/*.ts',
    './functions/src/shared/**/*.ts',
  ],

  theme: {
    extend: {
      zIndex: {
        base: Z_INDEX.base.toString(),
        decorator: Z_INDEX.decorator.toString(),
        content: Z_INDEX.content.toString(),
        controls: Z_INDEX.controls.toString(),
        'item-dragging': Z_INDEX.itemDragging.toString(),
        widget: Z_INDEX.widget.toString(),
        'widget-drag': Z_INDEX.widgetDrag.toString(),
        maximized: Z_INDEX.maximized.toString(),
        dock: Z_INDEX.dock.toString(),
        'dock-dragging': Z_INDEX.dockDragging.toString(),
        sidebar: Z_INDEX.sidebar.toString(),
        header: Z_INDEX.header.toString(),
        backdrop: Z_INDEX.backdrop.toString(),
        drawer: Z_INDEX.drawer.toString(),
        'announcement-overlay': Z_INDEX.announcementOverlay.toString(),
        'announcement-maximized': Z_INDEX.announcementMaximized.toString(),
        'confirm-overlay': Z_INDEX.confirmOverlay.toString(),
        'snap-preview': Z_INDEX.snapPreview.toString(),
        'system-banner': Z_INDEX.systemBanner.toString(),
        modal: Z_INDEX.modal.toString(),
        'modal-content': Z_INDEX.modalContent.toString(),
        popover: Z_INDEX.popover.toString(),
        'popover-menu': Z_INDEX.popoverMenu.toString(),
        'tool-menu': Z_INDEX.toolMenu.toString(),
        tooltip: Z_INDEX.tooltip.toString(),
        toast: Z_INDEX.toast.toString(),
        message: Z_INDEX.message.toString(),
        tour: Z_INDEX.tour.toString(),
        dialog: Z_INDEX.dialog.toString(),
        critical: Z_INDEX.critical.toString(),
        'quiz-lock': Z_INDEX.quizLockOverlay.toString(),
        'quiz-lock-top': Z_INDEX.quizLockTop.toString(),
        cursor: Z_INDEX.cursor.toString(),
        'sticker-control': Z_INDEX.stickerControl.toString(),
        'widget-resize': Z_INDEX.widgetResize.toString(),
        'widget-internal-overlay': Z_INDEX.widgetInternalOverlay.toString(),
        'widget-control': Z_INDEX.widgetControl.toString(),
        dropdown: Z_INDEX.dropdown.toString(),
        overlay: Z_INDEX.overlay.toString(),
        'modal-nested': Z_INDEX.modalNested.toString(),
        'modal-nested-content': Z_INDEX.modalNestedContent.toString(),
        'modal-deep': Z_INDEX.modalDeep.toString(),
        'modal-deep-content': Z_INDEX.modalDeepContent.toString(),
      },
      fontFamily: {
        sans: ['"Lexend"', 'sans-serif'],
        serif: ['"Merriweather"', 'serif'],
        mono: ['"Roboto Mono"', 'monospace'],
        handwritten: ['"Patrick Hand"', 'cursive'],
        rounded: ['"Varela Round"', 'sans-serif'],
        fun: ['"Fredoka"', 'sans-serif'],
        comic: ['"Comic Neue"', 'cursive'],
        slab: ['"Roboto Slab"', 'serif'],
        retro: ['"VT323"', 'monospace'],
        marker: ['"Permanent Marker"', 'cursive'],
        cursive: ['"Dancing Script"', 'cursive'],
      },
      fontSize: {
        xxs: ['10px', '14px'], // Micro-typography token
        xxxs: ['8px', '10px'], // Micro-typography token
      },
      colors: {
        brand: {
          blue: {
            primary: 'var(--brand-blue-primary, #2d3f89)',
            dark: 'var(--brand-blue-dark, #1d2a5d)',
            light: 'var(--brand-blue-light, #4356a0)',
            lighter: 'var(--brand-blue-lighter, #eaecf5)',
          },
          red: {
            DEFAULT: '#ad2122',
            primary: '#ad2122',
            dark: '#7a1718',
            light: '#c13435',
            lighter: '#e5c7c7',
          },
          gray: {
            darkest: '#1a1a1a',
            dark: '#333333',
            primary: '#666666',
            light: '#999999',
            lighter: '#cccccc',
            lightest: '#f3f3f3',
          },
        },
      },
      keyframes: {
        'spin-slow': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        jiggle: {
          '0%, 100%': { transform: 'rotate(-1deg)' },
          '50%': { transform: 'rotate(1deg)' },
        },
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
        marquee: {
          '0%': { transform: 'translateX(0%)' },
          '100%': { transform: 'translateX(-50%)' },
        },
        'gl-pulse-reminder': {
          '0%, 8%, 100%': { transform: 'scale(1) rotate(0deg)' },
          '2%': { transform: 'scale(1.18) rotate(-8deg)' },
          '4%': { transform: 'scale(1.18) rotate(8deg)' },
          '6%': { transform: 'scale(1.12) rotate(-4deg)' },
        },
        'chart-reveal': {
          from: { clipPath: 'inset(0 100% 0 0)' },
          to: { clipPath: 'inset(0 0 0 0)' },
        },
        'podium-rise': {
          from: { transform: 'translateY(100%)', opacity: '0' },
          to: { transform: 'translateY(0)', opacity: '1' },
        },
        'gain-pop': {
          '0%': { transform: 'scale(0.6)', opacity: '0' },
          '60%': { transform: 'scale(1.15)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        'confetti-fall': {
          from: { transform: 'translateY(-10vh) rotate(0deg)' },
          to: { transform: 'translateY(110vh) rotate(720deg)' },
        },
        'pl-sweep': {
          from: { backgroundPosition: '-100vw 0' },
          to: { backgroundPosition: '100vw 0' },
        },
        'pl-appear': {
          from: { opacity: '0', transform: 'scale(0.96)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        'tour-pulse': {
          from: { transform: 'scale(1)', opacity: '0.9' },
          to: { transform: 'scale(1.15)', opacity: '0' },
        },
        'tour-breathe': {
          '0%': { transform: 'scale(1)', opacity: '0.85' },
          '70%, 100%': { transform: 'scale(1.14)', opacity: '0' },
        },
        'tour-tick': {
          from: { transform: 'scale(0.4)', opacity: '0' },
          '60%': { transform: 'scale(1.08)', opacity: '1' },
          to: { transform: 'scale(1)', opacity: '1' },
        },
      },
      animation: {
        'spin-slow': 'spin-slow 12s linear infinite',
        jiggle: 'jiggle 0.5s ease-in-out infinite',
        shimmer: 'shimmer 1.5s infinite',
        marquee: 'marquee 12s linear infinite',
        'gl-pulse-reminder': 'gl-pulse-reminder 6s ease-in-out infinite',
        'podium-rise': 'podium-rise 600ms cubic-bezier(.2,.9,.3,1.1) both',
        'gain-pop': 'gain-pop 400ms ease-out both',
        'chart-reveal':
          'chart-reveal 600ms cubic-bezier(0.23, 1, 0.32, 1) both',
        'confetti-fall': 'confetti-fall 4s linear both',
        'tour-pulse': 'tour-pulse 700ms ease-out both',
        'tour-breathe': 'tour-breathe 2.2s ease-out infinite',
        'tour-tick': 'tour-tick 180ms ease-out both',
        'pl-sweep': 'pl-sweep 1.8s linear infinite',
        'pl-appear':
          'pl-appear 300ms cubic-bezier(0.23, 1, 0.32, 1) 200ms both',
      },
    },
  },
  plugins: [tailwindcssAnimate, reducedMotionPlugin, googlePickerPlugin],
};
