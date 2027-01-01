import { useMemo } from 'react';
import type { LibraryFolderWidget } from '@/types';
import { useFolderTree } from './useFolderTree';
import type { UseFoldersResult } from './useFolderTree';

export type { DeleteFolderMode, UseFoldersResult } from './useFolderTree';

const FOLDER_COLLECTIONS: Record<LibraryFolderWidget, string> = {
  quiz: 'quiz_folders',
  question_bank: 'question_bank_folders',
  video_activity: 'video_activity_folders',
  guided_learning: 'guided_learning_folders',
  miniapp: 'miniapp_folders',
  flashcards: 'flashcard_folders',
  projects: 'projects_folders',
  writing: 'writing_folders',
  activity_wall: 'activity_wall_folders',
};

export const folderCollectionName = (widget: LibraryFolderWidget): string =>
  FOLDER_COLLECTIONS[widget];

const ITEM_COLLECTIONS: Record<LibraryFolderWidget, string> = {
  quiz: 'quizzes',
  question_bank: 'question_banks',
  video_activity: 'video_activities',
  guided_learning: 'guided_learning',
  miniapp: 'miniapps',
  flashcards: 'flashcard_sets',
  projects: 'projects',
  writing: 'writing_assignments',
  activity_wall: 'activity_wall_activities',
};

export const itemCollectionName = (widget: LibraryFolderWidget): string =>
  ITEM_COLLECTIONS[widget];

export const useFolders = (
  userId: string | undefined,
  widget: LibraryFolderWidget
): UseFoldersResult =>
  useFolderTree(
    useMemo(
      () => ({
        folderPath: userId
          ? ['users', userId, folderCollectionName(widget)]
          : null,
        itemPaths: userId
          ? [['users', userId, itemCollectionName(widget)]]
          : [],
        logContext: { userId, widget },
      }),
      [userId, widget]
    )
  );
