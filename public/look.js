// The remembered look, before the app is here (src/app/theme.ts does it from then on).
try {
  var look = localStorage.getItem('play_theme') || 'system';
  document.documentElement.dataset.theme = look !== 'system' ? look : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
} catch (e) {
  // No storage: the light one.
}
