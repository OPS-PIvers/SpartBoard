import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useFolders } from '@/hooks/useFolders';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuestionBanks } from '@/hooks/useQuestionBanks';
import { useFlashcardSets } from '@/hooks/useFlashcardSets';
import { useActivityWallLibrary } from '@/hooks/useActivityWallLibrary';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { useStorage, MAX_PDF_SIZE_BYTES } from '@/hooks/useStorage';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { useImportConversionSettings } from '@/hooks/useImportConversionSettings';
import { importAiOn, importSourceOffers } from '@/config/importConversion';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import type { LibraryFolder, QuizData } from '@/types';
import { createFlashcardImportAdapter } from '@/components/widgets/Flashcards/adapters/flashcardImportAdapter';
import {
  buildImportedWall,
  createActivityWallImportAdapter,
} from '@/components/widgets/ActivityWall/adapters/activityWallImportAdapter';
import { resolveActivityWallBuildingDefaults } from '@/components/widgets/ActivityWall/buildingDefaults';
import type { ImportAdapter } from '@/components/common/library/types';
import {
  attachDocumentImages,
  courseFileReader,
  driveStimulusUploader,
  extractedToQuizData,
  type CartridgeBank,
} from '@/utils/quizDocumentImport';
import { useImageCompression } from '@/hooks/useImageCompression';
import { ensureFolderPath } from '@/utils/cartridgeBankImport';
import { UNIVERSAL_IMPORT_FEATURE } from '@/functions/src/shared/import/contract';
import {
  hasSourceKey,
  isDuplicate,
  type CourseRow,
} from '@/utils/import/coursePlan';
import type { CourseImportApi } from './courseImportApi';
import { CourseImportScreen } from './CourseImportScreen';
import { importTypeOn } from '../importTargets';

const BOARD_WAIT_MS = 2000;

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

type FolderLibrary = 'quiz' | 'question_bank' | 'flashcards';

const usePdfSourceKeys = (uid: string | undefined) => {
  const [pdfs, setPdfs] = useState<{ sourceKey?: string }[]>([]);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      collection(db, 'users', uid, 'pdfs'),
      (snap) => {
        setPdfs(
          snap.docs.map((d) => {
            const sourceKey: unknown = d.get('sourceKey');
            return typeof sourceKey === 'string' ? { sourceKey } : {};
          })
        );
      },
      (err) => {
        console.error('[CourseImport] PDF library read failed', err);
      }
    );
  }, [uid]);
  return pdfs;
};

const quizFromBank = (bank: CartridgeBank): QuizData =>
  extractedToQuizData(
    {
      title: bank.title,
      questions: bank.questions,
      images: [],
      warnings: [],
      ...(bank.texts ? { texts: bank.texts } : {}),
    },
    { title: bank.title }
  );

