// Runs before first paint so the page never flashes the wrong theme.
(() => {
  let t = null;
  try { t = localStorage.getItem('dl-theme'); } catch {}
  if (t !== 'dark' && t !== 'light') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
})();
