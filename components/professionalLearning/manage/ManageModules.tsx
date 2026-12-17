import React, { useContext, useState } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import { useDialog } from '@/context/useDialog';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';
import { logError } from '@/utils/logError';
import {
  EMPTY_LEARNING_CONFIG,
  type LearningRole,
} from '@/config/professionalLearning';
import {
  newModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import { deleteModule } from '../data/learningModules';
import { useLearningConfig } from '../useLearningConfig';
import { useModules } from '../useModules';
import { ModuleAssignments } from './ModuleAssignments';
import { ModuleEditor } from './ModuleEditor';

const hoursText = (h: number) => `${h} ${h === 1 ? 'hour' : 'hours'}`;
const partsText = (n: number) => `${n} ${n === 1 ? 'part' : 'parts'}`;

/** The Manage tab (L27): an Author's own modules, or every module for a Manager. */
export const ManageModules: React.FC<{ role: LearningRole }> = ({ role }) => {
  const auth = useContext(AuthContext);
  const email = auth?.user?.email?.toLowerCase() ?? null;
  const { showConfirm } = useDialog();
  const { modules, error } = useModules(role, email);
  const { config } = useLearningConfig(true);
  const [editing, setEditing] = useState<{
    module: LearningModule;
    isNew: boolean;
  } | null>(null);
  const [assigning, setAssigning] = useState<LearningModule | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  if (assigning) {
    return (
      <ModuleAssignments
        key={assigning.id}
        module={assigning}
        config={config ?? EMPTY_LEARNING_CONFIG}
        onClose={() => setAssigning(null)}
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

  const remove = async (m: LearningModule) => {
    const ok = await showConfirm('This module will be deleted.', {
      title: `Delete ${m.title || 'Untitled module'}?`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      variant: 'danger',
    });
    if (!ok) return;
    setRemoveError(null);
    try {
      await deleteModule(m.id);
    } catch (err) {
      logError('ProfessionalLearning delete module', err, { moduleId: m.id });
      setRemoveError("The module couldn't be deleted. Try again.");
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <h2 className="flex-1 text-base font-semibold text-slate-900">
          Modules
        </h2>
        <Button
          textCase="sentence"
          icon={<Plus className="h-4 w-4" />}
          onClick={create}
          disabled={!email}
          {...tourAttr('learning.module-new')}
        >
          New module
        </Button>
      </div>
      {(error || removeError) && (
        <p role="alert" className="text-sm font-medium text-brand-red-primary">
          {removeError ?? "The modules couldn't load."}
        </p>
      )}
      {modules === null ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : modules.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
          <p className="text-base font-semibold text-slate-900">
            No modules yet
          </p>
          <p className="text-sm text-slate-600">
            Select New module to build one.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {modules.map((m) => {
            const byOther = m.ownerEmail !== email;
            const meta = [
              partsText(m.parts.length),
              hoursText(m.hours),
              m.status === 'published' ? 'Published' : 'Draft',
              byOther ? m.ownerName || m.ownerEmail : '',
            ].filter(Boolean);
            return (
              <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 flex-col items-start text-left [-webkit-tap-highlight-color:transparent]"
                  onClick={() => setEditing({ module: m, isNew: false })}
                  {...tourFieldAttr('learning.module-edit', 'learning', m.id)}
                >
                  <span className="w-full truncate text-sm font-semibold text-slate-900">
                    {m.title || 'Untitled module'}
                  </span>
                  <span className="w-full truncate text-xs text-slate-600">
                    {meta.join(' · ')}
                  </span>
                </button>
                {m.status === 'published' && (
                  <IconButton
                    icon={<Users className="h-4 w-4" />}
                    label={`Assign ${m.title || 'Untitled module'}`}
                    variant="ghost"
                    onClick={() => setAssigning(m)}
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
                  onClick={() => void remove(m)}
                  {...tourFieldAttr('learning.module-delete', 'learning', m.id)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
