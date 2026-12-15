import {
  SoundboardConfig,
  StationsConfig,
  WidgetData,
  WidgetType,
  SpecialistScheduleConfig,
  GraphicOrganizerConfig,
  RevealGridConfig,
  QRConfig,
  BloomsTaxonomyConfig,
  BloomsDetailConfig,
  NeedDoPutThenConfig,
  FlashcardsConfig,
  ProjectsConfig,
  ArtsLettersAgendaConfig,
  FocusConfig,
  WritingConfig,
  AgendaConfig,
  AiResponsibleUseConfig,
} from '@/types';
import { STICKY_NOTE_COLORS } from './colors';
import {
  DEFAULT_NEED_ITEMS,
  DEFAULT_PUT_ITEMS,
  DEFAULT_DO_ITEMS,
  DEFAULT_THEN_ITEMS,
} from '@/components/widgets/NeedDoPutThen/constants';

/**
 * Per-widget-type behavior when the device viewport's aspect ratio differs
 * from the authoring aspect ratio:
 *   - `'preserve-aspect'` (default): widget keeps its authored visual shape;
 *     the rendered pixel rect is the largest aspect-locked rect that fits
 *     inside the proportional rect, centered. Best for widgets where shape
 *     carries meaning (clock, dice, webcam preview, lunch-count grid).
 *   - `'fill'`: widget always fills its proportional rect, even if that
 *     distorts internal content. Appropriate for widgets whose layout adapts
 *     gracefully to any rect (drawing canvas, embeds/iframes, PDFs, free-form
 *     hotspot images, AI-built custom widgets).
 *
 * Widget types not listed here default to `'preserve-aspect'`.
 */
/**
 * Widgets that require real-time position updates for inter-widget
 * functionality (Catalyst components read each other's positions). Shared by
 * DraggableWindow's drag/resize hot path and WidgetRenderer's memo
 * comparator — a Set so the per-frame lookup is O(1) and the list can't
 * silently diverge between the two call sites.
 */
export const POSITION_AWARE_WIDGETS: ReadonlySet<WidgetType> = new Set([
  'catalyst',
  'catalyst-instruction',
  'catalyst-visual',
]);

export const WIDGET_STRETCH_BEHAVIOR: Partial<
  Record<WidgetType, 'fill' | 'preserve-aspect'>
> = {
  drawing: 'fill',
  embed: 'fill',
  'hotspot-image': 'fill',
  pdf: 'fill',
  'custom-widget': 'fill',
  miniApp: 'fill',
  smartNotebook: 'fill',
};

// Widgets that open into the library shell; wide enough for the full folder panel and a one-line toolbar.
export const LIBRARY_WIDGET_SIZE = { w: 1180, h: 700 } as const;

