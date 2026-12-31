import React from 'react';
import { Plus, X } from 'lucide-react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { IconButton } from '@/components/common/IconButton';
import { TextField } from '@/components/common/TextField';
import {
  MAX_STATEMENTS,
  MAX_STATEMENT_TEXT,
  type FeedbackStatement,
} from '@/functions/src/shared/learningFeedback';
import { newPartId } from './newPartId';

interface Props {
  partKey: string;
  statements: FeedbackStatement[];
  onChange: (statements: FeedbackStatement[]) => void;
}

export const StatementsEditor: React.FC<Props> = ({
  partKey,
  statements,
  onChange,
}) => (
  <div className="flex flex-col gap-3">
    <p className="text-sm text-slate-600">
      Staff rate each statement from 1 (Strongly disagree) to 5 (Strongly
      agree).
    </p>
    {statements.map((s, i) => (
      <div key={s.id} className="flex items-end gap-2">
        <TextField
          className="min-w-0 flex-1"
          value={s.text}
          onChange={(text) =>
            onChange(
              statements.map((x) => (x.id === s.id ? { ...x, text } : x))
            )
          }
          label={`Statement ${i + 1}`}
          maxLength={MAX_STATEMENT_TEXT}
          anchor={tourFieldAttr(
            'learning.part-statement',
            'learning',
            `${partKey}-${i + 1}`
          )}
        />
        {statements.length > 1 && (
          <IconButton
            icon={<X className="h-4 w-4" />}
            label={`Remove statement ${i + 1}`}
            variant="danger-hover"
            onClick={() => onChange(statements.filter((x) => x.id !== s.id))}
            {...tourFieldAttr(
              'learning.part-statement-remove',
              'learning',
              `${partKey}-${i + 1}`
            )}
          />
        )}
      </div>
    ))}
    {statements.length < MAX_STATEMENTS && (
      <div>
        <Button
          variant="outline"
          textCase="sentence"
          icon={<Plus className="h-4 w-4" />}
          onClick={() =>
            onChange([...statements, { id: newPartId(), text: '' }])
          }
          {...tourFieldAttr('learning.part-statement-add', 'learning', partKey)}
        >
          Add statement
        </Button>
      </div>
    )}
  </div>
);
