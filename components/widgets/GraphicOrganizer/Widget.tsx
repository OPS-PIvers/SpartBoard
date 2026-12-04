import React, { useRef, useEffect } from 'react';
import {
  WidgetData,
  GraphicOrganizerConfig,
  GraphicOrganizerTemplate,
} from '@/types';
import { WidgetLayout } from '@/components/widgets/WidgetLayout';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
} from '@/context/dashboardCanvasStore';
import { useAuth } from '@/context/useAuth';
import { useWidgetBuildingId } from '@/hooks/useWidgetBuildingId';
import { getFontClass, hexToRgba } from '@/utils/styles';

// Floors body text at 9px so tiny cards stay legible.
const BODY_FONT = 'max(9px, min(14px, 5.5cqmin))';

export const EditableNode: React.FC<{
  id: string;
  initialText: string;
  onUpdate: (id: string, text: string) => void;
  className?: string;
  style?: React.CSSProperties;
  placeholder?: string;
}> = ({ id, initialText, onUpdate, className, style, placeholder }) => {
  const contentEditableRef = useRef<HTMLDivElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onUpdateRef = useRef(onUpdate);
  // Disable contentEditable for substitute / view-only boards so subs can
  // see the teacher's diagram but cannot retype or delete cell text.
  const isActiveBoardReadOnly = useIsActiveBoardReadOnly();

  // eslint-disable-next-line react-hooks/refs -- intentional render-body ref sync (CLAUDE.md pattern)
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (
      contentEditableRef.current &&
      contentEditableRef.current.innerText !== initialText &&
      document.activeElement !== contentEditableRef.current
    ) {
      contentEditableRef.current.innerText = initialText;
    }
  }, [initialText]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, []);

  const triggerUpdate = () => {
    if (contentEditableRef.current && onUpdateRef.current) {
      onUpdateRef.current(id, contentEditableRef.current.innerText);
    }
  };

  const handleInput = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      triggerUpdate();
    }, 500);
  };

  const handleBlur = () => {
    if (timeoutRef.current) {
      // Pending debounce — cancel it and flush immediately.
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      triggerUpdate();
    }
    // If no pending timeout the debounce already fired; nothing more to do.
  };

  return (
    <div
      ref={contentEditableRef}
      contentEditable={!isActiveBoardReadOnly}
      suppressContentEditableWarning
      onInput={handleInput}
      onBlur={handleBlur}
      className={`outline-hidden overflow-y-auto min-h-0 whitespace-pre-wrap wrap-break-word empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400 ${className ?? ''}`}
      style={{ minHeight: 'min(50px, 10cqmin)', ...style }}
      data-placeholder={placeholder}
    />
  );
};

