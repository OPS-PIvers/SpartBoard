import { useEffect } from 'react';
import { switchAppPickers } from '@/utils/appPickers';

export const AppPickersSwitch: React.FC<{ isStudentRole: boolean }> = ({
  isStudentRole,
}) => {
  const on = !isStudentRole;
  useEffect(() => {
    switchAppPickers(on);
    return () => switchAppPickers(false);
  }, [on]);
  return null;
};
