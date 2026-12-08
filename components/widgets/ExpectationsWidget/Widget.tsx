import React, { useState } from 'react';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import {
  WidgetData,
  ExpectationsConfig,
  ExpectationsGlobalConfig,
} from '@/types';
import {
  HelpCircle,
  Volume2,
  Users,
  ArrowLeft,
  MessagesSquare,
  CheckCircle2,
} from 'lucide-react';

// --- Constants & Data ---

import { WidgetLayout } from '../WidgetLayout';
import { getNamedLucideIcon } from '@/utils/lucideIconMap';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import {
  VOLUME_OPTIONS,
  GROUP_OPTIONS,
  INTERACTION_OPTIONS,
} from '@/config/expectationsData';
import { SectionLabel } from '@/components/common/SectionLabel';

// Shrinks a value so the whole word fits beside the icon on one line.
const valueFontSize = (label: string): string =>
  `min(32px, 10cqmin, calc((100cqw - 34cqmin - 4px) / ${(Math.max(label.length, 1) * 0.74).toFixed(2)}))`;

export const ExpectationsWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget, addWidget } = useDashboard();
  const { featurePermissions } = useAuth();
  const buildingId = useWidgetBuildingId(widget);
  const config = widget.config as ExpectationsConfig;
  const { voiceLevel = null, workMode = null, interactionMode = null } = config;

  // Get global expectations config
  const expectationsPermission = featurePermissions.find(
    (p) => p.widgetType === 'expectations'
  );
  const globalConfig = expectationsPermission?.config as
    ExpectationsGlobalConfig | undefined;

  // Get current building's config
  const buildingConfig = buildingId
    ? globalConfig?.buildings?.[buildingId]
    : undefined;

  // Compute active options based on overrides and category toggles
  const activeVolumeOptions =
    buildingConfig?.showVolume === false
      ? []
      : (VOLUME_OPTIONS.map((opt) => {
          const override = buildingConfig?.volumeOverrides?.[opt.id];
          if (override && override.enabled === false) return null;
          return {
            ...opt,
            label: override?.customLabel ?? opt.label,
            sub: override?.customSub ?? opt.sub,
          };
        }).filter(Boolean) as typeof VOLUME_OPTIONS);

  const activeGroupOptions =
    buildingConfig?.showGroup === false
      ? []
      : (GROUP_OPTIONS.map((opt) => {
          if (opt.id === null) return null;
          const override = buildingConfig?.groupOverrides?.[opt.id as string];
          if (override && override.enabled === false) return null;
          return {
            ...opt,
            label: override?.customLabel ?? opt.label,
          };
        }).filter(Boolean) as typeof GROUP_OPTIONS);

  const activeInteractionOptions =
    buildingConfig?.showInteraction === false
      ? []
      : (INTERACTION_OPTIONS.map((opt) => {
          if (opt.id === null) return null;
          const override =
            buildingConfig?.interactionOverrides?.[opt.id as string];
          if (override && override.enabled === false) return null;
          return {
            ...opt,
            label: override?.customLabel ?? opt.label,
          };
        }).filter(Boolean) as typeof INTERACTION_OPTIONS);

  const [activeCategory, setActiveCategory] = useState<
    'volume' | 'groups' | 'interaction' | null
  >(null);

  const updateConfig = (newConfig: Partial<ExpectationsConfig>) => {
    updateWidget(widget.id, {
      config: { ...config, ...newConfig },
    });
  };

  // --- Render Sub-views ---

  const renderSubViewHeader = (label: string) => (
    <div
      className="flex items-center shrink-0"
      style={{ padding: 'min(16px, 3cqmin)' }}
    >
      <button
        onClick={() => setActiveCategory(null)}
        {...tourAttr('expectations.back', widget.id, widget.type)}
        className="hover:bg-slate-100 rounded-lg"
        style={{
          padding: 'min(6px, 1.2cqmin)',
          marginRight: 'min(12px, 2cqmin)',
        }}
      >
        <ArrowLeft
          style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
        />
      </button>
      <h3
        className="font-black text-slate-800 uppercase tracking-tight"
        style={{
          fontSize: 'calc(min(24px, 8cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {label}
      </h3>
    </div>
  );

  const handleLaunchSticker = (icon: string, label: string, color: string) => {
    addWidget('sticker', {
      x: 100,
      y: 100,
      w: 150,
      h: 150,
      config: {
        icon,
        label,
        color,
        rotation: 0,
      },
    });
  };

  const getIcon = (iconName: string, fallback: React.ElementType) => {
    return getNamedLucideIcon(iconName, fallback);
  };

  const renderVolumeView = () => (
    <WidgetLayout
      padding="p-0"
      header={renderSubViewHeader('Volume Level')}
      contentClassName="flex-1 min-h-0 flex flex-col"
      content={
        <div
          className="flex-1 min-h-0 overflow-y-auto flex flex-col custom-scrollbar w-full animate-in slide-in-from-right duration-200"
          style={{ padding: 'min(16px, 3cqmin)', gap: 'min(8px, 1.5cqmin)' }}
        >
          {activeVolumeOptions.map((v) => {
            const Icon = getIcon(v.icon, HelpCircle);
            return (
              <button
                key={v.id}
                {...tourFieldAttr(
                  'expectations.volume-option',
                  'expectations',
                  String(v.id)
                )}
                onClick={() => {
                  updateConfig({
                    voiceLevel: voiceLevel === v.id ? null : v.id,
                  });
                  if (voiceLevel !== v.id) {
                    handleLaunchSticker(v.icon, v.label, v.bg.split('-')[1]);
                  }
                }}
                className={`flex-1 flex items-center rounded-2xl border-2 transition-all ${
                  voiceLevel === v.id
                    ? `${v.bg} border-current ${v.color} shadow-xs`
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                }`}
                style={{
                  gap: 'min(20px, 4cqmin)',
                  padding: 'min(12px, 2.5cqmin)',
                }}
              >
                <div
                  className={`rounded-2xl flex flex-col items-center justify-center shrink-0 shadow-xs border ${
                    voiceLevel === v.id
                      ? 'bg-white border-white/50'
                      : 'bg-slate-50 border-slate-100'
                  }`}
                  style={{
                    width: 'min(80px, 22cqmin)',
                    height: 'min(80px, 22cqmin)',
                    padding: 'min(8px, 2cqmin)',
                    gap: 'min(2px, 0.5cqmin)',
                  }}
                >
                  <Icon
                    style={{
                      width: 'min(44px, 11cqmin)',
                      height: 'min(44px, 11cqmin)',
                    }}
                    strokeWidth={2.5}
                    className={voiceLevel === v.id ? v.color : 'text-slate-600'}
                  />
                  <div className="flex flex-col items-center">
                    <div
                      className="font-black uppercase tracking-tight opacity-30 leading-none"
                      style={{
                        fontSize:
                          'calc(min(6px, 1.6cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      Level
                    </div>
                    <div
                      className="font-black leading-none"
                      style={{
                        fontSize:
                          'calc(min(12px, 3cqmin) * var(--widget-text-scale, 1))',
                      }}
                    >
                      {v.id}
                    </div>
                  </div>
                </div>
                <div className="text-left">
                  <div
                    className="font-black uppercase leading-tight"
                    style={{
                      fontSize:
                        'calc(min(24px, 8cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {v.label}
                  </div>
                  <div
                    className="font-bold opacity-60 uppercase"
                    style={{
                      fontSize:
                        'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {v.sub}
                  </div>
                </div>
                {voiceLevel === v.id && (
                  <CheckCircle2
                    className="ml-auto"
                    style={{
                      width: 'min(28px, 7cqmin)',
                      height: 'min(28px, 7cqmin)',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      }
    />
  );

  const renderGroupsView = () => (
    <WidgetLayout
      padding="p-0"
      header={renderSubViewHeader('Group Size')}
      contentClassName="flex-1 min-h-0 flex flex-col"
      content={
        <div
          className="flex-1 min-h-0 overflow-y-auto flex flex-col custom-scrollbar w-full animate-in slide-in-from-right duration-200"
          style={{ padding: 'min(16px, 3cqmin)', gap: 'min(12px, 2.5cqmin)' }}
        >
          {activeGroupOptions.map((g) => {
            const Icon = getIcon(g.icon, HelpCircle);
            return (
              <button
                key={g.id}
                {...tourFieldAttr(
                  'expectations.group-option',
                  'expectations',
                  g.id ?? 'none'
                )}
                onClick={() => {
                  updateConfig({ workMode: workMode === g.id ? null : g.id });
                  if (workMode !== g.id) {
                    handleLaunchSticker(g.icon, g.label, g.bg.split('-')[1]);
                  }
                }}
                className={`flex-1 flex items-center rounded-2xl border-2 transition-all ${
                  workMode === g.id
                    ? `${g.bg} border-current ${g.color} shadow-xs`
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                }`}
                style={{
                  gap: 'min(20px, 4cqmin)',
                  padding: 'min(16px, 3.5cqmin)',
                }}
              >
                <div
                  className={`rounded-2xl flex items-center justify-center shrink-0 shadow-xs border ${
                    workMode === g.id
                      ? 'bg-white border-white/50'
                      : 'bg-slate-50 border-slate-100'
                  }`}
                  style={{
                    width: 'min(72px, 18cqmin)',
                    height: 'min(72px, 18cqmin)',
                    padding: 'min(12px, 2.5cqmin)',
                  }}
                >
                  <Icon
                    style={{
                      width: 'min(44px, 11cqmin)',
                      height: 'min(44px, 11cqmin)',
                    }}
                    strokeWidth={2.5}
                    className={workMode === g.id ? g.color : 'text-slate-600'}
                  />
                </div>
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="black"
                  tracking="wide"
                  tone="inherit"
                  block={false}
                  style={{
                    fontSize:
                      'calc(min(24px, 8cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {g.label}
                </SectionLabel>
                {workMode === g.id && (
                  <CheckCircle2
                    className="ml-auto"
                    style={{
                      width: 'min(28px, 7cqmin)',
                      height: 'min(28px, 7cqmin)',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      }
    />
  );

  const renderInteractionView = () => (
    <WidgetLayout
      padding="p-0"
      header={renderSubViewHeader('Interaction')}
      contentClassName="flex-1 min-h-0 flex flex-col"
      content={
        <div
          className="flex-1 min-h-0 overflow-y-auto flex flex-col custom-scrollbar w-full animate-in slide-in-from-right duration-200"
          style={{ padding: 'min(16px, 3cqmin)', gap: 'min(12px, 2.5cqmin)' }}
        >
          {activeInteractionOptions.map((i) => {
            const Icon = getIcon(i.icon, HelpCircle);
            return (
              <button
                key={i.id}
                {...tourFieldAttr(
                  'expectations.interaction-option',
                  'expectations',
                  i.id ?? 'none'
                )}
                onClick={() => {
                  updateConfig({
                    interactionMode: interactionMode === i.id ? null : i.id,
                  });
                  if (interactionMode !== i.id) {
                    handleLaunchSticker(i.icon, i.label, i.bg.split('-')[1]);
                  }
                }}
                className={`flex-1 flex items-center rounded-2xl border-2 transition-all ${
                  interactionMode === i.id
                    ? `${i.bg} border-current ${i.color} shadow-xs`
                    : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'
                }`}
                style={{
                  gap: 'min(20px, 4cqmin)',
                  padding: 'min(16px, 3.5cqmin)',
                }}
              >
                <div
                  className={`rounded-2xl flex items-center justify-center shrink-0 shadow-xs border ${
                    interactionMode === i.id
                      ? 'bg-white border-white/50'
                      : 'bg-slate-50 border-slate-100'
                  }`}
                  style={{
                    width: 'min(72px, 18cqmin)',
                    height: 'min(72px, 18cqmin)',
                    padding: 'min(12px, 2.5cqmin)',
                  }}
                >
                  <Icon
                    style={{
                      width: 'min(44px, 11cqmin)',
                      height: 'min(44px, 11cqmin)',
                    }}
                    strokeWidth={2.5}
                    className={
                      interactionMode === i.id ? i.color : 'text-slate-600'
                    }
                  />
                </div>
                <SectionLabel
                  as="span"
                  size="inherit"
                  weight="black"
                  tracking="wide"
                  tone="inherit"
                  block={false}
                  style={{
                    fontSize:
                      'calc(min(24px, 8cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {i.label}
                </SectionLabel>
                {interactionMode === i.id && (
                  <CheckCircle2
                    className="ml-auto"
                    style={{
                      width: 'min(28px, 7cqmin)',
                      height: 'min(28px, 7cqmin)',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      }
    />
  );

  // --- Main Category Picker ---

  if (activeCategory === 'volume') return renderVolumeView();
  if (activeCategory === 'groups') return renderGroupsView();
  if (activeCategory === 'interaction') return renderInteractionView();

  const selectedVolume = activeVolumeOptions.find((v) => v.id === voiceLevel);
  const selectedGroup = activeGroupOptions.find((g) => g.id === workMode);
  const selectedInteraction = activeInteractionOptions.find(
    (i) => i.id === interactionMode
  );

  const showVolume = buildingConfig?.showVolume !== false;
  const showGroup = buildingConfig?.showGroup !== false;
  const showInteraction = buildingConfig?.showInteraction !== false;

  // If no categories are enabled, show an empty state
  if (!showVolume && !showGroup && !showInteraction) {
    return (
      <WidgetLayout
        padding="p-0"
        content={
          <SectionLabel
            as="div"
            size="inherit"
            tone="faint"
            block={false}
            className="h-full w-full flex items-center justify-center text-center"
            style={{
              fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(24px, 5cqmin)',
            }}
          >
            No expectation categories enabled for this building.
          </SectionLabel>
        }
      />
    );
  }

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className="h-full w-full bg-transparent overflow-y-auto no-scrollbar animate-in fade-in duration-200 flex flex-col"
          style={{
            padding: 'min(16px, 3cqmin)',
            gap: 'min(16px, 3cqmin)',
          }}
        >
          {showVolume && (
            <button
              onClick={() => setActiveCategory('volume')}
              {...tourAttr('expectations.volume', widget.id, widget.type)}
              className={`flex-1 min-h-0 flex items-center rounded-2xl border-2 transition-all group ${
                selectedVolume
                  ? `${selectedVolume.bg} border-current ${selectedVolume.color} shadow-xs`
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 shadow-xs'
              }`}
              style={{
                gap: 'min(20px, 4cqmin)',
                padding: 'min(20px, 3cqmin)',
                minHeight: '32px',
              }}
            >
              <div
                className={`rounded-2xl transition-all shadow-xs border relative overflow-hidden ${
                  selectedVolume
                    ? 'bg-white border-white/50'
                    : 'bg-slate-50 border-slate-100'
                }`}
                style={{
                  width: 'min(88px, 18cqmin)',
                  height: 'min(88px, 18cqmin)',
                  padding: 'min(8px, 2cqmin)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 'min(2px, 0.5cqmin)',
                }}
              >
                {selectedVolume ? (
                  <>
                    {(() => {
                      const Icon = getIcon(selectedVolume.icon, Volume2);
                      return (
                        <Icon
                          style={{
                            width: 'min(48px, 11cqmin)',
                            height: 'min(48px, 11cqmin)',
                          }}
                          strokeWidth={2.5}
                          className={selectedVolume.color}
                        />
                      );
                    })()}
                    <div className="flex flex-col items-center">
                      <div
                        className="font-black uppercase tracking-tight opacity-30 leading-none"
                        style={{
                          fontSize:
                            'calc(min(8px, 2.2cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        Level
                      </div>
                      <div
                        className="font-black leading-none"
                        style={{
                          fontSize:
                            'calc(min(14px, 3.8cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        {selectedVolume.id}
                      </div>
                    </div>
                  </>
                ) : (
                  <Volume2
                    style={{ width: '70%', height: '70%' }}
                    strokeWidth={2.5}
                  />
                )}
              </div>
              <div className="text-left flex-1 min-w-0">
                <div
                  className="font-black uppercase text-slate-400 leading-none truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 5.5cqmin) * var(--widget-text-scale, 1))',
                    marginBottom: 'min(4px, 1cqmin)',
                  }}
                >
                  Volume
                </div>
                <div
                  className="font-black uppercase tracking-tight leading-tight truncate"
                  style={{
                    fontSize: valueFontSize(
                      selectedVolume ? selectedVolume.label : 'Not Set'
                    ),
                  }}
                >
                  {selectedVolume ? selectedVolume.label : 'Not Set'}
                </div>
              </div>
            </button>
          )}

          {showGroup && (
            <button
              onClick={() => setActiveCategory('groups')}
              {...tourAttr('expectations.groups', widget.id, widget.type)}
              className={`flex-1 min-h-0 flex items-center rounded-2xl border-2 transition-all group ${
                selectedGroup
                  ? `${selectedGroup.bg} border-current ${selectedGroup.color} shadow-xs`
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 shadow-xs'
              }`}
              style={{
                gap: 'min(20px, 4cqmin)',
                padding: 'min(20px, 3cqmin)',
                minHeight: '32px',
              }}
            >
              <div
                className={`rounded-2xl transition-all shadow-xs border relative overflow-hidden ${
                  selectedGroup
                    ? 'bg-white border-white/50'
                    : 'bg-slate-50 border-slate-100'
                }`}
                style={{
                  width: 'min(72px, 18cqmin)',
                  height: 'min(72px, 18cqmin)',
                  padding: 'min(12px, 2.5cqmin)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {selectedGroup ? (
                  <>
                    {(() => {
                      const Icon = getIcon(selectedGroup.icon, Users);
                      return (
                        <Icon
                          style={{ width: '80%', height: '80%' }}
                          strokeWidth={2.5}
                          className={selectedGroup.color}
                        />
                      );
                    })()}
                  </>
                ) : (
                  <Users
                    style={{ width: '100%', height: '100%' }}
                    strokeWidth={2.5}
                  />
                )}
              </div>
              <div className="text-left flex-1 min-w-0">
                <div
                  className="font-black uppercase text-slate-400 leading-none truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 5.5cqmin) * var(--widget-text-scale, 1))',
                    marginBottom: 'min(4px, 1cqmin)',
                  }}
                >
                  Group Size
                </div>
                <div
                  className="font-black uppercase tracking-tight leading-tight truncate"
                  style={{
                    fontSize: valueFontSize(
                      selectedGroup ? selectedGroup.label : 'Not Set'
                    ),
                  }}
                >
                  {selectedGroup ? selectedGroup.label : 'Not Set'}
                </div>
              </div>
            </button>
          )}

          {showInteraction && (
            <button
              onClick={() => setActiveCategory('interaction')}
              {...tourAttr('expectations.interaction', widget.id, widget.type)}
              className={`flex-1 min-h-0 flex items-center rounded-2xl border-2 transition-all group ${
                selectedInteraction
                  ? `${selectedInteraction.bg} border-current ${selectedInteraction.color} shadow-xs`
                  : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 shadow-xs'
              }`}
              style={{
                gap: 'min(20px, 4cqmin)',
                padding: 'min(20px, 3cqmin)',
                minHeight: '32px',
              }}
            >
              <div
                className={`rounded-2xl transition-all shadow-xs border relative overflow-hidden ${
                  selectedInteraction
                    ? 'bg-white border-white/50'
                    : 'bg-slate-50 border-slate-100'
                }`}
                style={{
                  width: 'min(72px, 18cqmin)',
                  height: 'min(72px, 18cqmin)',
                  padding: 'min(12px, 2.5cqmin)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {selectedInteraction ? (
                  <>
                    {(() => {
                      const Icon = getIcon(
                        selectedInteraction.icon,
                        MessagesSquare
                      );
                      return (
                        <Icon
                          style={{ width: '80%', height: '80%' }}
                          strokeWidth={2.5}
                          className={selectedInteraction.color}
                        />
                      );
                    })()}
                  </>
                ) : (
                  <MessagesSquare
                    style={{ width: '100%', height: '100%' }}
                    strokeWidth={2.5}
                  />
                )}
              </div>
              <div className="text-left flex-1 min-w-0">
                <div
                  className="font-black uppercase text-slate-400 leading-none truncate"
                  style={{
                    fontSize:
                      'calc(min(16px, 5.5cqmin) * var(--widget-text-scale, 1))',
                    marginBottom: 'min(4px, 1cqmin)',
                  }}
                >
                  Interaction
                </div>
                <div
                  className="font-black uppercase tracking-tight leading-tight truncate"
                  style={{
                    fontSize: valueFontSize(
                      selectedInteraction
                        ? selectedInteraction.label
                        : 'Not Set'
                    ),
                  }}
                >
                  {selectedInteraction ? selectedInteraction.label : 'Not Set'}
                </div>
              </div>
            </button>
          )}
        </div>
      }
    />
  );
};
