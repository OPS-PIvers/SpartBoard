import { migrateBoardWidgets } from '@/utils/migration';
import { useState, useEffect, useCallback } from 'react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import {
  StarterPack,
  WidgetType,
  WidgetData,
  AddWidgetOverrides,
} from '@/types';
import { FIREBASE_APP_ID } from '@/config/firebaseAppId';

export function useStarterPacks(userId?: string | null) {
  const [publicPacks, setPublicPacks] = useState<StarterPack[]>([]);
  const [userPacks, setUserPacks] = useState<StarterPack[]>([]);
  const [loading, setLoading] = useState(!isAuthBypass);
  const [prevUserId, setPrevUserId] = useState(userId);

  if (!isAuthBypass && prevUserId !== userId) {
    setPrevUserId(userId);
    setLoading(true);
    if (!userId) {
      setUserPacks([]);
    }
  }

  useEffect(() => {
    if (isAuthBypass) return;

    let isPublicLoaded = false;
    let isUserLoaded = !userId;

    const checkLoading = () => {
      if (isPublicLoaded && isUserLoaded) {
        setLoading(false);
      }
    };

    const publicRef = collection(
      db,
      'artifacts',
      FIREBASE_APP_ID,
      'public',
      'data',
      'starterPacks'
    );
    const unsubPublic = onSnapshot(
      query(publicRef),
      (snapshot) => {
        const packs: StarterPack[] = [];
        snapshot.forEach((doc) => {
          const data = doc.data();
          packs.push({ ...data, id: doc.id } as StarterPack);
        });
        setPublicPacks(packs);
        isPublicLoaded = true;
        checkLoading();
      },
      (err) => {
        console.error('Failed to subscribe to public starter packs:', err);
        isPublicLoaded = true;
        checkLoading();
      }
    );

    let unsubUser: (() => void) | undefined;
    if (userId) {
      const userRef = collection(
        db,
        'artifacts',
        FIREBASE_APP_ID,
        'users',
        userId,
        'starterPacks'
      );
      unsubUser = onSnapshot(
        query(userRef),
        (snapshot) => {
          const packs: StarterPack[] = [];
          snapshot.forEach((doc) => {
            const data = doc.data();
            packs.push({ ...data, id: doc.id } as StarterPack);
          });
          setUserPacks(packs);
          isUserLoaded = true;
          checkLoading();
        },
        (err) => {
          console.error('Failed to subscribe to user starter packs:', err);
          isUserLoaded = true;
          checkLoading();
        }
      );
    }

    return () => {
      unsubPublic();
      if (unsubUser) unsubUser();
    };
  }, [userId]);

  const executePack = useCallback(
    (
      pack: StarterPack,
      cleanSlate: boolean,
      addWidget: (type: WidgetType, overrides?: AddWidgetOverrides) => void,
      deleteAllWidgets: () => void
    ) => {
      if (cleanSlate) {
        deleteAllWidgets();
      }

      const withIds = (pack.widgets ?? []).map((w) => ({
        ...w,
        id: crypto.randomUUID(),
      })) as WidgetData[];
      migrateBoardWidgets(withIds).forEach((widget) => {
        addWidget(widget.type, {
          ...widget,
          config: structuredClone(widget.config),
        });
      });
    },
    []
  );

  return { publicPacks, userPacks, loading, executePack };
}
