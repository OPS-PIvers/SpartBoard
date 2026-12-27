import React from 'react';
import { tourFieldAttr } from '@/config/tourAnchors';
import { PictureDescriptionInput } from './AnswerImageControl';
import { cellImageOnly, type Cell } from './answerCells';

export const CellDescription: React.FC<{
  cell: Cell;
  name: string;
  field: string;
  onChange: (alt: string) => void;
  className?: string;
}> = ({ cell, name, field, onChange, className }) =>
  cellImageOnly(cell) ? (
    <PictureDescriptionInput
      value={cell.alt ?? ''}
      onChange={onChange}
      name={name}
      attrs={tourFieldAttr(
        'quiz-editor.answer-image-description',
        'quiz',
        field
      )}
      className={className}
    />
  ) : null;
