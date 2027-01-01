import React, { useContext, useState } from 'react';
import { BarChart3, Plus, QrCode, Route, Trash2, Users } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import { useDialog } from '@/context/useDialog';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';
import { PageList, PageTitleRow } from '@/components/common/PageFrame';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { usePageFrame } from '@/hooks/usePageFrame';
import { logError } from '@/utils/logError';
import {
  EMPTY_LEARNING_CONFIG,
  type LearningRole,
} from '@/config/professionalLearning';
import {
  newModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import { newPath, type LearningPath } from '@/config/professionalLearningPaths';
import { deleteModule } from '../data/learningModules';
import { useLearningConfig } from '../useLearningConfig';
import { useModules } from '../useModules';
import { ModuleAssignments } from './ModuleAssignments';
import { ModuleEditor } from './ModuleEditor';
import { ModuleReport } from './ModuleReport';
import { EventCodes } from './EventCodes';
import { CopyLinkButton } from './CopyLinkButton';
import {
  ROW_OPEN_INNER_CONTROLS,
  ROW_OPEN_STRETCH,
} from '@/components/common/rowOpen';
import { matchesSearch } from '@/config/professionalLearning';
import { ListFilterBar } from '../ListFilterBar';
import { PathReport } from './PathReport';
import { PathEditor } from './PathEditor';

const hoursText = (h: number) => `${h} ${h === 1 ? 'hour' : 'hours'}`;
const partsText = (n: number) => `${n} ${n === 1 ? 'part' : 'parts'}`;

export type ManageView =
  | { kind: 'edit'; module: LearningModule; isNew: boolean }
  | { kind: 'edit-path'; path: LearningPath; isNew: boolean }
  | {
      kind: 'assign';
      item: LearningModule | LearningPath;
      itemKind: 'module' | 'path';
    }
  | { kind: 'report'; module: LearningModule }
  | { kind: 'report-path'; path: LearningPath }
  | { kind: 'codes'; module: LearningModule }
  | null;

const ManageList: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  usePageFrame() ? (
    <PageList>{children}</PageList>
  ) : (
    <ul className="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
      {children}
    </ul>
  );

export const ManageModules: React.FC<{
  role: LearningRole;
  show: 'module' | 'path';
  view: ManageView;
  setView: (view: ManageView) => void;
}> = ({ role, show, view, setView }) => {
  const auth = useContext(AuthContext);
  const framed = usePageFrame();
  const email = auth?.user?.email?.toLowerCase() ?? null;
  const { showConfirm } = useDialog();
  const { modules, paths, error } = useModules(role, email);
  const { config } = useLearningConfig(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [author, setAuthor] = useState('');
  const editing = view?.kind === 'edit' ? view : null;
  const setEditing = (v: { module: LearningModule; isNew: boolean } | null) =>
    setView(v && { kind: 'edit', ...v });
  const editingPath = view?.kind === 'edit-path' ? view : null;
  const setEditingPath = (v: { path: LearningPath; isNew: boolean } | null) =>
    setView(v && { kind: 'edit-path', ...v });
  const assigning = view?.kind === 'assign' ? view : null;
  const setAssigning = (
    v: { item: LearningModule | LearningPath; kind: 'module' | 'path' } | null
  ) => setView(v && { kind: 'assign', item: v.item, itemKind: v.kind });
  const reporting = view?.kind === 'report' ? view.module : null;
  const setReporting = (m: LearningModule | null) =>
    setView(m && { kind: 'report', module: m });
  const reportingPath = view?.kind === 'report-path' ? view.path : null;
  const setReportingPath = (p: LearningPath | null) =>
    setView(p && { kind: 'report-path', path: p });
  const presenting = view?.kind === 'codes' ? view.module : null;
  const setPresenting = (m: LearningModule | null) =>
    setView(m && { kind: 'codes', module: m });
  const [removeError, setRemoveError] = useState<string | null>(null);

  if (presenting) {
    return <EventCodes key={presenting.id} module={presenting} />;
  }

  if (reporting) {
    return <ModuleReport key={reporting.id} module={reporting} />;
  }

  if (reportingPath) {
    return (
      <PathReport
        key={reportingPath.id}
        path={reportingPath}
        modules={modules ?? []}
        config={config ?? EMPTY_LEARNING_CONFIG}
      />
    );
  }

  if (assigning) {
    return (
      <ModuleAssignments
        key={assigning.item.id}
        module={assigning.item}
        kind={assigning.itemKind}
        config={config ?? EMPTY_LEARNING_CONFIG}
      />
    );
  }

  if (editing) {
    return (
      <ModuleEditor
        key={editing.module.id}
        initial={editing.module}
        isNew={editing.isNew}
        config={config ?? EMPTY_LEARNING_CONFIG}
        onClose={() => setEditing(null)}
      />
    );
  }

  if (editingPath) {
    return (
      <PathEditor
        key={editingPath.path.id}
        initial={editingPath.path}
        isNew={editingPath.isNew}
        config={config ?? EMPTY_LEARNING_CONFIG}
        modules={modules ?? []}
        onClose={() => setEditingPath(null)}
      />
    );
  }

  const createPath = () => {
    if (!email) return;
    setEditingPath({
      path: newPath(
        crypto.randomUUID(),
        email,
        auth?.user?.displayName ?? '',
        Date.now()
      ),
      isNew: true,
    });
  };

  const create = () => {
    if (!email) return;
    setEditing({
      module: newModule(
        crypto.randomUUID(),
        email,
        auth?.user?.displayName ?? '',
        Date.now()
      ),
      isNew: true,
    });
  };

  const remove = async (
    m: LearningModule | LearningPath,
    kind: 'module' | 'path'
  ) => {
    const usedBy = (paths ?? [])
      .filter((p) => p.nodes.some((n) => n.moduleId === m.id))
      .map((p) => p.title || 'Untitled path');
    const ok = await showConfirm(
      kind === 'path'
        ? 'This path will be deleted. Its modules stay.'
        : usedBy.length === 0
          ? 'This module will be deleted.'
          : usedBy.length === 1
            ? `This module will be deleted. ${usedBy[0]} uses it. Edit that path after.`
            : `This module will be deleted. These paths use it: ${usedBy.join(', ')}. Edit those paths after.`,
      {
        title: `Delete ${m.title || (kind === 'path' ? 'Untitled path' : 'Untitled module')}?`,
        confirmLabel: 'Delete',
        cancelLabel: 'Cancel',
        variant: 'danger',
      }
    );
    if (!ok) return;
    setRemoveError(null);
    try {
      await deleteModule(m.id);
    } catch (err) {
      logError('ProfessionalLearning delete module', err, { moduleId: m.id });
      setRemoveError(
        kind === 'path'
          ? "The path couldn't be deleted. Try again."
          : "The module couldn't be deleted. Try again."
      );
    }
  };

  const fits = (m: LearningModule | LearningPath) =>
    (!status || m.status === status) &&
    (!author || (author === 'mine') === (m.ownerEmail === email)) &&
    matchesSearch(search, m.title, m.objective);
  const shownModules = (modules ?? []).filter(fits);
  const shownPaths = (paths ?? []).filter(fits);
  const noMatch = (
    <p className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-6 text-center text-sm text-slate-600">
      Nothing matches. Change the search or filters to see more.
    </p>
  );

  const newModuleButton = (
    <Button
      textCase="sentence"
      icon={<Plus className="h-4 w-4" />}
      onClick={create}
      disabled={!email}
      {...tourAttr('learning.module-new')}
    >
      New module
    </Button>
  );
  const newPathButton = (
    <Button
      textCase="sentence"
      icon={<Route className="h-4 w-4" />}
      onClick={createPath}
      disabled={!email}
      {...tourAttr('learning.path-new')}
    >
      New path
    </Button>
  );
  const loadingRows = (
    <PageSkeleton layout="list" toolbar={false} padded={false} plain />
  );

  const lists = (
    <div className="flex flex-col gap-4">
      <ListFilterBar
        search={search}
        onSearch={setSearch}
        placeholder={show === 'path' ? 'Search paths' : 'Search modules'}
        anchor={tourAttr('learning.manage-search')}
        clearAnchor={tourAttr('learning.manage-search-clear')}
        filters={[
          {
            value: status,
            onChange: setStatus,
            options: [
              { value: '', label: 'Drafts and published' },
              { value: 'draft', label: 'Drafts' },
              { value: 'published', label: 'Published' },
            ],
            label: 'Status',
            anchor: tourAttr('learning.manage-status'),
          },
          {
            value: author,
            onChange: setAuthor,
            options: [
              { value: '', label: 'All authors' },
              { value: 'mine', label: 'Made by me' },
              { value: 'others', label: 'Made by others' },
            ],
            label: 'Author',
            anchor: tourAttr('learning.manage-author'),
          },
        ]}
      />
      {show === 'module' && (
        <>
          {!framed && (
            <div className="flex items-center gap-3">
              <h2 className="flex-1 text-base font-semibold text-slate-900">
                Modules
              </h2>
              {newModuleButton}
            </div>
          )}
          {(error || removeError) && (
            <p
              role="alert"
              className="text-sm font-medium text-brand-red-primary"
            >
              {removeError ?? "The modules couldn't load."}
            </p>
          )}
          {modules === null ? (
            framed ? (
              loadingRows
            ) : (
              <div className="flex justify-center py-12">
                <Spinner />
              </div>
            )
          ) : modules.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <p className="text-base font-semibold text-slate-900">
                No modules yet
              </p>
              <p className="text-sm text-slate-600">
                Select New module to build one.
              </p>
            </div>
          ) : shownModules.length === 0 ? (
            noMatch
          ) : (
            <ManageList>
              {shownModules.map((m) => {
                const byOther = m.ownerEmail !== email;
                const meta = [
                  partsText(m.parts.length),
                  hoursText(m.hours),
                  m.status === 'published' ? 'Published' : 'Draft',
                  byOther ? m.ownerName || m.ownerEmail : '',
                ].filter(Boolean);
                return (
                  <li
                    key={m.id}
                    className={`relative flex cursor-pointer items-center gap-3 py-3 ${framed ? 'px-3' : 'px-4'}`}
                  >
                    <button
                      type="button"
                      className={`flex min-w-0 flex-1 flex-col items-start text-left [-webkit-tap-highlight-color:transparent] ${ROW_OPEN_STRETCH}`}
                      onClick={() => setEditing({ module: m, isNew: false })}
                      {...tourFieldAttr(
                        'learning.module-edit',
                        'learning',
                        m.id
                      )}
                    >
                      <span className="w-full truncate text-sm font-semibold text-slate-900">
                        {m.title || 'Untitled module'}
                      </span>
                      <span className="w-full truncate text-xs text-slate-600">
                        {meta.join(' · ')}
                      </span>
                    </button>
                    <div className={`contents ${ROW_OPEN_INNER_CONTROLS}`}>
                      {m.status === 'published' &&
                        m.parts.some((p) => p.kind === 'event') && (
                          <IconButton
                            icon={<QrCode className="h-4 w-4" />}
                            label={`Event codes for ${m.title || 'Untitled module'}`}
                            variant="ghost"
                            onClick={() => setPresenting(m)}
                            {...tourFieldAttr(
                              'learning.module-event-codes',
                              'learning',
                              m.id
                            )}
                          />
                        )}
                      {m.status === 'published' && (
                        <CopyLinkButton
                          kind="module"
                          id={m.id}
                          title={m.title || 'Untitled module'}
                          onMessage={setRemoveError}
                        />
                      )}
                      {m.status === 'published' && (
                        <IconButton
                          icon={<BarChart3 className="h-4 w-4" />}
                          label={`Report for ${m.title || 'Untitled module'}`}
                          variant="ghost"
                          onClick={() => setReporting(m)}
                          {...tourFieldAttr(
                            'learning.module-report',
                            'learning',
                            m.id
                          )}
                        />
                      )}
                      {m.status === 'published' && (
                        <IconButton
                          icon={<Users className="h-4 w-4" />}
                          label={`Assign ${m.title || 'Untitled module'}`}
                          variant="ghost"
                          onClick={() =>
                            setAssigning({ item: m, kind: 'module' })
                          }
                          {...tourFieldAttr(
                            'learning.module-assign',
                            'learning',
                            m.id
                          )}
                        />
                      )}
                      <IconButton
                        icon={<Trash2 className="h-4 w-4" />}
                        label={`Delete ${m.title || 'Untitled module'}`}
                        variant="danger-hover"
                        onClick={() => void remove(m, 'module')}
                        {...tourFieldAttr(
                          'learning.module-delete',
                          'learning',
                          m.id
                        )}
                      />
                    </div>
                  </li>
                );
              })}
            </ManageList>
          )}
        </>
      )}
      {(error || removeError) && show === 'path' && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {removeError ?? "The paths couldn't load."}
        </p>
      )}
      {show === 'path' && (
        <>
          {!framed && (
            <div className="flex items-center gap-3">
              <h2 className="flex-1 text-base font-semibold text-slate-900">
                Paths
              </h2>
              {newPathButton}
            </div>
          )}
          {paths === null ? (
            framed && !error ? (
              loadingRows
            ) : null
          ) : paths.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
              <p className="text-base font-semibold text-slate-900">
                No paths yet
              </p>
              <p className="text-sm text-slate-600">
                Select New path to put modules in order.
              </p>
            </div>
          ) : shownPaths.length === 0 ? (
            noMatch
          ) : (
            <ManageList>
              {shownPaths.map((path) => {
                const title = path.title || 'Untitled path';
                const meta = [
                  `${path.nodes.length} ${path.nodes.length === 1 ? 'module' : 'modules'}`,
                  path.status === 'published' ? 'Published' : 'Draft',
                  path.ownerEmail !== email
                    ? path.ownerName || path.ownerEmail
                    : '',
                ].filter(Boolean);
                return (
                  <li
                    key={path.id}
                    className={`relative flex cursor-pointer items-center gap-3 py-3 ${framed ? 'px-3' : 'px-4'}`}
                  >
                    <button
                      type="button"
                      className={`flex min-w-0 flex-1 flex-col items-start text-left [-webkit-tap-highlight-color:transparent] ${ROW_OPEN_STRETCH}`}
                      onClick={() => setEditingPath({ path, isNew: false })}
                      {...tourFieldAttr(
                        'learning.path-edit',
                        'learning',
                        path.id
                      )}
                    >
                      <span className="w-full truncate text-sm font-semibold text-slate-900">
                        {title}
                      </span>
                      <span className="w-full truncate text-xs text-slate-600">
                        {meta.join(' · ')}
                      </span>
                    </button>
                    <div className={`contents ${ROW_OPEN_INNER_CONTROLS}`}>
                      {path.status === 'published' && (
                        <CopyLinkButton
                          kind="path"
                          id={path.id}
                          title={title}
                          onMessage={setRemoveError}
                        />
                      )}
                      {path.status === 'published' && (
                        <IconButton
                          icon={<BarChart3 className="h-4 w-4" />}
                          label={`Report for ${title}`}
                          variant="ghost"
                          onClick={() => setReportingPath(path)}
                          {...tourFieldAttr(
                            'learning.path-report',
                            'learning',
                            path.id
                          )}
                        />
                      )}
                      {path.status === 'published' && (
                        <IconButton
                          icon={<Users className="h-4 w-4" />}
                          label={`Assign ${title}`}
                          variant="ghost"
                          onClick={() =>
                            setAssigning({ item: path, kind: 'path' })
                          }
                          {...tourFieldAttr(
                            'learning.path-assign',
                            'learning',
                            path.id
                          )}
                        />
                      )}
                      <IconButton
                        icon={<Trash2 className="h-4 w-4" />}
                        label={`Delete ${title}`}
                        variant="danger-hover"
                        onClick={() => void remove(path, 'path')}
                        {...tourFieldAttr(
                          'learning.path-delete',
                          'learning',
                          path.id
                        )}
                      />
                    </div>
                  </li>
                );
              })}
            </ManageList>
          )}
        </>
      )}
    </div>
  );
  if (!framed) return lists;
  return (
    <>
      <PageTitleRow
        title={show === 'path' ? 'Paths' : 'Modules'}
        actions={show === 'path' ? newPathButton : newModuleButton}
      />
      {lists}
    </>
  );
};