export const GraphicOrganizerWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget } = useDashboardActions();
  const globalStyle = useGlobalStyle();
  const { featurePermissions } = useAuth();
  const buildingId = useWidgetBuildingId(widget) ?? 'global';
  const config = widget.config as GraphicOrganizerConfig;
  const featureObj = featurePermissions?.find(
    (p) => p.widgetType === 'graphic-organizer'
  );

  const featureConfig = featureObj?.config ?? {};
  const buildingsConfig = (featureConfig.buildings ?? {}) as Record<
    string,
    { templates?: GraphicOrganizerTemplate[] }
  >;
  const buildingConfig = buildingsConfig[buildingId] ?? { templates: [] };
  const customTemplates: GraphicOrganizerTemplate[] =
    buildingConfig.templates ?? [];

  const selectedTemplate = customTemplates.find(
    (t) => t.id === config.templateType
  );
  const layout = selectedTemplate
    ? selectedTemplate.layout
    : config.templateType;

  const templateFontFamily = selectedTemplate?.fontFamily;
  const currentFontFamily = config.fontFamily ?? templateFontFamily ?? 'global';
  const fontClass = getFontClass(currentFontFamily, globalStyle.fontFamily);
  const nodes = config.nodes ?? {};
  const cardColor = config.cardColor ?? '#ffffff';
  const cardOpacity = config.cardOpacity ?? 1;
  const cellBg = hexToRgba(cardColor, cardOpacity);

  const handleUpdate = (id: string, text: string) => {
    updateWidget(widget.id, {
      config: {
        ...config,
        nodes: {
          ...nodes,
          [id]: { id, text },
        },
      },
    });
  };

  const renderFrayer = () => (
    <div
      className="grid grid-cols-2 grid-rows-2 h-full relative"
      style={{
        gap: 'min(8px, 1.5cqmin)',
        padding: 'min(8px, 1.5cqmin)',
      }}
    >
      <div
        className="border-2 border-slate-300 rounded-sm relative"
        style={{ backgroundColor: cellBg, padding: 'min(16px, 3cqmin)' }}
      >
        <div
          className="absolute font-bold text-slate-500 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
          style={{
            top: 'min(8px, 1.5cqmin)',
            left: 'min(8px, 1.5cqmin)',
            fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {selectedTemplate?.defaultNodes?.topLeft ?? 'Definition'}
        </div>
        <EditableNode
          id="top-left"
          initialText={nodes['top-left']?.text ?? ''}
          onUpdate={handleUpdate}
          className="h-full"
          style={{
            marginTop: 'min(16px, 3cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={`Type ${selectedTemplate?.defaultNodes?.topLeft ?? 'definition'}...`}
        />
      </div>
      <div
        className="border-2 border-slate-300 rounded-sm relative"
        style={{ backgroundColor: cellBg, padding: 'min(16px, 3cqmin)' }}
      >
        <div
          className="absolute font-bold text-slate-500 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
          style={{
            top: 'min(8px, 1.5cqmin)',
            left: 'min(8px, 1.5cqmin)',
            fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {selectedTemplate?.defaultNodes?.topRight ?? 'Characteristics'}
        </div>
        <EditableNode
          id="top-right"
          initialText={nodes['top-right']?.text ?? ''}
          onUpdate={handleUpdate}
          className="h-full"
          style={{
            marginTop: 'min(16px, 3cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={`Type ${selectedTemplate?.defaultNodes?.topRight ?? 'characteristics'}...`}
        />
      </div>
      <div
        className="border-2 border-slate-300 rounded-sm relative"
        style={{ backgroundColor: cellBg, padding: 'min(16px, 3cqmin)' }}
      >
        <div
          className="absolute font-bold text-slate-500 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
          style={{
            top: 'min(8px, 1.5cqmin)',
            left: 'min(8px, 1.5cqmin)',
            fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {selectedTemplate?.defaultNodes?.bottomLeft ?? 'Examples'}
        </div>
        <EditableNode
          id="bottom-left"
          initialText={nodes['bottom-left']?.text ?? ''}
          onUpdate={handleUpdate}
          className="h-full"
          style={{
            marginTop: 'min(16px, 3cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={`Type ${selectedTemplate?.defaultNodes?.bottomLeft ?? 'examples'}...`}
        />
      </div>
      <div
        className="border-2 border-slate-300 rounded-sm relative"
        style={{ backgroundColor: cellBg, padding: 'min(16px, 3cqmin)' }}
      >
        <div
          className="absolute font-bold text-slate-500 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
          style={{
            top: 'min(8px, 1.5cqmin)',
            left: 'min(8px, 1.5cqmin)',
            fontSize: 'calc(min(11px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {selectedTemplate?.defaultNodes?.bottomRight ?? 'Non-Examples'}
        </div>
        <EditableNode
          id="bottom-right"
          initialText={nodes['bottom-right']?.text ?? ''}
          onUpdate={handleUpdate}
          className="h-full"
          style={{
            marginTop: 'min(16px, 3cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={`Type ${selectedTemplate?.defaultNodes?.bottomRight ?? 'non-examples'}...`}
        />
      </div>
      <div
        className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-indigo-100 border-4 border-indigo-300 rounded-full flex items-center justify-center shadow-lg text-center z-10 [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
        style={{
          width: 'min(128px, 22cqmin)',
          height: 'min(128px, 22cqmin)',
          padding: 'min(16px, 3cqmin)',
        }}
      >
        <EditableNode
          id="center"
          initialText={nodes['center']?.text ?? ''}
          onUpdate={handleUpdate}
          className="w-full text-center font-bold text-indigo-900"
          style={{
            fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
          }}
          placeholder={selectedTemplate?.defaultNodes?.center ?? 'Topic'}
        />
      </div>
    </div>
  );

  const renderTChart = () => (
    <div
      className="grid grid-cols-2 h-full gap-0 relative"
      style={{ backgroundColor: cellBg, padding: 'min(16px, 3cqmin)' }}
    >
      <div
        className="border-r-4 border-slate-400"
        style={{ padding: 'min(16px, 3cqmin)' }}
      >
        <EditableNode
          id="left-header"
          initialText={nodes['left-header']?.text ?? ''}
          onUpdate={handleUpdate}
          className="font-bold text-center border-b-4 border-slate-400"
          style={{
            fontSize: 'calc(min(20px, 7cqmin) * var(--widget-text-scale, 1))',
            paddingBottom: 'min(8px, 1.5cqmin)',
            marginBottom: 'min(16px, 3cqmin)',
          }}
          placeholder={selectedTemplate?.defaultNodes?.leftHeader ?? 'Pros'}
        />
        <EditableNode
          id="left"
          initialText={nodes['left']?.text ?? ''}
          onUpdate={handleUpdate}
          className="h-full"
          style={{
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={
            selectedTemplate?.defaultNodes?.leftContent ?? '- Item 1\n- Item 2'
          }
        />
      </div>
      <div style={{ padding: 'min(16px, 3cqmin)' }}>
        <EditableNode
          id="right-header"
          initialText={nodes['right-header']?.text ?? ''}
          onUpdate={handleUpdate}
          className="font-bold text-center border-b-4 border-slate-400"
          style={{
            fontSize: 'calc(min(20px, 7cqmin) * var(--widget-text-scale, 1))',
            paddingBottom: 'min(8px, 1.5cqmin)',
            marginBottom: 'min(16px, 3cqmin)',
          }}
          placeholder={selectedTemplate?.defaultNodes?.rightHeader ?? 'Cons'}
        />
        <EditableNode
          id="right"
          initialText={nodes['right']?.text ?? ''}
          onUpdate={handleUpdate}
          className="h-full"
          style={{
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={
            selectedTemplate?.defaultNodes?.rightContent ?? '- Item 1\n- Item 2'
          }
        />
      </div>
    </div>
  );

  const renderVenn = () => (
    <div
      className="flex h-full items-center justify-center relative overflow-hidden"
      style={{ backgroundColor: cellBg, padding: 'min(16px, 3cqmin)' }}
    >
      <div className="absolute w-[60%] h-[80%] left-[10%] border-4 border-blue-400 rounded-full opacity-30 bg-blue-100" />
      <div className="absolute w-[60%] h-[80%] right-[10%] border-4 border-green-400 rounded-full opacity-30 bg-green-100" />

      <div className="flex w-full h-[60%] z-10 text-center">
        <div
          className="w-[35%] flex flex-col justify-center"
          style={{ padding: 'min(16px, 3cqmin)' }}
        >
          <EditableNode
            id="left-header"
            initialText={nodes['left-header']?.text ?? ''}
            onUpdate={handleUpdate}
            className="font-bold text-blue-800"
            style={{ marginBottom: 'min(8px, 1.5cqmin)' }}
            placeholder={
              selectedTemplate?.defaultNodes?.leftCircle ?? 'Topic A'
            }
          />
          <EditableNode
            id="left"
            initialText={nodes['left']?.text ?? ''}
            onUpdate={handleUpdate}
            style={{
              fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
            }}
            placeholder="Unique to A"
          />
        </div>
        <div
          className="w-[30%] flex flex-col justify-center border-x-2 border-dashed border-slate-300"
          style={{ padding: 'min(16px, 3cqmin)' }}
        >
          <EditableNode
            id="center-header"
            initialText={nodes['center-header']?.text ?? ''}
            onUpdate={handleUpdate}
            className="font-bold text-indigo-800"
            style={{ marginBottom: 'min(8px, 1.5cqmin)' }}
            placeholder={selectedTemplate?.defaultNodes?.intersection ?? 'Both'}
          />
          <EditableNode
            id="center"
            initialText={nodes['center']?.text ?? ''}
            onUpdate={handleUpdate}
            style={{
              fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
            }}
            placeholder="Shared"
          />
        </div>
        <div
          className="w-[35%] flex flex-col justify-center"
          style={{ padding: 'min(16px, 3cqmin)' }}
        >
          <EditableNode
            id="right-header"
            initialText={nodes['right-header']?.text ?? ''}
            onUpdate={handleUpdate}
            className="font-bold text-green-800"
            style={{ marginBottom: 'min(8px, 1.5cqmin)' }}
            placeholder={
              selectedTemplate?.defaultNodes?.rightCircle ?? 'Topic B'
            }
          />
          <EditableNode
            id="right"
            initialText={nodes['right']?.text ?? ''}
            onUpdate={handleUpdate}
            style={{
              fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
            }}
            placeholder="Unique to B"
          />
        </div>
      </div>
    </div>
  );

  const renderKWL = () => (
    <div
      className="grid grid-cols-3 grid-rows-1 h-full gap-0"
      style={{ backgroundColor: cellBg }}
    >
      <div className="border-r-2 border-slate-300 flex flex-col h-full min-h-0">
        <div
          className="bg-blue-100 text-center border-b-2 border-slate-300"
          style={{ padding: 'min(12px, 2.5cqmin)' }}
        >
          <div
            className="font-black text-blue-800"
            style={{
              fontSize:
                'calc(min(30px, 12cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            K
          </div>
          <div
            className="font-bold text-blue-600 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
            style={{
              fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
            }}
          >
            {selectedTemplate?.defaultNodes?.k ?? 'What I Know'}
          </div>
        </div>
        <EditableNode
          id="know"
          initialText={nodes['know']?.text ?? ''}
          onUpdate={handleUpdate}
          className="grow h-full"
          style={{
            padding: 'min(16px, 3cqmin)',
            paddingBottom: 'clamp(12px, 3cqmin, 16px)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder="Type here..."
        />
      </div>
      <div className="border-r-2 border-slate-300 flex flex-col h-full min-h-0">
        <div
          className="bg-amber-100 text-center border-b-2 border-slate-300"
          style={{ padding: 'min(12px, 2.5cqmin)' }}
        >
          <div
            className="font-black text-amber-800"
            style={{
              fontSize:
                'calc(min(30px, 12cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            W
          </div>
          <div
            className="font-bold text-amber-600 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
            style={{
              fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
            }}
          >
            {selectedTemplate?.defaultNodes?.w ?? 'What I Wonder'}
          </div>
        </div>
        <EditableNode
          id="wonder"
          initialText={nodes['wonder']?.text ?? ''}
          onUpdate={handleUpdate}
          className="grow h-full"
          style={{
            padding: 'min(16px, 3cqmin)',
            paddingBottom: 'clamp(12px, 3cqmin, 16px)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder="Type here..."
        />
      </div>
      <div className="flex flex-col h-full min-h-0">
        <div
          className="bg-green-100 text-center border-b-2 border-slate-300"
          style={{ padding: 'min(12px, 2.5cqmin)' }}
        >
          <div
            className="font-black text-green-800"
            style={{
              fontSize:
                'calc(min(30px, 12cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            L
          </div>
          <div
            className="font-bold text-green-600 uppercase [@container_(max-width:219px)_or_(max-height:199px)]:hidden"
            style={{
              fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
            }}
          >
            {selectedTemplate?.defaultNodes?.l ?? 'What I Learned'}
          </div>
        </div>
        <EditableNode
          id="learn"
          initialText={nodes['learn']?.text ?? ''}
          onUpdate={handleUpdate}
          className="grow h-full"
          style={{
            padding: 'min(16px, 3cqmin)',
            paddingBottom: 'clamp(12px, 3cqmin, 16px)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder="Type here..."
        />
      </div>
    </div>
  );

  const renderCauseEffect = () => (
    <div
      className="flex items-center justify-center h-full"
      style={{
        backgroundColor: cellBg,
        padding: 'min(24px, 4.5cqmin)',
        gap: 'min(16px, 3cqmin)',
      }}
    >
      <div className="flex-1 border-2 border-rose-300 rounded-lg shadow-xs h-full flex flex-col">
        <div
          className="bg-rose-100 text-center rounded-t-md border-b-2 border-rose-300 font-bold text-rose-800 uppercase tracking-wider"
          style={{
            padding: 'min(8px, 1.5cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
        >
          Cause
        </div>
        <EditableNode
          id="cause"
          initialText={nodes['cause']?.text ?? ''}
          onUpdate={handleUpdate}
          className="grow"
          style={{
            padding: 'min(16px, 3cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={
            selectedTemplate?.defaultNodes?.cause1 ?? 'Why it happened...'
          }
        />
      </div>

      <div className="text-slate-400 shrink-0">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            width: 'min(48px, 10cqmin)',
            height: 'min(48px, 10cqmin)',
          }}
        >
          <path d="m9 18 6-6-6-6" />
        </svg>
      </div>

      <div className="flex-1 border-2 border-emerald-300 rounded-lg shadow-xs h-full flex flex-col">
        <div
          className="bg-emerald-100 text-center rounded-t-md border-b-2 border-emerald-300 font-bold text-emerald-800 uppercase tracking-wider"
          style={{
            padding: 'min(8px, 1.5cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
        >
          Effect
        </div>
        <EditableNode
          id="effect"
          initialText={nodes['effect']?.text ?? ''}
          onUpdate={handleUpdate}
          className="grow"
          style={{
            padding: 'min(16px, 3cqmin)',
            fontSize: `calc(${BODY_FONT} * var(--widget-text-scale, 1))`,
          }}
          placeholder={
            selectedTemplate?.defaultNodes?.effect ?? 'What happened...'
          }
        />
      </div>
    </div>
  );

  const renderContent = () => {
    switch (layout) {
      case 'frayer':
        return renderFrayer();
      case 't-chart':
        return renderTChart();
      case 'venn':
        return renderVenn();
      case 'kwl':
        return renderKWL();
      case 'cause-effect':
        return renderCauseEffect();
      default:
        return renderFrayer();
    }
  };

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div
          className={`h-full w-full overflow-hidden text-slate-800 flex flex-col ${fontClass}`}
        >
          {renderContent()}
        </div>
      }
    />
  );
};
