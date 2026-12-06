// A working widget Frame of the sketch canvas in a Claude chat: sample data, offline, no sign-in.
import ReactDOM from 'react-dom/client';
import '@/index.css';
import { i18nReady } from '@/i18n';
import { installSelectMenus } from '@/utils/selectMenu';
import { installDatePickers } from '@/utils/datePicker';
import { installSuggestionLists } from '@/utils/suggestionList';
import { PlaygroundWidgetPage } from '@/components/playground/workingWidget/PlaygroundWidgetPage';

installSelectMenus();
installDatePickers();
installSuggestionLists();

const root = document.getElementById('root');
if (root) {
  void Promise.race([
    i18nReady.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]).then(() => {
    ReactDOM.createRoot(root).render(
      <PlaygroundWidgetPage adminCheck={false} />
    );
  });
}
