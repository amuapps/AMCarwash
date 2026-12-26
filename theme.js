// Mode terang / gelap — AM Doorsmeer · Copyright © SRISP 2026
const KEY = 'am_theme';
export const currentTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
export function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(KEY, t); } catch {}
  document.querySelectorAll('img[data-logo]').forEach((i) => { i.src = t === 'light' ? 'logo-light.png' : 'logo-dark.png'; });
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#f2f1ee' : '#3a3531');
}
export function setupTheme() {
  applyTheme(currentTheme());
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-theme-toggle]')) applyTheme(currentTheme() === 'light' ? 'dark' : 'light');
  });
}
