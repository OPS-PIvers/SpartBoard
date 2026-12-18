import type { ReactNode } from 'react';
import type {
  Field,
  FieldCtx,
  UpdateConfig,
} from '@/components/settings/schema/types';

export type FieldProps<F extends Field = Field> = {
  field: F;
  value: unknown;
  onChange: (value: unknown) => void;
  id: string;
  describedBy?: string;
  labelId?: string;
  disabled: boolean;
  ctx: FieldCtx;
  tourKey?: string;
  renderRow?: (
    row: Record<string, unknown>,
    rowIndex: number,
    onRowChange: (nextRow: Record<string, unknown>) => void
  ) => ReactNode;
  updateConfig?: UpdateConfig;
  renderField?: (field: Field, forceDisabled: boolean) => ReactNode;
};
