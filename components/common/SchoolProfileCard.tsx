import React from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { browserName, type SchoolProfileState } from '@/utils/schoolProfile';

export const CHROME_DOWNLOAD_URL = 'https://www.google.com/chrome/';

const Step: React.FC<{ n: number; children: React.ReactNode }> = ({
  n,
  children,
}) => (
  <li className="flex items-start gap-3 py-2.5 text-left">
    <span
      aria-hidden="true"
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-blue-lighter text-xs font-bold text-brand-blue-primary"
    >
      {n}
    </span>
    <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">
      {children}
    </span>
  </li>
);

interface SchoolProfileCardProps {
  state: Exclude<SchoolProfileState, 'ok'>;
  titleId: string;
  /** The page had passed before, so the student is coming back to it. */
  returning?: boolean;
  /** Several assignments are waiting, as on the assignments page. */
  many?: boolean;
  onRecheck?: () => void;
  children?: React.ReactNode;
}

/** How to open Focus mode work in Chrome with a school account, styled like the sign-in card. */
export const SchoolProfileCard: React.FC<SchoolProfileCardProps> = ({
  state,
  titleId,
  returning = false,
  many = false,
  onRecheck,
  children,
}) => {
  const otherBrowser = state === 'other-browser';
  const browser = otherBrowser ? browserName(navigator.userAgent) : null;
  const opens = many
    ? 'These assignments only open in Chrome with your school account.'
    : 'This assignment only opens in Chrome with your school account.';
  const last = many
    ? `Go to ${window.location.host} and open your assignments`
    : `Go to ${window.location.host} and open your assignment`;
  return (
    <div className="relative w-full max-w-md rounded-3xl border border-slate-100/60 bg-white/80 p-8 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] ring-1 ring-slate-900/5 backdrop-blur-xl sm:p-10">
      <div className="mx-auto mb-6 flex h-16 w-16 -rotate-3 items-center justify-center rounded-2xl bg-linear-to-br from-brand-blue-primary to-brand-blue-dark shadow-lg shadow-brand-blue-primary/20">
        <Globe
          className="h-8 w-8 text-white"
          strokeWidth={2.5}
          aria-hidden="true"
        />
      </div>
      <h2
        id={titleId}
        className="mb-2 text-2xl font-black tracking-tight text-slate-800 sm:text-3xl"
      >
        {otherBrowser
          ? 'Open this in Chrome'
          : returning
            ? 'Return to your school Chrome profile'
            : 'Switch to your school Chrome profile'}
      </h2>
      <p className="mb-4 text-sm font-medium text-slate-500">
        {browser ? `You're in ${browser}. ` : ''}
        {opens}
      </p>
      <ol className="divide-y divide-slate-100 border-y border-slate-100">
        {otherBrowser ? (
          <>
            <Step n={1}>
              Open Chrome
              <span className="mt-0.5 block text-[13px] font-normal text-slate-500">
                Don&apos;t have Chrome?{' '}
                {/* no-tour-anchor: student page; live tours run in the teacher app */}
                <a
                  href={CHROME_DOWNLOAD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-sm font-semibold text-brand-blue-primary hover:underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary"
                >
                  Get Chrome
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </span>
            </Step>
            <Step n={2}>Sign in to Chrome with your school account</Step>
            <Step n={3}>{last}</Step>
          </>
        ) : (
          <>
            <Step n={1}>Select your profile picture at the top of Chrome</Step>
            <Step n={2}>Select your school account</Step>
            <Step n={3}>{last}</Step>
          </>
        )}
      </ol>
      {!otherBrowser && onRecheck && (
        <>
          {/* no-tour-anchor: student page; live tours run in the teacher app */}
          <button
            type="button"
            onClick={onRecheck}
            className="mt-5 rounded-xl bg-brand-blue-primary px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-blue-primary/20 transition-colors hover:bg-brand-blue-dark focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary focus-visible:ring-offset-2"
          >
            Check again
          </button>
        </>
      )}
      <p className="mt-4 text-[13px] text-slate-500">
        {otherBrowser ? "Can't use Chrome?" : 'Still not opening?'} Ask your
        teacher.
      </p>
      {children}
    </div>
  );
};
