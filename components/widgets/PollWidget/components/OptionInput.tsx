import React, { useRef, useState } from 'react';
import { TextField } from '@/components/common/TextField';
import { isImeComposing } from '@/utils/imeComposing';

interface OptionInputProps {
  label: string;
  index: number;
  onSave: (index: number, val: string) => void;
}

export const OptionInput: React.FC<OptionInputProps> = ({
  label,
  index,
  onSave,
}) => {
  const [val, setVal] = useState(label);
  const cancelledRef = useRef(false);

  return (
    // no-tour-anchor: one box per answer option, generated from the option list
    <TextField
      value={val}
      onChange={setVal}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          cancelledRef.current = true;
          setVal(label);
          e.currentTarget.blur();
        } else if (e.key === 'Enter' && !isImeComposing(e)) {
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        if (cancelledRef.current) {
          cancelledRef.current = false;
          return;
        }
        onSave(index, val);
      }}
      placeholder={`Option ${index + 1}`}
      size="sm"
      className="flex-1"
    />
  );
};
