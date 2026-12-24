import { Button } from '@/components/common/Button';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import React, { useState, useEffect, useCallback } from 'react';
import { ImageOff } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { useDebounce } from '@/hooks/useDebounce';
import {
  searchPhotos,
  getCuratedPhotos,
  type PexelsPhoto,
} from '@/utils/pexelsService';
import { SearchField } from '@/components/common/SearchField';
import { Spinner } from '@/components/common/Spinner';

export interface StockPhotoSelection {
  url: string;
  thumbnailUrl: string;
  label: string;
  photographer: string;
}

interface StockPhotoPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPhoto: (photo: StockPhotoSelection) => void;
}

export const StockPhotoPicker: React.FC<StockPhotoPickerProps> = ({
  isOpen,
  onClose,
  onSelectPhoto,
}) => {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 400);
  const [photos, setPhotos] = useState<PexelsPhoto[]>([]);
  const [page, setPage] = useState(1);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPhotos = useCallback(
    async (searchQuery: string, pageNum: number, append: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const result = searchQuery.trim()
          ? await searchPhotos(searchQuery, pageNum)
          : await getCuratedPhotos(pageNum);
        setPhotos((prev) =>
          append ? [...prev, ...result.photos] : result.photos
        );
        setTotalResults(result.total_results);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load photos');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets paging alongside the Pexels fetch
    setPage(1);
    void fetchPhotos(debouncedQuery, 1, false);
  }, [debouncedQuery, isOpen, fetchPhotos]);

  const handleLoadMore = () => {
    const nextPage = page + 1;
    setPage(nextPage);
    void fetchPhotos(debouncedQuery, nextPage, true);
  };

  const handleSelect = (photo: PexelsPhoto) => {
    onSelectPhoto({
      url: photo.src.large2x,
      thumbnailUrl: photo.src.medium,
      label: photo.alt || `Photo by ${photo.photographer}`,
      photographer: photo.photographer,
    });
  };

  const hasMore = photos.length < totalResults;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Stock Photos"
      maxWidth="max-w-4xl"
      contentClassName="px-0"
      footer={
        <p className="text-xs text-slate-500 text-center">
          Photos provided by{' '}
          <a
            href="https://www.pexels.com"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-300"
          >
            Pexels
          </a>
        </p>
      }
    >
      <div className="flex flex-col" style={{ maxHeight: '70vh' }}>
        {/* Search bar */}
        <div className="px-6 pb-4">
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder="Search photos (e.g. classroom, nature, chalkboard)..."
            anchor={tourAttr('admin.backgrounds.stock-search')}
          />
        </div>

        {/* Photo grid */}
        <div className="flex-1 overflow-y-auto px-6">
          {error && (
            <div className="text-center py-8 text-red-500 text-sm">{error}</div>
          )}

          {!error && photos.length === 0 && !loading && (
            <div className="text-center py-12 text-slate-500">
              <ImageOff size={32} className="mx-auto mb-2 opacity-50" />
              <p className="text-sm">No photos found</p>
            </div>
          )}

          {photos.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {photos.map((photo) => (
                <button
                  key={photo.id}
                  {...tourFieldAttr(
                    'admin.backgrounds.stock-photo',
                    'admin',
                    String(photo.id)
                  )}
                  onClick={() => handleSelect(photo)}
                  className="group relative aspect-video rounded-lg overflow-hidden border-2 border-transparent hover:border-brand-blue-light transition-all focus:outline-hidden focus:ring-2 focus:ring-brand-blue-light"
                >
                  <img
                    src={photo.src.medium}
                    alt={photo.alt}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent p-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <p className="text-white text-xs truncate">
                      {photo.photographer}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Loading spinner */}
          {loading && (
            <div className="flex justify-center py-6">
              <Spinner size="ml" tone="muted" />
            </div>
          )}

          {/* Load more */}
          {!loading && hasMore && photos.length > 0 && (
            <div className="flex justify-center py-4">
              <Button
                {...tourAttr('admin.backgrounds.stock-load-more')}
                onClick={handleLoadMore}
                type="button"
                variant="secondary"
                textCase="sentence"
              >
                Load More
              </Button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
