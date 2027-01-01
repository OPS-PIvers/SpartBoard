import React from 'react';
import { ShieldCheck } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { flattenAiQuestions } from '@/utils/aiResponsibleUse';
import type { AiResponsibleUseCardConfig, WidgetData } from '@/types';
import { WidgetLayout } from '../WidgetLayout';
import { useAiBuildingContent } from './useAiBuildingContent';
import { FittedPanel } from './FittedPanel';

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
        <FittedPanel
          title={card.title}
          body={card.body}
          fitKey={card.body}
          color={kind === 'term' ? undefined : card.color}
        />
      }
    />
  );
};
