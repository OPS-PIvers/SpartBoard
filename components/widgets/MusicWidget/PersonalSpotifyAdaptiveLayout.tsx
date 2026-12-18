import React, { useState } from 'react';
import { useSpotifyLibrary } from '@/hooks/useSpotifyLibrary';
import { useSpotifySearch } from '@/hooks/useSpotifySearch';
import { SpotifyResultRow } from './SpotifyResultRow';
import {
  PersonalSpotifyNowPlayingTab,
  PersonalSpotifyNowPlayingProps,
} from './PersonalSpotifyNowPlayingTab';
import { PersonalSpotifyMinimalView } from './PersonalSpotifyMinimalView';
import { PersonalSpotifyCompactBar } from './PersonalSpotifyCompactBar';
import {
  PersonalSpotifyDefaultTabBar,
  DefaultTabView,
} from './PersonalSpotifyDefaultTabBar';
import {
  SpotifyRowSkeleton,
  SpotifyReconnectBanner,
} from './PersonalSpotifyListState';
import type { SpotifyPlayablePick } from './PersonalSpotifyLibraryTab';
import type { MusicLayout } from '@/types';
import { SectionLabel } from '@/components/common/SectionLabel';

export type AdaptiveLayoutPlaybackProps = Omit<
  PersonalSpotifyNowPlayingProps,
  'onSwitchToLibrary'
>;

interface Props {
  variant: MusicLayout;
  isActive: boolean;
  currentUri: string | null;
  onPlay: (pick: SpotifyPlayablePick) => void;
  onReconnect: () => void;
  playbackProps: AdaptiveLayoutPlaybackProps;
}

const EmptyHint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    className="flex flex-col items-center justify-center text-center text-slate-400 h-full"
    style={{
      padding: 'min(24px, 6cqmin)',
      fontSize: 'calc(min(16px, 5cqmin) * var(--widget-text-scale, 1))',
    }}
  >
    {children}
  </div>
);

