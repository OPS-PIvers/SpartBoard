// Entry for the connector's sketch canvas: the Playground editor in a Claude chat, saving through the connector.
/* eslint-disable react-refresh/only-export-components -- an entry file, never hot-swapped as a module */
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import ReactDOM from 'react-dom/client';
import { App, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import '@/index.css';
import { i18nReady } from '@/i18n';
import { installSelectMenus } from '@/utils/selectMenu';
import { installDatePickers } from '@/utils/datePicker';
import { installSuggestionLists } from '@/utils/suggestionList';
import { DialogProvider } from '@/context/DialogContext';
import { PlaygroundEditor } from '@/components/playground/PlaygroundEditor';
import {
  useSketchEditor,
  type SketchStore,
} from '@/components/playground/useSketchEditor';
import {
  PlaygroundHostContext,
  type PlaygroundHost,
} from '@/components/playground/playgroundHost';
import { createSupersession } from '../quizPreview/supersede';
import {
  createChatStore,
  readCanvasView,
  type CanvasView,
  type ChatStop,
} from './chatStore';
import { ChatBar } from './ChatBar';
import { InlineCard } from './InlineCard';
import { canvasMessage } from './canvasMessages';
import { canvasHost, modelContextText } from './canvasHost';
import { connectorComponentLibrary } from './componentStore';

installSelectMenus();
installDatePickers();
installSuggestionLists();

type CanvasState =
  | { kind: 'loading' }
  | { kind: 'message'; text: string }
  | { kind: 'view'; view: CanvasView; load: number };

const app = new App(
  { name: 'SpartBoard sketch canvas', version: '1.0.0' },
  { availableDisplayModes: ['inline', 'fullscreen'] },
  { autoResize: false }
);

const listeners = new Set<() => void>();
let state: CanvasState = { kind: 'loading' };
let fullscreen = false;
let superseded = false;
let loads = 0;
const emit = () => listeners.forEach((fn) => fn());

const supersession = createSupersession(() => {
  superseded = true;
  emit();
});

const tellClaude = (sketchId: string, updatedAt: string) => {
  void app
    .updateModelContext({
      content: [{ type: 'text', text: modelContextText(sketchId, updatedAt) }],
    })
    .catch(() => undefined);
};

const show = (view: CanvasView) => {
  loads += 1;
  state = { kind: 'view', view, load: loads };
  supersession.announce(
    `sketch:${view.sketch_id}`,
    Date.parse(view.updated_at)
  );
  tellClaude(view.sketch_id, view.updated_at);
  emit();
};

// The app's global CSS pins html and body to the frame, so the card reports its own height.
let connected = false;
let lastHeight = 0;
let sizedEl: HTMLElement | null = null;
function reportHeight(el: HTMLElement): void {
  const height = Math.ceil(el.getBoundingClientRect().height);
  if (!connected || fullscreen || height === lastHeight) return;
  lastHeight = height;
  void app
    .sendSizeChanged({ width: Math.ceil(window.innerWidth), height })
    .catch(() => undefined);
}

const Sized: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    sizedEl = el;
    const observer = new ResizeObserver(() => reportHeight(el));
    observer.observe(el);
    reportHeight(el);
    return () => {
      observer.disconnect();
      if (sizedEl === el) sizedEl = null;
    };
  }, []);
  return <div ref={ref}>{children}</div>;
};

const callTool = async (name: string, args: Record<string, unknown>) =>
  app.callServerTool({ name, arguments: args });

const componentLibrary = connectorComponentLibrary(callTool);

app.ontoolresult = (result) => {
  const view = readCanvasView(result);
  if (result.isError || !view) {
    if (state.kind !== 'view') {
      state = {
        kind: 'message',
        text: result.isError
          ? "Claude couldn't open this sketch."
          : 'Nothing to show.',
      };
      emit();
    }
    return;
  }
  show(view);
};
app.ontoolcancelled = () => {
  if (state.kind === 'loading') {
    state = { kind: 'message', text: 'Cancelled.' };
    emit();
  }
};

function applyContext(ctx: McpUiHostContext | undefined): void {
  if (!ctx?.displayMode) return;
  const next = ctx.displayMode === 'fullscreen';
  if (next !== fullscreen) {
    fullscreen = next;
    if (!next) lastHeight = 0;
    emit();
  }
}
app.onhostcontextchanged = (ctx) =>
  applyContext({ ...app.getHostContext(), ...ctx });

const setFullscreen = (want: boolean) => {
  void app
    .requestDisplayMode({ mode: want ? 'fullscreen' : 'inline' })
    .then((r) => {
      fullscreen = r.mode === 'fullscreen';
      emit();
      if (!fullscreen) lastHeight = 0;
    })
    .catch(() => undefined);
};

const reload = async (sketchId: string): Promise<boolean> => {
  try {
    const res = await callTool('open_sketch_canvas', { sketch_id: sketchId });
    const view = readCanvasView(res);
    if (res.isError || !view) return false;
    superseded = false;
    show(view);
    return true;
  } catch {
    return false;
  }
};

const useCanvasState = () => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return { state, fullscreen, superseded };
};

const Message: React.FC<{ text: string; action?: React.ReactNode }> = ({
  text,
  action,
}) => {
  const body = (
    <main
      className={`flex flex-col items-center justify-center gap-3 bg-white p-6 text-center text-sm text-slate-600 ${fullscreen ? 'h-screen [height:100dvh]' : ''}`}
    >
      <p>{text}</p>
      {action}
    </main>
  );
  return fullscreen ? body : <Sized>{body}</Sized>;
};

