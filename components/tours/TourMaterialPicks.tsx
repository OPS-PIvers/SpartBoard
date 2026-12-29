import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TourMaterial } from '@/types';
import { TourDialog } from './TourDialog';
import { primaryBtn, secondaryBtn } from './tourButtons';
import { listTeacherMaterials } from './tourMaterialSeed';
import { Select } from '@/components/common/Select';

interface Props {
  title: string;
  materials: readonly TourMaterial[];
  uid: string | undefined;
  onCancel: () => void;
  onStart: (picks: Record<string, string>) => void;
}

export const TourMaterialPicks: React.FC<Props> = ({
  title,
  materials,
  uid,
  onCancel,
  onStart,
}) => {
  const { t } = useTranslation();
  const [options, setOptions] = useState<
    Record<string, { id: string; title: string }[]>
  >({});
  const [failed, setFailed] = useState<readonly string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});

  const kindsKey = [...new Set(materials.map((m) => m.kind))].join(',');
  useEffect(() => {
    if (!uid) return;
    let live = true;
    const kinds = kindsKey.split(',') as TourMaterial['kind'][];
    void Promise.all(
      kinds.map(async (kind) => {
        try {
          return [kind, await listTeacherMaterials(uid, kind)] as const;
        } catch (err) {
          console.error('Live tour: could not list materials', err);
          return [kind, null] as const;
        }
      })
    ).then((lists) => {
      if (!live) return;
      setOptions(
        Object.fromEntries(
          lists.flatMap(([kind, list]) => (list ? [[kind, list]] : []))
        )
      );
      setFailed(lists.flatMap(([kind, list]) => (list ? [] : [kind])));
    });
    return () => {
      live = false;
    };
  }, [uid, kindsKey, attempt]);

  const retry = () => {
    setFailed([]);
    setAttempt((n) => n + 1);
  };

  const ready = materials.every((m) => !!picks[m.id]);
  return (
    <TourDialog
      title={title}
      body={t('tours.materials.pickBody')}
      content={
        <>
          {materials.map((m) => {
            const list = options[m.kind];
            return (
              <label
                key={m.id}
                className="flex flex-col gap-1 text-xs font-semibold text-slate-600"
              >
                {m.label.trim() || t(`tours.materials.kind_${m.kind}`)}
                <Select
                  value={picks[m.id] ?? ''}
                  disabled={!list}
                  onChange={(value) =>
                    setPicks((prev) => ({ ...prev, [m.id]: value }))
                  }
                >
                  <option value="" disabled>
                    {list
                      ? list.length > 0
                        ? t('tours.materials.choose')
                        : t('tours.materials.noneYet')
                      : failed.includes(m.kind)
                        ? t('tours.materials.notLoaded')
                        : t('common.loading')}
                  </option>
                  {(list ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title.trim() || t('tours.untitledItem')}
                    </option>
                  ))}
                </Select>
              </label>
            );
          })}
          {failed.length > 0 && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3"
            >
              <p className="text-sm text-brand-red-dark">
                {t('tours.materials.listFailed')}
              </p>
              <button type="button" className={secondaryBtn} onClick={retry}>
                {t('tours.materials.tryAgain')}
              </button>
            </div>
          )}
        </>
      }
    >
      <button type="button" className={secondaryBtn} onClick={onCancel}>
        {t('tours.cancel')}
      </button>
      <button
        type="button"
        data-autofocus=""
        className={`${primaryBtn} disabled:opacity-40`}
        disabled={!ready}
        onClick={() => onStart(picks)}
      >
        {t('tours.startTour')}
      </button>
    </TourDialog>
  );
};
