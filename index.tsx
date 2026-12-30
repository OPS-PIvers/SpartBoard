import './utils/viewAsTab';
import './utils/devDriveWriteGuard';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { i18nReady } from './i18n';
import {
  handlePreloadError,
  loadOptionalChunk,
  notePageLeaving,
} from './utils/chunkLoadError';
import { installTranslateDomGuard } from './utils/translateDomGuard';
import { installSelectMenus } from './utils/selectMenu';
import { installDatePickers } from './utils/datePicker';
import { installSuggestionLists } from './utils/suggestionList';
import { LocalProdBanner } from './components/common/LocalProdBanner';
import { StudentContextMenuGuard } from './components/student/StudentContextMenuGuard';

window.addEventListener('vite:preloadError', handlePreloadError);
window.addEventListener('beforeunload', notePageLeaving);

void loadOptionalChunk(() => import('./utils/appSignals'))
  .then((m) => m.installAppSignals())
  .catch(() => undefined);
installTranslateDomGuard();
installSelectMenus();
installDatePickers();
installSuggestionLists();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Could not find root element');

const root = ReactDOM.createRoot(rootElement);
const isLocalProd =
  import.meta.env.DEV &&
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'spartboard';

void Promise.race([
  i18nReady.catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, 3000)),
]).then(() => {
  root.render(
    <React.StrictMode>
      {isLocalProd && <LocalProdBanner />}
      <App />
      <StudentContextMenuGuard />
    </React.StrictMode>
  );
});
