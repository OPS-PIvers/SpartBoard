import React, { useRef, useState } from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  Shield,
  Plus,
  Lock,
  Check,
  RotateCcw,
  Copy,
  Home as HomeIcon,
} from 'lucide-react';
import type {
  CapabilityAccess,
  CapabilityId,
  RoleId,
  RoleRecord,
} from '@/components/admin/Organization/types';
import { CAPABILITY_GROUPS } from '@/config/organizationCapabilities';
import {
  Btn,
  ViewHeader,
  Field,
  Input,
  LocalModal,
  Textarea,
  Confirm,
} from '@/components/admin/Organization/components/primitives';
import { suggestDuplicateTitle } from '@/components/common/library/libraryDuplicate';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
interface Props {
  roles: RoleRecord[];
  onSave: (roles: RoleRecord[]) => void;
  onReset: () => void;
  /**
   * Super admins can edit system role perms in place (rules allow perms-only
   * updates on `system:true` docs). Non-super-admins still have to clone.
   */
  isSuperAdmin?: boolean;
}

// Click-to-cycle order used by every MatrixCell. Starting from an empty cell
// the first click grants full access, the second scopes to building, and the
// third clears it. Keeps the keyboard/mouse interaction identical.
const CYCLE_NEXT: Record<CapabilityAccess, CapabilityAccess> = {
  none: 'full',
  full: 'building',
  building: 'none',
};

const ACCESS_META: Record<
  CapabilityAccess,
  { label: string; description: string; color: string }
> = {
  full: {
    label: 'Full access',
    description: 'Allowed across the entire organization.',
    color: 'emerald',
  },
  building: {
    label: 'Own building only',
    description: "Scoped to the user's assigned building(s).",
    color: 'amber',
  },
  none: {
    label: 'No access',
    description: 'Hidden from this role.',
    color: 'slate',
  },
};

