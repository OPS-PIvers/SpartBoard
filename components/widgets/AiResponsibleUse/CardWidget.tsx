import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { flattenAiQuestions } from '@/utils/aiResponsibleUse';
import type { AiResponsibleUseCardConfig, WidgetData } from '@/types';
import { WidgetLayout } from '../WidgetLayout';
import { useAiBuildingContent } from './useAiBuildingContent';

export const AiResponsibleUseCardWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const content = useAiBuildingContent(widget);
  const { kind, refId, snapshot } = widget.config as AiResponsibleUseCardConfig;

  const live = () => {
    if (kind === 'term') {
      const term = content.terms.find((t) => t.id === refId);
      return term
        ? { title: term.term, body: term.definition, color: '#ffffff' }
        : null;
    }
    const q = flattenAiQuestions(content.questionPhases).find(
      (item) => item.id === refId
    );
    return q
      ? {
          title: q.phase.title,
          body: q.label ? `${q.label}: ${q.text}` : q.text,
          color: q.phase.color,
        }
      : null;
  };
  const card = live() ?? snapshot;

  if (!card) {
    return (
      <ScaledEmptyState
        icon={ShieldCheck}
        title="Nothing pinned"
        subtitle="Pin a term or question from AI Responsible Use."
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      contentClassName="flex-1 min-h-0"
      content={
        <div
          className="h-full w-full"
          style={{ padding: 'min(10px, 2.5cqmin)' }}
        >
          <div
            className="flex h-full flex-col overflow-y-auto rounded-2xl text-slate-900 shadow-lg"
            style={{ backgroundColor: card.color }}
          >
            <div
              className="m-auto w-full break-words text-center"
              style={{ padding: 'min(20px, 5cqmin)' }}
            >
              <div
                className="font-black leading-tight"
                style={{
                  fontSize:
                    kind === 'term'
                      ? 'calc(min(48px, 14cqmin) * var(--widget-text-scale, 1))'
                      : 'calc(min(20px, 6cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {card.title}
              </div>
              <p
                className="font-bold leading-snug"
                style={{
                  marginTop: 'min(12px, 3cqmin)',
                  fontSize:
                    'calc(min(32px, 8cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {card.body}
              </p>
            </div>
          </div>
        </div>
      }
    />
  );
};
