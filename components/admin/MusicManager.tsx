import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { TextField } from '@/components/common/TextField';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import {
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
} from 'firebase/storage';
import {
  Edit2,
  GripVertical,
  Music,
  Plus,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { db, storage } from '@/config/firebase';
import { MusicStation, MUSIC_GENRES, MusicGenre } from '@/types';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { canonicalizeBuildingIds } from '@/config/buildings';
import { useAuth } from '@/context/useAuth';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { Button } from '@/components/common/Button';
import { useDialog } from '@/context/useDialog';
import { useDashboard } from '@/context/useDashboard';
import { extractYouTubeId } from '@/utils/youtube';
import { useImageCompression } from '@/hooks/useImageCompression';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

const isValidStationUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (
      parsed.hostname === 'youtu.be' ||
      parsed.hostname.includes('youtube.com')
    ) {
      return /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([^&]{11})/.test(
        url
      );
    }
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === 'spotify.com' || hostname.endsWith('.spotify.com'))
      return true;
    return false;
  } catch {
    return false;
  }
};

const MAX_DATA_URI_LENGTH = 2048;
const isValidImageUrl = (url: string): boolean => {
  if (!url) return true;
  if (url.startsWith('data:image/')) {
    return url.length <= MAX_DATA_URI_LENGTH;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

interface ThumbnailInputProps {
  thumbnail: string;
  onChange: (url: string) => void;
  onUploadStart: () => void;
  onUploadEnd: () => void;
}

const ThumbnailInput: React.FC<ThumbnailInputProps> = ({
  thumbnail,
  onChange,
  onUploadStart,
  onUploadEnd,
}) => {
  const { user } = useAuth();
  const compressImage = useImageCompression();

  const saveThumbnail = useCallback(
    async (file: File) => {
      onUploadStart();
      try {
        const timestamp = Date.now();
        const image = await compressImage(file);
        const path = `admin_music_thumbnails/${user?.uid ?? 'anon'}/${timestamp}-${image.name}`;
        const sRef = storageRef(storage, path);
        const snap = await uploadBytes(sRef, image);
        return await getDownloadURL(snap.ref);
      } finally {
        onUploadEnd();
      }
    },
    [user, onUploadStart, onUploadEnd, compressImage]
  );

  return (
    <div className="col-span-2 space-y-2">
      <SectionLabel
        as="span"
        size="xs"
        weight="semibold"
        tracking="wider"
        space="none"
      >
        Thumbnail
      </SectionLabel>
      <ImagePicker
        value={thumbnail || undefined}
        tourScope={{ type: 'admin.music', field: 'thumbnail' }}
        tourOverrides={{
          upload: tourAttr('admin.music.thumbnail-browse'),
          linkInput: tourAttr('admin.music.thumbnail-url'),
          remove: tourAttr('admin.music.thumbnail-remove'),
        }}
        upload={saveThumbnail}
        keepLinks
        onChange={onChange}
        onRemove={() => onChange('')}
      />
    </div>
  );
};

const blankStation = (id: string, order: number): MusicStation => ({
  id,
  title: 'New Station',
  channel: 'Channel / Artist',
  url: '',
  thumbnail: '',
  color: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  isActive: true,
  order,
  genre: undefined,
  buildingIds: [],
});

export const MusicManager: React.FC = () => {
  const BUILDINGS = useAdminBuildings();
  const [stations, setStations] = useState<MusicStation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<MusicStation>>({});
  const [validationError, setValidationError] = useState<string | null>(null);
  const { showConfirm } = useDialog();
  const { addToast } = useDashboard();
  const stationsRef = useRef(stations);
  useLayoutEffect(() => {
    stationsRef.current = stations;
  }, [stations]);
  const [isNewStation, setIsNewStation] = useState(false);
  const [isThumbnailUploading, setIsThumbnailUploading] = useState(false);
  const editingIdRef = useRef(editingId);
  useLayoutEffect(() => {
    editingIdRef.current = editingId;
  }, [editingId]);

  useEffect(() => {
    const docRef = doc(db, 'global_music_stations', 'library');
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data() as { stations?: MusicStation[] };
          const loaded: MusicStation[] = data.stations ?? [];
          const migrated = loaded.map((station) => {
            let next = station;
            if (!next.thumbnail && next.url) {
              const videoId = extractYouTubeId(next.url);
              if (videoId) {
                next = {
                  ...next,
                  thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
                };
              }
            }
            if (next.buildingIds) {
              next = {
                ...next,
                buildingIds: canonicalizeBuildingIds(next.buildingIds),
              };
            }
            return next;
          });
          setStations(migrated.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
        } else {
          setStations([]);
        }
        setIsLoading(false);
      },
      (err) => {
        console.error('Failed to load music stations', err);
        setIsLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const saveToFirestore = async (updated: MusicStation[]) => {
    try {
      await setDoc(
        doc(db, 'global_music_stations', 'library'),
        { stations: updated },
        { merge: true }
      );
      return true;
    } catch (err) {
      console.error('Failed to save music stations', err);
      return false;
    }
  };

  const listedStations =
    isNewStation && editingId && !stations.some((s) => s.id === editingId)
      ? [
          ...stations,
          {
            ...blankStation(editingId, stations.length),
            ...editForm,
            id: editingId,
          },
        ]
      : stations;

  const savedStations = () =>
    isNewStation ? stations.filter((s) => s.id !== editingId) : stations;

  const handleAddStation = () => {
    const saved = savedStations();
    const newStation = blankStation(crypto.randomUUID(), saved.length);
    setStations([...saved, newStation]);
    setEditingId(newStation.id);
    setEditForm(newStation);
    setValidationError(null);
    setIsNewStation(true);
  };

  const handleUrlChange = (url: string) => {
    const videoId = extractYouTubeId(url);
    const autoThumb =
      videoId && !editForm.thumbnail
        ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
        : editForm.thumbnail;
    setEditForm({ ...editForm, url, thumbnail: autoThumb ?? '' });
  };

  const saveEdit = () => {
    if (!editingId) return;
    if (!isValidStationUrl(editForm.url ?? '')) {
      setValidationError(
        'Please enter a valid YouTube or Spotify URL (https only).'
      );
      return;
    }
    if (!isValidImageUrl(editForm.thumbnail ?? '')) {
      setValidationError(
        'Thumbnail must be a valid https image URL or an uploaded image.'
      );
      return;
    }
    setValidationError(null);
    const updated = listedStations.map((s) =>
      s.id === editingId ? { ...s, ...editForm } : s
    );
    const attempt = { id: editingId, form: editForm, isNew: isNewStation };
    setStations(updated);
    void saveToFirestore(updated).then((saved) => {
      if (saved) return;
      addToast('Save failed', 'error');
      const openId = editingIdRef.current;
      if (openId !== null && openId !== attempt.id) return;
      setEditingId(attempt.id);
      setEditForm(attempt.form);
      setIsNewStation(attempt.isNew);
      setValidationError(null);
    });
    setEditingId(null);
    setEditForm({});
    setIsNewStation(false);
  };

  const cancelEdit = () => {
    if (isNewStation && editingId) {
      setStations((prev) => prev.filter((s) => s.id !== editingId));
    }
    setEditingId(null);
    setEditForm({});
    setValidationError(null);
    setIsNewStation(false);
  };

  const deleteStation = (id: string) => {
    const updated = stationsRef.current.filter((s) => s.id !== id);
    const reindexed = updated.map((s, i) => ({ ...s, order: i }));
    setStations(reindexed);
    void saveToFirestore(reindexed);
  };

  const startEdit = (station: MusicStation) => {
    setStations(savedStations());
    setIsNewStation(false);
    setValidationError(null);
    setEditingId(station.id);
    setEditForm(station);
  };

  const toggleBuildingInForm = (buildingId: string) => {
    const current = editForm.buildingIds ?? [];
    const next = current.includes(buildingId)
      ? current.filter((id) => id !== buildingId)
      : [...current, buildingId];
    setEditForm({ ...editForm, buildingIds: next });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-end">
        <Button
          {...tourAttr('admin.music.add-station')}
          onClick={handleAddStation}
          className="bg-indigo-600 hover:bg-indigo-700 text-white"
          size="sm"
        >
          <Plus className="w-4 h-4 mr-1" />
          Add Station
        </Button>
      </div>

      <div className="space-y-2">
        {isLoading ? (
          <p className="text-sm text-slate-500 animate-pulse">
            Loading stations...
          </p>
        ) : listedStations.length === 0 ? (
          <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <Music className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm text-slate-500">No stations added yet.</p>
            <p className="text-xs text-slate-500 mt-1">
              Click &quot;Add Station&quot; to create your first radio station.
            </p>
          </div>
        ) : (
          listedStations.map((station) => (
            <div
              key={station.id}
              className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden"
            >
              {editingId === station.id ? (
                <div className="p-4 space-y-3 bg-slate-50">
                  {/* Row 1: Title + Channel */}
                  <div className="grid grid-cols-2 gap-3">
                    <TextField
                      anchor={tourAttr('admin.music.title')}
                      placeholder="Title (e.g. Lofi Beats)"
                      value={editForm.title ?? ''}
                      onChange={(v) => setEditForm({ ...editForm, title: v })}
                    />
                    <TextField
                      anchor={tourAttr('admin.music.channel')}
                      placeholder="Channel / Artist"
                      value={editForm.channel ?? ''}
                      onChange={(v) => setEditForm({ ...editForm, channel: v })}
                    />
                  </div>

                  {/* Row 2: URL (auto-fetches YouTube thumbnail) */}
                  <div>
                    <TextField
                      anchor={tourAttr('admin.music.url')}
                      type="url"
                      placeholder="YouTube or Spotify URL"
                      value={editForm.url ?? ''}
                      onChange={handleUrlChange}
                    />
                    {extractYouTubeId(editForm.url ?? '') && (
                      <p className="text-xs text-emerald-600 mt-1">
                        YouTube thumbnail added.
                      </p>
                    )}
                  </div>

                  {/* Row 3: Thumbnail (upload / paste / URL) */}
                  <div className="grid grid-cols-2 gap-3">
                    <ThumbnailInput
                      thumbnail={editForm.thumbnail ?? ''}
                      onChange={(url) =>
                        setEditForm({ ...editForm, thumbnail: url })
                      }
                      onUploadStart={() => setIsThumbnailUploading(true)}
                      onUploadEnd={() => setIsThumbnailUploading(false)}
                    />
                  </div>

                  {/* Row 4: Genre */}
                  <div>
                    <SectionLabel
                      size="xs"
                      weight="semibold"
                      tracking="wider"
                      space="xs"
                    >
                      Genre
                    </SectionLabel>
                    <Select
                      anchor={tourAttr('admin.music.genre')}
                      value={editForm.genre ?? ''}
                      onChange={(next) =>
                        setEditForm({
                          ...editForm,
                          genre: (next as MusicGenre) || undefined,
                        })
                      }
                    >
                      <option value="">— No genre —</option>
                      {MUSIC_GENRES.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </Select>
                  </div>

                  {/* Row 5: Building assignment */}
                  <div>
                    <SectionLabel size="xs" weight="semibold" tracking="wider">
                      Visible to Buildings{' '}
                      <span className="normal-case font-normal text-slate-500">
                        (leave unchecked for all buildings)
                      </span>
                    </SectionLabel>
                    <div className="flex flex-wrap gap-2">
                      {BUILDINGS.map((building) => {
                        const checked = (editForm.buildingIds ?? []).includes(
                          building.id
                        );
                        return (
                          <button
                            {...tourFieldAttr(
                              'admin.music.building',
                              'admin',
                              building.id
                            )}
                            key={building.id}
                            type="button"
                            onClick={() => toggleBuildingInForm(building.id)}
                            aria-pressed={checked}
                            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                              checked
                                ? 'bg-indigo-50 border-indigo-400 text-indigo-700'
                                : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'
                            }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-indigo-500 border-indigo-500'
                                  : 'border-slate-300'
                              }`}
                            >
                              {checked && (
                                <svg
                                  viewBox="0 0 10 8"
                                  className="w-2.5 h-2.5 fill-white"
                                >
                                  <path
                                    d="M1 4l2.5 2.5L9 1"
                                    stroke="white"
                                    strokeWidth="1.5"
                                    fill="none"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </svg>
                              )}
                            </span>
                            {building.name}
                            <span className="text-slate-500 font-normal">
                              ({building.gradeLabel})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {validationError && (
                    <p className="text-xs text-red-600">{validationError}</p>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      {...tourAttr('admin.music.cancel')}
                      variant="ghost"
                      size="sm"
                      onClick={cancelEdit}
                    >
                      <X className="w-4 h-4 mr-1" />
                      Cancel
                    </Button>
                    <Button
                      {...tourAttr('admin.music.save')}
                      size="sm"
                      onClick={saveEdit}
                      disabled={isThumbnailUploading}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-60"
                    >
                      <Save className="w-4 h-4 mr-1" />
                      {isThumbnailUploading ? 'Uploading…' : 'Save Station'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 p-3">
                  <GripVertical className="w-5 h-5 text-slate-300 cursor-grab shrink-0" />
                  {station.thumbnail ? (
                    <img
                      src={station.thumbnail}
                      alt={station.title}
                      className="w-12 h-12 rounded-lg object-cover shadow-xs shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-slate-100 flex items-center justify-center shadow-xs shrink-0">
                      <Music className="w-5 h-5 text-slate-400" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {station.title}
                      </p>
                      {station.genre && (
                        <StatusBadge
                          tone="neutral"
                          size="xs"
                          uppercase={false}
                          className="shrink-0"
                        >
                          {station.genre}
                        </StatusBadge>
                      )}
                      {(() => {
                        const bids = station.buildingIds;
                        if (!bids || bids.length === 0) return null;
                        const label =
                          bids.length === 1
                            ? (BUILDINGS.find((b) => b.id === bids[0])?.name ??
                              '1 building')
                            : `${bids.length} buildings`;
                        return (
                          <StatusBadge
                            tone="info"
                            size="xs"
                            uppercase={false}
                            className="shrink-0"
                          >
                            {label}
                          </StatusBadge>
                        );
                      })()}
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {station.channel}
                    </p>
                  </div>
                  <div className="flex gap-1.5 pr-1 shrink-0">
                    <Button
                      {...tourFieldAttr(
                        'admin.music.edit',
                        'admin',
                        station.id
                      )}
                      variant="ghost"
                      size="icon"
                      onClick={() => startEdit(station)}
                      title="Edit station"
                    >
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button
                      {...tourFieldAttr(
                        'admin.music.delete',
                        'admin',
                        station.id
                      )}
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        const ok = await showConfirm(
                          'Are you sure you want to delete this station? This cannot be undone.',
                          {
                            title: 'Delete Station',
                            confirmLabel: 'Delete',
                            variant: 'danger',
                          }
                        );
                        if (ok) deleteStation(station.id);
                      }}
                      title="Delete station"
                      className="text-slate-400 hover:text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
