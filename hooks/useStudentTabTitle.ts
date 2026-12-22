import { useEffect } from 'react';
import { APP_NAME } from '@/config/constants';

export const useStudentTabTitle = (name: string | undefined): void => {
  useEffect(() => {
    if (!name) return;
    document.title = `${name} · ${APP_NAME}`;
    return () => {
      document.title = APP_NAME;
    };
  }, [name]);
};
