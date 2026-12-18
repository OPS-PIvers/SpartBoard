import React from 'react';
import { ImagePlus } from 'lucide-react';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { useStorage } from '@/hooks/useStorage';

interface Props {
  stemId: string;
  imageUrl: string | undefined;
  onPick: (url: string) => void;
}

export const TalkingToolStemPicture: React.FC<Props> = ({
  stemId,
  imageUrl,
  onPick,
}) => {
  const { uploadAdminWorkSymbol } = useStorage();
  return (
    <ImagePicker
      layout="button"
      label="Choose a picture for this stem"
      tourScope={{ type: 'talking-tool', field: `stem-image-${stemId}` }}
      upload={(file) => uploadAdminWorkSymbol(file)}
      onChange={onPick}
      buttonClassName="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-400 hover:border-brand-blue-light"
      buttonContent={() =>
        imageUrl ? (
          <img src={imageUrl} alt="" className="h-full w-full object-contain" />
        ) : (
          <ImagePlus className="w-4 h-4" aria-hidden="true" />
        )
      }
    />
  );
};
