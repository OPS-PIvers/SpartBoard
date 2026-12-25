import { PageSkeleton } from '@/components/common/PageSkeleton';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import React, { useState, useEffect } from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  setDoc,
  addDoc,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { LayoutTemplate, Save, RefreshCw } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import {
  Dashboard,
  DashboardTemplate,
  AnyTemplate,
  Collection as CollectionType,
  CollectionTemplate,
  BoardTemplateSnapshot,
  WidgetData,
  isCollectionTemplate,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import {
  MINI_APPS_TOO_LARGE_TOAST_KEY,
  miniAppsTooLargeMessage,
} from '@/utils/miniAppShareNotice';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { logError } from '@/utils/logError';
import { sanitizeBoardForRecipient } from '@/utils/dashboardSanitize';
import {
  hydrateBoardListMiniApps,
  hydrateBoardMiniApps,
} from '@/utils/hydrateMiniAppHtml';
import { mockTemplateStore } from '@/hooks/useTemplateStore';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { Spinner } from '@/components/common/Spinner';

export type SaveTemplateTarget =
  | { kind: 'board'; dashboard: Dashboard }
  | { kind: 'collection'; collection: CollectionType; boards: Dashboard[] };

interface SaveAsTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  target: SaveTemplateTarget | null;
}

const TEMPLATES_COLLECTION = 'dashboard_templates';

const hydrateTarget = async (
  target: SaveTemplateTarget,
  ownerUid: string | undefined,
  onTooLarge: () => void
): Promise<SaveTemplateTarget> => {
  if (target.kind === 'board') {
    return {
      kind: 'board',
      dashboard: await hydrateBoardMiniApps(
        target.dashboard,
        ownerUid,
        undefined,
        onTooLarge
      ),
    };
  }
  return {
    ...target,
    boards: await hydrateBoardListMiniApps(
      target.boards,
      ownerUid,
      undefined,
      onTooLarge
    ),
  };
};

