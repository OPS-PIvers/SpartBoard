import React, { useContext, useMemo, useRef, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useLearningConfig } from '@/components/professionalLearning/useLearningConfig';
import { Checkbox } from '@/components/common/Checkbox';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  Users,
  Plus,
  Upload,
  Mail,
  KeyRound,
  UserMinus,
  UserCheck,
  Trash2,
  Edit3,
  Check,
  X,
  AlertTriangle,
  UserCog,
  Building2,
  Eye,
  GraduationCap,
} from 'lucide-react';
import type {
  BuildingRecord,
  RoleRecord,
  UserRecord,
  UserStatus,
} from '@/components/admin/Organization/types';
import {
  Avatar,
  Badge,
  Btn,
  CellPopover,
  Field,
  Input,
  PopoverOption,
  RowMenu,
  Segmented,
  StatusPill,
  ViewHeader,
  LocalModal,
  Textarea,
  Confirm,
} from '@/components/admin/Organization/components/primitives';
import { parseInvitesCsv, type InviteIntent } from '@/utils/csvImport';
import {
  canonicalBuildingId,
  canonicalizeBuildingIds,
} from '@/config/buildings';
import { SearchField } from '@/components/common/SearchField';
import { Select } from '@/components/common/Select';

interface Props {
  users: UserRecord[];
  roles: RoleRecord[];
  buildings: BuildingRecord[];
  actorRole: 'super_admin' | 'domain_admin' | 'building_admin';
  actorBuildingIds: string[];
  /**
   * `true` when the `getOrgUserActivity` callable reported a partial result —
   * at least one Firebase Auth `getUsers` batch failed. Some "Never signed in"
   * rows may actually be active; the banner prompts admins to refresh rather
   * than act on incomplete data.
   */
  activityPartial: boolean;
  onUpdate: (id: string, patch: Partial<UserRecord>) => void;
  onBulkUpdate: (ids: string[], patch: Partial<UserRecord>) => void;
  /** Roster-only: drops the member doc, leaves the account and its data. */
  onRemove: (ids: string[]) => void;
  /** Full account wipe via the `deleteOrganizationUser` CF. Super admin only. */
  onDeleteAccount: (email: string) => void;
  /** Super admin View as; absent when the actor can't use it. */
  onViewAs?: (email: string) => void;
  /** Super admin View as on the Substitute Portal; absent when the actor can't use it. */
  onViewAsSub?: (email: string) => void;
  /** Sub Presets emails (lowercased): only these rows offer View as sub. */
  viewAsSubEmails?: ReadonlySet<string>;
  /** The signed-in admin, who can't view as themselves. */
  actorEmail?: string | null;
  onInvite: (
    emails: string[],
    role: string,
    buildingIds: string[],
    message?: string
  ) => void;
  // Phase 4: CSV bulk invite. Each row already has its resolved roleId and
  // buildingIds (from `parseInvitesCsv`). Returns void; the parent surfaces
  // success/error toasts via its own callback.
  onBulkInvite: (intents: InviteIntent[]) => void;
  // Resend an existing invite by email. Parent re-invokes the
  // `createOrganizationInvites` callable with the current role/buildingIds.
  onResendInvite: (user: UserRecord) => void;
  // Trigger a password reset for a user. Parent calls the
  // `resetOrganizationUserPassword` callable (Admin SDK).
  onResetPassword: (user: UserRecord) => void;
}

type StatusFilter = 'all' | UserStatus;
type SortKey =
  'name_asc' | 'name_desc' | 'recently_active' | 'recently_invited';

const STATUS_META: Record<UserStatus, { label: string; description: string }> =
  {
    active: {
      label: 'Active',
      description: 'Can sign in and use SpartBoard.',
    },
    invited: {
      label: 'Invited',
      description: 'Invitation sent; awaiting first sign-in.',
    },
    inactive: {
      // M1 full sign-in lockout: 'inactive' both removes admin powers (via the
      // organizationMembersSync CF deleting /admins/{email}) AND blocks the
      // user from using the app — AuthContext signs an inactive member out and
      // Firestore rules deny their teacher-data reads/writes (firestore.rules
      // notDeactivated gate). Reactivation restores access on their next
      // sign-in.
      label: 'Inactive',
      description: 'Blocks sign-in and revokes all access.',
    },
  };

type RoleColor = 'indigo' | 'violet' | 'emerald' | 'sky' | 'rose' | 'teal';

const ROLE_COLOR: Record<string, RoleColor> = {
  super_admin: 'rose',
  domain_admin: 'indigo',
  building_admin: 'violet',
  teacher: 'emerald',
  student: 'sky',
};

const ROLE_ICON_CLASSES: Record<RoleColor, string> = {
  indigo: 'bg-indigo-100 text-indigo-700',
  violet: 'bg-violet-100 text-violet-700',
  emerald: 'bg-emerald-100 text-emerald-700',
  sky: 'bg-sky-100 text-sky-700',
  rose: 'bg-rose-100 text-rose-700',
  teal: 'bg-teal-100 text-teal-700',
};

