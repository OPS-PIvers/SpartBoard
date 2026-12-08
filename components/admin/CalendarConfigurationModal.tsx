import { Button } from '@/components/common/Button';
import React, { useState, useEffect, useCallback } from 'react';
import { DraftNumberField } from './DraftNumberField';
import {
  X,
  Plus,
  Trash2,
  Calendar as CalendarIcon,
  ExternalLink,
  Ban,
  Settings2,
  Save,
  Loader2,
  RefreshCw,
  Clock,
  CheckCircle2,
  Palette,
} from 'lucide-react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import {
  CalendarGlobalConfig,
  BuildingCalendarDefaults,
  CalendarEvent,
  FeaturePermission,
  TextSizePreset,
} from '@/types';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { Modal } from '@/components/common/Modal';
import { useAuth } from '@/context/useAuth';
import {
  GoogleCalendarService,
  isSyncableCalendarId,
} from '@/utils/googleCalendarService';
import { getLocalIsoDate } from '@/utils/localDate';
import { DockDefaultsPanel } from './DockDefaultsPanel';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { useDashboard } from '@/context/useDashboard';
import { FONTS } from '@/config/fonts';
import { HexColorField } from './HexColorField';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

const TEXT_SIZE_PRESET_OPTIONS: { value: TextSizePreset; label: string }[] = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
  { value: 'x-large', label: 'Extra Large' },
];

interface CalendarConfigurationModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CalendarConfigurationModal: React.FC<
  CalendarConfigurationModalProps
