import type { ImportAdapter } from '@/components/common/library/types';
import type { CartridgeBank, CourseMaterial } from '@/utils/quizDocumentImport';
import type {
  CourseRow,
  CourseRowAccess,
  CourseRowTarget,
} from '@/utils/import/coursePlan';

export interface ReadCourse {
  title: string;
  tests: CartridgeBank[];
  banks: CartridgeBank[];
  materials: CourseMaterial[];
}

export interface CourseImportApi {
  save: (
    row: CourseRow,
    target: Exclude<CourseRowTarget, 'skip' | 'links'>,
    courseName: string,
    withPictures: boolean
  ) => Promise<void>;
  reviewAdapter: (
    row: CourseRow,
    target: 'flashcards' | 'activityWall',
    courseName: string
  ) => ImportAdapter<unknown>;
  confirm: (label: string) => Promise<boolean>;
  createLinksBoard: (
    courseName: string,
    links: readonly { url: string; title: string }[]
  ) => Promise<boolean>;
  isDuplicate: (
    row: CourseRow,
    target: CourseRowTarget,
    courseName: string
  ) => boolean;
  canUploadPictures: boolean;
  access: CourseRowAccess;
}
