import { usePublicWidgetUrl } from '@/hooks/usePublicWidgetUrl';

export const useBlendingBoardConfig = () => {
  const { url, isLoading } = usePublicWidgetUrl(
    'blending-board',
    'Blending Board'
  );
  return { url: url.trim(), isLoading };
};
