// Admin Settings > Tools > Playground (UI_PLAYGROUND.md D4): the list of Sketches.
import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, setDoc } from 'firebase/firestore';
import { Copy, Loader2, PencilRuler, Plus, Trash2 } from 'lucide-react';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import {
  SKETCHES_COLLECTION,
  type Sketch,
  type SketchStatus,
} from '@/types/sketch';
import { createEmptySketch, newSketchId, parseSketch } from '@/utils/sketch';
import { logError } from '@/utils/logError';
import { deleteSketch } from '@/utils/deleteSketch';
import { toStored } from '@/components/playground/useSketchEditor';
import { sketchPerson } from '@/components/playground/sketchPerson';
import { useComputerScreen } from '@/components/playground/useComputerScreen';
import { CopyForClaudeButton } from '@/components/playground/CopyForClaudeButton';

const formatWhen = (ms: number): string =>
  ms
    ? new Date(ms).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

const openSketch = (id: string) => {
  window.open(`/playground/${id}`, '_blank', 'noopener');
};

export const PlaygroundTab: React.FC = () => {
  const { user } = useAuth();
  const wide = useComputerScreen();
  const [sketches, setSketches] = useState<Sketch[] | null>(null);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<SketchStatus>('open');
  const [busy, setBusy] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState<string | null>(null);
  const { showConfirm } = useDialog();

  useEffect(() => {
    return onSnapshot(
      collection(db, SKETCHES_COLLECTION),
      (snap) => {
        setSketches(snap.docs.map((d) => parseSketch(d.id, d.data())));
        setError(false);
      },
      (err) => {
        logError('playground.listSketches', err);
        setError(true);
      }
    );
  }, []);

  const shown = useMemo(
    () =>
      (sketches ?? [])
        .filter((s) => s.status === filter)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [sketches, filter]
  );

  const create = async (from?: Sketch) => {
    if (!user) return;
    setBusy(true);
    setDeleteFailed(null);
    const id = newSketchId();
    const person = sketchPerson(user);
    const now = Date.now();
    const sketch: Sketch = from
      ? {
          ...from,
          id,
          title: `${from.title} copy`,
          status: 'open',
          builtPrUrl: undefined,
          picturePath: undefined,
          pictureUpdatedAt: undefined,
          createdBy: person,
          updatedBy: person,
          createdAt: now,
          updatedAt: now,
        }
      : createEmptySketch(id, person, now);
    try {
      await setDoc(doc(db, SKETCHES_COLLECTION, id), toStored(sketch));
      openSketch(id);
    } catch (err) {
      logError('playground.createSketch', err);
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (s: Sketch) => {
    const ok = await showConfirm(
      `"${s.title}" will be deleted. This can't be undone.`,
      { title: 'Delete sketch', confirmLabel: 'Delete', variant: 'danger' }
    );
    if (!ok) return;
    setBusy(true);
    setDeleteFailed(null);
    try {
      await deleteSketch(s.id);
    } catch (err) {
      logError('playground.deleteSketch', err, { sketchId: s.id });
      setDeleteFailed(s.title);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 max-w-4xl">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 rounded-lg bg-brand-blue-lighter/40 text-brand-blue-primary flex items-center justify-center">
          <PencilRuler className="w-5 h-5" aria-hidden />
        </div>
        <h2 className="text-lg font-bold text-slate-900">Playground</h2>
        {wide && (
          <button
            {...tourAttr('admin.playground.new')}
            type="button"
            onClick={() => void create()}
            disabled={busy || !user}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-3 py-2 text-sm font-semibold text-white hover:bg-brand-blue-light disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
            ) : (
              <Plus className="w-4 h-4" aria-hidden />
            )}
            New sketch
          </button>
        )}
      </div>

      {!wide && (
        <p role="status" className="mb-6 text-sm font-semibold text-slate-700">
          Open the Playground on a computer.
        </p>
      )}

      <SegmentedControl<SketchStatus>
        anchor={tourAttr('admin.playground.filter')}
        ariaLabel="Sketches"
        role="radiogroup"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'open', label: 'Open' },
          { value: 'built', label: 'Built' },
        ]}
      />

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          Couldn&apos;t load sketches. Try again.
        </p>
      )}
      {deleteFailed !== null && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          Couldn&apos;t delete &quot;{deleteFailed}&quot;. Try again.
        </p>
      )}

      {sketches === null && !error ? (
        <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
          Loading…
        </div>
      ) : shown.length === 0 ? (
        <div className="mt-6">
          <p className="text-sm font-semibold text-slate-900">
            {filter === 'open' ? 'No open sketches' : 'No built sketches'}
          </p>
          {filter === 'open' && wide && (
            <p className="mt-1 text-sm text-slate-600">
              Select New sketch to start one.
            </p>
          )}
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold text-slate-900">
                  {s.title}
                </p>
                <p className="break-words text-xs text-slate-500">
                  Made by {s.createdBy.name || s.createdBy.email} · Edited by{' '}
                  {s.updatedBy.name || s.updatedBy.email} ·{' '}
                  {formatWhen(s.updatedAt)}
                  {s.status === 'built' &&
                    s.builtPrUrl &&
                    /^https:\/\//.test(s.builtPrUrl) && (
                      <>
                        {' · '}
                        <a
                          href={s.builtPrUrl}
                          target="_blank"
                          rel="noreferrer noopener"
                          className="text-brand-blue-primary hover:underline"
                          // no-tour-anchor: a per-row pull request link, nothing a tour walks to
                        >
                          Pull request
                        </a>
                      </>
                    )}
                </p>
              </div>
              <CopyForClaudeButton sketch={s} compact />
              {wide && (
                <>
                  <button
                    {...tourFieldAttr(
                      'admin.playground.duplicate',
                      'admin',
                      s.id
                    )}
                    type="button"
                    onClick={() => void create(s)}
                    disabled={busy}
                    aria-label={`Duplicate ${s.title}`}
                    title="Duplicate"
                    className="relative touch-target-expand rounded-md p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Copy className="w-4 h-4" aria-hidden />
                  </button>
                  <button
                    {...tourFieldAttr('admin.playground.open', 'admin', s.id)}
                    type="button"
                    onClick={() => openSketch(s.id)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Open
                  </button>
                  <button
                    {...tourFieldAttr('admin.playground.delete', 'admin', s.id)}
                    type="button"
                    onClick={() => void remove(s)}
                    disabled={busy}
                    aria-label={`Delete ${s.title}`}
                    title="Delete"
                    className="relative touch-target-expand rounded-md p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-40"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
