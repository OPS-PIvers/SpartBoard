import { useState, useEffect } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';

export const usePublicWidgetUrl = (widgetId: string, label: string) => {
  const [url, setUrl] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      doc(db, 'feature_permissions_public', widgetId),
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data() as {
            config?: { url?: string };
            url?: string;
          };
          setUrl(data.config?.url ?? data.url ?? '');
        } else {
          setUrl('');
        }
        setIsLoading(false);
      },
      (error) => {
        console.error(`Failed to listen for ${label} config changes:`, error);
        setIsLoading(false);
        setUrl('');
      }
    );
    return () => unsubscribe();
  }, [widgetId, label]);

  return { url, isLoading };
};
