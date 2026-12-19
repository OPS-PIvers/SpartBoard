import { STANDARD_COLORS } from '@/config/colors';

export const DRAWING_DEFAULTS = {
  WIDTH: 4,
  ACTIVE_TOOL: 'pen' as const,
  ERASER_MODE: 'stroke' as const,
  SHAPE_FILL: false,
  TEXT_FONT_FAMILY: 'Lexend, sans-serif',
  TEXT_FONT_SIZE_PX: 24,
  TEXT_COLOR: STANDARD_COLORS.slate,
  TEXT_PLACEHOLDER_W: 200,
  TEXT_PLACEHOLDER_H: 48,
  BACKGROUND: 'blank' as const,
};
