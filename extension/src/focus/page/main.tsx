import { createRoot } from 'react-dom/client';
import { browserLanguage, FocusPage, pageMode } from './FocusPage';
import { coverCopyFor } from '../pageNotice';
import css from './focus.css?inline';
import { loadLexend } from '../../fonts';

const style = document.createElement('style');
style.textContent = css;
document.head.append(style);
loadLexend();
if (pageMode(window.location.search) === 'parked')
  document.title = coverCopyFor(browserLanguage()).parkedTitle;

const root = document.getElementById('root');
if (root) createRoot(root).render(<FocusPage />);
