import React, { useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { School, Plus } from 'lucide-react';
import type {
  BuildingRecord,
  BuildingType,
} from '@/components/admin/Organization/types';
import { canonicalBuildingId, gradeLabelFromType } from '@/config/buildings';
import {
  Avatar,
  Badge,
  Btn,
  EmptyState,
  Field,
  Input,
  RowMenu,
  Segmented,
  ViewHeader,
  LocalModal,
} from '@/components/admin/Organization/components/primitives';
import { Select } from '@/components/common/Select';

const TYPE_META: Record<
  BuildingType,
  { color: 'emerald' | 'amber' | 'indigo' | 'slate'; label: string }
> = {
  elementary: { color: 'emerald', label: 'Elementary' },
  middle: { color: 'amber', label: 'Middle' },
  high: { color: 'indigo', label: 'High' },
  other: { color: 'slate', label: 'Other' },
};

interface Props {
  buildings: BuildingRecord[];
  actorRole: 'super_admin' | 'domain_admin' | 'building_admin';
  actorBuildingIds: string[];
  onAdd: (b: Partial<BuildingRecord>) => void;
  onUpdate: (id: string, b: Partial<BuildingRecord>) => void;
  onRemove: (id: string) => void;
}

export const BuildingsView: React.FC<Props> = ({
  buildings,
  actorRole,
  actorBuildingIds,
  onAdd,
  onUpdate,
  onRemove,
}) => {
  const [view, setView] = useState<'list' | 'cards'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const isScoped = actorRole === 'building_admin';
  // Building admins only see the buildings they manage and can't add new ones
  // or archive existing ones. They can edit their own buildings.
  // Canonicalize b.id: actorBuildingIds is already canonical, so a legacy stored id would never match raw.
  const visibleBuildings = isScoped
    ? buildings.filter((b) =>
        actorBuildingIds.includes(canonicalBuildingId(b.id))
      )
    : buildings;
  const canEdit = (id: string) =>
    !isScoped || actorBuildingIds.includes(canonicalBuildingId(id));
  const canCreate = !isScoped;
  const canRemove = (id: string) => !isScoped && canEdit(id);

  return (
    <div>
      <ViewHeader
        title="Buildings"
        actions={
          <>
            <Segmented
              anchor={tourAttr('admin.org.building-view-mode')}
              value={view}
              onChange={setView}
              options={[
                { value: 'list', label: 'List' },
                { value: 'cards', label: 'Cards' },
              ]}
              ariaLabel="View mode"
            />
            {canCreate && (
              <Btn
                {...tourAttr('admin.org.add-building')}
                variant="primary"
                icon={<Plus size={14} />}
                onClick={() => setShowAdd(true)}
              >
                Add building
              </Btn>
            )}
          </>
        }
      />

      {visibleBuildings.length === 0 ? (
        <EmptyState
          icon={<School size={26} />}
          title="No buildings yet"
          message="Add your first school or site so you can invite users and assign them."
          cta={
            canCreate && (
              <Btn
                {...tourAttr('admin.org.add-building')}
                variant="primary"
                icon={<Plus size={14} />}
                onClick={() => setShowAdd(true)}
              >
                Add building
              </Btn>
            )
          }
        />
      ) : view === 'list' ? (
        <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(29,42,93,.06),0_1px_3px_rgba(29,42,93,.08)] overflow-hidden">
          <div className="overflow-x-auto">
            <div className="xl:min-w-[660px]">
              <div className="grid grid-cols-[minmax(0,1fr)_6rem_3.5rem_3rem_2rem] gap-3 xl:gap-4 xl:grid-cols-[minmax(0,2fr)_7rem_minmax(0,2fr)_4rem_3.5rem_2rem] px-5 py-3 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <div>Building</div>
                <div>Type</div>
                <div className="hidden xl:block">Address</div>
                <div>Grades</div>
                <div className="text-right">Users</div>
                <div />
              </div>
              {visibleBuildings.map((b) => (
                <div
                  key={b.id}
                  className="grid grid-cols-[minmax(0,1fr)_6rem_3.5rem_3rem_2rem] gap-3 xl:gap-4 xl:grid-cols-[minmax(0,2fr)_7rem_minmax(0,2fr)_4rem_3.5rem_2rem] items-center px-5 py-3 border-b border-slate-100 last:border-b-0 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-lg bg-brand-blue-lighter text-brand-blue-dark hidden xl:flex items-center justify-center shrink-0">
                      <School size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 break-words">
                        {b.name}
                      </div>
                      {b.adminEmails.length > 0 && (
                        <div className="flex items-center gap-1 mt-0.5">
                          <div className="flex -space-x-1">
                            {b.adminEmails.slice(0, 3).map((e) => (
                              <Avatar key={e} name={e} size="sm" />
                            ))}
                          </div>
                          {b.adminEmails.length > 3 && (
                            <span className="text-xs text-slate-500 ml-1">
                              +{b.adminEmails.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <Badge color={TYPE_META[b.type].color}>
                      {TYPE_META[b.type].label}
                    </Badge>
                  </div>
                  <div className="hidden xl:block text-sm text-slate-600 break-words">
                    {b.address}
                  </div>
                  <div>
                    <Badge color="slate">{b.grades}</Badge>
                  </div>
                  <div className="text-right text-sm font-mono text-slate-700">
                    {b.users}
                  </div>
                  <RowMenu
                    items={[
                      {
                        label: 'Edit',
                        onClick: () => setEditingId(b.id),
                        disabled: !canEdit(b.id),
                      },
                      {
                        label: 'Archive',
                        onClick: () => onRemove(b.id),
                        danger: true,
                        disabled: !canRemove(b.id),
                      },
                    ]}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleBuildings.map((b) => (
            <div
              key={b.id}
              className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(29,42,93,.06)] p-5"
            >
              <div className="flex items-start justify-between mb-3">
                <div className="h-10 w-10 rounded-xl bg-brand-blue-lighter text-brand-blue-dark flex items-center justify-center">
                  <School size={18} />
                </div>
                <RowMenu
                  items={[
                    {
                      label: 'Edit',
                      onClick: () => setEditingId(b.id),
                      disabled: !canEdit(b.id),
                    },
                    {
                      label: 'Archive',
                      onClick: () => onRemove(b.id),
                      danger: true,
                      disabled: !canRemove(b.id),
                    },
                  ]}
                />
              </div>
              <div className="text-sm font-bold text-slate-900">{b.name}</div>
              <div className="text-xs text-slate-500 mt-0.5">{b.address}</div>
              <div className="flex items-center gap-2 mt-3">
                <Badge color={TYPE_META[b.type].color}>
                  {TYPE_META[b.type].label}
                </Badge>
                <Badge color="slate">{b.grades}</Badge>
              </div>
              <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between">
                <div className="text-xs text-slate-500">
                  <span className="font-mono text-slate-700">{b.users}</span>{' '}
                  users
                </div>
                <div className="flex -space-x-1">
                  {b.adminEmails.slice(0, 3).map((e) => (
                    <Avatar key={e} name={e} size="sm" />
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <BuildingModal
        isOpen={showAdd}
        onClose={() => setShowAdd(false)}
        onSave={(b) => {
          onAdd(b);
          setShowAdd(false);
        }}
      />
      <BuildingModal
        isOpen={!!editingId}
        onClose={() => setEditingId(null)}
        existing={buildings.find((b) => b.id === editingId) ?? null}
        gradesLocked={isScoped}
        onSave={(b) => {
          if (editingId) onUpdate(editingId, b);
          setEditingId(null);
        }}
      />
    </div>
  );
};

interface BuildingModalProps {
  isOpen: boolean;
  onClose: () => void;
  existing?: BuildingRecord | null;
  /** Building admins can't change grades served: they set the admin's own student scope. */
  gradesLocked?: boolean;
  onSave: (b: Partial<BuildingRecord>) => void;
}

const BuildingModal: React.FC<BuildingModalProps> = (props) => {
  if (!props.isOpen) return null;
  return <BuildingModalInner {...props} key={props.existing?.id ?? 'new'} />;
};

const BuildingModalInner: React.FC<BuildingModalProps> = ({
  isOpen,
  onClose,
  existing,
  gradesLocked = false,
  onSave,
}) => {
  const [name, setName] = useState(existing?.name ?? '');
  const [type, setType] = useState<BuildingType>(
    existing?.type ?? 'elementary'
  );
  const [address, setAddress] = useState(existing?.address ?? '');
  // Empty (not a hardcoded 'K-5') so a new building's saved grades follow
  // the selected Type — see gradeLabelFromType() fallback in onSave below.
  const [grades, setGrades] = useState(existing?.grades ?? '');

  return (
    <LocalModal
      isOpen={isOpen}
      onClose={onClose}
      title={existing ? 'Edit building' : 'Add building'}
      icon={<School size={18} />}
      footer={
        <>
          <Btn
            {...tourAttr('admin.org.building-cancel')}
            variant="ghost"
            onClick={onClose}
          >
            Cancel
          </Btn>
          <Btn
            {...tourAttr('admin.org.building-save')}
            variant="primary"
            disabled={!name}
            onClick={() =>
              onSave({
                name,
                type,
                address,
                ...(gradesLocked
                  ? {}
                  : { grades: grades.trim() || gradeLabelFromType(type) }),
              })
            }
          >
            {existing ? 'Save changes' : 'Add building'}
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Building name" required>
          <Input
            {...tourAttr('admin.org.building-name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Orono Middle School"
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Type">
            <Select
              anchor={tourAttr('admin.org.building-type')}
              value={type}
              onChange={(next) => setType(next)}
            >
              <option value="elementary">Elementary</option>
              <option value="middle">Middle</option>
              <option value="high">High</option>
              <option value="other">Other</option>
            </Select>
          </Field>
          <Field
            label="Grades served"
            hint={
              gradesLocked
                ? 'Only a super admin or domain admin can change grades served.'
                : 'Drives grade-level widget filtering'
            }
          >
            <Input
              {...tourAttr('admin.org.building-grades')}
              disabled={gradesLocked}
              value={grades}
              onChange={(e) => setGrades(e.target.value)}
              placeholder={gradeLabelFromType(type)}
            />
          </Field>
        </div>
        <Field label="Address">
          <Input
            {...tourAttr('admin.org.building-address')}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="685 Old Crystal Bay Rd N"
          />
        </Field>
      </div>
    </LocalModal>
  );
};
