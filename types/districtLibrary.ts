export type DistrictLibraryKind = 'quiz' | 'bank';

export type DistrictLibraryStatus = 'draft' | 'published';

export interface DistrictLibraryTargeting {
  everyone: boolean;
  targetBuildings: string[];
  targetGrades: string[];
  targetEmails: string[];
}

export interface DistrictLibraryQuestionNote {
  attribution?: string;
  resultsPictureUrl?: string;
}

export interface DistrictLibraryItem extends DistrictLibraryTargeting {
  id: string;
  orgId?: string;
  kind: DistrictLibraryKind;
  title: string;
  description?: string;
  tags?: string[];
  questionCount: number;
  status: DistrictLibraryStatus;
  gradeBuildings: string[];
  syncGroupId: string;
  contentVersion: number;
  packageTitle?: string;
  packageGeneratedAt?: number;
  sourceName?: string;
  questionNotes?: Record<string, DistrictLibraryQuestionNote>;
  createdAt: number;
  updatedAt: number;
  updatedBy: string;
  folderId?: string;
  ownTargeting?: boolean;
}

export interface DistrictLibraryFolder {
  name: string;
  parentId: string | null;
  order: number;
}

export interface DistrictLibraryFolders {
  folders: Record<string, DistrictLibraryFolder>;
  updatedAt: number;
}

export interface DistrictLibraryFolderAudiences {
  folders: Record<
    string,
    DistrictLibraryTargeting & { gradeBuildings: string[] }
  >;
  updatedAt: number;
}

export interface DistrictLibraryIndexEntry {
  everyone: boolean;
  targetBuildings: string[];
  targetGrades: string[];
  gradeBuildings: string[];
}

export interface DistrictLibraryIndex {
  items: Record<string, DistrictLibraryIndexEntry>;
  updatedAt: number;
}

export interface DistrictLibraryBankLink {
  itemId: string;
  kind: 'bank';
  syncGroupId: string;
  ownerUid: string;
  title: string;
  questionCount: number;
  targetIds: string[];
  addedAt: number;
  folderId?: string;
}

export interface DistrictBankLinkView extends DistrictLibraryBankLink {
  unavailable?: boolean;
}

export interface DistrictLibraryViewer {
  email: string;
  buildings: readonly string[];
  grades: readonly string[];
}
