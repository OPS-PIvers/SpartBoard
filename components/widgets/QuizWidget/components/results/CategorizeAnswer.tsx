import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { AnswerPictureText } from '@/components/quiz/AnswerPictureText';
import type { AnswerPicture } from '@/utils/quizAnswerImages';
import type { StudentMatchPair } from '@/utils/quizStudentDrilldown';

export const CategorizeAnswer: React.FC<{
  categories: readonly string[];
  pairs: readonly StudentMatchPair[];
  pictures: ReadonlyMap<string, AnswerPicture>;
  iconStyle: React.CSSProperties;
  pictureSize: string;
}> = ({ categories, pairs, pictures, iconStyle, pictureSize }) => {
  const text = (value: string) => (
    <AnswerPictureText
      text={value}
      pictures={pictures}
      showLabel
      size={pictureSize}
    />
  );
  const groups = [...categories, ''].map((category) => ({
    category,
    cards: pairs.filter(
      (p) => p.given === category && (p.given !== '' || p.expected !== '')
    ),
  }));
  return (
    <ul className="flex flex-col" style={{ gap: 'min(2px, 0.5cqmin)' }}>
      {groups
        .filter((g) => g.category !== '' || g.cards.length > 0)
        .map((group) => (
          <li key={group.category}>
            <span className="font-semibold">
              {group.category ? text(group.category) : 'Not placed'}:
            </span>{' '}
            {group.cards.length === 0 && (
              <span className="italic text-brand-gray-primary">No cards</span>
            )}
            {group.cards.map((pair, i) => (
              <span
                key={`${i}:${pair.term}`}
                className={`mr-2 inline-flex items-center align-middle ${pair.correct ? '' : 'font-semibold text-brand-red-dark'}`}
                style={{ gap: 'min(3px, 0.8cqmin)' }}
              >
                {pair.correct ? (
                  <CheckCircle2
                    role="img"
                    aria-label="Right"
                    className="shrink-0 text-emerald-700"
                    style={iconStyle}
                  />
                ) : (
                  <XCircle
                    role="img"
                    aria-label="Wrong"
                    className="shrink-0 text-brand-red-primary"
                    style={iconStyle}
                  />
                )}
                {text(pair.term)}
              </span>
            ))}
          </li>
        ))}
    </ul>
  );
};
