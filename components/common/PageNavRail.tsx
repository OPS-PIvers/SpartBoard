// The left rail of a full page (Library, Student supports, Caseload): a strip on phones, a column from md up.
import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

type PhoneLayout = 'strip' | 'column';
const PhoneLayoutContext = React.createContext<PhoneLayout>('strip');

interface PageNavRailProps {
  label: string;
  /** strip: a sideways row above the page on phones. column: the whole phone screen (one pane at a time). */
  phone?: PhoneLayout;
  /** Above the rows and outside their scroll, such as a search field. */
  header?: React.ReactNode;
  /** Extra classes on the rail, such as hiding it on phones while a pane is open. */
  className?: string;
  navRef?: React.Ref<HTMLElement>;
  children: React.ReactNode;
}

export const PageNavRail: React.FC<PageNavRailProps> = ({
  label,
  phone = 'strip',
  header,
  className = '',
  navRef,
  children,
}) => (
  <nav
    ref={navRef}
    aria-label={label}
    className={`flex shrink-0 flex-col bg-white ${
      phone === 'strip'
        ? 'border-b border-slate-200 md:w-64 md:border-b-0 md:border-r'
        : 'w-full border-r border-slate-200 md:w-64'
    } ${className}`}
  >
    {header}
    <div
      className={
        phone === 'strip'
          ? 'flex gap-1 overflow-x-auto px-2 py-2 md:min-h-0 md:flex-1 md:flex-col md:gap-0.5 md:overflow-y-auto md:pb-6 md:pt-3'
          : 'flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-24 pt-3'
      }
    >
      <PhoneLayoutContext.Provider value={phone}>
        {children}
      </PhoneLayoutContext.Provider>
    </div>
  </nav>
);

export type PageNavStatusTone = 'alert' | 'live' | 'quiet';

/** A live status on a row, such as a student waiting for an adult. */
export interface PageNavStatus {
  label: string;
  tone: PageNavStatusTone;
  /** Left out for live, which shows a pulsing dot. */
  icon?: React.ComponentType<{ className?: string }>;
}

/** line: a second line under the label. badge: a tag at the row's end. icon: only the icon at the end, for rows already grouped by status. */
export type PageNavStatusStyle = 'line' | 'badge' | 'icon';

const LiveDot: React.FC<{ selected: boolean }> = ({ selected }) => (
  <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
    <span
      className={`absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping ${
        selected ? 'bg-white' : 'bg-emerald-400'
      }`}
    />
    <span
      className={`relative inline-flex h-2 w-2 rounded-full ${
        selected ? 'bg-white' : 'bg-emerald-600'
      }`}
    />
  </span>
);

const LINE_TONE: Record<PageNavStatusTone, string> = {
  alert: 'text-amber-800',
  live: 'text-emerald-700',
  quiet: 'text-slate-500',
};

const BADGE_TONE: Record<PageNavStatusTone, string> = {
  alert: 'bg-amber-400 text-amber-950',
  live: 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200',
  quiet: 'bg-slate-100 text-slate-600',
};

const StatusIcon: React.FC<{ status: PageNavStatus; selected: boolean }> = ({
  status,
  selected,
}) => {
  if (status.tone === 'live') return <LiveDot selected={selected} />;
  const Icon = status.icon;
  return Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null;
};

interface PageNavButtonProps {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  selected: boolean;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  count?: number;
  /** A dot for something new. */
  dot?: boolean;
  /** Keeps the label on one line in a phone strip. */
  nowrapOnPhone?: boolean;
  status?: PageNavStatus;
  statusStyle?: PageNavStatusStyle;
}

export const PageNavButton: React.FC<PageNavButtonProps> = ({
  label,
  icon: Icon,
  selected,
  onClick,
  anchor,
  count,
  dot = false,
  nowrapOnPhone = true,
  status,
  statusStyle = 'line',
}) => {
  // Something that needs an adult fills the row, so it can't be missed.
  const alertRow = status?.tone === 'alert' && statusStyle !== 'badge';
  let tone = 'text-slate-700 hover:bg-slate-100';
  if (selected) tone = 'bg-brand-blue-primary text-white';
  else if (alertRow)
    tone =
      'bg-amber-50 text-slate-900 ring-1 ring-inset ring-amber-300 hover:bg-amber-100';
  const text = (
    <span
      className={`min-w-0 ${status && statusStyle === 'line' ? '' : 'flex-1'} ${
        nowrapOnPhone ? 'whitespace-nowrap md:whitespace-normal' : ''
      } break-words`}
    >
      {label}
    </span>
  );
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'page' : undefined}
      {...anchor}
      className={`flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] font-semibold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary ${tone}`}
    >
      {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
      {status && statusStyle === 'line' ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {text}
          <span
            className={`flex items-center gap-1.5 text-xs font-bold ${
              selected ? 'text-white/90' : LINE_TONE[status.tone]
            }`}
          >
            <StatusIcon status={status} selected={selected} />
            {status.label}
          </span>
        </span>
      ) : (
        text
      )}
      {status && statusStyle === 'icon' && (
        <span
          className={`inline-flex shrink-0 ${
            selected ? 'text-white' : LINE_TONE[status.tone]
          }`}
          role="img"
          aria-label={status.label}
        >
          <StatusIcon status={status} selected={selected} />
        </span>
      )}
      {status && statusStyle === 'badge' && (
        <span
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
            selected ? 'bg-white/20 text-white' : BADGE_TONE[status.tone]
          }`}
        >
          <StatusIcon status={status} selected={selected} />
          {status.label}
        </span>
      )}
      {count !== undefined && (
        <span
          className={`shrink-0 text-xs font-medium tabular-nums ${
            selected ? 'text-white/80' : 'text-slate-500'
          }`}
        >
          {count}
        </span>
      )}
      {dot && (
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${
            selected ? 'bg-white' : 'bg-brand-blue-primary'
          }`}
          role="img"
          aria-label="New"
        />
      )}
    </button>
  );
};

/** A hairline between groups of rail rows. */
export const PageNavSeparator: React.FC = () => {
  const phone = React.useContext(PhoneLayoutContext);
  return (
    <div
      role="separator"
      className={`shrink-0 border-slate-200 ${
        phone === 'strip'
          ? 'mx-1 self-stretch border-l md:mx-3 md:my-2 md:border-l-0 md:border-t'
          : 'mx-3 my-2 border-t'
      }`}
    />
  );
};
