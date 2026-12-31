import { tourAttr } from '@/config/tourAnchors';
import React, { useEffect, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Layout, Folder } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { db, isAuthBypass } from '@/config/firebase';
import { DEFAULT_BOARD_BACKGROUND } from '@/functions/src/shared/backgrounds';
import { useDashboard } from '@/context/useDashboard';
import { hydrateCollectionTemplate } from '@/utils/collectionTemplateHydration';
import {
  AnyTemplate,
  Dashboard,
  DEFAULT_GLOBAL_STYLE,
  isCollectionTemplate,
  DashboardTemplate,
} from '@/types';
import { logError } from '@/utils/logError';
import { migrateBoardWidgets } from '@/utils/migration';
import { importedConnections } from '@/utils/dashboardSanitize';
import { mockTemplateStore } from '@/hooks/useTemplateStore';
import { Spinner } from '@/components/common/Spinner';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const TEMPLATES_COLLECTION = 'dashboard_templates';

export const CreateFromTemplateModal: React.FC<Props> = ({
  isOpen,
  onClose,
}) => {
  const { t } = useTranslation();
  const { collectionsApi, dashboards, createNewDashboard, addToast } =
    useDashboard();
  const { createCollection, setCollectionDefaultBoard, deleteCollection } =
    collectionsApi;
  const [templates, setTemplates] = useState<AnyTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyTemplateId, setBusyTemplateId] = useState<string | null>(null);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (isAuthBypass) {
      const all = mockTemplateStore.getAll().filter((tpl) => tpl.enabled);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mock-store path of the Firestore subscription
      setTemplates(all);
      setLoading(false);
      return;
    }
    setLoading(true);
    const q = query(
      collection(db, TEMPLATES_COLLECTION),
      where('enabled', '==', true)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const all = snap.docs.map((d) => ({
          ...(d.data() as AnyTemplate),
          id: d.id,
        }));
        setTemplates(all.filter((tpl) => tpl.enabled));
        setLoading(false);
        setErrored(false);
      },
      (err) => {
        logError('CreateFromTemplateModal.subscribe', err);
        setErrored(true);
        setLoading(false);
      }
    );
    return unsub;
  }, [isOpen]);

  const baseOrder = dashboards.reduce(
    (max, d) => Math.max(max, d.order ?? 0),
    0
  );

  const pickBoardTemplate = useCallback(
    async (tpl: DashboardTemplate) => {
      setBusyTemplateId(tpl.id);
      try {
        const dashboard = {
          id: crypto.randomUUID(),
          name: tpl.name,
          background: tpl.background ?? DEFAULT_BOARD_BACKGROUND,
          widgets: migrateBoardWidgets(tpl.widgets ?? []),
          createdAt: Date.now(),
          order: baseOrder + 1,
          ...(tpl.globalStyle !== undefined && {
            globalStyle: { ...DEFAULT_GLOBAL_STYLE, ...tpl.globalStyle },
          }),
          ...importedConnections(tpl.connections),
        } as Dashboard;
        const createdId = await createNewDashboard(tpl.name, dashboard);
        if (createdId === undefined) return;
        onClose();
      } catch (err) {
        logError('CreateFromTemplateModal.pickBoard', err, {
          templateId: tpl.id,
        });
        addToast(
          t('templatePicker.boardFailed', {
            defaultValue: "Couldn't create the board. Try again.",
          }),
          'error'
        );
      } finally {
        setBusyTemplateId(null);
      }
    },
    [t, addToast, baseOrder, createNewDashboard, onClose]
  );

  const pickCollectionTemplate = useCallback(
    async (tpl: Extract<AnyTemplate, { type: 'collection' }>) => {
      setBusyTemplateId(tpl.id);
      const toastFolderFailed = () =>
        addToast(
          t('templatePicker.folderFailed', {
            defaultValue: "Couldn't create the folder. Try again.",
          }),
          'error'
        );
      try {
        const { collectionInput, boardInputs, defaultBoardId } =
          hydrateCollectionTemplate(tpl, { existingMaxOrder: baseOrder });
        const newCollectionId = await createCollection(
          collectionInput.name,
          collectionInput.parentCollectionId
        );

        let succeeded = 0;
        for (const board of boardInputs) {
          try {
            await createNewDashboard(
              board.name,
              { ...board, widgets: migrateBoardWidgets(board.widgets ?? []) },
              {
                collectionId: newCollectionId,
                silent: true,
              }
            );
            succeeded += 1;
          } catch (boardErr) {
            logError('CreateFromTemplateModal.boardCreate', boardErr, {
              templateId: tpl.id,
              boardName: board.name,
            });
          }
        }

        if (succeeded === 0) {
          try {
            await deleteCollection(newCollectionId, 'delete-all');
          } catch (cleanupErr) {
            logError('CreateFromTemplateModal.rollback', cleanupErr, {
              newCollectionId,
            });
          }
          toastFolderFailed();
          return;
        }

        if (succeeded < boardInputs.length) {
          const missing = boardInputs.length - succeeded;
          addToast(
            `Template applied — but ${missing.toString()} board(s) couldn't be created. Add them manually.`,
            'error'
          );
          // Continue — the Collection + partial boards are still useful.
        }

        if (defaultBoardId !== null) {
          try {
            await setCollectionDefaultBoard(newCollectionId, defaultBoardId);
          } catch (defaultErr) {
            logError('CreateFromTemplateModal.defaultBoard', defaultErr, {
              newCollectionId,
            });
          }
        }
        onClose();
      } catch (err) {
        logError('CreateFromTemplateModal.pickCollection', err, {
          templateId: tpl.id,
        });
        toastFolderFailed();
      } finally {
        setBusyTemplateId(null);
      }
    },
    [
      t,
      addToast,
      baseOrder,
      createCollection,
      createNewDashboard,
      deleteCollection,
      setCollectionDefaultBoard,
      onClose,
    ]
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('templatePicker.title', {
        defaultValue: 'Create from Template',
      })}
      maxWidth="max-w-xl"
      zIndex="z-modal-deep"
    >
      <div className="space-y-3 p-1">
        {loading && (
          <div className="flex items-center gap-2 text-slate-500 text-sm">
            <Spinner size="sm" />
            {t('templatePicker.loading', {
              defaultValue: 'Loading templates…',
            })}
          </div>
        )}
        {!loading && errored && (
          <p className="text-sm text-rose-300/80 italic">
            {t('templatePicker.loadError', {
              defaultValue: "Couldn't load templates. Refresh to try again.",
            })}
          </p>
        )}
        {!loading && !errored && templates.length === 0 && (
          <p className="text-sm text-slate-500 italic">
            {t('templatePicker.empty', {
              defaultValue: 'No templates available yet.',
            })}
          </p>
        )}
        {!loading && !errored && templates.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {templates.map((tpl) => (
              <li key={tpl.id} className="py-2 flex items-center gap-3">
                {isCollectionTemplate(tpl) ? (
                  <Folder className="w-5 h-5 text-brand-blue-primary" />
                ) : (
                  <Layout className="w-5 h-5 text-brand-blue-primary" />
                )}
                <div className="flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (isCollectionTemplate(tpl)) {
                        void pickCollectionTemplate(tpl);
                      } else {
                        void pickBoardTemplate(tpl);
                      }
                    }}
                    disabled={busyTemplateId !== null}
                    {...tourAttr('boards-modal.template-pick')}
                    className="text-left text-sm font-bold text-slate-800 hover:text-brand-blue-primary disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {tpl.name}
                  </button>
                  <p className="text-xs text-slate-500">
                    {isCollectionTemplate(tpl)
                      ? t('templatePicker.kindCollection', {
                          count: tpl.boardSnapshots.length,
                          defaultValue: 'Folder · {{count}} board(s)',
                        })
                      : t('templatePicker.kindBoard', {
                          defaultValue: 'Board',
                        })}
                  </p>
                </div>
                {busyTemplateId === tpl.id && (
                  <Spinner size="sm" tone="muted" />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};
