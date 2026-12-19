import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { Music2 } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Modal } from '@/components/common/Modal';
import { setSpotifyPremiumNoticeDismissed } from '@/utils/spotifyPremiumNotice';
import { Checkbox } from '@/components/common/Checkbox';

interface Props {
  uid: string;
  onContinue: () => void;
  onCancel: () => void;
}

export const SpotifyPremiumDialog: React.FC<Props> = ({
  uid,
  onContinue,
  onCancel,
}) => {
  const [dontShow, setDontShow] = useState(false);

  const handleContinue = () => {
    if (dontShow) setSpotifyPremiumNoticeDismissed(uid);
    onContinue();
  };

  const customHeader = (
    <div className="flex items-center gap-2.5 px-6 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
      <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
        <Music2 className="w-5 h-5 text-green-700" />
      </div>
      <h3 id="spotify-premium-title" className="text-lg font-bold text-white">
        Spotify Premium required
      </h3>
    </div>
  );

  const footer = (
    <div className="flex items-center justify-end gap-2">
      <Button
        type="button"
        {...tourAttr('music.spotify-premium-cancel')}
        onClick={onCancel}
        variant="quiet"
        textCase="sentence"
      >
        Cancel
      </Button>
      <button
        type="button"
        {...tourAttr('music.spotify-premium-continue')}
        onClick={handleContinue}
        className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-green-600 hover:bg-green-700 transition"
      >
        Got it, continue
      </button>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={onCancel}
      maxWidth="max-w-md"
      zIndex="z-dialog"
      ariaLabelledby="spotify-premium-title"
      customHeader={customHeader}
      contentClassName="px-0 pb-0"
      footer={footer}
      footerClassName="px-6 py-4"
    >
      <div className="px-6 py-4 space-y-3 text-sm text-slate-700">
        <p>
          Using your personal Spotify account for full playback in the Music
          widget requires an active{' '}
          <span className="font-semibold">Spotify Premium</span> subscription.
        </p>
        <p className="text-slate-600">
          If you connect a free Spotify account, the widget will fall back to
          the standard Spotify embed (which limits free accounts to 30-second
          previews). You can disconnect at any time and return to the curated
          stations.
        </p>
      </div>

      <label className="flex items-center gap-2 px-6 py-3 border-t border-slate-100 cursor-pointer select-none">
        <Checkbox
          anchor={tourAttr('music.spotify-premium-dont-show')}
          checked={dontShow}
          onChange={(checked) => setDontShow(checked)}
          className="text-green-600"
        />
        <span className="text-sm text-slate-700">
          Don&apos;t show this again
        </span>
      </label>
    </Modal>
  );
};
