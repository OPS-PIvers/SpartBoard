import React, { useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { Select } from '@/components/common/Select';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SectionLabel } from '@/components/common/SectionLabel';
import { eventCodeUrl, qrImageUrl } from '@/config/professionalLearning';
import type { LearningModule } from '@/config/professionalLearningModules';
import { logError } from '@/utils/logError';
import {
  loadEventCodes,
  type EventCodes as Codes,
} from '../data/learningDelivery';

type Stage = 'in' | 'out';

/** The check-in and check-out codes a presenter shows at an Event (L9). */
export const EventCodes: React.FC<{
  module: LearningModule;
  onClose: () => void;
  /** Must be stable; a dev harness passes sample codes. */
  load?: typeof loadEventCodes;
}> = ({ module, onClose, load = loadEventCodes }) => {
  const events = module.parts.filter((p) => p.kind === 'event');
  const [partId, setPartId] = useState(events[0]?.id ?? '');
  const [stage, setStage] = useState<Stage>('in');
  const [loaded, setLoaded] = useState<{ partId: string; codes: Codes } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!partId) return;
    let cancelled = false;
    load(module.id, partId).then(
      (codes) => {
        if (!cancelled) setLoaded({ partId, codes });
      },
      (err: unknown) => {
        logError('ProfessionalLearning event codes', err, {
          moduleId: module.id,
          partId,
        });
        if (!cancelled) setError("The codes couldn't load. Try again.");
      }
    );
    return () => {
      cancelled = true;
    };
  }, [load, module.id, partId]);

  const renew = async () => {
    setBusy(true);
    setError(null);
    try {
      setLoaded({ partId, codes: await load(module.id, partId, true) });
    } catch (err) {
      logError('ProfessionalLearning new event codes', err, {
        moduleId: module.id,
        partId,
      });
      setError("New codes couldn't be made. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const codes = loaded?.partId === partId ? loaded.codes : null;
  const code = codes ? (stage === 'in' ? codes.checkIn : codes.checkOut) : '';

  return (
    <div className="flex flex-col gap-6 pb-8">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="quiet"
          textCase="sentence"
          icon={<ArrowLeft className="h-4 w-4" />}
          onClick={onClose}
          {...tourAttr('learning.event-codes-back')}
        >
          Back
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-bold text-slate-900">
          {module.title || 'Untitled module'}
        </h2>
        {events.length > 1 && (
          <Select
            label="Event"
            labelHidden
            value={partId}
            onChange={(id) => {
              setPartId(id);
              setError(null);
            }}
            options={events.map((p, i) => ({
              value: p.id,
              label: p.title || `Event ${i + 1}`,
            }))}
            anchor={tourAttr('learning.event-codes-part')}
            className="w-56"
          />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={stage}
          onChange={setStage}
          ariaLabel="Code to show"
          role="radiogroup"
          options={[
            { value: 'in', label: 'Check-in' },
            { value: 'out', label: 'Check-out' },
          ]}
          anchor={tourAttr('learning.event-codes-stage')}
        />
        <Button
          variant="outline"
          textCase="sentence"
          icon={<RefreshCw className="h-4 w-4" />}
          isLoading={busy}
          disabled={busy || !codes}
          onClick={() => void renew()}
          title="Replace both codes. Anyone already checked in stays checked in."
          {...tourAttr('learning.event-codes-new')}
        >
          New codes
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {error}
        </p>
      )}
      {code && (
        <section className="flex flex-col items-center gap-6 rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center">
          <SectionLabel as="p" size="sm" weight="semibold" space="none">
            {stage === 'in' ? 'Check-in code' : 'Check-out code'}
          </SectionLabel>
          <p className="font-mono text-6xl font-bold tracking-[0.2em] text-brand-blue-dark sm:text-8xl">
            {code}
          </p>
          <img
            src={qrImageUrl(
              eventCodeUrl(window.location.origin, module.id, code),
              320
            )}
            alt=""
            className="h-56 w-56"
          />
          <p className="text-base text-slate-700">
            Scan the QR code or enter the code on Professional Learning.
          </p>
        </section>
      )}
    </div>
  );
};
