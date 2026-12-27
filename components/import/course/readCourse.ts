import {
  readCartridgeBanks,
  readCourseMaterials,
} from '@/utils/quizDocumentImport';
import { titleFromFileName } from '@/utils/quizDocumentImport/fileKind';
import { fetchImageThroughServer } from '@/utils/quizDocumentImport/remoteImageFetcher';
import { reportingLmsExportFailure } from '@/utils/import/logLmsExportFailure';
import type { ReadCourse } from './courseImportApi';

export const readCourseExport = (file: File): Promise<ReadCourse> =>
  reportingLmsExportFailure(readCourse(file));

async function readCourse(file: File): Promise<ReadCourse> {
  const fallback = titleFromFileName(file.name);
  const options = {
    multiAnswer: true,
    fetchRemoteImage: fetchImageThroughServer,
  };
  const tests = await readCartridgeBanks(file, fallback, {
    ...options,
    read: 'tests',
  });
  const banks = await readCartridgeBanks(file, fallback, {
    ...options,
    read: 'banks',
  });
  const materials = await readCourseMaterials(file, fallback);
  return {
    title: materials.title,
    tests: tests.banks,
    banks: banks.banks,
    materials: materials.materials,
  };
}
