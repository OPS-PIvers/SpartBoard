import { isImeComposing } from '@/utils/imeComposing';
import React, { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AI_PROMPT_TEXTAREA_CLASS } from '@/components/common/aiPanelStyles';
import { GlassCard } from '@/components/common/GlassCard';
import { Modal } from '@/components/common/Modal';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import {
  generateDashboardLayout,
  buildPromptWithFileContext,
} from '@/utils/ai';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import { DriveFileAttachment } from '@/components/common/DriveFileAttachment';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface MagicLayoutModalProps {
  onClose: () => void;
}

export const MagicLayoutModal: React.FC<MagicLayoutModalProps> = ({
  onClose,
}) => {
  const outward = useViewAsOutward();
  const { addWidgets, addToast } = useDashboard();
  const { canAccessFeature, canAccessWidget } = useAuth();
  const [description, setDescription] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const inFlight = useRef(false);
  const [fileContext, setFileContext] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);

  const handleClose = () => {
    if (!isGenerating) onClose();
  };

  const handleGenerate = async () => {
    if (!description.trim() || outward.locked || inFlight.current) return;
    inFlight.current = true;
    setIsGenerating(true);
    try {
      if (outward.active && !(await outward.confirm('Generate with AI'))) {
        return;
      }
      const fullDescription = buildPromptWithFileContext(
        description,
        fileContext,
        fileName
      );
      const widgets = await generateDashboardLayout(fullDescription, {
        screen: { w: window.innerWidth, h: window.innerHeight },
        canUseWidget: canAccessWidget,
      });
      addWidgets(widgets);
      addToast('Layout generated!', 'success');
      onClose();
    } catch (error) {
      console.error(error);
      addToast(
        error instanceof Error ? error.message : 'Failed to generate layout',
        'error'
      );
    } finally {
      inFlight.current = false;
      setIsGenerating(false);
    }
  };

  return (
    <Modal
      isOpen={true}
      onClose={handleClose}
      variant="bare"
      zIndex="z-critical"
    >
      <GlassCard className="w-full max-w-lg p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <SectionLabel as="h3" size="sm" weight="black" tone="ink" space="xl">
          Layout Generator
        </SectionLabel>

        <textarea
          {...tourAttr('dock.magic-layout-input')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          autoFocus
          placeholder="e.g., Math rotations with 4 groups, a 15-minute timer, and a noise meter."
          className={`${AI_PROMPT_TEXTAREA_CLASS} mb-4`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) {
              e.preventDefault();
              void handleGenerate();
            }
          }}
        />

        {canAccessFeature('ai-file-context') && (
          <DriveFileAttachment
            onFileContent={(content, name) => {
              setFileContext(content);
              setFileName(name);
            }}
            disabled={isGenerating}
            className="mb-4"
            anchor={tourAttr('dock.magic-layout-attach')}
          />
        )}

        <div className="mb-6">
          <SettingsLabel as="span" id="magic-layout-suggestions-label">
            Try these
          </SettingsLabel>
          <div
            role="group"
            aria-labelledby="magic-layout-suggestions-label"
            className="flex flex-col items-start"
          >
            {[
              'Small group rotations with a timer',
              'Morning meeting with weather and calendar',
              'Math lesson with a poll and scratchpad',
            ].map((suggestion, index) => (
              <button
                key={suggestion}
                {...tourFieldAttr(
                  'dock.magic-layout-suggestion',
                  'magic',
                  String(index)
                )}
                onClick={() => setDescription(suggestion)}
                className="py-1 text-left text-sm text-slate-600 hover:text-brand-blue-primary transition-colors"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-3">
          <button
            onClick={handleClose}
            {...tourAttr('dock.magic-layout-cancel')}
            className="flex-1 py-3 text-xs font-black uppercase tracking-widest text-slate-500 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors"
            disabled={isGenerating}
          >
            Cancel
          </button>
          <button
            onClick={handleGenerate}
            {...tourAttr('dock.magic-layout-apply')}
            disabled={isGenerating || !description.trim() || outward.locked}
            title={outward.lockedTitle}
            className="flex-2 py-3 text-xs font-black uppercase tracking-widest text-white bg-brand-blue-primary hover:bg-brand-blue-dark rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generating...</span>
              </>
            ) : (
              <span>Draft with AI</span>
            )}
          </button>
        </div>
      </GlassCard>
    </Modal>
  );
};