export const UsersView: React.FC<Props> = ({
  users,
  roles,
  buildings,
  actorRole,
  actorBuildingIds,
  activityPartial,
  onUpdate,
  onBulkUpdate,
  onRemove,
  onDeleteAccount,
  onViewAs,
  onViewAsSub,
  viewAsSubEmails,
  actorEmail,
  onInvite,
  onBulkInvite,
  onResendInvite,
  onResetPassword,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [buildingFilter, setBuildingFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sort, setSort] = useState<SortKey>('name_asc');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showInvite, setShowInvite] = useState(false);
  const [showImport, setShowImport] = useState(false);
  // M4 bulk actions: pickers for "Change role" / "Move to building".
  const [showBulkRole, setShowBulkRole] = useState(false);
  const [showBulkBuilding, setShowBulkBuilding] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  // Canonicalize legacy long-form buildingIds (e.g. `orono-high-school`) so scoping/filtering/display match canonical BuildingRecord ids, per lib/buildingUserCounts.ts.
  const canonicalUsers = useMemo(
    () =>
      users.map((u) => ({
        ...u,
        buildingIds: canonicalizeBuildingIds(u.buildingIds),
      })),
    [users]
  );

  const editingUser = useMemo(
    () => canonicalUsers.find((u) => u.id === editingUserId) ?? null,
    [canonicalUsers, editingUserId]
  );

  // Filter changes must clear selection, otherwise bulk actions could fire
  // against rows the user can no longer see. Per repo convention (see
  // CLAUDE.md: "Move event-triggered logic into the event handler, not an
  // effect"), the filter setters are wrapped instead of using useEffect.
  const clearSelection = () => setSelected(new Set());
  const changeSearch = (v: string) => {
    setSearch(v);
    clearSelection();
  };
  const changeRoleFilter = (v: string) => {
    setRoleFilter(v);
    clearSelection();
  };
  const changeBuildingFilter = (v: string) => {
    setBuildingFilter(v);
    clearSelection();
  };
  const changeStatusFilter = (v: StatusFilter) => {
    setStatusFilter(v);
    clearSelection();
  };

  const isScoped = actorRole === 'building_admin';
  // In-scope for this actor: row appears, and status is toggleable. Building
  // admins only ever see their own buildings' members (UI) and the Firestore
  // rules enforce the same check server-side.
  const isInScope = (u: UserRecord) =>
    !isScoped || u.buildingIds.some((b) => actorBuildingIds.includes(b));
  // Management actions (role, building assignments, delete, invite) require
  // domain admin or higher. Building admins can only flip status on members
  // within their scope; everything else is read-only for them.
  const canManageUsers = actorRole !== 'building_admin';
  // Wiping a whole account is a heavier action than editing a roster row, so
  // it stops at super admin even though domain admins can manage users.
  const isSuperAdmin = actorRole === 'super_admin';

  // Building admins should only see (and be able to assign into) the
  // buildings they actually manage. Everyone else sees the whole org list.
  const visibleBuildings = useMemo(
    () =>
      isScoped
        ? buildings.filter((b) =>
            // Canonicalize b.id: actorBuildingIds is already canonical, so a legacy stored id would never match raw.
            actorBuildingIds.includes(canonicalBuildingId(b.id))
          )
        : buildings,
    [buildings, isScoped, actorBuildingIds]
  );

  const filtered = useMemo(() => {
    let list = canonicalUsers;
    if (isScoped) {
      list = list.filter((u) =>
        u.buildingIds.some((b) => actorBuildingIds.includes(b))
      );
    }
    if (search) {
      const s = search.toLowerCase();
      list = list.filter(
        (u) =>
          u.name.toLowerCase().includes(s) || u.email.toLowerCase().includes(s)
      );
    }
    if (roleFilter) list = list.filter((u) => u.role === roleFilter);
    if (buildingFilter)
      list = list.filter((u) => u.buildingIds.includes(buildingFilter));
    if (statusFilter !== 'all')
      list = list.filter((u) => u.status === statusFilter);

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sort) {
        case 'name_asc':
          return a.name.localeCompare(b.name);
        case 'name_desc':
          return b.name.localeCompare(a.name);
        case 'recently_active':
          return (
            (b.lastActive ? Date.parse(b.lastActive) : 0) -
            (a.lastActive ? Date.parse(a.lastActive) : 0)
          );
        case 'recently_invited':
          return (
            (b.invitedAt ? Date.parse(b.invitedAt) : 0) -
            (a.invitedAt ? Date.parse(a.invitedAt) : 0)
          );
      }
    });
    return sorted;
  }, [
    canonicalUsers,
    isScoped,
    actorBuildingIds,
    search,
    roleFilter,
    buildingFilter,
    statusFilter,
    sort,
  ]);

  const toggleRow = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allChecked =
    filtered.length > 0 && filtered.every((u) => selected.has(u.id));

  return (
    <div>
      <ViewHeader
        title="Users"
        actions={
          canManageUsers ? (
            <>
              <Btn
                {...tourAttr('admin.org.bulk-import')}
                variant="secondary"
                icon={<Upload size={14} />}
                onClick={() => setShowImport(true)}
              >
                Bulk import
              </Btn>
              <Btn
                {...tourAttr('admin.org.invite-users')}
                variant="primary"
                icon={<Plus size={14} />}
                onClick={() => setShowInvite(true)}
              >
                Invite users
              </Btn>
            </>
          ) : null
        }
      />

      {activityPartial && (
        <div
          role="status"
          className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
          <div>
            <div className="font-medium">Last-active data is incomplete.</div>
            <div className="text-amber-800/90">
              Some members may show &ldquo;Never signed in&rdquo; while actually
              being active. Refresh the page to retry.
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <SearchField
          value={search}
          onChange={changeSearch}
          placeholder="Search by name or email"
          anchor={tourAttr('admin.org.user-search')}
          className="w-full sm:w-80"
        />
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <Select
            anchor={tourAttr('admin.org.user-role-filter')}
            value={roleFilter}
            onChange={(next) => changeRoleFilter(next)}
            aria-label="Filter by role"
            className="flex-1 sm:w-40"
          >
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          <Select
            anchor={tourAttr('admin.org.user-building-filter')}
            value={buildingFilter}
            onChange={(next) => changeBuildingFilter(next)}
            aria-label="Filter by building"
            className="flex-1 sm:w-48"
          >
            <option value="">All buildings</option>
            {visibleBuildings.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
        <Segmented
          anchor={tourAttr('admin.org.user-status-filter')}
          value={statusFilter}
          onChange={changeStatusFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'invited', label: 'Invited' },
            { value: 'inactive', label: 'Inactive' },
          ]}
          ariaLabel="Status filter"
        />
        <div className="sm:ml-auto">
          <Select
            anchor={tourAttr('admin.org.user-sort')}
            value={sort}
            onChange={(next) => setSort(next)}
            aria-label="Sort"
            className="sm:w-48"
          >
            <option value="name_asc">Name A-Z</option>
            <option value="name_desc">Name Z-A</option>
            <option value="recently_active">Recently active</option>
            <option value="recently_invited">Recently invited</option>
          </Select>
        </div>
      </div>

      {selected.size > 0 && (
        <div className="sticky top-0 z-dropdown mb-3 bg-slate-900 text-white rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 shadow-[0_10px_15px_-3px_rgba(29,42,93,.25)]">
          <span className="text-sm font-semibold">
            {selected.size} selected
          </span>
          <span className="h-4 w-px bg-white/20" />
          {canManageUsers && (
            <>
              {(() => {
                const invitedSelected = users.filter(
                  (u) => selected.has(u.id) && u.status === 'invited'
                );
                return (
                  <button
                    {...tourAttr('admin.org.bulk-resend-invite')}
                    type="button"
                    disabled={invitedSelected.length === 0}
                    onClick={() => {
                      invitedSelected.forEach((u) => onResendInvite(u));
                      setSelected(new Set());
                    }}
                    className={`text-xs font-semibold ${invitedSelected.length === 0 ? 'text-white/50 cursor-not-allowed' : 'hover:text-white/80'}`}
                  >
                    Resend invite
                  </button>
                );
              })()}
              <button
                {...tourAttr('admin.org.bulk-change-role')}
                type="button"
                onClick={() => setShowBulkRole(true)}
                className="text-xs font-semibold hover:text-white/80"
              >
                Change role
              </button>
              <button
                {...tourAttr('admin.org.bulk-move-building')}
                type="button"
                onClick={() => setShowBulkBuilding(true)}
                className="text-xs font-semibold hover:text-white/80"
              >
                Move to building
              </button>
            </>
          )}
          <button
            {...tourAttr('admin.org.bulk-deactivate')}
            type="button"
            onClick={() => {
              onBulkUpdate(Array.from(selected), { status: 'inactive' });
              setSelected(new Set());
            }}
            className="text-xs font-semibold hover:text-white/80"
          >
            Deactivate
          </button>
          {canManageUsers && (
            <button
              {...tourAttr('admin.org.bulk-remove')}
              type="button"
              onClick={() => {
                onRemove(Array.from(selected));
                setSelected(new Set());
              }}
              className="text-xs font-semibold text-rose-300 hover:text-rose-200"
            >
              Remove from org
            </button>
          )}
          <button
            {...tourAttr('admin.org.bulk-clear')}
            type="button"
            onClick={() => setSelected(new Set())}
            className="ml-auto h-7 w-7 rounded-md flex items-center justify-center hover:bg-white/10"
            aria-label="Clear selection"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(29,42,93,.06)] overflow-hidden">
        <div className="overflow-x-auto">
          <div className="xl:min-w-[740px]">
            <div className="grid grid-cols-[32px_minmax(0,1fr)_auto] gap-x-4 gap-y-2 xl:gap-4 xl:grid-cols-[32px_2.2fr_1.3fr_1.5fr_1fr_1fr_auto] items-center px-5 py-3 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <div>
                <Checkbox
                  anchor={tourAttr('admin.org.user-select-all')}
                  ariaLabel="Select all"
                  checked={allChecked}
                  onChange={() => {
                    if (allChecked) setSelected(new Set());
                    else setSelected(new Set(filtered.map((u) => u.id)));
                  }}
                />
              </div>
              <div>Name</div>
              <div className="hidden xl:block">Role</div>
              <div className="hidden xl:block">Buildings</div>
              <div className="hidden xl:block">Status</div>
              <div className="hidden xl:block">Last active</div>
              <div />
            </div>
            {filtered.map((u) => {
              const inScope = isInScope(u);
              return (
                <UserRow
                  key={u.id}
                  user={u}
                  roles={roles}
                  buildings={visibleBuildings}
                  selected={selected.has(u.id)}
                  onToggle={() => toggleRow(u.id)}
                  inScope={inScope}
                  canManage={canManageUsers}
                  isSelfLocked={
                    actorRole !== 'super_admin' &&
                    !!actorEmail &&
                    u.email.toLowerCase() === actorEmail.toLowerCase()
                  }
                  onUpdate={(patch) => onUpdate(u.id, patch)}
                  canDeleteAccount={isSuperAdmin}
                  onDelete={() =>
                    isSuperAdmin && inScope ? onDeleteAccount(u.id) : undefined
                  }
                  onViewAs={
                    onViewAs &&
                    inScope &&
                    u.email.toLowerCase() !== actorEmail?.toLowerCase()
                      ? () => onViewAs(u.email)
                      : undefined
                  }
                  onViewAsSub={
                    onViewAsSub &&
                    inScope &&
                    u.email.toLowerCase().endsWith('@orono.k12.mn.us') &&
                    viewAsSubEmails?.has(u.email.toLowerCase()) &&
                    u.email.toLowerCase() !== actorEmail?.toLowerCase()
                      ? () => onViewAsSub(u.email)
                      : undefined
                  }
                  onEdit={() => setEditingUserId(u.id)}
                  onResendInvite={() => onResendInvite(u)}
                  onResetPassword={() => onResetPassword(u)}
                />
              );
            })}
            {filtered.length === 0 && (
              <div className="px-5 py-10 text-center text-sm text-slate-500">
                No users match your filters.
              </div>
            )}
          </div>
        </div>
      </div>

      <InviteModal
        isOpen={showInvite}
        onClose={() => setShowInvite(false)}
        roles={roles}
        buildings={visibleBuildings}
        onInvite={(emails, role, bids, msg) => {
          onInvite(emails, role, bids, msg);
          setShowInvite(false);
        }}
      />

      <EditUserModal
        isOpen={editingUser !== null}
        existing={editingUser}
        roleLocked={
          actorRole !== 'super_admin' &&
          !!actorEmail &&
          editingUser?.email.toLowerCase() === actorEmail.toLowerCase()
        }
        roles={roles}
        buildings={visibleBuildings}
        onClose={() => setEditingUserId(null)}
        onSave={(patch) => {
          if (editingUser) onUpdate(editingUser.id, patch);
          setEditingUserId(null);
        }}
      />

      <BulkImportModal
        isOpen={showImport}
        onClose={() => setShowImport(false)}
        roles={roles}
        buildings={visibleBuildings}
        onSubmit={(intents) => {
          onBulkInvite(intents);
          setShowImport(false);
        }}
      />

      <BulkRoleModal
        isOpen={showBulkRole}
        count={selected.size}
        roles={roles}
        onClose={() => setShowBulkRole(false)}
        onApply={(role) => {
          onBulkUpdate(Array.from(selected), { role });
          setSelected(new Set());
          setShowBulkRole(false);
        }}
      />

      <BulkBuildingModal
        isOpen={showBulkBuilding}
        count={selected.size}
        buildings={visibleBuildings}
        onClose={() => setShowBulkBuilding(false)}
        onApply={(buildingIds) => {
          onBulkUpdate(Array.from(selected), { buildingIds });
          setSelected(new Set());
          setShowBulkBuilding(false);
        }}
      />
    </div>
  );
};

// ---------- Bulk "Change role" modal (M4) ----------

/**
 * Single-select role picker for the bulk "Change role" action. Reuses the
 * roles list + PopoverOption-style rows inside a LocalModal. Applies the picked
 * role to every selected user via `onBulkUpdate(ids, { role })` in the parent.
 */
const BulkRoleModal: React.FC<{
  isOpen: boolean;
  count: number;
  roles: RoleRecord[];
  onClose: () => void;
  onApply: (role: string) => void;
}> = ({ isOpen, count, roles, onClose, onApply }) => {
  const [role, setRole] = useState<string>('');

  // Reset the picked role each time the modal opens. Per CLAUDE.md, adjust
  // state during render rather than reaching for useEffect.
  const [wasOpen, setWasOpen] = useState(false);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) setRole('');
  }

  return (
    <LocalModal
      isOpen={isOpen}
      onClose={onClose}
      title="Change role"
      icon={<UserCog size={18} />}
      footer={
        <>
          <Btn
            {...tourAttr('admin.org.bulk-role-cancel')}
            variant="ghost"
            onClick={onClose}
          >
            Cancel
          </Btn>
          <Btn
            {...tourAttr('admin.org.bulk-role-apply')}
            variant="primary"
            disabled={!role}
            onClick={() => role && onApply(role)}
          >
            Apply to {count} user{count === 1 ? '' : 's'}
          </Btn>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          Pick a role to assign to the {count} selected user
          {count === 1 ? '' : 's'}.
        </p>
        <div
          role="group"
          aria-label="Role"
          className="rounded-lg border border-slate-200 divide-y divide-slate-100"
        >
          {roles.map((r) => (
            <PopoverOption
              key={r.id}
              anchor={tourFieldAttr(
                'admin.org.bulk-role-option',
                'admin',
                r.id
              )}
              onClick={() => setRole(r.id)}
              selected={role === r.id}
              ariaPressed={role === r.id}
              label={r.name}
              description={r.blurb}
              icon={
                <span
                  className={`h-5 w-5 rounded flex items-center justify-center text-[10px] font-bold ${(() => {
                    const c = ROLE_COLOR[r.id];
                    return c
                      ? ROLE_ICON_CLASSES[c]
                      : 'bg-slate-100 text-slate-700';
                  })()}`}
                >
                  {r.name[0]}
                </span>
              }
            />
          ))}
        </div>
      </div>
    </LocalModal>
  );
};

