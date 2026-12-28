export const treeRow = (selected: boolean) =>
  `flex w-full items-center gap-1.5 rounded-lg py-1.5 pr-2 text-left text-sm ${
    selected
      ? 'bg-brand-blue-lighter font-semibold text-brand-blue-dark'
      : 'text-slate-700 hover:bg-slate-100'
  }`;
