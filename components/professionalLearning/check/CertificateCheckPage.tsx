import React, { useEffect, useState } from 'react';
import { BadgeCheck, SearchX } from 'lucide-react';
import { headerBar } from '@/components/common/lightChrome';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import {
  CERTIFICATE_CHECK_PATH,
  readCertificateCode,
} from '@/config/professionalLearning';
import {
  certificateFields,
  type CheckedCertificate,
} from '@/config/professionalLearningRecords';
import { logError } from '@/utils/logError';
import { readCertificate } from '../data/certificates';

type Lookup =
  | { code: string; state: 'found'; certificate: CheckedCertificate }
  | { code: string; state: 'missing' | 'error' };

const codeFromPath = (): string => {
  const prefix = `${CERTIFICATE_CHECK_PATH}/`;
  const path = window.location.pathname;
  if (!path.startsWith(prefix)) return '';
  try {
    return decodeURIComponent(path.slice(prefix.length));
  } catch {
    return '';
  }
};

/** The public certificate check page (L24): confirms a certificate is genuine and shows its printed fields only. */
export const CertificateCheckPage: React.FC<{
  /** A dev harness passes sample data. */
  read?: (code: string) => Promise<CheckedCertificate | null>;
}> = ({ read = readCertificate }) => {
  const [typed, setTyped] = useState(codeFromPath);
  const [code, setCode] = useState(() => readCertificateCode(codeFromPath()));
  const [asked, setAsked] = useState(() => codeFromPath() !== '');
  const [lookup, setLookup] = useState<Lookup | null>(null);

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    read(code).then(
      (certificate) => {
        if (cancelled) return;
        setLookup(
          certificate
            ? { code, state: 'found', certificate }
            : { code, state: 'missing' }
        );
      },
      (err: unknown) => {
        logError('ProfessionalLearning certificate check', err);
        if (!cancelled) setLookup({ code, state: 'error' });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [code, read]);

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    const next = readCertificateCode(typed);
    setAsked(true);
    setLookup(null);
    setCode(next);
    window.history.replaceState(
      null,
      '',
      next ? `${CERTIFICATE_CHECK_PATH}/${next}` : CERTIFICATE_CHECK_PATH
    );
  };

  const result = lookup?.code === code ? lookup : null;
  const missing = asked && (!code || result?.state === 'missing');

  return (
    <main className="h-screen [height:100dvh] overflow-y-auto bg-slate-50 pb-16">
      <header className={headerBar}>
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-4 sm:px-6">
          <h1 className="text-lg font-bold">Certificate check</h1>
        </div>
      </header>
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 pt-6 sm:px-6">
        <form onSubmit={check} className="flex items-end gap-3">
          {/* no-tour-anchor: a public page outside the signed-in app */}
          <TextField
            label="Certificate code"
            value={typed}
            onChange={setTyped}
            autoComplete="off"
            spellCheck={false}
            className="flex-1"
          />
          {/* no-tour-anchor: a public page outside the signed-in app */}
          <Button type="submit" variant="primary" textCase="sentence">
            Check
          </Button>
        </form>
        {missing ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
            <SearchX className="h-8 w-8 text-slate-400" aria-hidden />
            <p className="font-semibold text-slate-900">
              No certificate has this code.
            </p>
            <p className="text-sm text-slate-600">
              Check the code and try again.
            </p>
          </div>
        ) : result?.state === 'error' ? (
          <p
            role="alert"
            className="text-sm font-medium text-brand-red-primary"
          >
            Couldn’t check this code. Try again.
          </p>
        ) : result?.state === 'found' ? (
          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-3 border-b border-emerald-100 bg-emerald-50 px-6 py-4">
              <BadgeCheck className="h-6 w-6 text-emerald-600" aria-hidden />
              <div>
                <p className="font-semibold text-emerald-900">
                  This certificate is genuine.
                </p>
                <p className="font-mono text-xs tracking-widest text-emerald-800">
                  {result.code}
                </p>
              </div>
            </div>
            <dl className="grid gap-x-6 gap-y-3 px-6 py-5 sm:grid-cols-[10rem_1fr]">
              {certificateFields(result.certificate).map(([label, value]) => (
                <React.Fragment key={label}>
                  <dt className="text-sm font-medium text-slate-500">
                    {label}
                  </dt>
                  <dd className="text-sm text-slate-900">{value}</dd>
                </React.Fragment>
              ))}
            </dl>
          </section>
        ) : null}
      </div>
    </main>
  );
};