// ---------- Bulk "Move to building" modal (M4) ----------

/**
 * Building picker for the bulk "Move to building" action. DECIDED semantics =
 * REPLACE: the picked buildings overwrite each selected user's current building
 * assignments (not merge). A confirm step spells out the replacement impact
 * before the write fires. Reuses the Checkbox primitive + Confirm dialog.
 */
const BulkBuildingModal: React.FC<{
  isOpen: boolean;
  count: number;
  buildings: BuildingRecord[];
  onClose: () => void;
  onApply: (buildingIds: string[]) => void;
}> = ({ isOpen, count, buildings, onClose, onApply }) => {
  const [picked, setPicked] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  // Reset picks/confirm state each time the modal opens (adjust-in-render).
  const [wasOpen, setWasOpen] = useState(false);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setPicked([]);
      setConfirming(false);
    }
  }

  const pickedNames = buildings
    .filter((b) => picked.includes(b.id))
    .map((b) => b.name);

  return (
    <>
      <LocalModal
        isOpen={isOpen && !confirming}
        onClose={onClose}
        title="Move to building"
        icon={<Building2 size={18} />}
        footer={
          <>
            <Btn
              {...tourAttr('admin.org.bulk-building-cancel')}
              variant="ghost"
              onClick={onClose}
            >
              Cancel
            </Btn>
            <Btn
              {...tourAttr('admin.org.bulk-building-continue')}
              variant="primary"
              disabled={picked.length === 0}
              onClick={() => setConfirming(true)}
            >
              Continue
            </Btn>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Pick the building(s) to assign. This <strong>replaces</strong> each
            selected user&apos;s current building assignments.
          </p>
          <div
            role="group"
            aria-label="Buildings"
            className="max-h-56 overflow-y-auto rounded-lg border border-slate-300 bg-white divide-y divide-slate-100"
          >
            {buildings.length === 0 && (
              <div className="px-3 py-4 text-sm text-slate-500">
                No buildings available.
              </div>
            )}
            {buildings.map((b) => {
              const checked = picked.includes(b.id);
              const inputId = `bulk-building-${b.id}`;
              return (
                <label
                  key={b.id}
                  htmlFor={inputId}
                  className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Checkbox
                    anchor={tourFieldAttr(
                      'admin.org.bulk-building-option',
                      'admin',
                      b.id
                    )}
                    id={inputId}
                    checked={checked}
                    onChange={(checked) =>
                      setPicked((prev) =>
                        checked
                          ? [...prev, b.id]
                          : prev.filter((id) => id !== b.id)
                      )
                    }
                  />
                  <span className="flex-1 break-words">{b.name}</span>
                  <Badge color="slate">{b.grades}</Badge>
                </label>
              );
            })}
          </div>
        </div>
      </LocalModal>

      <Confirm
        isOpen={isOpen && confirming}
        title="Replace building assignments?"
        message={
          <>
            Move {count} user{count === 1 ? '' : 's'} to{' '}
            <strong>{pickedNames.join(', ')}</strong>, replacing their current
            building assignments. This can&apos;t be undone in bulk.
          </>
        }
        confirmLabel="Move users"
        onCancel={() => setConfirming(false)}
        onConfirm={() => onApply(picked)}
      />
    </>
  );
};