export const CourseImportHost: React.FC<{
  file: File;
  onClose: () => void;
}> = ({ file, onClose }) => {
  const {
    user,
    canAccessWidget,
    canAccessFeature,
    featurePermissions,
    selectedBuildings,
  } = useAuth();
  const dashboard = useDashboard();
  const uid = user?.uid;
  const { driveService } = useGoogleDrive();
  const compressImage = useImageCompression();
  const { quizzes, saveQuiz } = useQuiz(uid);
  const { banks, saveBank } = useQuestionBanks(uid);
  const { sets, saveSet } = useFlashcardSets(uid);
  const { activities: walls, saveActivity } = useActivityWallLibrary(uid);
  const pdfs = usePdfSourceKeys(uid);
  const { uploadAndRegisterPdf } = useStorage();
  const outward = useViewAsOutward();
  const conversion = useImportConversionSettings();
  const quizFolders = useFolders(uid, 'quiz');
  const bankFolders = useFolders(uid, 'question_bank');
  const flashcardFolders = useFolders(uid, 'flashcards');

  const latest = useRef({
    dashboard,
    quizFolders,
    bankFolders,
    flashcardFolders,
  });
  useLayoutEffect(() => {
    latest.current = { dashboard, quizFolders, bankFolders, flashcardFolders };
  });
  const madeFolders = useRef(new Map<FolderLibrary, Map<string, string>>());
  const folderChain = useRef<Promise<unknown>>(Promise.resolve());
  const pictured = useRef(
    new Map<string, Awaited<ReturnType<typeof attachDocumentImages>>>()
  );

  const wallDefaults = useMemo(
    () =>
      resolveActivityWallBuildingDefaults(
        featurePermissions,
        selectedBuildings
      ),
    [featurePermissions, selectedBuildings]
  );

  const readFile = useMemo(() => courseFileReader(file), [file]);

  const api = useMemo<CourseImportApi>(() => {
    const foldersOf = (library: FolderLibrary) => {
      const now = latest.current;
      return library === 'quiz'
        ? now.quizFolders
        : library === 'question_bank'
          ? now.bankFolders
          : now.flashcardFolders;
    };
    const folderFor = (
      library: FolderLibrary,
      path: readonly string[]
    ): Promise<string | null> => {
      const run = folderChain.current.then(() => {
        const tree = foldersOf(library);
        let made = madeFolders.current.get(library);
        if (!made) {
          made = new Map();
          madeFolders.current.set(library, made);
        }
        return ensureFolderPath(path, tree.folders, tree.createFolder, made);
      });
      folderChain.current = run.catch(() => undefined);
      return run;
    };
    const pathFor = (row: CourseRow, courseName: string) => [
      courseName,
      ...row.path.slice(1),
    ];
    const uploader = driveStimulusUploader(driveService, compressImage);
    const flashcardAdapter = (
      folderPath: readonly string[],
      sourceKey: string | undefined
    ) =>
      createFlashcardImportAdapter({
        loadSheet: () => Promise.resolve([]),
        pickSheet: () => Promise.resolve(null),
        save: async ({ cards }, title) => {
          const folderId = await folderFor('flashcards', folderPath);
          const now = Date.now();
          await saveSet({
            id: crypto.randomUUID(),
            title: title.trim(),
            description: '',
            termLanguage: 'en-US',
            definitionLanguage: 'en-US',
            cards,
            folderId,
            createdAt: now,
            updatedAt: now,
            ...(sourceKey ? { sourceKey } : {}),
          });
        },
      });

    const libraryFolders = (library: FolderLibrary): readonly LibraryFolder[] =>
      foldersOf(library).folders;

    return {
      save: async (row, target, courseName, withPictures) => {
        const path = pathFor(row, courseName);
        if (target === 'quiz' || target === 'questionBank') {
          if (!row.bank) throw new Error('Nothing to save.');
          const folderId = await folderFor(
            target === 'quiz' ? 'quiz' : 'question_bank',
            path
          );
          const key = `${row.id}:${withPictures ? 'pictures' : 'plain'}`;
          const quiz =
            pictured.current.get(key) ??
            (await attachDocumentImages(
              quizFromBank(row.bank),
              withPictures ? row.bank.images : [],
              uploader
            ));
          pictured.current.set(key, quiz);
          if (target === 'quiz') {
            const meta = await saveQuiz(quiz);
            if (folderId)
              await latest.current.quizFolders
                .moveItem(meta.id, folderId)
                .catch((err) => {
                  console.error('[CourseImport] quiz folder move failed', err);
                });
            return;
          }
          await saveBank(
            {
              id: crypto.randomUUID(),
              title: quiz.title,
              questions: quiz.questions,
              ...(quiz.stimuli ? { stimuli: quiz.stimuli } : {}),
              createdAt: quiz.createdAt,
              updatedAt: quiz.updatedAt,
            },
            undefined,
            folderId ? { folderId } : undefined
          );
          return;
        }
        if (target === 'activityWall') {
          const text = row.material?.text?.trim() ?? '';
          const prompt = text.length > 0 ? text : row.title;
          const wall = buildImportedWall(
            { title: row.title, prompt, layout: 'wall', sections: [] },
            row.title,
            wallDefaults
          );
          await saveActivity(
            row.sourceKey ? { ...wall, sourceKey: row.sourceKey } : wall
          );
          return;
        }
        if (target === 'pdf') {
          if (!uid || !row.material) throw new Error('Nothing to save.');
          const pdf = await readFile(row.material, MAX_PDF_SIZE_BYTES);
          await uploadAndRegisterPdf(uid, pdf, row.sourceKey);
          return;
        }
        throw new Error(`Can’t save to ${target} yet.`);
      },
      reviewAdapter: (row, target, courseName) => {
        const path = pathFor(row, courseName);
        if (target === 'flashcards')
          return flashcardAdapter(
            path,
            row.sourceKey
          ) as ImportAdapter<unknown>;
        return createActivityWallImportAdapter({
          defaults: wallDefaults,
          save: (entry) =>
            saveActivity(
              row.sourceKey ? { ...entry, sourceKey: row.sourceKey } : entry
            ),
        }) as ImportAdapter<unknown>;
      },
      confirm: (label) =>
        outward.active ? outward.confirm(label) : Promise.resolve(true),
      createLinksBoard: async (courseName, links) => {
        const { collectionsApi, createNewDashboard } = latest.current.dashboard;
        const name = courseName.trim();
        const existing = collectionsApi.collections.find(
          (c) =>
            !c.parentCollectionId &&
            (!c.linkedCollectionId || c.linkedCollectionEnded) &&
            c.name.trim().toLowerCase() === name.toLowerCase()
        );
        let collectionId: string | null = existing?.id ?? null;
        if (!collectionId) {
          try {
            collectionId = await collectionsApi.createCollection(name, null);
          } catch (err) {
            console.error('[CourseImport] collection create failed', err);
            latest.current.dashboard.addToast(
              `The “${name}” folder couldn’t be made, so the board is at the top of your boards.`,
              'warning'
            );
          }
        }
        const id = await createNewDashboard(name, undefined, {
          collectionId,
        });
        const deadline = performance.now() + BOARD_WAIT_MS;
        while (
          id &&
          latest.current.dashboard.activeDashboard?.id !== id &&
          performance.now() < deadline
        ) {
          await nextFrame();
        }
        if (!id || latest.current.dashboard.activeDashboard?.id !== id) {
          if (id)
            latest.current.dashboard.addToast(
              'The board could not be opened. Try again.',
              'error'
            );
          return false;
        }
        latest.current.dashboard.addWidget('url', {
          config: {
            ...WIDGET_DEFAULTS.url.config,
            urls: links.map((link) => ({
              id: crypto.randomUUID(),
              url: link.url,
              title: link.title,
            })),
          },
        });
        return true;
      },
      isDuplicate: (row, target, courseName) => {
        const path = pathFor(row, courseName);
        if (target === 'quiz')
          return isDuplicate(path, row.title, quizzes, libraryFolders('quiz'));
        if (target === 'questionBank')
          return isDuplicate(
            path,
            row.title,
            banks,
            libraryFolders('question_bank')
          );
        if (target === 'flashcards') return hasSourceKey(row.sourceKey, sets);
        if (target === 'activityWall')
          return hasSourceKey(row.sourceKey, walls);
        if (target === 'pdf') return hasSourceKey(row.sourceKey, pdfs);
        return false;
      },
      canUploadPictures: !!driveService,
      access: {
        target: (target) => {
          if (!importTypeOn(target, canAccessFeature)) return false;
          if (!importSourceOffers(conversion, 'course', target)) return false;
          switch (target) {
            case 'quiz':
            case 'questionBank':
              return canAccessWidget('quiz');
            case 'flashcards':
              return canAccessWidget('flashcards');
            case 'activityWall':
              return canAccessWidget('activity-wall');
            case 'pdf':
              return canAccessWidget('pdf');
            case 'links':
              return canAccessWidget('url');
          }
        },
        ai: (target) =>
          canAccessFeature(UNIVERSAL_IMPORT_FEATURE) &&
          canAccessFeature('gemini-functions') &&
          importAiOn(conversion, target) &&
          !outward.locked,
        drive: !!driveService,
      },
    };
  }, [
    uid,
    driveService,
    quizzes,
    banks,
    sets,
    walls,
    pdfs,
    saveQuiz,
    saveBank,
    saveSet,
    saveActivity,
    uploadAndRegisterPdf,
    wallDefaults,
    outward,
    conversion,
    canAccessWidget,
    canAccessFeature,
    readFile,
    compressImage,
  ]);

  return <CourseImportScreen file={file} api={api} onClose={onClose} />;
};
