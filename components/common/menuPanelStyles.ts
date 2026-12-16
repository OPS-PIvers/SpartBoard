// Class strings for the open menu; MenuPanel and MenuRow draw with them.
const PANEL_BASE = 'overflow-y-auto border border-slate-200 bg-white text-sm';
export const MENU_PANEL_LOOKS = {
  default: `${PANEL_BASE} rounded-xl py-1 shadow-lg`,
  help: `${PANEL_BASE} rounded-2xl py-1 shadow-2xl shadow-slate-900/15`,
  /** Rows only, for a menu inside a panel that already draws the box, such as a Popover. */
  plain: 'overflow-y-auto text-sm',
  glass:
    'overflow-y-auto rounded-2xl border border-white/20 bg-slate-900/80 py-1.5 shadow-2xl backdrop-blur-xl animate-in fade-in slide-in-from-bottom-2 duration-150',
} as const;
export type MenuPanelLook = keyof typeof MENU_PANEL_LOOKS;

export const menuPanelClass = (look: MenuPanelLook = 'default') =>
  MENU_PANEL_LOOKS[look];

export const menuRowClass = (destructive?: boolean, roomy?: boolean) =>
  `flex w-full items-center ${roomy ? 'min-h-11 gap-3 px-4 py-2.5' : 'gap-2 px-3 py-1.5'} text-left font-medium transition-colors focus:outline-hidden disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${
    destructive
      ? 'text-brand-red-dark hover:bg-brand-red-lighter/30 focus-visible:bg-brand-red-lighter/30'
      : 'text-slate-700 hover:bg-slate-100 focus-visible:bg-slate-100'
  }`;
