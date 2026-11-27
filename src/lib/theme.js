// Color themes and the main (accent) color. Applied as CSS variables on <html>; the choice is
// saved in prefs and cached in localStorage so the window paints in the right colors at once.
export const THEMES = {
  dark: { vi: 'Tối', en: 'Dark', scheme: 'dark', vars: { bg: '#212121', side: '#171717', surface: '#2f2f2f', 'surface-2': '#383838', hover: '#2a2a2a', line: '#3a3a3a', 'line-strong': '#4a4a4a', text: '#ececec', 'text-2': '#d6d6d6', muted: '#9b9b9b', faint: '#6f6f6f' } },
  light: { vi: 'Sáng', en: 'Light', scheme: 'light', vars: { bg: '#ffffff', side: '#f5f5f6', surface: '#ececee', 'surface-2': '#e2e2e5', hover: '#f0f0f2', line: '#dcdce0', 'line-strong': '#c2c2c8', text: '#1d1d1f', 'text-2': '#3a3a3d', muted: '#66666c', faint: '#9a9aa1' } },
  midnight: { vi: 'Đêm xanh', en: 'Midnight', scheme: 'dark', vars: { bg: '#10151f', side: '#0b0f17', surface: '#1b2333', 'surface-2': '#232d40', hover: '#161d2a', line: '#283347', 'line-strong': '#36435c', text: '#e6ebf5', 'text-2': '#c4cce0', muted: '#8c97ae', faint: '#5e6981' } },
  oled: { vi: 'Đen tuyền', en: 'Black', scheme: 'dark', vars: { bg: '#000000', side: '#000000', surface: '#151515', 'surface-2': '#1d1d1d', hover: '#0f0f0f', line: '#262626', 'line-strong': '#383838', text: '#ededed', 'text-2': '#d0d0d0', muted: '#8f8f8f', faint: '#5f5f5f' } },
  mocha: { vi: 'Cà phê', en: 'Mocha', scheme: 'dark', vars: { bg: '#1f1b18', side: '#171412', surface: '#2c2622', 'surface-2': '#362f2a', hover: '#26211d', line: '#3c342e', 'line-strong': '#4d433b', text: '#efe6dc', 'text-2': '#d8cbbe', muted: '#a49484', faint: '#76695d' } },
  forest: { vi: 'Rừng', en: 'Forest', scheme: 'dark', vars: { bg: '#161c19', side: '#111613', surface: '#212a25', 'surface-2': '#29342e', hover: '#1b231f', line: '#2e3a33', 'line-strong': '#3d4b43', text: '#e5ede8', 'text-2': '#c6d3cb', muted: '#8a9a90', faint: '#5f6e65' } },
};

// 'default' keeps SuperCha's look: orange highlights with blue controls.
export const ACCENTS = [
  { id: 'default', vi: 'Mặc định', en: 'Default', accent: '#d97757', blue: '#4c8bf5' },
  { id: '#4c8bf5', vi: 'Xanh dương', en: 'Blue' },
  { id: '#8b5cf6', vi: 'Tím', en: 'Violet' },
  { id: '#ec4899', vi: 'Hồng', en: 'Pink' },
  { id: '#ef4444', vi: 'Đỏ', en: 'Red' },
  { id: '#f59e0b', vi: 'Vàng', en: 'Amber' },
  { id: '#10b981', vi: 'Xanh lá', en: 'Green' },
  { id: '#14b8a6', vi: 'Ngọc', en: 'Teal' },
];

const KEY = 'supercha-theme';
const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
let current = { theme: 'dark', accent: 'default' };

export function resolveTheme(theme) {
  if (theme === 'system') return media?.matches ? 'light' : 'dark';
  return THEMES[theme] ? theme : 'dark';
}

export function applyTheme({ theme = current.theme, accent = current.accent } = {}) {
  current = { theme, accent };
  const name = resolveTheme(theme);
  const t = THEMES[name];
  const root = document.documentElement;
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(`--${k}`, v);
  const preset = ACCENTS.find((a) => a.id === accent);
  const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent : null;
  root.style.setProperty('--accent', preset?.accent ?? color ?? ACCENTS[0].accent);
  root.style.setProperty('--blue', preset?.blue ?? color ?? ACCENTS[0].blue);
  // Default keeps the neutral send button; a chosen main color paints it.
  if (preset?.id === 'default' || (!preset && !color)) { root.style.removeProperty('--send-bg'); root.style.removeProperty('--send-fg'); }
  else { root.style.setProperty('--send-bg', color ?? preset.id); root.style.setProperty('--send-fg', '#fff'); }
  root.dataset.theme = name;
  root.style.colorScheme = t.scheme;
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* storage off */ }
  // Native title-bar buttons (minimize/maximize/close) follow the theme too.
  window.supercha?.setTitleBar?.({ color: t.vars.side, symbolColor: t.vars.muted }).catch?.(() => {});
}

/** Before the first render: last saved choice, so there is no flash of the dark theme. */
export function applyCachedTheme() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* ignore */ }
  applyTheme(saved ?? {});
  media?.addEventListener?.('change', () => { if (current.theme === 'system') applyTheme(); });
}