// ---------- Row ----------

const UserRow: React.FC<{
  user: UserRecord;
  roles: RoleRecord[];
  buildings: BuildingRecord[];
  selected: boolean;
  onToggle: () => void;
  // Row is within the actor's scope. Status is editable when in scope.
  inScope: boolean;
  /** Full account deletion is narrower than canManage — super admin only. */
  canDeleteAccount: boolean;
  // Actor can manage users (role, buildings, delete). False for building_admin.
  canManage: boolean;
  /** The actor's own row: the rules refuse a non-super admin's own role or status change. */
  isSelfLocked: boolean;
  onUpdate: (patch: Partial<UserRecord>) => void;
  onDelete: () => void;
  onViewAs?: () => void;
  onViewAsSub?: () => void;
  onEdit: () => void;
  onResendInvite: () => void;
  onResetPassword: () => void;
}> = ({
  user,
  roles,
  buildings,
  selected,
  onToggle,
  inScope,
  canManage,
  isSelfLocked,
  onUpdate,
  canDeleteAccount,
  onDelete,
  onViewAs,
  onViewAsSub,
  onEdit,
  onResendInvite,
  onResetPassword,
}) => {
  // Granular gating: status toggle only needs in-scope; role/buildings/delete
  // additionally require manage privileges (domain admin or higher).
  // A building admin (canManage false) can't change a higher tier's status; the rules refuse it.
  // Building admins may deactivate but not reactivate; the rules refuse it.
  const canEditStatus =
    inScope &&
    !isSelfLocked &&
    (canManage ||
      (!['super_admin', 'domain_admin'].includes(user.role) &&
        user.status !== 'inactive'));
  const canEditRole = canManage && inScope && !isSelfLocked;
  const canEditBuildings = canManage && inScope;
  const canDelete = canDeleteAccount && inScope;
  const [rolePopoverOpen, setRolePopoverOpen] = useState(false);
  const [buildingPopoverOpen, setBuildingPopoverOpen] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [bSearch, setBSearch] = useState('');
  const roleTriggerRef = useRef<HTMLButtonElement>(null);
  const buildingTriggerRef = useRef<HTMLButtonElement>(null);
  const statusTriggerRef = useRef<HTMLButtonElement>(null);

  const roleRecord = roles.find((r) => r.id === user.role);
  const userBuildings = user.buildingIds
    .map((id) => buildings.find((b) => b.id === id))
    .filter((b): b is BuildingRecord => Boolean(b));

  return (
    <div
      className={`grid grid-cols-[32px_minmax(0,1fr)_auto] gap-x-4 gap-y-2 xl:gap-4 xl:grid-cols-[32px_2.2fr_1.3fr_1.5fr_1fr_1fr_auto] items-center px-5 py-2 border-b border-slate-100 last:border-b-0 hover:bg-slate-50 transition-colors ${
        selected ? 'bg-brand-blue-lighter/30' : ''
      } ${!inScope ? 'opacity-60' : ''}`}
    >
      <div>
        <Checkbox
          anchor={tourAttr('admin.org.user-select')}
          checked={selected}
          onChange={onToggle}
          ariaLabel={`Select ${user.name}`}
          disabled={!inScope}
        />
      </div>
      <div className="flex items-center gap-3 min-w-0">
        <Avatar name={user.name} />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 break-words">
            {user.name}
          </div>
          <div className="text-xs text-slate-500 break-words">
            {user.email.split('@')[0]}
            {user.email.includes('@') && (
              <>
                @<wbr />
                {user.email.slice(user.email.indexOf('@') + 1)}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Below xl the cells stack under the name; at xl the wrapper drops out and they become columns. */}
      <div className="col-start-2 row-start-2 flex flex-wrap items-center gap-x-4 gap-y-2 xl:contents">
        {/* Role cell */}
        <div className="relative">
          <button
            {...tourAttr('admin.org.user-role-cell')}
            ref={roleTriggerRef}
            type="button"
            disabled={!canEditRole}
            onClick={() => setRolePopoverOpen((o) => !o)}
            className="inline-flex items-center gap-1 -mx-2 px-2 py-1 rounded-md hover:bg-slate-100 disabled:hover:bg-transparent disabled:cursor-not-allowed focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-brand-blue-primary/30"
            title={
              isSelfLocked
                ? 'You cannot change your own role'
                : !canEditRole
                  ? 'Domain admin only'
                  : undefined
            }
          >
            {roleRecord ? (
              <Badge color={ROLE_COLOR[roleRecord.id] ?? 'slate'}>
                {roleRecord.name}
              </Badge>
            ) : (
              <span className="text-sm text-slate-500">Unassigned</span>
            )}
          </button>
          <CellPopover
            open={rolePopoverOpen}
            onClose={() => setRolePopoverOpen(false)}
            anchorRef={roleTriggerRef}
          >
            {roles.map((r) => (
              <PopoverOption
                key={r.id}
                anchor={tourFieldAttr(
                  'admin.org.user-role-option',
                  'admin',
                  r.id
                )}
                onClick={() => {
                  onUpdate({ role: r.id });
                  setRolePopoverOpen(false);
                }}
                selected={r.id === user.role}
                label={r.name}
                description={r.blurb}
                icon={
                  <span
                    className={`h-5 w-5 rounded flex items-center justify-center text-[10px] font-bold ${(() => {
                      const c = ROLE_COLOR[r.id];
                      return c
                        ? ROLE_ICON_CLASSES[c]
                        : 'bg-slate-100 text-slate-700';
                    })()}`}
                  >
                    {r.name[0]}
                  </span>
                }
              />
            ))}
          </CellPopover>
        </div>

        {/* Buildings cell */}
        <div className="relative">
          <button
            {...tourAttr('admin.org.user-buildings-cell')}
            ref={buildingTriggerRef}
            type="button"
            disabled={!canEditBuildings}
            onClick={() => setBuildingPopoverOpen((o) => !o)}
            className="inline-flex flex-wrap items-center gap-1 -mx-2 px-2 py-1 rounded-md hover:bg-slate-100 disabled:hover:bg-transparent disabled:cursor-not-allowed focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-brand-blue-primary/30 text-left"
            title={!canEditBuildings ? 'Domain admin only' : undefined}
          >
            {userBuildings.length === 0 ? (
              <span className="text-sm text-slate-400">No buildings</span>
            ) : (
              <>
                {userBuildings.slice(0, 2).map((b) => (
                  <Badge key={b.id} color="indigo">
                    {b.name}
                  </Badge>
                ))}
                {userBuildings.length > 2 && (
                  <span className="text-xs font-semibold text-slate-500">
                    +{userBuildings.length - 2}
                  </span>
                )}
              </>
            )}
          </button>
          <CellPopover
            open={buildingPopoverOpen}
            onClose={() => setBuildingPopoverOpen(false)}
            anchorRef={buildingTriggerRef}
            className="min-w-[280px]"
          >
            <div className="p-2">
              <Input
                {...tourAttr('admin.org.user-building-search')}
                placeholder="Search buildings"
                value={bSearch}
                onChange={(e) => setBSearch(e.target.value)}
              />
            </div>
            <div className="max-h-56 overflow-y-auto">
              {buildings
                .filter(
                  (b) =>
                    !bSearch ||
                    b.name.toLowerCase().includes(bSearch.toLowerCase())
                )
                .map((b) => {
                  const checked = user.buildingIds.includes(b.id);
                  return (
                    <button
                      {...tourFieldAttr(
                        'admin.org.user-building-option',
                        'admin',
                        b.id
                      )}
                      key={b.id}
                      type="button"
                      onClick={() => {
                        const next = checked
                          ? user.buildingIds.filter((id) => id !== b.id)
                          : [...user.buildingIds, b.id];
                        onUpdate({ buildingIds: next });
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2.5 rounded-lg hover:bg-slate-50 text-sm text-left"
                    >
                      <span
                        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-brand-blue-primary border-brand-blue-primary'
                            : 'border-slate-300'
                        }`}
                      >
                        {checked && <Check size={12} className="text-white" />}
                      </span>
                      <span className="flex-1 text-slate-800">{b.name}</span>
                      <Badge color="slate">{b.grades}</Badge>
                    </button>
                  );
                })}
            </div>
          </CellPopover>
        </div>

        {/* Status cell — building admins CAN toggle this for in-scope members. */}
        <div className="relative">
          <button
            {...tourAttr('admin.org.user-status-cell')}
            ref={statusTriggerRef}
            type="button"
            disabled={!canEditStatus}
            onClick={() => setStatusPopoverOpen((o) => !o)}
            title={
              isSelfLocked ? 'You cannot change your own status' : undefined
            }
            className="-mx-2 px-2 py-1 rounded-md hover:bg-slate-100 disabled:hover:bg-transparent disabled:cursor-not-allowed focus:outline-hidden focus-visible:ring-[3px] focus-visible:ring-brand-blue-primary/30"
          >
            <StatusPill status={user.status} />
          </button>
          <CellPopover
            open={statusPopoverOpen}
            onClose={() => setStatusPopoverOpen(false)}
            anchorRef={statusTriggerRef}
          >
            {(['active', 'invited', 'inactive'] as UserStatus[]).map((s) => (
              <PopoverOption
                key={s}
                anchor={tourFieldAttr(
                  'admin.org.user-status-option',
                  'admin',
                  s
                )}
                onClick={() => {
                  onUpdate({ status: s });
                  setStatusPopoverOpen(false);
                }}
                selected={user.status === s}
                label={STATUS_META[s].label}
                description={STATUS_META[s].description}
                icon={
                  <span
                    className={`h-2 w-2 rounded-full mt-1.5 ${
                      s === 'active'
                        ? 'bg-emerald-500'
                        : s === 'invited'
                          ? 'bg-amber-500'
                          : 'bg-slate-400'
                    }`}
                  />
                }
              />
            ))}
          </CellPopover>
        </div>

        <div
          className={`text-sm text-slate-500 tabular-nums ${user.lastActive ? '' : 'hidden xl:block'}`}
        >
          <span className="xl:hidden">Last active </span>
          {user.lastActive
            ? new Date(user.lastActive).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })
            : '—'}
        </div>
      </div>

      <div className="col-start-3 row-start-1 xl:col-start-auto xl:row-start-auto">
        <RowMenu
          items={[
            ...(onViewAs
              ? [
                  {
                    label: 'View as',
                    icon: <Eye size={14} />,
                    onClick: onViewAs,
                    disabled: user.status !== 'active',
                  },
                ]
              : []),
            ...(onViewAsSub
              ? [
                  {
                    label: 'View as sub',
                    icon: <GraduationCap size={14} />,
                    onClick: onViewAsSub,
                    disabled: user.status !== 'active',
                  },
                ]
              : []),
            {
              label: 'Edit',
              icon: <Edit3 size={14} />,
              onClick: onEdit,
              disabled: !canManage || !inScope,
            },
            {
              label: 'Resend invite',
              icon: <Mail size={14} />,
              onClick: onResendInvite,
              disabled: !canManage || !inScope || user.status !== 'invited',
            },
            {
              label: 'Reset password',
              icon: <KeyRound size={14} />,
              onClick: onResetPassword,
              disabled: !canManage || !inScope,
            },
            user.status === 'inactive'
              ? {
                  label: 'Reactivate',
                  icon: <UserCheck size={14} />,
                  onClick: () => onUpdate({ status: 'active' }),
                  disabled: !canEditStatus,
                }
              : {
                  label: 'Deactivate',
                  icon: <UserMinus size={14} />,
                  onClick: () => onUpdate({ status: 'inactive' }),
                  disabled: !canEditStatus,
                },
            {
              label: 'Delete account',
              icon: <Trash2 size={14} />,
              onClick: onDelete,
              danger: true,
              disabled: !canDelete,
            },
          ]}
        />
      </div>
    </div>
  );
};

// ---------- Invite modal ----------

const InviteModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  roles: RoleRecord[];
  buildings: BuildingRecord[];
  onInvite: (
    emails: string[],
    role: string,
    buildingIds: string[],
    message?: string
  ) => void;
}> = ({ isOpen, onClose, roles, buildings, onInvite }) => {
  const [raw, setRaw] = useState('');
  const [role, setRole] = useState(roles[0]?.id ?? 'teacher');
  const [bids, setBids] = useState<string[]>([]);
  const [message, setMessage] = useState('');

  const parsed = useMemo(() => {
    const tokens = raw.split(/[\s,;]+/).filter(Boolean);
    const valid: string[] = [];
    const invalid: string[] = [];
    tokens.forEach((t) => {
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t)) valid.push(t.toLowerCase());
      else invalid.push(t);
    });
    return { valid: Array.from(new Set(valid)), invalid };
  }, [raw]);

  return (
    <LocalModal
      isOpen={isOpen}
      onClose={onClose}
      title="Invite users"
      icon={<Users size={18} />}
      size="lg"
      footer={
        <>
          <Btn
            {...tourAttr('admin.org.invite-cancel')}
            variant="ghost"
            onClick={onClose}
          >
            Cancel
          </Btn>
          <Btn
            {...tourAttr('admin.org.invite-send')}
            variant="primary"
            disabled={parsed.valid.length === 0}
            onClick={() => onInvite(parsed.valid, role, bids, message)}
          >
            Send {parsed.valid.length || ''} invite
            {parsed.valid.length === 1 ? '' : 's'}
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="Emails"
          required
          hint="Paste one per line, comma- or space-separated."
        >
          <Textarea
            {...tourAttr('admin.org.invite-emails')}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            rows={4}
            placeholder="teacher1@orono.k12.mn.us, teacher2@orono.k12.mn.us"
          />
        </Field>
        {parsed.valid.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {parsed.valid.map((e) => (
              <Badge key={e} color="indigo">
                {e}
              </Badge>
            ))}
          </div>
        )}
        {parsed.invalid.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <span className="text-xs font-semibold text-brand-red">
              Invalid:
            </span>
            {parsed.invalid.map((e) => (
              <Badge key={e} color="rose">
                {e}
              </Badge>
            ))}
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Role">
            <Select
              anchor={tourAttr('admin.org.invite-role')}
              value={role}
              onChange={(next) => setRole(next)}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Buildings"
            hint={
              buildings.length === 0
                ? 'No buildings yet — add one first.'
                : undefined
            }
          >
            {/* Checkbox list avoids the ctrl/cmd-click discoverability trap
                of a native multi-select. Scrollable if many buildings. */}
            <div
              role="group"
              aria-label="Buildings"
              className="max-h-40 overflow-y-auto rounded-lg border border-slate-300 bg-white divide-y divide-slate-100"
            >
              {buildings.map((b) => {
                const checked = bids.includes(b.id);
                const inputId = `invite-building-${b.id}`;
                return (
                  <label
                    key={b.id}
                    htmlFor={inputId}
                    className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Checkbox
                      anchor={tourFieldAttr(
                        'admin.org.invite-building',
                        'admin',
                        b.id
                      )}
                      id={inputId}
                      checked={checked}
                      onChange={(checked) => {
                        setBids((prev) =>
                          checked
                            ? [...prev, b.id]
                            : prev.filter((id) => id !== b.id)
                        );
                      }}
                    />
                    <span className="flex-1 break-words">{b.name}</span>
                    <Badge color="slate">{b.grades}</Badge>
                  </label>
                );
              })}
            </div>
          </Field>
        </div>
        <Field
          label="Custom message"
          hint="Optional. Shown in the invite email."
        >
          <Textarea
            {...tourAttr('admin.org.invite-message')}
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Welcome to SpartBoard! You'll use this to run classroom boards…"
          />
        </Field>
      </div>
    </LocalModal>
  );
};

// ---------- Bulk import modal (Phase 4) ----------

/**
 * CSV-driven bulk invite. Accepts a file upload or pasted CSV text, runs
 * `parseInvitesCsv` against the current org's roles + buildings, and lets
 * the admin preview valid rows + errors before submitting. Unresolved
 * roles/buildings reject their rows with a per-row error (never a silent
 * drop). On submit, the parent calls `createOrganizationInvites` via the
 * `onBulkInvite` prop.
 */
const BulkImportModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  roles: RoleRecord[];
  buildings: BuildingRecord[];
  onSubmit: (intents: InviteIntent[]) => void;
}> = ({ isOpen, onClose, roles, buildings, onSubmit }) => {
  const [csvText, setCsvText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    if (!csvText.trim()) return null;
    return parseInvitesCsv(csvText, {
      roles: roles.map((r) => ({ id: r.id, name: r.name })),
      buildings: buildings.map((b) => ({ id: b.id, name: b.name })),
    });
  }, [csvText, roles, buildings]);

  const reset = () => {
    setCsvText('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const raw = e.target?.result;
      setCsvText(typeof raw === 'string' ? raw : '');
    };
    reader.readAsText(file);
  };

  const validCount = parsed?.valid.length ?? 0;
  const errorCount = parsed?.errors.length ?? 0;

  return (
    <LocalModal
      isOpen={isOpen}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Bulk import users"
      icon={<Upload size={18} />}
      size="lg"
      footer={
        <>
          <Btn
            {...tourAttr('admin.org.import-cancel')}
            variant="ghost"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Btn>
          <Btn
            {...tourAttr('admin.org.import-send')}
            variant="primary"
            disabled={validCount === 0}
            onClick={() => {
              if (!parsed) return;
              onSubmit(parsed.valid);
              reset();
            }}
          >
            Send {validCount || ''} invite{validCount === 1 ? '' : 's'}
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Columns <code>name</code>, <code>email</code>, <code>role</code>,{' '}
          <code>building</code>. Invite links are copied, not emailed.
        </p>

        <input
          // no-tour-anchor: hidden file input opened by its upload button
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
          }}
        />
        <div className="flex gap-2">
          <Btn
            {...tourAttr('admin.org.import-choose-file')}
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={14} className="mr-1.5" />
            Choose CSV file
          </Btn>
          {csvText && (
            <Btn
              {...tourAttr('admin.org.import-clear')}
              variant="ghost"
              onClick={reset}
            >
              Clear
            </Btn>
          )}
        </div>

        <Field
          label="Or paste CSV here"
          hint="Header row required. Columns in any order."
        >
          <Textarea
            {...tourAttr('admin.org.import-csv')}
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder={
              'name,email,role,building\nPaul Ivers,paul@orono.k12.mn.us,teacher,High School'
            }
          />
        </Field>

        {parsed && (
          <div className="space-y-3">
            <div className="flex items-center gap-4 text-sm">
              <span className="text-emerald-700 font-semibold">
                {validCount} valid
              </span>
              {errorCount > 0 && (
                <span className="text-rose-700 font-semibold">
                  {errorCount} error{errorCount === 1 ? '' : 's'}
                </span>
              )}
            </div>
            {validCount > 0 && (
              <div className="border border-slate-200 rounded-lg max-h-40 overflow-y-auto">
                {parsed.valid.slice(0, 20).map((v, i) => (
                  <div
                    key={`${v.email}-${i}`}
                    className="flex items-center gap-2 px-3 py-1.5 text-xs border-b border-slate-100 last:border-b-0"
                  >
                    <Badge color="emerald">{v.roleId}</Badge>
                    <span className="font-mono text-slate-700">{v.email}</span>
                    <span className="text-slate-400">
                      {v.buildingIds.length} building
                      {v.buildingIds.length === 1 ? '' : 's'}
                    </span>
                  </div>
                ))}
                {parsed.valid.length > 20 && (
                  <div className="px-3 py-1.5 text-xs text-slate-500">
                    …and {parsed.valid.length - 20} more.
                  </div>
                )}
              </div>
            )}
            {errorCount > 0 && (
              <div className="border border-rose-200 bg-rose-50 rounded-lg max-h-40 overflow-y-auto">
                {parsed.errors.slice(0, 10).map((e, i) => (
                  <div
                    key={`${e.line}-${i}`}
                    className="px-3 py-1.5 text-xs border-b border-rose-100 last:border-b-0"
                  >
                    <span className="font-mono text-rose-700">
                      line {e.line}
                    </span>
                    <span className="text-slate-700"> — {e.reason}</span>
                  </div>
                ))}
                {parsed.errors.length > 10 && (
                  <div className="px-3 py-1.5 text-xs text-slate-500">
                    …and {parsed.errors.length - 10} more.
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </LocalModal>
  );
};

// ---------- Edit user modal ----------

// Pre-populated edit form for an existing member. Submits a patch containing
// only the fields that actually changed; if nothing changed, `onSave` is
// called with an empty patch and `updateMember` no-ops (see useOrgMembers).
const EditUserModal: React.FC<{
  isOpen: boolean;
  existing: UserRecord | null;
  roleLocked: boolean;
  roles: RoleRecord[];
  buildings: BuildingRecord[];
  onClose: () => void;
  onSave: (patch: Partial<UserRecord>) => void;
}> = ({ isOpen, existing, roleLocked, roles, buildings, onClose, onSave }) => {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [bids, setBids] = useState<string[]>([]);
  const [positionId, setPositionId] = useState('');
  const auth = useContext(AuthContext);
  const { config: learning } = useLearningConfig(
    isOpen && !!auth?.canAccessFeature('professional-learning')
  );
  const positions = learning?.positions ?? [];

  // Sync form state when a different user is selected. Per CLAUDE.md, we
  // reset state during render rather than reaching for useEffect.
  const [lastId, setLastId] = useState<string | null>(null);
  if (existing && existing.id !== lastId) {
    setLastId(existing.id);
    setName(existing.name);
    setRole(existing.role);
    setBids(existing.buildingIds);
    setPositionId(existing.positionId ?? '');
  }

  if (!existing) return null;

  const buildPatch = (): Partial<UserRecord> => {
    const patch: Partial<UserRecord> = {};
    if (name !== existing.name) patch.name = name;
    if (role !== existing.role) patch.role = role;
    const sameBuildings =
      bids.length === existing.buildingIds.length &&
      bids.every((id) => existing.buildingIds.includes(id));
    if (!sameBuildings) patch.buildingIds = bids;
    if (positionId !== (existing.positionId ?? ''))
      patch.positionId = positionId;
    return patch;
  };

  return (
    <LocalModal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit user"
      icon={<Edit3 size={18} />}
      size="lg"
      footer={
        <>
          <Btn
            {...tourAttr('admin.org.edit-user-cancel')}
            variant="ghost"
            onClick={onClose}
          >
            Cancel
          </Btn>
          <Btn
            {...tourAttr('admin.org.edit-user-save')}
            variant="primary"
            onClick={() => onSave(buildPatch())}
          >
            Save changes
          </Btn>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Email">
          <Input value={existing.email} disabled readOnly />
        </Field>
        <Field label="Name">
          <Input
            {...tourAttr('admin.org.edit-user-name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Role">
            <Select
              anchor={tourAttr('admin.org.edit-user-role')}
              value={role}
              disabled={roleLocked}
              onChange={(next) => setRole(next)}
            >
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
          {positions.length > 0 && (
            <Field label="Position">
              <Select
                anchor={tourAttr('admin.org.edit-user-position')}
                value={positionId}
                onChange={(next) => setPositionId(next)}
              >
                <option value="">No position</option>
                {positions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                {positionId && !positions.some((p) => p.id === positionId) && (
                  <option value={positionId} disabled>
                    Removed position
                  </option>
                )}
              </Select>
            </Field>
          )}
          <Field
            label="Buildings"
            hint={
              buildings.length === 0 ? 'No buildings available.' : undefined
            }
          >
            <div
              role="group"
              aria-label="Buildings"
              className="max-h-40 overflow-y-auto rounded-lg border border-slate-300 bg-white divide-y divide-slate-100"
            >
              {buildings.map((b) => {
                const checked = bids.includes(b.id);
                const inputId = `edit-building-${b.id}`;
                return (
                  <label
                    key={b.id}
                    htmlFor={inputId}
                    className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Checkbox
                      anchor={tourFieldAttr(
                        'admin.org.edit-user-building',
                        'admin',
                        b.id
                      )}
                      id={inputId}
                      checked={checked}
                      onChange={(checked) => {
                        setBids((prev) =>
                          checked
                            ? [...prev, b.id]
                            : prev.filter((id) => id !== b.id)
                        );
                      }}
                    />
                    <span className="flex-1 break-words">{b.name}</span>
                    <Badge color="slate">{b.grades}</Badge>
                  </label>
                );
              })}
            </div>
          </Field>
        </div>
      </div>
    </LocalModal>
  );
};
