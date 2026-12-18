import React from 'react';
import { AUTH_CARD, AUTH_PAGE_BG, AUTH_PAGE_DOTS } from './authShellStyles';

const LEGAL_NAV = [
  { href: '/privacy', label: 'Privacy' },
  { href: '/terms', label: 'Terms' },
  { href: '/support', label: 'Support' },
];

interface AuthShellProps {
  children: React.ReactNode;
  showLegalLinks?: boolean;
}

export const AuthShell: React.FC<AuthShellProps> = ({
  children,
  showLegalLinks = false,
}) => (
  <div className={`relative h-screen w-screen overflow-y-auto ${AUTH_PAGE_BG}`}>
    <div className={AUTH_PAGE_DOTS} />

    <div className="relative flex min-h-full flex-col items-center justify-center px-4 py-10">
      <div className={`max-w-sm ${AUTH_CARD}`}>{children}</div>

      {showLegalLinks && (
        <nav className="mt-8 flex gap-5 text-xs text-slate-500">
          {LEGAL_NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="transition hover:text-slate-800"
            >
              {item.label}
            </a>
          ))}
        </nav>
      )}
    </div>
  </div>
);
