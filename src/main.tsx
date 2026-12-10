import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getLang, loadLang } from './i18n';
import { App } from './ui/App';
import { initTheme } from './ui/theme';
import './ui/styles.css';

// Links from QR stickers and emails arrive as query parameters on the root (they work
// whatever the web server does with paths); the app itself uses hash routes.
const q = new URLSearchParams(location.search);
const route = q.get('t')
  ? `/t/${encodeURIComponent(q.get('t')!)}`
  : q.get('c')
    ? `/c/${encodeURIComponent(q.get('c')!)}`
    : q.get('e')
    ? `/e/${encodeURIComponent(q.get('e')!)}${q.get('i') ? `?i=${encodeURIComponent(q.get('i')!)}` : ''}`
    : q.get('verify')
    ? `/verify?token=${encodeURIComponent(q.get('verify')!)}`
    : q.get('reset')
      ? `/reset?token=${encodeURIComponent(q.get('reset')!)}`
      : null;
if (route) history.replaceState(null, '', `/#${route}`);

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
