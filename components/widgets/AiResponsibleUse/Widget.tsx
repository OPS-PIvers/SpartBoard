import React, { useEffect, useState } from 'react';
import {
  Ban,
  Dices,
  Lightbulb,
  Pin,
  Repeat,
  Rocket,
  ShieldCheck,
  Sparkles,
  Star,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  AI_POLICY_LINE,
  AI_QUESTIONS_HEADING,
  AI_TERMS_PILLARS,
} from '@/config/aiResponsibleUseContent';
import {
  findAiLevel,
  flattenAiQuestions,
  parseBoldSpans,
  pickRandomQuestionId,
  clampAiRotateSec,
  nextAiQuestionId,
  withCustomAiContent,
} from '@/utils/aiResponsibleUse';
import type {
  AiLevelContent,
  AiLevelId,
  AiResponsibleUseCardConfig,
  AiResponsibleUseConfig,
  AiResponsibleUseView,
  WidgetData,
} from '@/types';
import { WidgetLayout } from '../WidgetLayout';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { categoryTint } from '@/utils/styles';
import { useAiBuildingContent } from './useAiBuildingContent';

const LEVEL_ICONS: Record<string, LucideIcon> = {
  Ban,
  Lightbulb,
  Sparkles,
  Rocket,
};
const levelIcon = (level: AiLevelContent): LucideIcon =>
  LEVEL_ICONS[level.icon] ?? ShieldCheck;

const TABS: { id: AiResponsibleUseView; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'scale', label: 'Full scale' },
  { id: 'terms', label: 'Terms' },
  { id: 'questions', label: 'Questions' },
];

const RichText: React.FC<{ text: string }> = ({ text }) => (
  <>
    {parseBoldSpans(text).map((seg, i) =>
      seg.bold ? (
        <strong key={i} className="font-black">
          {seg.text}
        </strong>
      ) : (
        <React.Fragment key={i}>{seg.text}</React.Fragment>
      )
    )}
  </>
);

const Paragraphs: React.FC<{ text: string; gap: string }> = ({ text, gap }) => (
  <div className="flex flex-col" style={{ gap }}>
    {text.split(/\n\s*\n/).map((p, i) => (
      <p key={i}>
        <RichText text={p} />
      </p>
    ))}
  </div>
);

