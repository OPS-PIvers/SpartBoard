export const Frame: React.FC<{
  n: number;
  title: string;
  value: string;
  open: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}> = ({ n, title, value, open, onOpen, children }) => (
  <div
    className={`rounded-xl border bg-white ${open ? 'border-brand-blue-primary/40 shadow-xs' : 'border-slate-200'}`}
  >
    <button // no-tour-anchor: dev-only mockup page, not on the teacher board
      type="button"
      onClick={onOpen}
      aria-expanded={open}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left"
    >
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${open ? 'border-2 border-brand-blue-primary bg-white text-brand-blue-primary' : 'bg-slate-100 text-slate-500'}`}
      >
        {n}
      </span>
      <span
        className={`text-sm font-bold ${open ? 'text-brand-blue-dark' : 'text-slate-700'}`}
      >
        {title}
      </span>
      {!open && (
        <span className="ml-auto min-w-0 truncate pl-4 text-xs text-slate-500">
          {value}
        </span>
      )}
    </button>
    {open && <div className="px-4 pb-4 pl-13">{children}</div>}
  </div>
);