const ReloadButton: React.FC<{ sketchId: string }> = ({ sketchId }) => {
  const [failed, setFailed] = useState(false);
  return (
    <>
      {/* no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go */}
      <button
        type="button"
        onClick={() => {
          setFailed(false);
          void reload(sketchId).then((ok) => setFailed(!ok));
        }}
        className="rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light"
      >
        Reload
      </button>
      {failed && (
        <p role="status" className="text-xs text-red-700">
          Couldn&apos;t reload this sketch. Try again.
        </p>
      )}
    </>
  );
};

const EditorView: React.FC<{
  view: CanvasView;
  store: SketchStore;
  host: PlaygroundHost;
  superseded: boolean;
  onEditor: (saveNow: () => Promise<boolean>) => void;
}> = ({ view, store, host, superseded: isOld, onEditor }) => {
  const editor = useSketchEditor(view.sketch_id, view.sketch.updatedBy, store);
  useEffect(() => onEditor(editor.saveNow), [editor.saveNow, onEditor]);
  if (!editor.sketch) return <Message text="Loading the sketch" />;
  return (
    <PlaygroundHostContext value={host}>
      <div className="relative">
        <PlaygroundEditor editor={editor} sketch={editor.sketch} />
        {isOld && (
          <div className="absolute inset-0 flex items-start justify-center bg-white/70 pt-20">
            <p className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow">
              A newer version is below.
            </p>
          </div>
        )}
      </div>
    </PlaygroundHostContext>
  );
};

const CanvasEditor: React.FC<{
  view: CanvasView;
  fullscreen: boolean;
  superseded: boolean;
}> = ({ view, fullscreen: isFull, superseded: isOld }) => {
  const [stopped, setStopped] = useState<ChatStop | null>(null);
  const [, setEdits] = useState(0);
  // The full screen editor's saveNow, so a message to Claude goes after the latest edit is saved.
  const saveNow = useRef<() => Promise<boolean>>(() => Promise.resolve(true));
  const store = useMemo(
    () =>
      createChatStore(view, callTool, {
        onSaved: (updatedAt) => {
          supersession.announce(
            `sketch:${view.sketch_id}`,
            Date.parse(updatedAt)
          );
          tellClaude(view.sketch_id, updatedAt);
        },
        onStopped: setStopped,
        onChange: () => setEdits((n) => n + 1),
        retired: () => superseded,
      }),
    [view]
  );
  const sendText = useCallback(
    async (text: string) =>
      (await saveNow.current()) &&
      !store.stopped() &&
      app
        .sendMessage({
          role: 'user',
          content: [
            { type: 'text', text: canvasMessage(view.sketch_id, text) },
          ],
        })
        .then((r) => !r.isError)
        .catch(() => false),
    [view.sketch_id, store]
  );
  const open = useCallback(
    (url: string) => void app.openLink({ url }).catch(() => undefined),
    []
  );
  const onEditor = useCallback((fn: () => Promise<boolean>) => {
    saveNow.current = fn;
  }, []);
  const host = useMemo(
    () =>
      canvasHost(
        <ChatBar
          openUrl={view.open_url}
          onExitFullscreen={() => setFullscreen(false)}
          sendText={sendText}
          open={open}
        />,
        componentLibrary
      ),
    [view.open_url, sendText, open]
  );

  if (stopped === 'gone') return <Message text="This sketch was deleted." />;
  if (stopped === 'refused')
    return (
      <Message
        text="This sketch is too large to save here. Open it in SpartBoard."
        action={
          view.open_url ? (
            // no-tour-anchor: the canvas runs in a Claude chat, where live tours can't go
            <button
              type="button"
              onClick={() => open(view.open_url)}
              className="rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-dark focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light"
            >
              Open in SpartBoard
            </button>
          ) : undefined
        }
      />
    );
  if (stopped === 'stale')
    return (
      <Message
        text="This sketch was changed somewhere else. Reload to see the new version."
        action={<ReloadButton sketchId={view.sketch_id} />}
      />
    );
  if (isFull)
    return (
      <EditorView
        view={view}
        store={store}
        host={host}
        superseded={isOld}
        onEditor={onEditor}
      />
    );
  return (
    <Sized>
      {isOld && (
        <p className="border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-700">
          A newer version is below.
        </p>
      )}
      <InlineCard
        sketch={store.current()}
        openUrl={view.open_url}
        onEdit={() => setFullscreen(true)}
        open={open}
        sendText={sendText}
      />
    </Sized>
  );
};

const Canvas: React.FC = () => {
  const { state: s, fullscreen: isFull, superseded: isOld } = useCanvasState();
  if (s.kind === 'loading') return <Message text="Loading the sketch" />;
  if (s.kind === 'message') return <Message text={s.text} />;
  return (
    <CanvasEditor
      key={`${s.view.sketch_id}:${s.load}`}
      view={s.view}
      fullscreen={isFull}
      superseded={isOld}
    />
  );
};

const root = document.getElementById('root');
if (root) {
  void Promise.race([
    i18nReady.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]).then(() => {
    ReactDOM.createRoot(root).render(
      <DialogProvider>
        <Canvas />
      </DialogProvider>
    );
  });
}
void app.connect().then(() => {
  connected = true;
  applyContext(app.getHostContext());
  if (sizedEl) reportHeight(sizedEl);
});