> = ({ isOpen, onClose }) => {
  const { addToast } = useDashboard();
  const BUILDINGS = useAdminBuildings();
  // Path B: calendar sync needs the `calendar.readonly` scope, acquired on
  // demand (not at login). Probe SILENTLY on open to reflect already-granted
  // admins as connected; "Sync All Now" / "Reconnect" request consent
  // interactively (a user gesture) and seed the token for the background
  // AdminCalendarFetcher.
  const { user, ensureGoogleScope } = useAuth();
  // null = probe not yet resolved (hide the reconnect CTA to avoid a one-frame
  // flash on open for already-connected admins); true/false once it resolves.
  const [isCalendarConnected, setIsCalendarConnected] = useState<
    boolean | null
  >(null);
  const [config, setConfig] = useState<CalendarGlobalConfig>({
    blockedDates: [],
    buildingDefaults: {},
    updateFrequencyHours: 4,
  });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);

  const fetchConfig = useCallback(async () => {
    if (isAuthBypass) {
      setLoading(false);
      return;
    }
    setLoadFailed(false);
    try {
      const docRef = doc(db, 'feature_permissions', 'calendar');
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data() as FeaturePermission;
        if (data.config) {
          setConfig(data.config as unknown as CalendarGlobalConfig);
        }
      }
    } catch (err) {
      console.error('Failed to fetch calendar config:', err);
      // Never offer defaults after a failed read: Save would overwrite the real doc.
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      void fetchConfig();
    }
  }, [isOpen, fetchConfig]);

  // Silent calendar-scope probe while the modal is open. NON-interactive — no
  // popup from this effect. Already-granted admins flip to connected; others
  // stay disconnected and use the gesture-driven sync/reconnect buttons.
  useEffect(() => {
    if (!isOpen) {
      // Reset on close so a reopen never shows a stale "connected" status
      // before the probe re-resolves (null = hidden until the probe resolves).
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      setIsCalendarConnected(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const token = await ensureGoogleScope('calendar.readonly');
      // Reflect the actual probe result (false on a silent miss / revoked
      // token), not just successes — otherwise a failed probe leaves a stale
      // connected state.
      if (!cancelled) setIsCalendarConnected(!!token);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, ensureGoogleScope]);

  const handleSave = async (
    updatedConfig?: CalendarGlobalConfig
  ): Promise<boolean> => {
    if (isAuthBypass || loadFailed || loading) return false;
    setSaving(true);
    try {
      const docRef = doc(db, 'feature_permissions', 'calendar');
      await setDoc(
        docRef,
        {
          type: 'calendar',
          config: updatedConfig ?? config,
          updatedAt: Date.now(),
        },
        { merge: true }
      );
      if (!updatedConfig) {
        addToast('Calendar configuration saved!', 'success');
      }
      return true;
    } catch (err) {
      console.error('Failed to save calendar config:', err);
      addToast('Failed to save configuration.', 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSyncAll = async () => {
    // Acquire the calendar.readonly scope on demand (Path B). This is the
    // gesture that SEEDS consent for never-granted admins — interactive, so a
    // consent popup is allowed; silent (no popup) for already-granted admins.
    // Once granted, the persisted token also unblocks the background
    // AdminCalendarFetcher. Null → user declined / no access.
    const token = await ensureGoogleScope('calendar.readonly', {
      interactive: true,
    });
    if (!token) {
      addToast('Please sign in with Google to sync calendars.', 'error');
      return;
    }
    setIsCalendarConnected(true);
    const calendarService = new GoogleCalendarService(token);

    setSyncing(true);
    try {
      const now = new Date();
      const timeMin = new Date(now.setHours(0, 0, 0, 0)).toISOString();
      const timeMax = new Date(now.setDate(now.getDate() + 30)).toISOString();

      // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
      const nextBuildingDefaults = canonicalizeBuildingKeyedRecord(
        config.buildingDefaults ?? {}
      );

      for (const building of BUILDINGS) {
        const canonicalId = canonicalBuildingId(building.id);
        const bConfig = nextBuildingDefaults[canonicalId];
        // Never this admin's own calendar: it would be read with their account.
        const ids = (bConfig?.googleCalendarIds ?? []).filter((id) =>
          isSyncableCalendarId(id, user?.email)
        );

        if (ids.length === 0) {
          if (bConfig?.cachedEvents?.length) {
            nextBuildingDefaults[canonicalId] = {
              ...bConfig,
              cachedEvents: [],
            };
          }
          continue;
        }

        try {
          const allPromises = ids.map((id) =>
            calendarService.getEvents(id, timeMin, timeMax)
          );
          const results = await Promise.all(allPromises);
          const merged = results
            .flat()
            .sort((a, b) => a.date.localeCompare(b.date));

          nextBuildingDefaults[canonicalId] = {
            ...bConfig,
            cachedEvents: merged,
            lastProxySync: Date.now(),
          };
        } catch (err) {
          console.error(`Failed to sync building ${building.name}:`, err);
        }
      }

      const nextConfig = {
        ...config,
        buildingDefaults: nextBuildingDefaults,
      };
      setConfig(nextConfig);
      if (await handleSave(nextConfig)) {
        addToast('All building calendars synced!', 'success');
      }
    } catch (err) {
      console.error('Global sync failed:', err);
      addToast('Failed to sync all calendars.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig = buildingDefaults[canonicalId] ?? {
    buildingId: canonicalId,
    events: [],
    googleCalendarIds: [],
  };

  const updateGlobal = (updates: Partial<CalendarGlobalConfig>) => {
    setConfig((prev) => ({ ...prev, ...updates }));
  };

  const updateBuilding = (updates: Partial<BuildingCalendarDefaults>) => {
    setConfig((prev) => ({
      ...prev,
      buildingDefaults: {
        ...canonicalizeBuildingKeyedRecord(prev.buildingDefaults ?? {}),
        [canonicalId]: {
          ...currentBuildingConfig,
          ...updates,
        },
      },
    }));
  };

  const addBlockedDate = () => {
    // Local date, not UTC (matches CalendarWidget.isBlocked, which reads this list).
    const today = getLocalIsoDate();
    if (!config.blockedDates.includes(today)) {
      updateGlobal({ blockedDates: [...config.blockedDates, today] });
    }
  };

  const addDefaultEvent = () => {
    const newEvent: CalendarEvent = {
      date: getLocalIsoDate(),
      title: 'New Default Event',
    };
    updateBuilding({
      events: [...currentBuildingConfig.events, newEvent],
    });
  };

  if (!isOpen) return null;

  const header = (
    <div className="px-6 py-3.5 flex items-center justify-between gap-3 bg-brand-blue-primary text-white rounded-t-2xl shrink-0">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-white/15 rounded-xl text-white">
          <CalendarIcon className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-black text-white tracking-tight">
            Calendar Administration
          </h2>
          <p className="text-xs text-white/80 font-medium uppercase tracking-wider">
            Managed Proxy & Building Defaults
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {isCalendarConnected === false && (
          <button
            {...tourFieldAttr(
              'admin.widget-config.field',
              'calendar',
              'reconnectGoogle'
            )}
            onClick={() =>
              void ensureGoogleScope('calendar.readonly', {
                interactive: true,
              }).then((token) => {
                if (token) setIsCalendarConnected(true);
              })
            }
            className="text-xxs font-black text-rose-500 hover:text-rose-600 uppercase tracking-widest px-3 py-1 bg-rose-50 rounded-lg transition-colors border border-rose-100 mr-2"
          >
            Reconnect Google
          </button>
        )}
        <button
          // no-tour-anchor: header X duplicates the anchored footer Close
          onClick={onClose}
          className="p-2 hover:bg-white/15 rounded-full text-white/80 transition-colors"
        >
          <X className="w-6 h-6" />
        </button>
      </div>
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between w-full">
      <SectionLabel as="p" tone="faint" space="none">
        {config.blockedDates.length} Blocked Dates •{' '}
        {currentBuildingConfig.events.length} Default Events
      </SectionLabel>
      <div className="flex gap-3">
        <button
          {...tourTypeAttr('admin.widget-config.close', 'calendar')}
          onClick={onClose}
          className="px-6 py-2.5 rounded-2xl text-sm font-black text-slate-500 hover:bg-white transition-all border border-transparent hover:border-slate-200"
        >
          Cancel
        </button>
        <Button
          {...tourTypeAttr('admin.widget-config.save', 'calendar')}
          onClick={() => void handleSave()}
          disabled={saving || loadFailed || loading}
          type="button"
          textCase="sentence"
          shape="xl"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Saving...
            </>
          ) : (
            <>
              <Save className="w-4 h-4" /> Save Configuration
            </>
          )}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="max-w-4xl"
      customHeader={header}
      footer={footer}
      className="p-0!"
      contentClassName=""
      footerClassName="px-6 py-4 flex items-center justify-between w-full"
    >
      <div className="p-6 space-y-8">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <Loader2 className="w-10 h-10 text-rose-500 animate-spin" />
            <SectionLabel as="p" size="sm" tone="faint" space="none">
              Loading Configuration...
            </SectionLabel>
          </div>
        ) : loadFailed ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-3 py-20 text-sm text-brand-red-primary"
          >
            <p>Could not load the saved calendar configuration.</p>
            <button
              type="button"
              // no-tour-anchor: shown only when the load fails
              onClick={() => {
                setLoading(true);
                void fetchConfig();
              }}
              className="font-bold text-brand-blue-primary"
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            {/* Dock Defaults */}
            <DockDefaultsPanel
              config={{ dockDefaults: config.dockDefaults ?? {} }}
              onChange={(d) =>
                setConfig((prev) => ({ ...prev, dockDefaults: d }))
              }
            />

            {/* Proxy Sync Controls */}
            <section className="bg-blue-50 border border-blue-100 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-black text-blue-700 uppercase tracking-widest flex items-center gap-2">
                    <RefreshCw className="w-4 h-4" /> Managed Proxy Sync
                  </h3>
                  <p className="text-xxs text-blue-600/70 font-medium mt-1 uppercase tracking-wider">
                    Sync once for all teachers
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-blue-200">
                    <Clock className="w-3.5 h-3.5 text-blue-400" />
                    <SectionLabel as="span" block={false}>
                      Every
                    </SectionLabel>
                    <DraftNumberField
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        'updateFrequencyHours'
                      )}
                      min="1"
                      max="24"
                      value={config.updateFrequencyHours ?? 4}
                      normalize={(n) =>
                        Math.min(24, Math.max(1, Math.round(n)))
                      }
                      onCommit={(n) =>
                        updateGlobal({
                          updateFrequencyHours: Math.min(
                            24,
                            Math.max(1, Math.round(n))
                          ),
                        })
                      }
                      className="w-10 text-xs font-black text-blue-700 text-center bg-transparent outline-hidden"
                    />
                    <SectionLabel as="span" block={false}>
                      Hours
                    </SectionLabel>
                  </div>
                  <Button
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'calendar',
                      'syncAll'
                    )}
                    onClick={handleSyncAll}
                    // Disabled until the silent probe resolves to a REAL
                    // connection (true). While the probe is pending (null) or
                    // the admin hasn't granted the scope (false), clicking
                    // would fire an interactive ensureGoogleScope and pop an
                    // unexpected OAuth dialog. Disconnected admins use the
                    // "Reconnect Google" button (gated on === false) to grant
                    // consent first; that flips this to enabled.
                    disabled={syncing || isCalendarConnected !== true}
                    type="button"
                    textCase="sentence"
                    size="sm"
                    shape="xl"
                  >
                    {syncing ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />{' '}
                        Syncing...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" /> Sync All Now
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {BUILDINGS.map((b) => {
                  const bConfig = buildingDefaults[canonicalBuildingId(b.id)];
                  const lastSync = bConfig?.lastProxySync;
                  const eventCount = bConfig?.cachedEvents?.length ?? 0;
                  return (
                    <div
                      key={b.id}
                      className="bg-white/50 border border-blue-100 p-2 rounded-xl flex flex-col gap-1"
                    >
                      <span className="text-xxs font-black text-slate-700 truncate">
                        {b.name}
                      </span>
                      <div className="flex items-center justify-between">
                        <span className="text-xxs font-medium text-blue-600/70">
                          {eventCount} events
                        </span>
                        {lastSync && (
                          <span
                            className="text-xxxs font-bold text-slate-400 uppercase"
                            title={new Date(lastSync).toLocaleString()}
                          >
                            {new Date(lastSync).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Global Blocked Dates */}
            <section className="bg-red-50 border border-red-100 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-sm font-black text-red-700 uppercase tracking-widest flex items-center gap-2">
                    <Ban className="w-4 h-4" /> District Blocked Dates
                  </h3>
                  <p className="text-xxs text-red-600/70 font-medium mt-1 uppercase tracking-wider">
                    Hidden district-wide
                  </p>
                </div>
                <button
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'calendar',
                    'addBlockedDate'
                  )}
                  onClick={addBlockedDate}
                  className="flex items-center gap-2 px-3 py-1.5 bg-white text-red-600 border border-red-200 rounded-xl text-xs font-black hover:bg-red-100 transition-colors shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Date
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {config.blockedDates.map((date, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 bg-white border border-red-200 px-2 py-1.5 rounded-xl shadow-xs group animate-in zoom-in-95"
                  >
                    <input
                      type="date"
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        `blockedDate-${idx}`
                      )}
                      value={date}
                      onChange={(e) => {
                        const next = [...config.blockedDates];
                        next[idx] = e.target.value;
                        updateGlobal({ blockedDates: next });
                      }}
                      className="text-xs font-black text-red-700 outline-hidden bg-transparent"
                    />
                    <button
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        `removeBlockedDate-${idx}`
                      )}
                      onClick={() => {
                        const next = config.blockedDates.filter(
                          (_, i) => i !== idx
                        );
                        updateGlobal({ blockedDates: next });
                      }}
                      className="text-red-300 hover:text-red-600 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {config.blockedDates.length === 0 && (
                  <div className="w-full text-center py-4 text-red-400 text-xs italic font-medium">
                    No blocked dates configured.
                  </div>
                )}
              </div>
            </section>

            <hr className="border-slate-100" />

            {/* Building Specific Config */}
            <section className="space-y-6">
              <div>
                <SettingsLabel icon={Settings2}>
                  Select Building to Configure
                </SettingsLabel>
                <BuildingSelector
                  selectedId={selectedBuildingId}
                  onSelect={setSelectedBuildingId}
                />
              </div>

              <div className="bg-slate-50 rounded-2xl border border-slate-200 p-6 space-y-8 animate-in fade-in slide-in-from-top-2 duration-300">
                {/* Building Defaults */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <SectionLabel
                        as="h4"
                        size="sm"
                        weight="black"
                        tone="strong"
                        block={false}
                        className="flex items-center gap-2"
                      >
                        <CalendarIcon className="w-4 h-4 text-rose-500" />{' '}
                        Default Building Events
                      </SectionLabel>
                      <p className="text-xxs text-slate-500 font-medium mt-1 uppercase tracking-wider">
                        A/B schedule, block rotation, or fixed dates
                      </p>
                    </div>
                    <Button
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        'addDefaultEvent'
                      )}
                      onClick={addDefaultEvent}
                      type="button"
                      variant="outline"
                      textCase="sentence"
                      size="sm"
                      shape="xl"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Event
                    </Button>
                  </div>

                  <div className="space-y-2">
                    {currentBuildingConfig.events.map((event, idx) => (
                      <div
                        key={idx}
                        className="bg-white border border-slate-200 rounded-xl p-3 flex items-center gap-4 shadow-xs group animate-in zoom-in-95"
                      >
                        <div className="flex-1 grid grid-cols-12 gap-3">
                          <div className="col-span-4">
                            <input
                              type="date"
                              {...tourFieldAttr(
                                'admin.widget-config.field',
                                'calendar',
                                `eventDate-${idx}`
                              )}
                              value={event.date}
                              onChange={(e) => {
                                const next = [...currentBuildingConfig.events];
                                next[idx] = {
                                  ...next[idx],
                                  date: e.target.value,
                                };
                                updateBuilding({ events: next });
                              }}
                              className="w-full px-3 py-2 text-xs font-bold border border-slate-100 rounded-lg focus:border-rose-400 outline-hidden bg-slate-50/50"
                            />
                          </div>
                          <div className="col-span-8">
                            <input
                              type="text"
                              {...tourFieldAttr(
                                'admin.widget-config.field',
                                'calendar',
                                `eventTitle-${idx}`
                              )}
                              value={event.title}
                              onChange={(e) => {
                                const next = [...currentBuildingConfig.events];
                                next[idx] = {
                                  ...next[idx],
                                  title: e.target.value,
                                };
                                updateBuilding({ events: next });
                              }}
                              placeholder="Event Title (e.g. Day A)"
                              className="w-full px-3 py-2 text-xs font-bold border border-slate-100 rounded-lg focus:border-rose-400 outline-hidden bg-slate-50/50"
                            />
                          </div>
                        </div>
                        <button
                          {...tourFieldAttr(
                            'admin.widget-config.field',
                            'calendar',
                            `removeDefaultEvent-${idx}`
                          )}
                          onClick={() => {
                            const next = currentBuildingConfig.events.filter(
                              (_, i) => i !== idx
                            );
                            updateBuilding({ events: next });
                          }}
                          className="text-slate-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    {currentBuildingConfig.events.length === 0 && (
                      <div className="text-center py-10 border-2 border-dashed border-slate-200 rounded-2xl text-slate-400 text-xs italic font-medium">
                        No default events configured for this building.
                      </div>
                    )}
                  </div>
                </div>

                <hr className="border-slate-200" />

                {/* Google Calendar Sync */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <SectionLabel
                        as="h4"
                        size="sm"
                        weight="black"
                        tone="strong"
                        block={false}
                        className="flex items-center gap-2"
                      >
                        <Settings2 className="w-4 h-4 text-blue-500" /> Google
                        Calendar IDs
                      </SectionLabel>
                      <p className="text-xxs text-slate-500 font-medium mt-1 uppercase tracking-wider">
                        District or building-wide synced calendars
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {currentBuildingConfig.lastProxySync && (
                        <div className="flex items-center gap-1 bg-green-50 px-2 py-1 rounded-lg border border-green-100">
                          <CheckCircle2 className="w-3 h-3 text-green-500" />
                          <span className="text-xxs font-black text-green-600 uppercase tracking-tighter">
                            Proxied
                          </span>
                        </div>
                      )}
                      <Button
                        {...tourFieldAttr(
                          'admin.widget-config.field',
                          'calendar',
                          'addCalendarId'
                        )}
                        onClick={() => {
                          const nextIds = [
                            ...(currentBuildingConfig.googleCalendarIds ?? []),
                            '',
                          ];
                          updateBuilding({ googleCalendarIds: nextIds });
                        }}
                        type="button"
                        variant="outline"
                        textCase="sentence"
                        size="sm"
                        shape="xl"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add ID
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {(currentBuildingConfig.googleCalendarIds ?? []).map(
                      (id, idx) => (
                        <div key={idx} className="space-y-1">
                          <div className="bg-white border border-slate-200 rounded-xl p-2 flex items-center gap-2 group animate-in zoom-in-95">
                            <input
                              type="text"
                              {...tourFieldAttr(
                                'admin.widget-config.field',
                                'calendar',
                                `calendarId-${idx}`
                              )}
                              value={id}
                              onChange={(e) => {
                                const next = [
                                  ...(currentBuildingConfig.googleCalendarIds ??
                                    []),
                                ];
                                next[idx] = e.target.value;
                                updateBuilding({ googleCalendarIds: next });
                              }}
                              placeholder="email@group.calendar.google.com"
                              aria-invalid={
                                id.trim() !== '' &&
                                !isSyncableCalendarId(id, user?.email)
                              }
                              className="flex-1 px-3 py-2 text-xs font-mono border border-slate-100 rounded-lg focus:border-blue-400 outline-hidden bg-slate-50/50 aria-invalid:border-red-300"
                            />
                            <a
                              href={`https://calendar.google.com/calendar/u/0/embed?src=${id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2 text-slate-400 hover:text-blue-500 transition-colors"
                              title="Verify Calendar ID"
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                            <button
                              {...tourFieldAttr(
                                'admin.widget-config.field',
                                'calendar',
                                `removeCalendarId-${idx}`
                              )}
                              onClick={() => {
                                const next = (
                                  currentBuildingConfig.googleCalendarIds ?? []
                                ).filter((_, i) => i !== idx);
                                updateBuilding({ googleCalendarIds: next });
                              }}
                              className="p-2 text-slate-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          {id.trim() !== '' &&
                            !isSyncableCalendarId(id, user?.email) && (
                              <p className="px-2 text-xs text-red-600">
                                Personal calendars don&apos;t sync. Use a shared
                                calendar ID ending in
                                @group.calendar.google.com.
                              </p>
                            )}
                        </div>
                      )
                    )}
                    {(currentBuildingConfig.googleCalendarIds ?? []).length ===
                      0 && (
                      <div className="text-center py-8 border-2 border-dashed border-slate-200 rounded-2xl text-slate-400 text-xs italic font-medium">
                        No Google Calendars synced for this building.
                      </div>
                    )}
                  </div>
                </div>

                <hr className="border-slate-200" />

                {/* Widget Appearance Defaults */}
                <div className="space-y-4">
                  <div>
                    <SectionLabel
                      as="h4"
                      size="sm"
                      weight="black"
                      tone="strong"
                      block={false}
                      className="flex items-center gap-2"
                    >
                      <Palette className="w-4 h-4 text-rose-500" /> Widget
                      Appearance Defaults
                    </SectionLabel>
                    <p className="text-xxs text-slate-500 font-medium mt-1 uppercase tracking-wider">
                      Pre-populates new Calendar widgets in this building —
                      teachers can still override per-instance
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor={`cal-days-visible-${selectedBuildingId}`}
                      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
                    >
                      Default Days Visible
                    </label>
                    <DraftNumberField
                      id={`cal-days-visible-${selectedBuildingId}`}
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        'daysVisible'
                      )}
                      min="1"
                      max="30"
                      value={currentBuildingConfig.daysVisible ?? 5}
                      normalize={(n) =>
                        Math.min(30, Math.max(1, Math.round(n)))
                      }
                      onCommit={(n) =>
                        updateBuilding({
                          daysVisible: Math.min(30, Math.max(1, Math.round(n))),
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden bg-white"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`cal-font-${selectedBuildingId}`}
                      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
                    >
                      Default Font Family
                    </label>
                    <select
                      id={`cal-font-${selectedBuildingId}`}
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        'fontFamily'
                      )}
                      value={currentBuildingConfig.fontFamily ?? 'global'}
                      onChange={(e) => {
                        const selected = e.target.value;
                        updateBuilding({
                          fontFamily:
                            selected === 'global' ? undefined : selected,
                        });
                      }}
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden bg-white"
                    >
                      {FONTS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.id === 'global'
                            ? 'Global (Dashboard default)'
                            : `${f.label} (${f.icon})`}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`cal-size-${selectedBuildingId}`}
                      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
                    >
                      Default Text Size
                    </label>
                    <select
                      id={`cal-size-${selectedBuildingId}`}
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        'textSizePreset'
                      )}
                      value={currentBuildingConfig.textSizePreset ?? 'medium'}
                      onChange={(e) =>
                        updateBuilding({
                          textSizePreset: e.target.value as TextSizePreset,
                        })
                      }
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden bg-white"
                    >
                      {TEXT_SIZE_PRESET_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`cal-font-color-${selectedBuildingId}`}
                      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
                    >
                      Default Text Colour
                    </label>
                    <HexColorField
                      id={`cal-font-color-${selectedBuildingId}`}
                      value={currentBuildingConfig.fontColor}
                      onChange={(fontColor) => updateBuilding({ fontColor })}
                      fallback="#334155"
                      ariaLabel="Pick default calendar text colour"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`cal-card-color-${selectedBuildingId}`}
                      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
                    >
                      Default Surface Colour
                    </label>
                    <HexColorField
                      id={`cal-card-color-${selectedBuildingId}`}
                      value={currentBuildingConfig.cardColor}
                      onChange={(cardColor) => updateBuilding({ cardColor })}
                      fallback="#ffffff"
                      ariaLabel="Pick default calendar surface colour"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`cal-opacity-${selectedBuildingId}`}
                      className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
                    >
                      Default Surface Opacity (
                      {Math.round(
                        (currentBuildingConfig.cardOpacity ?? 1) * 100
                      )}
                      %)
                    </label>
                    <input
                      id={`cal-opacity-${selectedBuildingId}`}
                      type="range"
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'calendar',
                        'cardOpacity'
                      )}
                      min="0"
                      max="1"
                      step="0.05"
                      value={currentBuildingConfig.cardOpacity ?? 1}
                      onChange={(e) =>
                        updateBuilding({
                          cardOpacity: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-brand-blue-primary"
                      aria-label="Default calendar surface opacity"
                    />
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </Modal>
  );
};
