import { useState, useCallback, useMemo } from 'react';
import { QuizMetadata, QuizWidgetKind } from '@/types';
import { useSyncedQuizGroupsByIds } from '@/hooks/useSyncedQuizGroups';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import { useDistrictLibraryForTeacher } from '@/hooks/useDistrictLibrary';
import { useDistrictFolders } from '@/hooks/useDistrictLibraryFolders';

import type { AuthContextType } from '@/context/AuthContextValue';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';

interface UseQuizDistrictArgs {
  user: AuthContextType['user'];
  variant: QuizWidgetKind;
  districtLibraryOn: boolean;
  selectedBuildings: AuthContextType['selectedBuildings'];
  gradesTaught: AuthContextType['gradesTaught'];
  syncedGroups: ReturnType<typeof useSyncedQuizGroupsByIds>['groups'];
  bankSources: UseBankSourcesResult['sources'];
}

export const useQuizDistrict = ({
  user,
  variant,
  districtLibraryOn,
  selectedBuildings,
  gradesTaught,
  syncedGroups,
  bankSources,
}: UseQuizDistrictArgs) => {
  const isDistrictCopy = useCallback(
    (q: QuizMetadata) =>
      isDistrictLinkedCopy(q) ||
      !!(q.sync && syncedGroups.get(q.sync.groupId)?.districtItemId),
    [syncedGroups]
  );
  const districtViewer = useMemo(
    () =>
      user?.email
        ? {
            email: user.email,
            buildings: selectedBuildings,
            grades: gradesTaught ?? [],
          }
        : null,
    [user, selectedBuildings, gradesTaught]
  );
  const { items: districtItems } = useDistrictLibraryForTeacher(
    districtViewer,
    districtLibraryOn && variant === 'quiz'
  );
  const districtFoldersOn = districtLibraryOn && variant === 'quiz';
  const districtFolders = useDistrictFolders(districtFoldersOn);
  const districtItemFolderIds = useMemo(
    () => new Map(districtItems.map((i) => [i.id, i.folderId ?? null])),
    [districtItems]
  );
  const districtBankItemIds = useMemo(
    () =>
      new Set(
        bankSources.filter((s) => s.kind === 'district').map((s) => s.bankId)
      ),
    [bankSources]
  );
  const [districtLibraryOpen, setDistrictLibraryOpen] = useState(false);

  return {
    isDistrictCopy,
    districtItems,
    districtFoldersOn,
    districtFolders,
    districtItemFolderIds,
    districtBankItemIds,
    districtLibraryOpen,
    setDistrictLibraryOpen,
  };
};
