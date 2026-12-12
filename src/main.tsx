import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getLang, loadLang } from './i18n';
import { reloadOnNewVersion } from './newVersion';
import { App } from './ui/App';
import { routeOf } from './ui/links';
import { rememberSource } from './ui/source';
import { initTheme } from './ui/theme';
import './ui/styles/index.css';

// Links from QR stickers and emails arrive as query parameters on the root (they work
// whatever the web server does with paths); the app itself uses hash routes.
rememberSource(location.search);
const route = routeOf(location.search);
if (route) history.replaceState(null, '', `/#${route}`);

reloadOnNewVersion();
document.documentElement.lang = getLang();
initTheme();

// Only the language in use is downloaded; render once it is here (or failed to arrive).
void loadLang(getLang())
  .catch(() => undefined)
  .then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