export const PersonalSpotifyAdaptiveLayout: React.FC<Props> = ({
  variant,
  isActive,
  currentUri,
  onPlay,
  onReconnect,
  playbackProps,
}) => {
  const [activeView, setActiveView] = useState<DefaultTabView>('player');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const [prevActive, setPrevActive] = useState(isActive);
  if (isActive !== prevActive) {
    setPrevActive(isActive);
    if (isActive) {
      setActiveView('player');
      setSearchOpen(false);
      setQuery('');
    }
  }

  const openSongs = () => setActiveView('songs');

  const handleRowPlay = (pick: SpotifyPlayablePick) => {
    onPlay(pick);
    setActiveView('player');
    setSearchOpen(false);
    setQuery('');
  };

  const renderPlayer = () => {
    if (variant === 'minimal') {
      return <PersonalSpotifyMinimalView {...playbackProps} />;
    }
    if (variant === 'small') {
      return <PersonalSpotifyCompactBar {...playbackProps} />;
    }
    return (
      <PersonalSpotifyNowPlayingTab
        {...playbackProps}
        onSwitchToLibrary={openSongs}
      />
    );
  };

  if (!isActive) {
    return <div className="w-full h-full">{renderPlayer()}</div>;
  }

  const tabBar = (
    <PersonalSpotifyDefaultTabBar
      activeView={activeView}
      searchOpen={searchOpen}
      query={query}
      onSelectView={setActiveView}
      onToggleSearch={(open) => {
        setSearchOpen(open);
        if (!open) setQuery('');
      }}
      onQueryChange={setQuery}
    />
  );

  const isBrowsing = searchOpen || activeView !== 'player';

  const listBody = (
    <div className="flex-1 min-h-0">
      {searchOpen ? (
        <SearchView
          query={query}
          currentUri={currentUri}
          onPlay={handleRowPlay}
        />
      ) : activeView === 'songs' ? (
        <SongsView
          currentUri={currentUri}
          onPlay={handleRowPlay}
          onReconnect={onReconnect}
        />
      ) : (
        <PlaylistsView
          currentUri={currentUri}
          onPlay={handleRowPlay}
          onReconnect={onReconnect}
        />
      )}
    </div>
  );

  if (isBrowsing) {
    return (
      <div className="w-full h-full flex flex-col bg-slate-900/60 backdrop-blur-xs">
        <div className="shrink-0">{tabBar}</div>
        {listBody}
      </div>
    );
  }

  if (variant === 'minimal') {
    return (
      <div className="w-full h-full relative">
        {renderPlayer()}
        {/* Pills float over the art with a subtle top scrim for legibility. */}
        <div className="absolute top-0 left-0 right-0 z-10 pointer-events-none">
          <div className="absolute inset-x-0 top-0 h-full bg-linear-to-b from-black/50 to-transparent" />
          <div className="relative pointer-events-auto">{tabBar}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col bg-slate-900/60 backdrop-blur-xs">
      <div className="shrink-0">{tabBar}</div>
      <div className="flex-1 min-h-0">{renderPlayer()}</div>
    </div>
  );
};

const SongsView: React.FC<{
  currentUri: string | null;
  onPlay: (pick: SpotifyPlayablePick) => void;
  onReconnect: () => void;
}> = ({ currentUri, onPlay, onReconnect }) => {
  const { recents, isLoading, error } = useSpotifyLibrary();

  if (error?.kind === 'scope') {
    return <SpotifyReconnectBanner onReconnect={onReconnect} />;
  }
  if (isLoading && recents.length === 0) {
    return (
      <div className="flex flex-col h-full overflow-y-auto">
        <SpotifyRowSkeleton />
        <SpotifyRowSkeleton />
        <SpotifyRowSkeleton />
      </div>
    );
  }
  if (recents.length === 0) {
    return <EmptyHint>No recently played tracks yet.</EmptyHint>;
  }
  return (
    <div
      className="flex flex-col overflow-y-auto h-full"
      style={{ paddingBottom: 'min(12px, 3cqmin)' }}
    >
      {recents.map((t) => (
        <SpotifyResultRow
          key={t.id}
          name={t.name}
          subtitle={t.artist}
          imageUrl={t.imageUrl}
          isPlaying={t.uri === currentUri}
          onClick={() => onPlay({ type: 'track', uri: t.uri })}
        />
      ))}
    </div>
  );
};

const PlaylistsView: React.FC<{
  currentUri: string | null;
  onPlay: (pick: SpotifyPlayablePick) => void;
  onReconnect: () => void;
}> = ({ currentUri, onPlay, onReconnect }) => {
  const { playlists, isLoading, error } = useSpotifyLibrary();

  if (error?.kind === 'scope') {
    return <SpotifyReconnectBanner onReconnect={onReconnect} />;
  }
  if (isLoading && playlists.length === 0) {
    return (
      <div className="flex flex-col h-full overflow-y-auto">
        <SpotifyRowSkeleton />
        <SpotifyRowSkeleton />
        <SpotifyRowSkeleton />
      </div>
    );
  }
  if (playlists.length === 0) {
    return <EmptyHint>No playlists in your Spotify account yet.</EmptyHint>;
  }
  return (
    <div
      className="flex flex-col overflow-y-auto h-full"
      style={{ paddingBottom: 'min(12px, 3cqmin)' }}
    >
      {playlists.map((p) => (
        <SpotifyResultRow
          key={p.id}
          name={p.name}
          subtitle={`Playlist · ${p.owner}`}
          imageUrl={p.imageUrl}
          isPlaying={p.uri === currentUri}
          onClick={() => onPlay({ type: 'playlist', uri: p.uri })}
        />
      ))}
    </div>
  );
};

const SearchView: React.FC<{
  query: string;
  currentUri: string | null;
  onPlay: (pick: SpotifyPlayablePick) => void;
}> = ({ query, currentUri, onPlay }) => {
  const { recents } = useSpotifyLibrary();
  const { results, isSearching, searchError } = useSpotifySearch(query);
  const trimmed = query.trim();

  return (
    <div
      className="flex flex-col overflow-y-auto h-full"
      style={{ paddingBottom: 'min(12px, 3cqmin)' }}
    >
      {searchError && (
        <div
          className="text-red-400"
          style={{
            padding: 'min(12px, 3cqmin) min(16px, 4cqmin)',
            fontSize: 'calc(min(15px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {searchError}
        </div>
      )}
      {!trimmed && (
        <>
          {recents.length > 0 && (
            <>
              <SectionLabel
                as="div"
                size="inherit"
                weight="semibold"
                tracking="wider"
                space="none"
                style={{
                  padding:
                    'min(8px, 2cqmin) min(12px, 3cqmin) min(6px, 1.5cqmin)',
                  fontSize:
                    'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
                  letterSpacing: '0.05em',
                }}
              >
                Recently played
              </SectionLabel>
              {recents.map((t) => (
                <SpotifyResultRow
                  key={t.id}
                  name={t.name}
                  subtitle={t.artist}
                  imageUrl={t.imageUrl}
                  isPlaying={t.uri === currentUri}
                  onClick={() => onPlay({ type: 'track', uri: t.uri })}
                />
              ))}
            </>
          )}
          {recents.length === 0 && (
            <EmptyHint>Type to search Spotify.</EmptyHint>
          )}
        </>
      )}
      {!isSearching &&
        trimmed &&
        !searchError &&
        results.map((r) => {
          const t = r.type;
          if (t !== 'track' && t !== 'album' && t !== 'playlist') return null;
          return (
            <SpotifyResultRow
              key={r.id}
              name={r.name}
              subtitle={r.subtitle}
              imageUrl={r.imageUrl}
              isPlaying={r.uri === currentUri}
              onClick={() => onPlay({ type: t, uri: r.uri })}
            />
          );
        })}
    </div>
  );
};
