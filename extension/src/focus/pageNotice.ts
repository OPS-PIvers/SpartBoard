// Injected into a student's tab (T8, F2): the "blocked" notice and Lock's "Return to fullscreen" cover; wording waits on Paul (G5).

export type PageNoticeKind = 'notice' | 'cover' | 'none';

/** Runtime message the cover's button sends; the worker answers by making the window fullscreen. */
export const FOCUS_FULLSCREEN_MESSAGE = 'focus/fullscreen';

export const NOTICE_TEXT = "That site isn't part of focus time.";
export const COVER_TITLE = 'Return to fullscreen';
export const FOCUS_HEADING = 'Focus time';
export const FULLSCREEN_BAR = 'Focus time needs fullscreen.';
export const COVER_TEXT =
  'Focus time needs fullscreen. Time outside fullscreen counts as away.';

export const PARKED_TITLE = 'Paused for focus time';
export const PARKED_TEXT = 'This tab comes back when focus time ends.';

interface CoverCopy {
  heading: string;
  bar: string;
  notice: string;
  title: string;
  text: string;
  parkedTitle: string;
  parkedText: string;
  over: string;
  released: string;
  closeTab: string;
  /** `{name}` is the teacher's name. */
  teacherNamed: string;
  teacher: string;
  minuteOne: string;
  /** `{n}` is the minutes left. */
  minutes: string;
  liveSite: string;
  sites: string;
  noSites: string;
}

const ENGLISH: CoverCopy = {
  heading: FOCUS_HEADING,
  bar: FULLSCREEN_BAR,
  notice: NOTICE_TEXT,
  title: COVER_TITLE,
  text: COVER_TEXT,
  parkedTitle: PARKED_TITLE,
  parkedText: PARKED_TEXT,
  over: 'Focus time is over.',
  released: 'Your teacher released you from focus time.',
  closeTab: 'You can close this tab.',
  teacherNamed: '{name} started focus time.',
  teacher: 'Your teacher started focus time.',
  minuteOne: '1 minute left.',
  minutes: '{n} minutes left.',
  liveSite: "Your teacher can see which site you're on.",
  sites: 'Your sites',
  noSites: "Your teacher hasn't added any sites.",
};

const COVER_COPY: Record<'es' | 'fr' | 'de', CoverCopy> = {
  es: {
    heading: 'Tiempo de enfoque',
    bar: 'El tiempo de enfoque necesita pantalla completa.',
    notice: 'Ese sitio no forma parte del tiempo de enfoque.',
    title: 'Volver a pantalla completa',
    text: 'El tiempo de enfoque necesita pantalla completa. El tiempo fuera de pantalla completa cuenta como ausente.',
    parkedTitle: 'En pausa por el tiempo de enfoque',
    parkedText: 'Esta pestaña vuelve cuando termine el tiempo de enfoque.',
    over: 'El tiempo de enfoque terminó.',
    released: 'Tu docente te liberó del tiempo de enfoque.',
    closeTab: 'Puedes cerrar esta pestaña.',
    teacherNamed: '{name} inició el tiempo de enfoque.',
    teacher: 'Tu docente inició el tiempo de enfoque.',
    minuteOne: 'Queda 1 minuto.',
    minutes: 'Quedan {n} minutos.',
    liveSite: 'Tu docente puede ver en qué sitio estás.',
    sites: 'Tus sitios',
    noSites: 'Tu docente no agregó ningún sitio.',
  },
  fr: {
    heading: 'Temps de concentration',
    bar: 'Le temps de concentration nécessite le plein écran.',
    notice: 'Ce site ne fait pas partie du temps de concentration.',
    title: 'Revenir en plein écran',
    text: 'Le temps de concentration nécessite le plein écran. Le temps hors du plein écran compte comme une absence.',
    parkedTitle: 'En pause pour le temps de concentration',
    parkedText: 'Cet onglet revient à la fin du temps de concentration.',
    over: 'Le temps de concentration est terminé.',
    released: 'Ton enseignant t’a libéré du temps de concentration.',
    closeTab: 'Tu peux fermer cet onglet.',
    teacherNamed: '{name} a lancé le temps de concentration.',
    teacher: 'Ton enseignant a lancé le temps de concentration.',
    minuteOne: 'Il reste 1 minute.',
    minutes: 'Il reste {n} minutes.',
    liveSite: 'Ton enseignant peut voir sur quel site tu es.',
    sites: 'Tes sites',
    noSites: 'Ton enseignant n’a ajouté aucun site.',
  },
  de: {
    heading: 'Fokuszeit',
    bar: 'Die Fokuszeit braucht den Vollbildmodus.',
    notice: 'Diese Website gehört nicht zur Fokuszeit.',
    title: 'Zurück zum Vollbild',
    text: 'Die Fokuszeit braucht den Vollbildmodus. Zeit außerhalb des Vollbilds zählt als abwesend.',
    parkedTitle: 'Pausiert für die Fokuszeit',
    parkedText: 'Dieser Tab kommt zurück, wenn die Fokuszeit endet.',
    over: 'Die Fokuszeit ist vorbei.',
    released: 'Deine Lehrkraft hat dich aus der Fokuszeit entlassen.',
    closeTab: 'Du kannst diesen Tab schließen.',
    teacherNamed: '{name} hat die Fokuszeit gestartet.',
    teacher: 'Deine Lehrkraft hat die Fokuszeit gestartet.',
    minuteOne: 'Noch 1 Minute.',
    minutes: 'Noch {n} Minuten.',
    liveSite: 'Deine Lehrkraft kann sehen, auf welcher Website du bist.',
    sites: 'Deine Websites',
    noSites: 'Deine Lehrkraft hat keine Websites hinzugefügt.',
  },
};