export const SaveAsTemplateModal: React.FC<SaveAsTemplateModalProps> = ({
  isOpen,
  onClose,
  target,
}) => {
  const { user } = useAuth();
  const { addToast } = useDashboard();
  const warnMiniAppsTooLarge = () =>
    addToast(miniAppsTooLargeMessage(), 'warning', undefined, {
      replaceKey: MINI_APPS_TOO_LARGE_TOAST_KEY,
      persist: true,
    });
  const BUILDINGS = useAdminBuildings();
  const [templates, setTemplates] = useState<AnyTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [updating, setUpdating] = useState(false);

  const [newName, setNewName] = useState('');
  const [newBuildings, setNewBuildings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [message, setMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (isAuthBypass) {
      const all = mockTemplateStore.getAll();
      const filtered = all.filter((t) =>
        target?.kind === 'collection'
          ? isCollectionTemplate(t)
          : !isCollectionTemplate(t)
      );
      // eslint-disable-next-line react-hooks/set-state-in-effect -- mock-store path of the Firestore subscription
      setTemplates(filtered);
      setLoadingTemplates(false);
      return;
    }

    setLoadingTemplates(true);
    const q = query(
      collection(db, TEMPLATES_COLLECTION),
      orderBy('createdAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const all = snap.docs.map((d) => ({
          ...(d.data() as AnyTemplate),
          id: d.id,
        }));
        const filtered = all.filter((t) =>
          target?.kind === 'collection'
            ? isCollectionTemplate(t)
            : !isCollectionTemplate(t)
        );
        setTemplates(filtered);
        setLoadError(false);
        setLoadingTemplates(false);
      },
      (err) => {
        logError('SaveAsTemplateModal.subscribe', err);
        setLoadError(true);
        setLoadingTemplates(false);
      }
    );
    return unsub;
    // Dep is target?.kind, not target — we only need to re-subscribe when
    // the discriminator flips (Board ↔ Collection), not on every target
    // object-identity change. The caller (BoardsModal) null-resets target
    // on close, so isOpen toggling guarantees a fresh subscription per
    // open even if the same kind is reused for a different target.
  }, [isOpen, target?.kind]);

  useEffect(() => {
    if (!isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resets form state when the modal closes
      setSelectedTemplateId('');
      setNewName('');
      setNewBuildings([]);
      setMessage(null);
    }
  }, [isOpen]);

  const captureBoardForBoardTemplate = (
    dashboard: Dashboard,
    replacing = false
  ) => {
    const cleaned = sanitizeBoardForRecipient(dashboard);
    return {
      widgets: cleaned.widgets.map((w: WidgetData) => ({
        ...w,
        isLocked: undefined,
        config: structuredClone(w.config),
      })),
      globalStyle: cleaned.globalStyle ?? undefined,
      background: cleaned.background ?? undefined,
      ...((replacing || !!cleaned.connections?.length) && {
        connections: cleaned.connections ?? [],
      }),
    };
  };

  const captureBoardForCollectionTemplate = (
    dashboard: Dashboard
  ): BoardTemplateSnapshot => {
    const cleaned = sanitizeBoardForRecipient(dashboard);
    return {
      id: cleaned.id,
      name: cleaned.name,
      background: cleaned.background,
      widgets: cleaned.widgets.map((w: WidgetData) => ({
        ...w,
        isLocked: undefined,
        config: structuredClone(w.config),
      })),
      ...(cleaned.globalStyle !== undefined && {
        globalStyle: cleaned.globalStyle,
      }),
      ...(cleaned.settings !== undefined && { settings: cleaned.settings }),
      ...(cleaned.libraryOrder !== undefined && {
        libraryOrder: cleaned.libraryOrder,
      }),
      ...(cleaned.viewportWidth !== undefined && {
        viewportWidth: cleaned.viewportWidth,
      }),
      ...(cleaned.viewportHeight !== undefined && {
        viewportHeight: cleaned.viewportHeight,
      }),
      ...(!!cleaned.connections?.length && {
        connections: cleaned.connections,
      }),
      createdAt: cleaned.createdAt,
    };
  };

  const handleUpdate = async () => {
    if (!target || !selectedTemplateId) return;
    setUpdating(true);
    setMessage(null);
    try {
      const source = await hydrateTarget(
        target,
        user?.uid,
        warnMiniAppsTooLarge
      );
      if (isAuthBypass) {
        const existing = mockTemplateStore
          .getAll()
          .find((t) => t.id === selectedTemplateId);
        if (existing) {
          if (source.kind === 'board') {
            mockTemplateStore.save({
              ...existing,
              ...captureBoardForBoardTemplate(source.dashboard, true),
              updatedAt: Date.now(),
            });
          } else {
            mockTemplateStore.save({
              ...existing,
              collectionSnapshot: {
                name: source.collection.name,
                ...(source.collection.color !== undefined && {
                  color: source.collection.color,
                }),
                ...(source.collection.icon !== undefined && {
                  icon: source.collection.icon,
                }),
              },
              boardSnapshots: source.boards.map(
                captureBoardForCollectionTemplate
              ),
              updatedAt: Date.now(),
            } as AnyTemplate);
          }
        }
      } else if (source.kind === 'board') {
        await setDoc(
          doc(db, TEMPLATES_COLLECTION, selectedTemplateId),
          {
            ...captureBoardForBoardTemplate(source.dashboard, true),
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      } else {
        await setDoc(
          doc(db, TEMPLATES_COLLECTION, selectedTemplateId),
          {
            collectionSnapshot: {
              name: source.collection.name,
              ...(source.collection.color !== undefined && {
                color: source.collection.color,
              }),
              ...(source.collection.icon !== undefined && {
                icon: source.collection.icon,
              }),
            },
            boardSnapshots: source.boards.map(
              captureBoardForCollectionTemplate
            ),
            updatedAt: Date.now(),
          },
          { merge: true }
        );
      }
      setMessage({ type: 'success', text: 'Template updated successfully.' });
    } catch (err) {
      logError('SaveAsTemplateModal.handleUpdate', err, { selectedTemplateId });
      setMessage({ type: 'error', text: 'Failed to update template.' });
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveNew = async () => {
    if (!target || !newName.trim() || !user?.email) return;
    setSaving(true);
    setMessage(null);
    try {
      const source = await hydrateTarget(
        target,
        user?.uid,
        warnMiniAppsTooLarge
      );
      const now = Date.now();
      let payload:
        Omit<DashboardTemplate, 'id'> | Omit<CollectionTemplate, 'id'>;
      if (source.kind === 'board') {
        payload = {
          type: 'board',
          name: newName.trim(),
          description: '',
          ...captureBoardForBoardTemplate(source.dashboard),
          tags: [],
          targetGradeLevels: [],
          targetBuildings: newBuildings,
          enabled: true,
          accessLevel: 'public',
          createdAt: now,
          updatedAt: now,
          createdBy: user.email,
        };
      } else {
        payload = {
          type: 'collection',
          name: newName.trim(),
          description: '',
          collectionSnapshot: {
            name: source.collection.name,
            ...(source.collection.color !== undefined && {
              color: source.collection.color,
            }),
            ...(source.collection.icon !== undefined && {
              icon: source.collection.icon,
            }),
          },
          boardSnapshots: source.boards.map(captureBoardForCollectionTemplate),
          tags: [],
          targetGradeLevels: [],
          targetBuildings: newBuildings,
          enabled: true,
          accessLevel: 'public',
          createdAt: now,
          updatedAt: now,
          createdBy: user.email,
        };
      }
      if (isAuthBypass) {
        const id = crypto.randomUUID();
        mockTemplateStore.save({ ...payload, id });
      } else {
        await addDoc(collection(db, TEMPLATES_COLLECTION), payload);
      }
      setMessage({
        type: 'success',
        text: `Template "${newName.trim()}" saved.`,
      });
      setNewName('');
      setNewBuildings([]);
    } catch (err) {
      logError('SaveAsTemplateModal.handleSaveNew', err, {
        newName: newName.trim(),
      });
      setMessage({ type: 'error', text: 'Failed to save template.' });
    } finally {
      setSaving(false);
    }
  };

  const toggleBuilding = (id: string) => {
    setNewBuildings((prev) =>
      prev.includes(id) ? prev.filter((b) => b !== id) : [...prev, id]
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        target?.kind === 'collection'
          ? 'Save Folder as Template'
          : 'Save Board as Template'
      }
      maxWidth="max-w-lg"
      zIndex="z-modal-deep"
    >
      <div className="space-y-6 p-1">
        {message && (
          <div
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              message.type === 'success'
                ? 'bg-green-50 text-green-700 border border-green-200'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {message.text}
          </div>
        )}

        {/* Section A: Update existing template */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-brand-blue-primary" />
            <h3 className="font-bold text-slate-800 text-sm">
              Update Existing Template
            </h3>
          </div>
          <p className="text-xs text-slate-500">
            {target?.kind === 'collection'
              ? "Overwrite a template's board snapshots with the current folder's boards."
              : "Overwrite a template's widgets and style with the current board."}{' '}
            Its name, access settings, and buildings are preserved.
          </p>
          {loadingTemplates ? (
            <PageSkeleton
              layout="list"
              toolbar={false}
              padded={false}
              plain
              rows={3}
              label="Loading templates…"
            />
          ) : loadError ? (
            <p className="text-sm text-rose-500 italic">
              Couldn&apos;t load existing templates. Check your connection.
            </p>
          ) : templates.length === 0 ? (
            <p className="text-sm text-slate-500 italic">
              No templates saved yet.
            </p>
          ) : (
            <div className="flex gap-2">
              <Select
                anchor={tourAttr('admin.save-template.existing-template')}
                value={selectedTemplateId}
                onChange={(next) => setSelectedTemplateId(next)}
                className="flex-1"
              >
                <option value="">Select a template…</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <Button
                {...tourAttr('admin.save-template.update-existing')}
                onClick={() => void handleUpdate()}
                disabled={!selectedTemplateId || updating}
                type="button"
                textCase="sentence"
              >
                {updating ? (
                  <Spinner size="sm" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                Update
              </Button>
            </div>
          )}
        </div>

        <div className="border-t border-slate-100" />

        {/* Section B: Save as new template */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="w-4 h-4 text-brand-blue-primary" />
            <h3 className="font-bold text-slate-800 text-sm">
              Save as New Template
            </h3>
          </div>

          <div className="space-y-1">
            <SectionLabel block={false}>Template Name *</SectionLabel>
            <TextField
              anchor={tourAttr('admin.save-template.new-name')}
              value={newName}
              onChange={setNewName}
              placeholder="e.g. Morning Routine"
            />
          </div>

          {BUILDINGS.length > 0 && (
            <div className="space-y-2">
              <SectionLabel block={false}>Buildings (empty = all)</SectionLabel>
              <div className="flex gap-2 flex-wrap">
                {BUILDINGS.map((b) => (
                  <button
                    {...tourFieldAttr(
                      'admin.save-template.building',
                      'admin',
                      b.id
                    )}
                    key={b.id}
                    onClick={() => toggleBuilding(b.id)}
                    aria-pressed={newBuildings.includes(b.id)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border transition-all ${
                      newBuildings.includes(b.id)
                        ? 'bg-brand-blue-primary text-white border-brand-blue-primary'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-brand-blue-primary'
                    }`}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <Button
            {...tourAttr('admin.save-template.save-new')}
            onClick={() => void handleSaveNew()}
            disabled={!newName.trim() || saving}
            type="button"
            textCase="sentence"
          >
            {saving ? <Spinner size="sm" /> : <Save className="w-4 h-4" />}
            Save New Template
          </Button>
        </div>
      </div>
    </Modal>
  );
};
