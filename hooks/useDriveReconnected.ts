import { useEffect, useRef } from 'react';
import { subscribeDriveReconnected } from '@/utils/driveAuthErrors';

export const useDriveReconnected = (callback: () => void): void => {
  const callbackRef = useRef(callback);

  useEffect(() => {
    callbackRef.current = callback;
  });

  useEffect(() => {
    return subscribeDriveReconnected(() => {
      callbackRef.current();
    });
  }, []);
};
