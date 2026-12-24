import { TOOLS } from '@/config/tools';
import { WidgetType, InternalToolType } from '@/types';
import type { tourAttr } from '@/config/tourAnchors';
import { Tooltip } from '@/components/common/Tooltip';

interface QuickAccessButtonProps {
  type: WidgetType | InternalToolType;
  onClick: () => void;
  anchor?: ReturnType<typeof tourAttr>;
}

export const QuickAccessButton = ({
  type,
  onClick,
  anchor,
}: QuickAccessButtonProps) => {
  const tool = TOOLS.find((t) => t.type === type);
  if (!tool) return null;

  return (
    <Tooltip text={tool.label} side="top" look="caps">
      <button
        aria-label={tool.label}
        onClick={onClick}
        {...anchor}
        className={`w-12 h-12 flex items-center justify-center ${tool.color} text-white rounded-full shadow-lg hover:scale-110 active:scale-95 transition ring-2 ring-white/20`}
      >
        <tool.icon className="w-6 h-6" />
      </button>
    </Tooltip>
  );
};
