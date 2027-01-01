export const widgetPermissionType = <T extends string>(
  widgetType: T
): T | 'ai-responsible-use' =>
  widgetType === 'ai-responsible-use-card' ? 'ai-responsible-use' : widgetType;
