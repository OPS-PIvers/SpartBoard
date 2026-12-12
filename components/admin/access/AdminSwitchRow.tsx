import React from 'react';

/** One hairline row with an icon, a name, a one-line detail and its controls on the right. */
export const AdminSwitchRow: React.FC<{
  icon: React.ReactNode;
  title: string;
  detail: React.ReactNode;
  controls: React.ReactNode;
  testId?: string;
}> = ({ icon, title, detail, controls, testId }) => (
  <div
    data-testid={testId}
    className="bg-white flex flex-wrap items-center gap-3 p-3"
  >
    <span className="flex min-w-[12rem] flex-1 items-center gap-3">
      <span className="bg-brand-blue-lighter p-2 rounded-lg text-brand-blue-primary shrink-0">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold text-slate-800 text-sm">{title}</span>
        <span className="block text-xs sm:text-xxs text-slate-500 sm:truncate">
          {detail}
        </span>
      </span>
    </span>
    <span className="ml-auto flex shrink-0 items-center gap-2">{controls}</span>
  </div>
);