export const AiResponsibleUseWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget, addWidget } = useDashboardActions();
  const buildingContent = useAiBuildingContent(widget);
  const config = widget.config as AiResponsibleUseConfig;
  const view = config.view ?? 'today';
  const [openTermId, setOpenTermId] = useState<string | null>(null);

  const content = withCustomAiContent(
    buildingContent,
    config.customTerms,
    config.customQuestions
  );
  const customIds = new Set([
    ...(config.customTerms ?? []).map((t) => t.id),
    ...(config.customQuestions ?? []).map((q) => q.id),
  ]);
  const activeLevel = findAiLevel(content.levels, config.activeLevel);
  const phaseFilter = content.questionPhases.some(
    (p) => p.id === config.questionPhaseFilter
  )
    ? (config.questionPhaseFilter ?? null)
    : null;
  const allQuestions = flattenAiQuestions(content.questionPhases);
  const filteredQuestions = flattenAiQuestions(
    content.questionPhases,
    phaseFilter
  );
  const featured =
    allQuestions.find((q) => q.id === config.featuredQuestionId) ?? null;

  const update = (patch: Partial<AiResponsibleUseConfig>) =>
    updateWidget(widget.id, { config: { ...config, ...patch } });

  const rotating = config.rotateQuestions === true;
  const rotateSec = clampAiRotateSec(config.rotateIntervalSec);
  const nextQuestionId =
    rotating && view === 'questions'
      ? nextAiQuestionId(filteredQuestions, config.featuredQuestionId)
      : null;

  useEffect(() => {
    if (!nextQuestionId) return;
    const timer = setTimeout(() => {
      updateWidget(
        widget.id,
        { config: { featuredQuestionId: nextQuestionId } },
        { skipHistory: true }
      );
    }, rotateSec * 1000);
    return () => clearTimeout(timer);
  }, [nextQuestionId, rotateSec, updateWidget, widget.id]);

  const pinCard = (card: AiResponsibleUseCardConfig) =>
    addWidget('ai-responsible-use-card', {
      buildingId: widget.buildingId,
      config: card,
    });

  const yoursMarker = (
    <span
      className="shrink-0 rounded-full bg-slate-200 font-bold text-slate-700"
      style={{
        fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
        padding: '0 min(6px, 1.5cqmin)',
      }}
    >
      Yours
    </span>
  );
  const setLevel = (id: AiLevelId | null) => update({ activeLevel: id });

  const levelSwitcher = (
    <div
      className="flex flex-wrap"
      style={{ gap: 4 }}
      role="group"
      aria-label="AI level"
    >
      {content.levels.map((level) => {
        const Icon = levelIcon(level);
        const selected = activeLevel?.id === level.id;
        return (
          <button
            key={level.id}
            type="button"
            {...tourFieldAttr(
              'ai-responsible-use.level',
              'ai-responsible-use',
              level.id
            )}
            onClick={() => setLevel(level.id)}
            aria-pressed={selected}
            aria-label={level.title}
            title={level.title}
            className={`flex items-center justify-center rounded-full border-2 transition-colors [-webkit-tap-highlight-color:transparent] ${
              selected ? 'border-slate-900' : 'border-transparent'
            }`}
            style={{
              backgroundColor: level.headerColor,
              width: 44,
              height: 44,
            }}
          >
            <Icon
              aria-hidden
              className="text-slate-900"
              style={{ width: 20, height: 20 }}
            />
          </button>
        );
      })}
    </div>
  );

  const header = (
    <div
      className="flex flex-wrap items-center justify-between border-b border-slate-200"
      style={{
        padding: 'min(8px, 1.5cqmin) min(12px, 2.5cqmin)',
        gap: 'min(8px, 2cqmin)',
      }}
    >
      <div
        className="flex flex-wrap"
        style={{ gap: 'min(4px, 1cqmin)' }}
        role="tablist"
        aria-label="AI Responsible Use views"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            {...tourFieldAttr(
              'ai-responsible-use.tab',
              'ai-responsible-use',
              tab.id
            )}
            aria-selected={view === tab.id}
            onClick={() => update({ view: tab.id })}
            className={`rounded-lg font-bold transition-colors ${
              view === tab.id
                ? 'bg-slate-800 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
            style={{
              fontSize:
                'calc(min(13px, 4.2cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(4px, 1cqmin) min(10px, 2.2cqmin)',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {levelSwitcher}
    </div>
  );

  const levelHead = (level: AiLevelContent, big: boolean) => {
    const Icon = levelIcon(level);
    return (
      <div
        className="flex items-center text-slate-900"
        style={{
          backgroundColor: level.headerColor,
          gap: big ? 'min(14px, 3cqmin)' : 'min(6px, 1.5cqmin)',
          padding: big
            ? 'min(14px, 3cqmin) min(18px, 4cqmin)'
            : 'min(8px, 1.8cqmin)',
        }}
      >
        <Icon
          aria-hidden
          className="shrink-0"
          style={{
            width: big ? 'min(56px, 13cqmin)' : 'min(22px, 5.5cqmin)',
            height: big ? 'min(56px, 13cqmin)' : 'min(22px, 5.5cqmin)',
          }}
        />
        <div className="min-w-0">
          <div
            className="font-black leading-tight"
            style={{
              fontSize: big
                ? 'calc(min(44px, 10cqmin) * var(--widget-text-scale, 1))'
                : 'calc(min(16px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {level.title}
          </div>
          <div
            className="font-semibold leading-snug"
            style={{
              fontSize: big
                ? 'calc(min(18px, 4.8cqmin) * var(--widget-text-scale, 1))'
                : 'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {level.subtitle}
          </div>
        </div>
      </div>
    );
  };

  const todayView = () => {
    if (!activeLevel) {
      return (
        <div className="flex h-full flex-col overflow-y-auto">
          <div
            className="m-auto flex flex-col items-center text-center"
            style={{ gap: 'min(14px, 3cqmin)', padding: 'min(16px, 4cqmin)' }}
          >
            <ShieldCheck
              aria-hidden
              className="text-slate-400"
              style={{
                width: 'min(48px, 12cqmin)',
                height: 'min(48px, 12cqmin)',
              }}
            />
            <div>
              <div
                className="font-black text-slate-800"
                style={{
                  fontSize:
                    'calc(min(22px, 6.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                No AI level set
              </div>
              <div
                className="text-slate-600"
                style={{
                  fontSize:
                    'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                Select today&apos;s AI level.
              </div>
            </div>
            <div
              className="flex flex-wrap justify-center"
              style={{ gap: 'min(8px, 2cqmin)' }}
            >
              {content.levels.map((level) => {
                const Icon = levelIcon(level);
                return (
                  <button
                    key={level.id}
                    type="button"
                    {...tourFieldAttr(
                      'ai-responsible-use.empty-level',
                      'ai-responsible-use',
                      level.id
                    )}
                    onClick={() => setLevel(level.id)}
                    className="flex items-center rounded-xl font-bold text-slate-900"
                    style={{
                      backgroundColor: level.headerColor,
                      gap: 'min(6px, 1.5cqmin)',
                      fontSize:
                        'calc(min(15px, 4.5cqmin) * var(--widget-text-scale, 1))',
                      padding: 'min(8px, 2cqmin) min(12px, 3cqmin)',
                      minHeight: 44,
                    }}
                  >
                    <Icon
                      aria-hidden
                      style={{
                        width: 'min(18px, 5cqmin)',
                        height: 'min(18px, 5cqmin)',
                      }}
                    />
                    {level.title}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      );
    }
    const isOms = content.preset === 'oms-3';
    return (
      <div
        className="h-full overflow-y-auto"
        style={{
          padding: 'min(12px, 2.5cqmin)',
          paddingBottom: 'min(16px, 3.5cqmin)',
        }}
      >
        <div className="overflow-hidden rounded-2xl shadow-lg">
          {levelHead(activeLevel, true)}
          <div
            className="flex flex-col text-slate-900"
            style={{
              backgroundColor: activeLevel.bodyColor,
              gap: 'min(12px, 2.8cqmin)',
              padding: 'min(14px, 3cqmin) min(18px, 4cqmin)',
              fontSize:
                'calc(min(20px, 5.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {config.activityLabel?.trim() ? (
              <div
                className="font-bold"
                style={{
                  fontSize:
                    'calc(min(16px, 4.2cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                For: {config.activityLabel.trim()}
              </div>
            ) : null}
            {isOms ? (
              <>
                {activeLevel.when ? (
                  <p className="font-semibold leading-snug">
                    <RichText text={activeLevel.when} />
                  </p>
                ) : null}
                {activeLevel.iCan?.length ? (
                  <div>
                    <SectionLabel
                      as="div"
                      size="inherit"
                      weight="black"
                      tracking="wide"
                      tone="inherit"
                      space="none"
                      style={{
                        fontSize:
                          'calc(min(13px, 3.6cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      What does this look like?
                    </SectionLabel>
                    <ul
                      className="list-disc leading-snug"
                      style={{
                        fontSize:
                          'calc(min(16px, 4.3cqmin) * var(--widget-text-scale, 1))',
                        paddingLeft: 'min(20px, 5cqmin)',
                      }}
                    >
                      {activeLevel.iCan.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : (
              <>
                {activeLevel.studentValue ? (
                  <p className="font-semibold leading-snug">
                    {activeLevel.studentValue}
                  </p>
                ) : null}
                {activeLevel.expectation ? (
                  <div>
                    <SectionLabel
                      as="div"
                      size="inherit"
                      weight="black"
                      tracking="wide"
                      tone="inherit"
                      space="none"
                      style={{
                        fontSize:
                          'calc(min(13px, 3.6cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      Expectation
                    </SectionLabel>
                    <div className="leading-snug">
                      <Paragraphs
                        text={activeLevel.expectation}
                        gap="min(8px, 1.8cqmin)"
                      />
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
        <div
          className="flex justify-end"
          style={{ marginTop: 'min(8px, 2cqmin)' }}
        >
          <button
            type="button"
            {...tourAttr('ai-responsible-use.clear-level', widget.id)}
            onClick={() => setLevel(null)}
            className="flex items-center rounded-lg text-slate-600 hover:bg-slate-100"
            style={{
              gap: 'min(4px, 1cqmin)',
              fontSize:
                'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(4px, 1cqmin) min(8px, 2cqmin)',
            }}
          >
            <X
              aria-hidden
              style={{
                width: 'min(14px, 3.8cqmin)',
                height: 'min(14px, 3.8cqmin)',
              }}
            />
            Clear level
          </button>
        </div>
      </div>
    );
  };

  const scaleView = () => {
    const isOms = content.preset === 'oms-3';
    return (
      <div
        className="flex h-full flex-col overflow-y-auto"
        style={{
          padding: 'min(10px, 2cqmin)',
          paddingBottom: 'min(16px, 3.5cqmin)',
          gap: 'min(8px, 2cqmin)',
        }}
      >
        <div
          className="grid flex-1 shrink-0"
          style={{
            gridTemplateColumns: `repeat(${content.levels.length}, minmax(0, 1fr))`,
            gap: 'min(8px, 1.6cqmin)',
          }}
        >
          {content.levels.map((level) => {
            const selected = activeLevel?.id === level.id;
            const dim = activeLevel !== null && !selected;
            return (
              <button
                key={level.id}
                type="button"
                {...tourFieldAttr(
                  'ai-responsible-use.scale-column',
                  'ai-responsible-use',
                  level.id
                )}
                onClick={() => setLevel(level.id)}
                aria-pressed={selected}
                className={`flex min-w-0 flex-col overflow-hidden rounded-xl text-left transition-opacity ${
                  dim ? 'opacity-60' : ''
                }`}
                style={{
                  backgroundColor: level.bodyColor,
                  outline: selected ? '4px solid #FACC15' : 'none',
                  outlineOffset: 2,
                }}
              >
                {levelHead(level, false)}
                <div
                  className="flex flex-col text-slate-900"
                  style={{
                    gap: 'min(8px, 1.6cqmin)',
                    padding: 'min(8px, 1.8cqmin)',
                    fontSize:
                      'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {isOms && level.when ? (
                    <p className="font-semibold leading-snug">
                      <RichText text={level.when} />
                    </p>
                  ) : null}
                  <p className="leading-snug">
                    <RichText text={level.valueStatement} />
                  </p>
                  {!isOms && level.expectation ? (
                    <div className="leading-snug font-semibold">
                      <Paragraphs
                        text={level.expectation}
                        gap="min(6px, 1.2cqmin)"
                      />
                    </div>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
        {content.showPolicyLine ? (
          <p
            className="text-center text-slate-600 italic"
            style={{
              fontSize:
                'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {AI_POLICY_LINE}
          </p>
        ) : null}
      </div>
    );
  };

  const termsView = () => (
    <div
      className="h-full overflow-y-auto"
      style={{
        padding: 'min(12px, 2.5cqmin)',
        paddingBottom: 'min(16px, 3.5cqmin)',
      }}
    >
      <SectionLabel
        as="div"
        size="inherit"
        weight="black"
        tracking="wide"
        tone="secondary"
        space="none"
        className="text-center"
        style={{
          fontSize: 'calc(min(13px, 3.6cqmin) * var(--widget-text-scale, 1))',
          marginBottom: 'min(10px, 2.2cqmin)',
        }}
      >
        {AI_TERMS_PILLARS.join(' · ')}
      </SectionLabel>
      <div
        className="grid"
        style={{
          gridTemplateColumns:
            'repeat(auto-fill, minmax(min(180px, 40cqw), 1fr))',
          gap: 'min(8px, 1.8cqmin)',
        }}
      >
        {content.terms.map((term) => {
          const open = openTermId === term.id;
          return (
            <div
              key={term.id}
              className={`flex flex-col rounded-xl text-slate-900 transition-colors ${
                open ? 'bg-white shadow-md' : 'bg-white/80 hover:bg-white'
              }`}
            >
              <button
                type="button"
                {...tourFieldAttr(
                  'ai-responsible-use.term',
                  'ai-responsible-use',
                  term.id
                )}
                aria-expanded={open}
                onClick={() => setOpenTermId(open ? null : term.id)}
                className="rounded-xl text-left"
                style={{ padding: 'min(10px, 2.2cqmin)' }}
              >
                <div
                  className="flex flex-wrap items-center font-black"
                  style={{
                    gap: 'min(6px, 1.5cqmin)',
                    fontSize:
                      'calc(min(16px, 4.4cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  <span className="min-w-0 break-words">{term.term}</span>
                  {customIds.has(term.id) ? yoursMarker : null}
                </div>
                {open && term.definition ? (
                  <div
                    className="break-words leading-snug text-slate-700"
                    style={{
                      fontSize:
                        'calc(min(14px, 3.8cqmin) * var(--widget-text-scale, 1))',
                      marginTop: 'min(4px, 1cqmin)',
                    }}
                  >
                    {term.definition}
                  </div>
                ) : null}
              </button>
              {open ? (
                <button
                  type="button"
                  {...tourFieldAttr(
                    'ai-responsible-use.pin-term',
                    'ai-responsible-use',
                    term.id
                  )}
                  onClick={() =>
                    pinCard({
                      kind: 'term',
                      refId: term.id,
                      snapshot: {
                        title: term.term,
                        body: term.definition ?? '',
                        color: '#ffffff',
                      },
                    })
                  }
                  className="flex items-center self-end rounded-lg font-bold text-slate-700 hover:bg-slate-100"
                  style={{
                    gap: 'min(4px, 1cqmin)',
                    fontSize:
                      'calc(min(12px, 3.6cqmin) * var(--widget-text-scale, 1))',
                    padding: 'min(4px, 1cqmin) min(10px, 2.2cqmin)',
                  }}
                >
                  <Pin
                    aria-hidden
                    style={{
                      width: 'min(14px, 3.8cqmin)',
                      height: 'min(14px, 3.8cqmin)',
                    }}
                  />
                  Pin to board
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );

  const questionsView = () => (
    <div className="h-full overflow-y-auto">
      <div
        className="flex flex-col"
        style={{
          padding: 'min(12px, 2.5cqmin)',
          paddingBottom: 'min(16px, 3.5cqmin)',
          gap: 'min(10px, 2.2cqmin)',
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between"
          style={{ gap: 'min(8px, 2cqmin)' }}
        >
          <div
            className="font-black text-slate-800"
            style={{
              fontSize:
                'calc(min(16px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {AI_QUESTIONS_HEADING}
          </div>
          <div
            className="flex flex-wrap items-center"
            style={{ gap: 'min(6px, 1.5cqmin)' }}
          >
            <Select
              anchor={tourAttr('ai-responsible-use.phase-filter', widget.id)}
              aria-label="Phase"
              size="scaled"
              className="w-auto"
              value={phaseFilter ?? ''}
              onChange={(value) =>
                update({ questionPhaseFilter: value || null })
              }
              options={[
                { value: '', label: 'All phases' },
                ...content.questionPhases.map((p) => ({
                  value: p.id,
                  label: p.title,
                })),
              ]}
            />
            <button
              type="button"
              {...tourAttr('ai-responsible-use.random-question', widget.id)}
              onClick={() =>
                update({
                  featuredQuestionId: pickRandomQuestionId(
                    filteredQuestions,
                    config.featuredQuestionId
                  ),
                })
              }
              className="flex items-center whitespace-nowrap rounded-lg border border-slate-200 bg-white font-bold text-slate-900 hover:bg-slate-50"
              style={{
                gap: 'min(4px, 1cqmin)',
                fontSize:
                  'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
                padding: 'min(4px, 1cqmin) min(8px, 2cqmin)',
              }}
            >
              <Dices
                aria-hidden
                style={{
                  width: 'min(16px, 4.2cqmin)',
                  height: 'min(16px, 4.2cqmin)',
                }}
              />
              Random question
            </button>
            <button
              type="button"
              {...tourAttr('ai-responsible-use.rotate-questions', widget.id)}
              aria-pressed={rotating}
              onClick={() =>
                update({
                  rotateQuestions: !rotating,
                  ...(!rotating && !featured
                    ? {
                        featuredQuestionId: nextAiQuestionId(
                          filteredQuestions,
                          null
                        ),
                      }
                    : {}),
                })
              }
              className={`flex items-center rounded-lg border font-bold ${
                rotating
                  ? 'border-slate-800 bg-slate-800 text-white'
                  : 'border-slate-200 bg-white text-slate-900 hover:bg-slate-50'
              }`}
              style={{
                gap: 'min(4px, 1cqmin)',
                fontSize:
                  'calc(min(13px, 3.8cqmin) * var(--widget-text-scale, 1))',
                padding: 'min(4px, 1cqmin) min(8px, 2cqmin)',
              }}
            >
              <Repeat
                aria-hidden
                style={{
                  width: 'min(16px, 4.2cqmin)',
                  height: 'min(16px, 4.2cqmin)',
                }}
              />
              Rotate
            </button>
          </div>
        </div>

        {featured ? (
          <div
            className="relative rounded-2xl text-slate-900 shadow-lg"
            style={{
              backgroundColor: featured.phase.color,
              padding: 'min(16px, 3.5cqmin)',
            }}
          >
            <SectionLabel
              as="div"
              size="inherit"
              weight="black"
              tracking="wide"
              tone="inherit"
              space="none"
              style={{
                fontSize:
                  'calc(min(12px, 3.4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {featured.phase.title} ({featured.phase.subtitle})
            </SectionLabel>
            <p
              className="font-bold leading-snug"
              style={{
                fontSize:
                  'calc(min(26px, 6.5cqmin) * var(--widget-text-scale, 1))',
                marginTop: 'min(6px, 1.4cqmin)',
              }}
            >
              {featured.label ? (
                <span className="font-black">{featured.label}: </span>
              ) : null}
              {featured.text}
            </p>
            <button
              type="button"
              {...tourAttr('ai-responsible-use.clear-featured', widget.id)}
              onClick={() =>
                update({ featuredQuestionId: null, rotateQuestions: false })
              }
              aria-label="Stop showing this question"
              title="Stop showing this question"
              className="touch-target-expand absolute rounded-full bg-white/60 hover:bg-white"
              style={{
                top: 'min(8px, 2cqmin)',
                right: 'min(8px, 2cqmin)',
                padding: 'min(4px, 1cqmin)',
              }}
            >
              <X
                aria-hidden
                style={{
                  width: 'min(14px, 3.8cqmin)',
                  height: 'min(14px, 3.8cqmin)',
                }}
              />
            </button>
          </div>
        ) : null}

        {content.questionPhases
          .filter((p) => !phaseFilter || p.id === phaseFilter)
          .map((phase) => (
            <section key={phase.id}>
              <div
                className="flex items-baseline font-black text-slate-800"
                style={{
                  gap: 'min(6px, 1.5cqmin)',
                  fontSize:
                    'calc(min(14px, 4cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <span
                  aria-hidden
                  className="inline-block shrink-0 rounded-full"
                  style={{
                    backgroundColor: phase.color,
                    width: 'min(10px, 2.6cqmin)',
                    height: 'min(10px, 2.6cqmin)',
                  }}
                />
                <span>
                  {phase.title}{' '}
                  <span className="font-semibold text-slate-500">
                    ({phase.subtitle})
                  </span>
                </span>
              </div>
              <ul
                className="flex flex-col"
                style={{
                  gap: 'min(6px, 1.4cqmin)',
                  marginTop: 'min(6px, 1.4cqmin)',
                }}
              >
                {phase.questions.map((q) => {
                  const isFeatured = q.id === featured?.id;
                  return (
                    <li
                      key={q.id}
                      className="flex items-start rounded-xl border border-slate-200 text-slate-900"
                      style={{
                        backgroundColor: categoryTint(phase.color),
                        gap: 'min(8px, 1.8cqmin)',
                        padding: 'min(8px, 1.8cqmin)',
                        fontSize:
                          'calc(min(14px, 3.9cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      <p className="min-w-0 flex-1 break-words leading-snug">
                        {q.label ? (
                          <span className="font-black">{q.label}: </span>
                        ) : null}
                        {q.text}
                      </p>
                      {customIds.has(q.id) ? yoursMarker : null}
                      <button
                        type="button"
                        {...tourFieldAttr(
                          'ai-responsible-use.pin-question',
                          'ai-responsible-use',
                          q.id
                        )}
                        onClick={() =>
                          pinCard({
                            kind: 'question',
                            refId: q.id,
                            snapshot: {
                              title: phase.title,
                              body: q.label ? `${q.label}: ${q.text}` : q.text,
                              color: phase.color,
                            },
                          })
                        }
                        aria-label="Pin to board"
                        title="Pin to board"
                        className="touch-target-expand shrink-0 rounded-full hover:bg-slate-200"
                        style={{ padding: 'min(4px, 1cqmin)' }}
                      >
                        <Pin
                          aria-hidden
                          className="text-slate-500"
                          style={{
                            width: 'min(18px, 4.6cqmin)',
                            height: 'min(18px, 4.6cqmin)',
                          }}
                        />
                      </button>
                      <button
                        type="button"
                        {...tourFieldAttr(
                          'ai-responsible-use.feature-question',
                          'ai-responsible-use',
                          q.id
                        )}
                        onClick={() =>
                          update({
                            featuredQuestionId: isFeatured ? null : q.id,
                            ...(isFeatured ? { rotateQuestions: false } : {}),
                          })
                        }
                        aria-pressed={isFeatured}
                        aria-label="Show this question large"
                        title="Show this question large"
                        className="touch-target-expand shrink-0 rounded-full hover:bg-slate-200"
                        style={{ padding: 'min(4px, 1cqmin)' }}
                      >
                        <Star
                          aria-hidden
                          className={
                            isFeatured
                              ? 'fill-amber-400 text-amber-500'
                              : 'text-slate-500'
                          }
                          style={{
                            width: 'min(18px, 4.6cqmin)',
                            height: 'min(18px, 4.6cqmin)',
                          }}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
      </div>
    </div>
  );

  const body =
    view === 'scale'
      ? scaleView()
      : view === 'terms'
        ? termsView()
        : view === 'questions'
          ? questionsView()
          : todayView();

  return (
    <WidgetLayout
      padding="p-0"
      header={header}
      contentClassName="flex-1 min-h-0"
      content={<div className="h-full w-full bg-transparent">{body}</div>}
    />
  );
};
