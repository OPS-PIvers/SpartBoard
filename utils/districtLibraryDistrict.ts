import {
  doc,
  query,
  where,
  type DocumentReference,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { districtOf, sessionDistrictStamp } from '@/utils/sessionDistrict';
import { DISTRICT_LIBRARY_INDEX_COLLECTION } from '@/utils/districtLibraryPublish';
import type {
  DistrictPackageContents,
  DistrictPackageEntryFile,
  DistrictPackageQuizFile,
} from '@/utils/districtLibraryPackage';
import type { ReadDistrictPackage } from '@/utils/districtLibraryPackageReader';

type DistrictStamp = { orgId?: string };

export const districtIndexDocId = (
  base: string,
  { orgId }: DistrictStamp
): string => (orgId ? `${base}__${orgId}` : base);

export function districtPackageContents(
  contents: DistrictPackageContents,
  { orgId }: DistrictStamp
): DistrictPackageContents {
  if (!orgId) return contents;
  const { manifest, files } = contents;
  const itemId = (id: string) => `${orgId}__${id}`;
  const scopedFile = (file: DistrictPackageEntryFile) => {
    const { bankSlots }: Partial<DistrictPackageQuizFile> = file;
    return {
      ...file,
      id: itemId(file.id),
      ...(bankSlots && {
        bankSlots: bankSlots.map((s) => ({ ...s, bankId: itemId(s.bankId) })),
      }),
    };
  };
  return {
    manifest: {
      ...manifest,
      entries: manifest.entries.map((e) => ({ ...e, id: itemId(e.id) })),
    },
    files: Object.fromEntries(
      Object.entries(files).map(([id, file]) => [itemId(id), scopedFile(file)])
    ),
  };
}

export const packageForMyDistrict = async (
  pkg: ReadDistrictPackage
): Promise<ReadDistrictPackage> => ({
  ...pkg,
  contents: districtPackageContents(pkg.contents, await sessionDistrictStamp()),
});

const districtIndexRef = (
  base: string,
  district: DistrictStamp
): DocumentReference =>
  doc(
    db,
    DISTRICT_LIBRARY_INDEX_COLLECTION,
    districtIndexDocId(base, district)
  );

export const myDistrictIndexRef = async (
  base: string
): Promise<DocumentReference> =>
  districtIndexRef(base, await sessionDistrictStamp());

function watchMyDistrict(
  open: (district: DistrictStamp) => Unsubscribe
): Unsubscribe {
  let stopped = false;
  let stop: Unsubscribe | null = null;
  void sessionDistrictStamp().then((district) => {
    if (!stopped) stop = open(district);
  });
  return () => {
    stopped = true;
    stop?.();
  };
}

export const watchMyDistrictIndex = (
  base: string,
  listen: (ref: DocumentReference) => Unsubscribe
): Unsubscribe =>
  watchMyDistrict((district) => listen(districtIndexRef(base, district)));

export const watchMyDistrictItems = (
  items: Query,
  listen: (
    items: Query,
    isMine: (item: DistrictStamp) => boolean
  ) => Unsubscribe
): Unsubscribe =>
  watchMyDistrict(({ orgId }) =>
    listen(
      orgId ? query(items, where('orgId', '==', orgId)) : items,
      (item) => districtOf(item).orgId === orgId
    )
  );
