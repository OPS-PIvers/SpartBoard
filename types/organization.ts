export type ActorRole = 'super_admin' | 'domain_admin' | 'building_admin';

export type RoleId = string;

export type Plan = 'basic' | 'expanded' | 'full';

export type CapabilityAccess = 'full' | 'building' | 'none';

export type BuildingType = 'elementary' | 'middle' | 'high' | 'other';

export type AuthMethod = 'google' | 'microsoft' | 'saml' | 'password' | 'email';

export type DomainStatus = 'verified' | 'pending';

export type DomainRole = 'primary' | 'student' | 'staff';

export type UserStatus = 'active' | 'invited' | 'inactive';

export type CapabilityId =
  | 'viewBoards'
  | 'editBoards'
  | 'shareBoards'
  | 'saveTemplate'
  // Admin
  | 'accessAdmin'
  | 'manageUsers'
  | 'manageRoles'
  | 'manageBuildings'
  | 'configureWidgets'
  | 'manageBackgrounds'
  | 'postAnnouncements'
  | 'manageHelpResources'
  // Organization
  | 'editOrg'
  | 'manageDomains'
  | 'editStudentPage'
  // Super admin
  | 'manageOrgs'
  | 'toggleAI'
  | 'viewPlatform'
  // Student tools
  | 'joinSession'
  | 'viewAssignments';

export interface OrgRecord {
  id: string;
  name: string;
  shortName: string;
  shortCode: string;
  state: string;
  plan: Plan;
  aiEnabled: boolean;
  primaryAdminEmail: string;
  createdAt: string;
  users: number;
  buildings: number;
  status: 'active' | 'trial' | 'archived';
  seedColor: string;
  supportUrl?: string;
  claudeManagedAuth?: { enabled: boolean; issuer: string };
}

export interface BuildingRecord {
  id: string;
  orgId: string;
  name: string;
  type: BuildingType;
  address: string;
  grades: string;
  users: number;
  adminEmails: string[];
}

export interface DomainRecord {
  id: string;
  orgId: string;
  domain: string;
  authMethod: AuthMethod;
  status: DomainStatus;
  role: DomainRole;
  users: number;
  addedAt: string;
}

export interface RoleRecord {
  id: RoleId;
  name: string;
  blurb: string;
  color: string;
  system: boolean;
  perms: Record<CapabilityId, CapabilityAccess>;
}

export interface MemberRecord {
  email: string;
  orgId: string;
  roleId: RoleId;
  buildingIds: string[];
  positionId?: string;
  status: UserStatus;
  uid?: string;
  name?: string;
  invitedAt?: string;
  lastActive?: string | null;
  addedBy?: string;
  addedBySource?: string;
}

export interface InvitationRecord {
  token: string;
  orgId: string;
  email: string;
  roleId: RoleId;
  buildingIds: string[];
  createdAt: string;
  expiresAt: string;
  issuedBy: string;
  claimedAt?: string;
  claimedByUid?: string;
}

export interface UserRecord {
  id: string;
  orgId: string;
  name: string;
  email: string;
  role: RoleId;
  buildingIds: string[];
  positionId?: string;
  status: UserStatus;
  lastActive: string | null;
  invitedAt?: string;
}

export interface CapabilityGroup {
  id: string;
  label: string;
  capabilities: { id: CapabilityId; label: string }[];
}