export const WIDGET_DEFAULTS: Record<WidgetType, Partial<WidgetData>> = {
  url: {
    w: 240,
    h: 260,
    config: {
      urls: [],
    } satisfies import('@/types').UrlWidgetConfig,
  },
  soundboard: {
    w: 320,
    h: 280,
    config: {
      selectedSoundIds: [],
      activeSoundIds: [],
    } satisfies SoundboardConfig,
  },
  clock: {
    w: 280,
    h: 140,
    config: {
      format24: true,
      showSeconds: true,
      fontFamily: 'global',
      clockFace: 'digital',
      clockStyle: 'modern',
      themeColor: '#1e293b',
      glow: false,
    },
  },
  'time-tool': {
    w: 420,
    h: 400,
    config: {
      mode: 'timer',
      visualType: 'digital',
      duration: 600,
      elapsedTime: 600,
      isRunning: false,
      selectedSound: 'Gong',
      adjustStepSeconds: 60,
      themeColor: '#1e293b',
      glow: false,
      fontFamily: 'global',
      clockStyle: 'modern',
    },
  },
  traffic: { w: 120, h: 320, config: {} },
  text: {
    w: 400,
    h: 300,
    config: {
      content: '',
      bgColor: STICKY_NOTE_COLORS.yellow,
      fontSize: 18,
      fontFamily: 'global',
      fontColor: '#334155',
    },
  },
  checklist: {
    w: 300,
    h: 380,
    config: {
      items: [],
      mode: 'manual',
      rosterMode: 'class',
      firstNames: '',
      lastNames: '',
      completedNames: [],
      scaleMultiplier: 1,
      fontFamily: 'global',
      fontColor: '#334155',
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  random: {
    w: 300,
    h: 320,
    config: {
      firstNames: '',
      lastNames: '',
      mode: 'single',
      rosterMode: 'class',
      soundEnabled: true,
      autoStartTimer: false,
      visualStyle: 'flash',
      avoidRecentPartners: false,
    },
  },
  dice: {
    w: 240,
    h: 240,
    config: {
      count: 1,
      diceColor: '#ffffff',
      dotColor: '#1e293b',
      mode: 'dice',
      sides: 6,
      numberMin: 1,
      numberMax: 100,
      showTally: false,
    },
  },
  sound: {
    w: 300,
    h: 300,
    config: {
      sensitivity: 1,
      visual: 'thermometer',
      autoTrafficLight: false,
      trafficLightThreshold: 4,
      syncExpectations: false,
      alertSoundEnabled: false,
      quietGoalResetOnAlert: false,
    },
  },
  drawing: {
    w: 560,
    h: 440,
    config: {
      paths: [],
      width: 4,
      background: 'blank',
      shapeFill: false,
    },
  },
  qr: {
    w: 200,
    h: 250,
    config: {
      url: '',
      showUrl: false,
      syncWithTextWidget: false,
    } satisfies QRConfig,
  },
  embed: {
    w: 640,
    h: 480,
    config: {
      url: '',
      mode: 'url',
      html: '',
      refreshInterval: 0,
      blockNewTabs: false,
    },
  },
  poll: {
    w: 320,
    h: 320,
    config: {
      questions: [
        {
          id: 'q-1',
          question: 'Vote now!',
          options: [
            { id: 'opt-1', label: 'Option A', votes: 0 },
            { id: 'opt-2', label: 'Option B', votes: 0 },
          ],
        },
      ],
      currentQuestionIndex: 0,
      joinCode: null,
      activePollSessionId: null,
      lastPollSessionId: null,
    },
  },
  'activity-wall': {
    w: 520,
    h: 420,
    config: {
      activities: [],
      activeActivityId: null,
      cardColor: '#0f172a',
      cardOpacity: 0.7,
      fontColor: '#ffffff',
    },
  },
  webcam: {
    w: 400,
    h: 300,
    config: {
      zoomLevel: 1,
      isMirrored: true,
      autoSendToNotes: false,
    },
  },
  scoreboard: {
    w: 320,
    h: 260,
    config: {
      teams: [
        { id: 'team-a', name: 'Team 1', score: 0, color: 'bg-blue-500' },
        { id: 'team-b', name: 'Team 2', score: 0, color: 'bg-red-500' },
      ],
      layout: 'cards',
    },
  },
  expectations: {
    w: 320,
    h: 350,
    config: {
      voiceLevel: null,
      workMode: null,
      interactionMode: null,
      syncSoundWidget: false,
    },
  },
  weather: {
    w: 250,
    h: 280,
    config: {
      temp: 72,
      condition: 'sunny',
      isAuto: true,
      showFeelsLike: false,
      hideClothing: false,
      syncBackground: false,
      fontFamily: 'global',
      fontColor: '#334155',
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  schedule: {
    w: 340,
    h: 420,
    config: {
      items: [
        { time: '08:00', task: 'Morning Meeting' },
        { time: '09:00', task: 'Math' },
      ],
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  calendar: {
    w: 300,
    h: 350,
    config: {
      events: [],
      isBuildingSyncEnabled: true,
      daysVisible: 5,
      personalCalendarIds: [],
      fontFamily: 'global',
      fontColor: '#334155',
      textSizePreset: 'medium',
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  lunchCount: {
    w: 720,
    h: 520,
    config: {
      schoolSite: 'schumann-elementary',
      isManualMode: false,
      manualHotLunch: '',
      manualBentoBox: '',
      roster: [],
      assignments: {},
      recipient: '',
      rosterMode: 'class',
      lunchTimeHour: '',
      lunchTimeMinute: '',
      gradeLevel: '',
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  classes: {
    w: 280,
    h: 360,
    config: {},
  },
  routineGuide: {
    w: 420,
    h: 480,
    config: {
      selectedRoutineId: null,
      stepIndex: 0,
      view: 'step',
    },
  },
  instructionalRoutines: {
    w: 400,
    h: 480,
    config: {
      selectedRoutineId: null,
      customSteps: [],
      favorites: [],
      scaleMultiplier: 1,
    },
  },
  miniApp: {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      activeApp: null,
    },
  },
  materials: {
    w: 340,
    h: 340,
    config: { selectedItems: [], activeItems: [] },
  },
  stickers: {
    w: 600,
    h: 500,
    config: { uploadedUrls: [], cardColor: '#ffffff', cardOpacity: 1 },
  },
  sticker: {
    w: 200,
    h: 200,
    config: { url: '', rotation: 0, size: 150 },
  },
  'seating-chart': {
    w: 900,
    h: 650,
    config: {
      furniture: [],
      assignments: {},
      gridSize: 20,
      rosterMode: 'class',
      template: 'freeform',
      templateColumns: 6,
    },
  },
  catalyst: {
    w: 450,
    h: 600,
    config: {},
  },
  'catalyst-instruction': {
    w: 280,
    h: 350,
    config: { routineId: '', stepIndex: 0 },
  },
  'catalyst-visual': {
    w: 600,
    h: 400,
    config: { routineId: '', stepIndex: 0 },
  },
  smartNotebook: {
    w: 600,
    h: 500,
    config: { activeNotebookId: null, cardColor: '#ffffff', cardOpacity: 1 },
  },
  recessGear: {
    w: 250,
    h: 280,
    config: { linkedWeatherWidgetId: null, useFeelsLike: true },
  },
  pdf: {
    w: 600,
    h: 750,
    config: { activePdfId: null, activePdfUrl: null, activePdfName: null },
  },
  quiz: {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'manager',
      managerTab: 'library',
      selectedQuizId: null,
      selectedQuizTitle: null,
      activeAssignmentId: null,
      activeLiveSessionCode: null,
      resultsSessionId: null,
      plcMode: false,
      plcSheetUrl: '',
      teacherName: '',
      periodName: '',
      plcMemberEmails: [],
    },
  },
  review: {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'manager',
      managerTab: 'library',
      selectedQuizId: null,
      selectedQuizTitle: null,
      activeAssignmentId: null,
      activeLiveSessionCode: null,
      resultsSessionId: null,
      plcMode: false,
      plcSheetUrl: '',
      teacherName: '',
      periodName: '',
      plcMemberEmails: [],
    },
  },
  'talking-tool': {
    w: 500,
    h: 450,
    config: { cardColor: '#ffffff', cardOpacity: 1 },
  },
  breathing: {
    w: 400,
    h: 400,
    config: {
      pattern: '4-4-4-4',
      visual: 'circle',
      color: '#3b82f6',
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  mathTools: {
    w: 420,
    h: 500,
    config: { cardColor: '#ffffff', cardOpacity: 1 },
  },
  mathTool: {
    w: 480,
    h: 200,
    config: {
      toolType: 'ruler-in',
      pixelsPerInch: 96,
      rulerUnits: 'both',
    },
  },
  nextUp: {
    w: 350,
    h: 500,
    config: {
      activeDriveFileId: null,
      sessionName: null,
      isActive: false,
      createdAt: 0,
      lastUpdated: 0,
      displayCount: 3,
      autoStartTimer: false,
      styling: {
        fontFamily: 'lexend',
        themeColor: '#2d3f89',
        animation: 'slide',
      },
    },
  },
  countdown: {
    w: 300,
    h: 250,
    get config() {
      const startDate = new Date();
      const eventDate = new Date(startDate.getTime() + 7 * 24 * 60 * 60 * 1000);
      return {
        title: 'Special Event',
        startDate: startDate.toISOString(),
        eventDate: eventDate.toISOString(),
        includeWeekends: true,
        countToday: true,
        viewMode: 'number',
        cardColor: '#ffffff',
        cardOpacity: 1,
        fontColor: '#1e293b',
        eventColor: '#2d3f89',
      } satisfies import('@/types').CountdownConfig;
    },
  },
  onboarding: {
    w: 380,
    h: 440,
    config: {
      completedTasks: [],
    },
  },
  music: {
    w: 340,
    h: 120,
    config: {
      stationId: '',
      syncWithTimeTool: false,
      source: 'curated',
      layout: 'default',
      bgColor: '#ffffff',
      textColor: '#1e293b',
    },
  },
  'car-rider-pro': {
    w: 450,
    h: 600,
    config: {},
  },
  'blending-board': {
    w: 450,
    h: 600,
    config: {},
  },
  'first-5': {
    w: 450,
    h: 600,
    config: {},
  },
  'specialist-schedule': {
    w: 300,
    h: 400,
    config: {
      cycleDays: [],
      cardColor: '#ffffff',
      cardOpacity: 1,
      specialistClass: '',
    } satisfies SpecialistScheduleConfig,
  },
  'graphic-organizer': {
    w: 800,
    h: 600,
    config: {
      templateType: 'frayer',
      nodes: {},
      cardColor: '#ffffff',
      cardOpacity: 1,
    } satisfies GraphicOrganizerConfig,
  },
  'reveal-grid': {
    w: 600,
    h: 400,
    config: {
      columns: 3,
      cards: [
        {
          id: '1',
          frontContent: 'Question 1',
          backContent: 'Answer 1',
          isRevealed: false,
        },
        {
          id: '2',
          frontContent: 'Question 2',
          backContent: 'Answer 2',
          isRevealed: false,
        },
        {
          id: '3',
          frontContent: 'Question 3',
          backContent: 'Answer 3',
          isRevealed: false,
        },
      ],
      revealMode: 'flip',
    } satisfies RevealGridConfig,
  },
  numberLine: {
    w: 700,
    h: 200,
    config: {
      min: 0,
      max: 10,
      step: 1,
      displayMode: 'integers',
      markers: [],
      jumps: [],
      showArrows: true,
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  'concept-web': {
    w: 800,
    h: 600,
    config: {
      nodes: [],
      edges: [],
      defaultNodeWidth: 15,
      defaultNodeHeight: 15,
      cardColor: '#ffffff',
      cardOpacity: 1,
    },
  },
  'syntax-framer': {
    w: 500,
    h: 150,
    config: {
      mode: 'text',
      tokens: [],
      fontSize: 8,
      alignment: 'center',
    },
  },
  'hotspot-image': {
    w: 500,
    h: 400,
    config: {
      baseImageUrl: '',
      hotspots: [],
      popoverTheme: 'light',
    },
  },
  'starter-pack': {
    w: 600,
    h: 500,
    config: {},
  },
  'video-activity': {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'manager',
      selectedActivityId: null,
      selectedActivityTitle: null,
      resultsSessionId: null,
      autoPlay: false,
      requireCorrectAnswer: true,
      allowSkipping: false,
    },
  },
  'guided-learning': {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'library',
      playerSetId: null,
      resultsSessionId: null,
    },
  },
  flashcards: {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'library',
      presentShowFirst: 'term',
      presentShuffle: false,
    } satisfies FlashcardsConfig,
  },
  'custom-widget': {
    w: 400,
    h: 300,
    config: {
      customWidgetId: '',
    },
  },
  'work-symbols': {
    w: 300,
    h: 300,
    config: {
      selectedSymbolId: null,
      fontFamily: 'global',
      fontColor: '#1e293b',
      textSizePreset: 'medium',
      titlePosition: 'bottom',
    },
  },
  'blooms-taxonomy': {
    w: 520,
    h: 500,
    config: {} satisfies BloomsTaxonomyConfig,
  },
  'blooms-detail': {
    w: 450,
    h: 300,
    config: {
      parentWidgetId: '',
      level: 'remember',
    } satisfies BloomsDetailConfig,
  },
  'need-do-put-then': {
    w: 400,
    h: 460,
    config: {
      needItems: DEFAULT_NEED_ITEMS,
      doItems: DEFAULT_DO_ITEMS,
      putItems: DEFAULT_PUT_ITEMS,
      thenItems: DEFAULT_THEN_ITEMS,
      fontFamily: 'global',
      fontColor: '#1e293b',
      textSizePreset: 'medium',
      cardColor: '#ffffff',
      cardOpacity: 1,
    } satisfies NeedDoPutThenConfig,
  },
  stations: {
    w: 720,
    h: 520,
    config: {
      stations: [],
      assignments: {},
      rosterMode: 'class',
      fontFamily: 'global',
      fontColor: '#334155',
      cardColor: '#f8fafc',
      cardOpacity: 0.4,
    } satisfies StationsConfig,
  },
  projects: {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'manager',
      managerTab: 'library',
      boardCollapsed: false,
      libraryViewMode: 'list',
      fontFamily: 'global',
      cardColor: '#ffffff',
      cardOpacity: 0.75,
    } satisfies ProjectsConfig,
  },
  'arts-letters-agenda': {
    w: 420,
    h: 420,
    config: {
      descriptions: {},
      completed: {},
      fontFamily: 'global',
      fontColor: '#1e293b',
      cardColor: '#ffffff',
      cardOpacity: 0.85,
    } satisfies ArtsLettersAgendaConfig,
  },
  focus: {
    w: 460,
    h: 560,
    config: {
      sites: [],
      level: 'redirect',
      minutes: 30,
    } satisfies FocusConfig,
  },
  writing: {
    ...LIBRARY_WIDGET_SIZE,
    config: {
      view: 'manager',
      managerTab: 'library',
      libraryViewMode: 'list',
    } satisfies WritingConfig,
  },
  agenda: {
    w: 560,
    h: 360,
    config: {} satisfies AgendaConfig,
  },
  'ai-responsible-use': {
    w: 520,
    h: 440,
    config: {
      view: 'today',
      activeLevel: null,
    } satisfies AiResponsibleUseConfig,
  },
};