/** The notice, cover and focus page wording for a browser UI language such as "es-419"; English for anything else. */
export function coverCopyFor(ui: string | undefined): CoverCopy {
  const base = (ui ?? '').toLowerCase().split('-')[0];
  return base === 'es' || base === 'fr' || base === 'de'
    ? COVER_COPY[base]
    : ENGLISH;
}

/**
 * Runs in the page through `chrome.scripting.executeScript({ func })`, so it must reference nothing outside itself.
 * One host element per page, closed shadow root, inline styles only (CSSOM writes pass strict page CSPs).
 */
export function showPageNotice(
  kind: PageNoticeKind,
  noticeText: string,
  coverTitle: string,
  coverText: string,
  message: string
): void {
  // Separate hosts, so a notice never replaces a cover.
  const HOST_ID =
    kind === 'notice' ? 'spartboard-focus-notice' : 'spartboard-focus-cover';
  document.getElementById(HOST_ID)?.remove();
  if (kind === 'none') return;
  const host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'closed' });
  const font = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const box = document.createElement('div');
  box.setAttribute('role', kind === 'cover' ? 'dialog' : 'status');
  if (kind === 'notice') {
    Object.assign(host.style, {
      position: 'fixed',
      top: '16px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '2147483647',
    });
    Object.assign(box.style, {
      background: '#1e293b',
      color: '#fff',
      font: `600 16px/1.4 ${font}`,
      padding: '12px 20px',
      borderRadius: '8px',
      boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
    });
    box.textContent = noticeText;
    root.append(box);
    document.documentElement.append(host);
    setTimeout(() => host.remove(), 6000);
    return;
  }
  Object.assign(host.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
  });
  Object.assign(box.style, {
    position: 'absolute',
    inset: '0',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '16px',
    padding: '24px',
    background: '#fff',
    color: '#0f172a',
    font: `400 18px/1.5 ${font}`,
    textAlign: 'center',
  });
  box.setAttribute('aria-modal', 'true');
  const title = document.createElement('h1');
  Object.assign(title.style, { margin: '0', font: `700 28px/1.3 ${font}` });
  title.textContent = coverTitle;
  const text = document.createElement('p');
  Object.assign(text.style, {
    margin: '0',
    maxWidth: '32em',
    color: '#475569',
  });
  text.textContent = coverText;
  const button = document.createElement('button');
  button.type = 'button';
  Object.assign(button.style, {
    font: `600 18px/1 ${font}`,
    padding: '14px 24px',
    border: '0',
    borderRadius: '8px',
    background: '#2d3f89',
    color: '#fff',
    cursor: 'pointer',
  });
  button.textContent = coverTitle;
  button.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: message });
  });
  // The button is the cover's only control; Tab and clicks must not leave focus on the page behind it.
  box.tabIndex = -1;
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    e.preventDefault();
    button.focus();
  });
  // Deferred and capped, so a page with its own focus trap can't ping-pong with it.
  let refocuses: number[] = [];
  box.addEventListener('focusout', (e) => {
    if (!host.isConnected || root.contains(e.relatedTarget as Node | null))
      return;
    const at = Date.now();
    refocuses = refocuses.filter((t) => at - t < 1000);
    if (refocuses.length >= 3) return;
    refocuses.push(at);
    queueMicrotask(() => {
      if (host.isConnected) button.focus();
    });
  });
  box.append(title, text, button);
  root.append(box);
  document.documentElement.append(host);
  button.focus();
}