export const RolesView: React.FC<Props> = ({
  roles,
  onSave,
  onReset,
  isSuperAdmin = false,
}) => {
  const [working, setWorking] = useState<RoleRecord[]>(roles);
  const [lastSyncedRoles, setLastSyncedRoles] = useState(roles);
  const [activeRoleId, setActiveRoleId] = useState<RoleId>(
    roles[0]?.id ?? 'domain_admin'
  );
  const [creating, setCreating] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [dirty, setDirty] = useState(false);
  const cloneCounter = useRef(1);
  const createCounter = useRef(1);

  // When the parent-supplied roles change (save, reset, or upstream refresh),
  // re-seed the working copy. Adjust-state-during-render keeps this off the
  // useEffect path — see CLAUDE.md "resetting state on prop change".
  if (roles !== lastSyncedRoles) {
    setLastSyncedRoles(roles);
    setWorking(roles);
    setDirty(false);
  }

  const activeRole = working.find((r) => r.id === activeRoleId) ?? working[0];

  const setCellValue = (
    roleId: RoleId,
    capId: CapabilityId,
    v: CapabilityAccess
  ) => {
    setWorking((prev) =>
      prev.map((r) =>
        r.id === roleId ? { ...r, perms: { ...r.perms, [capId]: v } } : r
      )
    );
    setDirty(true);
  };

  const cloneRole = (roleId: RoleId) => {
    const src = working.find((r) => r.id === roleId);
    if (!src) return;
    const newId = `${src.id}_copy_${cloneCounter.current++}`;
    const clone: RoleRecord = {
      ...src,
      id: newId,
      name: suggestDuplicateTitle(src.name),
      system: false,
    };
    setWorking((prev) => [...prev, clone]);
    setActiveRoleId(newId);
    setDirty(true);
  };

  return (
    <div>
      <ViewHeader
        title="Roles & permissions"
        blurb="Click a cell to change access."
        actions={
          <>
            <Btn
              {...tourAttr('admin.org.reset-roles')}
              variant="secondary"
              icon={<RotateCcw size={14} />}
              onClick={() => setConfirmReset(true)}
            >
              Reset to defaults
            </Btn>
            <Btn
              {...tourAttr('admin.org.new-role')}
              variant="primary"
              icon={<Plus size={14} />}
              onClick={() => setCreating(true)}
            >
              New role
            </Btn>
          </>
        }
      />

      <div className="flex items-center gap-4 mb-4 text-xs text-slate-600">
        <Legend color="bg-emerald-500" label="Full access" />
        <Legend color="bg-amber-500" label="Scoped to own building" />
        <Legend color="bg-slate-300" label="No access" />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[340px_1fr] gap-5">
        <aside className="space-y-2">
          {working.map((role) => (
            <button
              {...tourFieldAttr('admin.org.role-card', 'admin', role.id)}
              key={role.id}
              type="button"
              onClick={() => setActiveRoleId(role.id)}
              className={`w-full text-left rounded-xl border bg-white p-4 transition-colors ${
                activeRoleId === role.id
                  ? 'border-brand-blue-primary ring-1 ring-brand-blue-primary/30'
                  : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-start gap-3">
                <RoleDot color={role.color} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <div className="text-sm font-bold text-slate-900 break-words">
                      {role.name}
                    </div>
                    {role.system && (
                      <Lock size={12} className="text-slate-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    {role.blurb}
                  </p>
                  {role.system && (
                    <TextLinkButton
                      onClick={(e) => {
                        e.stopPropagation();
                        cloneRole(role.id);
                      }}
                      anchor={tourFieldAttr(
                        'admin.org.clone-role',
                        'admin',
                        role.id
                      )}
                      tone="brand"
                      underline
                      className="mt-2"
                    >
                      <Copy size={12} /> Clone to customize
                    </TextLinkButton>
                  )}
                </div>
              </div>
            </button>
          ))}
        </aside>

        <section className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(29,42,93,.06)] overflow-hidden flex flex-col">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  <th className="text-left px-5 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500 min-w-[320px]">
                    Capability
                  </th>
                  <th className="text-center px-4 py-3 min-w-[180px]">
                    <RoleHeader role={activeRole} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {CAPABILITY_GROUPS.map((group) => (
                  <React.Fragment key={group.id}>
                    <tr>
                      <td
                        colSpan={2}
                        className="px-5 pt-5 pb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50/50"
                      >
                        {group.label}
                      </td>
                    </tr>
                    {group.capabilities.map((cap) => (
                      <tr
                        key={cap.id}
                        className="border-b border-slate-100 last:border-b-0"
                      >
                        <td className="px-5 py-3 text-slate-800">
                          {cap.label}
                        </td>
                        <td className="px-4 py-2 text-center">
                          <MatrixCell
                            value={activeRole.perms[cap.id] ?? 'none'}
                            onChange={(v) =>
                              setCellValue(activeRole.id, cap.id, v)
                            }
                            readOnly={activeRole.system && !isSuperAdmin}
                          />
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>

          {dirty && (
            <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 py-3 flex items-center justify-between shadow-[0_-4px_6px_-1px_rgba(29,42,93,.06)]">
              <div className="text-sm font-semibold text-amber-700 flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Unsaved changes
              </div>
              <div className="flex items-center gap-2">
                <Btn
                  {...tourAttr('admin.org.roles-discard')}
                  variant="ghost"
                  onClick={() => {
                    setWorking(roles);
                    setDirty(false);
                  }}
                >
                  Discard
                </Btn>
                <Btn
                  {...tourAttr('admin.org.roles-save')}
                  variant="primary"
                  onClick={() => onSave(working)}
                >
                  Save changes
                </Btn>
              </div>
            </div>
          )}
        </section>
      </div>

      <CreateRoleModal
        isOpen={creating}
        onClose={() => setCreating(false)}
        onCreate={(r) => {
          const id =
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
              ? `custom_${crypto.randomUUID()}`
              : `custom_${createCounter.current++}`;
          setWorking((prev) => [
            ...prev,
            {
              id,
              name: r.name,
              blurb: r.blurb,
              color: 'teal',
              system: false,
              perms: Object.fromEntries(
                CAPABILITY_GROUPS.flatMap((g) => g.capabilities).map((c) => [
                  c.id,
                  'none',
                ])
              ) as Record<CapabilityId, CapabilityAccess>,
            },
          ]);
          setActiveRoleId(id);
          setDirty(true);
          setCreating(false);
        }}
      />

      <Confirm
        isOpen={confirmReset}
        title="Reset roles to defaults?"
        message="This will restore the 5 system roles to their default permissions and remove any custom roles you've added."
        confirmLabel="Reset"
        destructive
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          setConfirmReset(false);
          onReset();
        }}
      />
    </div>
  );
};

const Legend: React.FC<{ color: string; label: string }> = ({
  color,
  label,
}) => (
  <span className="inline-flex items-center gap-2">
    <span className={`h-3 w-3 rounded-xs ${color}`} aria-hidden />
    {label}
  </span>
);

const RoleDot: React.FC<{ color: string }> = ({ color }) => {
  const map: Record<string, string> = {
    rose: 'bg-rose-100 text-rose-700 border-rose-200',
    indigo: 'bg-indigo-100 text-indigo-700 border-indigo-200',
    violet: 'bg-violet-100 text-violet-700 border-violet-200',
    emerald: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    sky: 'bg-sky-100 text-sky-700 border-sky-200',
    teal: 'bg-teal-100 text-teal-700 border-teal-200',
  };
  return (
    <div
      className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${
        map[color] ?? map.indigo
      }`}
    >
      <Shield size={16} />
    </div>
  );
};

const RoleHeader: React.FC<{ role: RoleRecord }> = ({ role }) => (
  <div className="inline-flex flex-col items-center gap-1">
    <RoleDot color={role.color} />
    <div className="text-sm font-bold text-slate-900">{role.name}</div>
    <SectionLabel
      as="div"
      size="micro"
      weight="semibold"
      tracking="wide"
      tone="faint"
      space="none"
    >
      {role.system ? 'System' : 'Custom'}
    </SectionLabel>
  </div>
);

const MatrixCell: React.FC<{
  value: CapabilityAccess;
  onChange: (v: CapabilityAccess) => void;
  readOnly?: boolean;
}> = ({ value, onChange, readOnly }) => {
  const content = (() => {
    if (value === 'full')
      return (
        <div className="h-8 w-8 rounded-md bg-emerald-500 text-white flex items-center justify-center mx-auto">
          <Check size={16} />
        </div>
      );
    if (value === 'building')
      return (
        <div className="h-8 w-8 rounded-md bg-amber-400 text-white flex items-center justify-center mx-auto">
          <HomeIcon size={14} />
        </div>
      );
    return (
      <div className="h-8 w-8 rounded-md border-2 border-dashed border-slate-300 mx-auto" />
    );
  })();

  if (readOnly) {
    return (
      <div
        className="relative inline-block"
        role="img"
        aria-label={`${ACCESS_META[value].label} — locked (system role; clone to customize).`}
        title="System role — clone to customize."
      >
        {content}
      </div>
    );
  }

  const next = CYCLE_NEXT[value];
  return (
    <button
      {...tourAttr('admin.org.role-access-cell')}
      type="button"
      aria-label={`Access: ${ACCESS_META[value].label}. Click to set ${ACCESS_META[next].label}.`}
      title={`${ACCESS_META[value].label} — click to set ${ACCESS_META[next].label}`}
      onClick={() => onChange(next)}
      className="p-1 rounded-md hover:bg-slate-100 focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-brand-blue-primary/30"
    >
      {content}
    </button>
  );
};

const CreateRoleModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onCreate: (r: { name: string; blurb: string }) => void;
}> = ({ isOpen, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [blurb, setBlurb] = useState('');

  return (
    <LocalModal
      isOpen={isOpen}
      onClose={onClose}
      title="New role"
      icon={<Shield size={18} />}
      footer={
        <>
          <Btn
            {...tourAttr('admin.org.new-role-cancel')}
            variant="ghost"
            onClick={onClose}
          >
            Cancel
          </Btn>
          <Btn
            {...tourAttr('admin.org.new-role-create')}
            variant="primary"
            disabled={!name}
            onClick={() => onCreate({ name, blurb })}
          >
            Create role
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Role name" required>
          <Input
            {...tourAttr('admin.org.new-role-name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Curriculum coach"
            autoFocus
          />
        </Field>
        <Field label="Description" hint="One short sentence.">
          <Textarea
            {...tourAttr('admin.org.new-role-description')}
            rows={3}
            value={blurb}
            onChange={(e) => setBlurb(e.target.value)}
            placeholder="Supports teachers with board templates and can view analytics."
          />
        </Field>
        <div className="p-3 rounded-lg bg-brand-blue-lighter/50 border border-brand-blue-lighter text-xs text-slate-700">
          New roles start with <strong>No access</strong> everywhere.
        </div>
      </div>
    </LocalModal>
  );
};
