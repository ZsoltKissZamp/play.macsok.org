import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getLang, loadLang } from './i18n';
import { refreshMe } from './api';
import { reloadOnNewVersion } from './app/newVersion';
import { App, loadAhead } from './app/App';
import { routeOf } from './app/links';
import { rememberSource } from './app/source';
import { initTheme } from './app/theme';
import { dropOldDrafts } from './ui/lib/draftStore';
import './ui/styles/index.css';

// Links from QR stickers and emails arrive as query parameters on the root (they work
// whatever the web server does with paths); the app itself uses hash routes.
rememberSource(location.search);
const route = routeOf(location.search);
if (route) history.replaceState(null, '', `/#${route}`);

reloadOnNewVersion();
loadAhead(location.hash);
dropOldDrafts();
document.documentElement.lang = getLang();
initTheme();

// Who is logged in: asked together with the language, not after it.
const me = refreshMe().catch(() => undefined);

// Only the language in use is downloaded; render once it is here (or failed to arrive).
void loadLang(getLang())
  .catch(() => undefined)
  .then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App me={me} />
      </StrictMode>,
    ),
  );
