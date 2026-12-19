import React, { useEffect, useState } from 'react';
import { LinkIcon } from 'lucide-react';

import { logError } from '@/utils/logError';
import { recordShortLinkClick, resolveShortLink } from '@/utils/shortLinksApi';
import { validateDestination } from '@/utils/shortLinkValidation';
import { PageLoader } from '@/components/common/PageLoader';

type ResolveState =
  | { status: 'resolving' }
  | { status: 'redirecting'; destination: string }
  | { status: 'not-found' }
  | { status: 'error'; message: string };

export const ShortLinkRedirect: React.FC = () => {
  const rawCode = window.location.pathname.split('/')[2] ?? '';
  const code = rawCode.toLowerCase();
  const [state, setState] = useState<ResolveState>(() =>
    code ? { status: 'resolving' } : { status: 'not-found' }
  );

  useEffect(() => {
    if (!code) return;
    let cancelled = false;

    void (async () => {
      try {
        let linkCode = rawCode;
        let link = await resolveShortLink(rawCode);
        if (!link && rawCode !== code) {
          linkCode = code;
          link = await resolveShortLink(code);
        }
        if (cancelled) return;
        if (!link) {
          setState({ status: 'not-found' });
          return;
        }
        const destinationCheck = validateDestination(link.destination);
        if (!destinationCheck.ok) {
          logError(
            'ShortLinkRedirect.invalidDestination',
            new Error(destinationCheck.reason),
            { code }
          );
          setState({
            status: 'error',
            message: 'This short link points to an unsupported destination.',
          });
          return;
        }
        setState({
          status: 'redirecting',
          destination: destinationCheck.url,
        });
        recordShortLinkClick(linkCode).catch((err) => {
          logError('ShortLinkRedirect.clickCounter', err, { code });
        });
        window.location.replace(destinationCheck.url);
      } catch (err) {
        if (cancelled) return;
        logError('ShortLinkRedirect.resolve', err, { code });
        setState({
          status: 'error',
          message: 'Could not resolve this link. Try again later.',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [code, rawCode]);

  if (state.status === 'resolving' || state.status === 'redirecting') {
    return <PageLoader label="Redirecting…" className="bg-slate-50" />;
  }

  return (
    <div className="h-screen w-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="max-w-sm w-full bg-white rounded-2xl shadow-md p-8 text-center">
        <div className="mx-auto mb-4 w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center">
          <LinkIcon className="w-6 h-6 text-slate-500" />
        </div>
        <h1 className="text-lg font-bold text-slate-800 mb-2">
          {state.status === 'not-found'
            ? 'Link not found'
            : 'Something went wrong'}
        </h1>
        <p className="text-sm text-slate-600 mb-6">
          {state.status === 'not-found'
            ? 'This short link is no longer active or never existed.'
            : state.message}
        </p>
        <a
          href="/"
          className="inline-block px-4 py-2 rounded-lg bg-brand-blue-primary text-white text-sm font-semibold hover:bg-brand-blue-dark transition-colors"
        >
          Back to SpartBoard
        </a>
      </div>
    </div>
  );
};
