// Color themes and the main (accent) color. Applied as CSS variables on <html>; the choice is
// saved in prefs and cached in localStorage so the window paints in the right colors at once.
export const THEMES = {
  dark: { vi: 'Tối', en: 'Dark', scheme: 'dark', vars: { bg: '#212121', side: '#171717', surface: '#2f2f2f', 'surface-2': '#383838', hover: '#2a2a2a', line: '#3a3a3a', 'line-strong': '#4a4a4a', text: '#ececec', 'text-2': '#d6d6d6', muted: '#9b9b9b', faint: '#6f6f6f' } },
  light: { vi: 'Sáng', en: 'Light', scheme: 'light', vars: { bg: '#ffffff', side: '#f5f5f6', surface: '#ececee', 'surface-2': '#e2e2e5', hover: '#f0f0f2', line: '#dcdce0', 'line-strong': '#c2c2c8', text: '#1d1d1f', 'text-2': '#3a3a3d', muted: '#66666c', faint: '#9a9aa1' } },
  midnight: { vi: 'Đêm xanh', en: 'Midnight', scheme: 'dark', vars: { bg: '#10151f', side: '#0b0f17', surface: '#1b2333', 'surface-2': '#232d40', hover: '#161d2a', line: '#283347', 'line-strong': '#36435c', text: '#e6ebf5', 'text-2': '#c4cce0', muted: '#8c97ae', faint: '#5e6981' } },
  oled: { vi: 'Đen tuyền', en: 'Black', scheme: 'dark', vars: { bg: '#000000', side: '#000000', surface: '#151515', 'surface-2': '#1d1d1d', hover: '#0f0f0f', line: '#262626', 'line-strong': '#383838', text: '#ededed', 'text-2': '#d0d0d0', muted: '#8f8f8f', faint: '#5f5f5f' } },
  mocha: { vi: 'Cà phê', en: 'Mocha', scheme: 'dark', vars: { bg: '#1f1b18', side: '#171412', surface: '#2c2622', 'surface-2': '#362f2a', hover: '#26211d', line: '#3c342e', 'line-strong': '#4d433b', text: '#efe6dc', 'text-2': '#d8cbbe', muted: '#a49484', faint: '#76695d' } },
  forest: { vi: 'Rừng', en: 'Forest', scheme: 'dark', vars: { bg: '#161c19', side: '#111613', surface: '#212a25', 'surface-2': '#29342e', hover: '#1b231f', line: '#2e3a33', 'line-strong': '#3d4b43', text: '#e5ede8', 'text-2': '#c6d3cb', muted: '#8a9a90', faint: '#5f6e65' } },
  // CLI look: monospace everywhere (shapes in fx.css). Its colors come from the chosen terminal
  // palette below (green phosphor by default); the main color picker still sets the highlights.
  terminal: { vi: 'Terminal', en: 'Terminal', scheme: 'dark', accent: '#3ddc84', blue: '#5fd7ff', vars: { bg: '#07090a', side: '#0b0e0d', surface: '#111714', 'surface-2': '#18211c', hover: '#0f1512', line: '#1d2a23', 'line-strong': '#2a3d32', text: '#c8f7d4', 'text-2': '#a6dcb4', muted: '#6fa47f', faint: '#47705a' } },
};

// Color schemes of the Terminal theme (text + background), separate from the highlight color.
// accent / blue are what "Default" highlight means inside that scheme.
export const TERMINAL_PALETTES = [
  { id: 'green', vi: 'Phosphor xanh', en: 'Green phosphor', accent: '#3ddc84', blue: '#5fd7ff', vars: THEMES.terminal.vars },
  { id: 'amber', vi: 'Hổ phách', en: 'Amber', accent: '#ffb000', blue: '#ffd166', vars: { bg: '#0b0905', side: '#080603', surface: '#17120a', 'surface-2': '#1f180d', hover: '#120e07', line: '#2a2010', 'line-strong': '#3d2f17', text: '#ffd58a', 'text-2': '#f2bf63', muted: '#b8893f', faint: '#7a5c2c' } },
  { id: 'cyan', vi: 'Xanh băng', en: 'Ice cyan', accent: '#22d3ee', blue: '#7dd3fc', vars: { bg: '#05090c', side: '#03070a', surface: '#0b161c', 'surface-2': '#102029', hover: '#08121a', line: '#15303b', 'line-strong': '#1f4655', text: '#bdf4ff', 'text-2': '#8fe3f5', muted: '#5aa9bd', faint: '#3a7181' } },
  { id: 'mono', vi: 'Trắng đen', en: 'Mono', accent: '#e5e5e5', blue: '#a3a3a3', vars: { bg: '#0a0a0a', side: '#050505', surface: '#151515', 'surface-2': '#1d1d1d', hover: '#101010', line: '#262626', 'line-strong': '#3a3a3a', text: '#e8e8e8', 'text-2': '#c8c8c8', muted: '#8a8a8a', faint: '#5c5c5c' } },
  { id: 'synth', vi: 'Synthwave', en: 'Synthwave', accent: '#ff4fd8', blue: '#7ee8fa', vars: { bg: '#0d0717', side: '#08040f', surface: '#1a0f2b', 'surface-2': '#241538', hover: '#130a20', line: '#2d1a45', 'line-strong': '#422763', text: '#f3d9ff', 'text-2': '#e0b3ff', muted: '#a77bc7', faint: '#6f4d8a' } },
  { id: 'red', vi: 'Báo động', en: 'Red alert', accent: '#ff4d4d', blue: '#ff9f80', vars: { bg: '#0c0505', side: '#080303', surface: '#1a0b0b', 'surface-2': '#241010', hover: '#130808', line: '#331515', 'line-strong': '#4a1f1f', text: '#ffc9c2', 'text-2': '#f5a59b', muted: '#b86a60', faint: '#7a4440' } },
];

// ---- user-made terminal colors: { id: 'c-…', name, bg, text, accent } saved in prefs.termCustom ----
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** a mixed toward b by t (0..1), as #rrggbb */
const mix = (a, b, t) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * t).toString(16).padStart(2, '0')).join('');
const isHex = (v) => /^#[0-9a-f]{6}$/i.test(v);
/** Readable text on a colored fill: dark on light colors (mono / pale custom accents), white otherwise. */
const onColor = (bg) => {
  if (!isHex(bg)) return '#fff';
  const [r, g, b] = hex(bg).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#111111' : '#ffffff';
};
export const isCustomPalette = (p) => p && /^c-[a-z0-9]{4,16}$/.test(p.id) && isHex(p.bg) && isHex(p.text) && isHex(p.accent);
/** The full variable set of a custom palette, derived from its three colors. */
export function customPalette({ id, name, bg, text, accent }) {
  return {
    id, vi: name, en: name, custom: true, accent, blue: mix(accent, '#ffffff', 0.35),
    vars: { bg, side: mix(bg, '#000000', 0.35), surface: mix(bg, text, 0.07), 'surface-2': mix(bg, text, 0.11), hover: mix(bg, text, 0.045), line: mix(bg, text, 0.15), 'line-strong': mix(bg, text, 0.24), text, 'text-2': mix(text, bg, 0.15), muted: mix(text, bg, 0.42), faint: mix(text, bg, 0.62) },
  };
}
const terminalPalette = (id, custom = current.termCustom) =>
  TERMINAL_PALETTES.find((p) => p.id === id) ?? (custom ?? []).filter(isCustomPalette).map(customPalette).find((p) => p.id === id) ?? TERMINAL_PALETTES[0];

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
let current = { theme: 'dark', accent: 'default', fx: 'full', term: 'green', termCustom: [] };

export function resolveTheme(theme) {
  if (theme === 'system') return media?.matches ? 'light' : 'dark';
  return THEMES[theme] ? theme : 'dark';
}

export const FX_LEVELS = [
  { id: 'full', vi: 'Đầy đủ', en: 'Full' },
  { id: 'subtle', vi: 'Nhẹ', en: 'Subtle' },
  { id: 'off', vi: 'Tắt', en: 'Off' },
];

export function applyTheme({ theme = current.theme, accent = current.accent, fx = current.fx, term = current.term, termCustom = current.termCustom } = {}) {
  const customs = Array.isArray(termCustom) ? termCustom.filter(isCustomPalette) : [];
  current = { theme, accent, fx: FX_LEVELS.some((f) => f.id === fx) ? fx : 'full', term: terminalPalette(term, customs).id, termCustom: customs };
  const name = resolveTheme(theme);
  const t = name === 'terminal' ? { ...THEMES.terminal, ...terminalPalette(current.term) } : THEMES[name];
  const root = document.documentElement;
  for (const [k, v] of Object.entries(t.vars)) root.style.setProperty(`--${k}`, v);
  const preset = ACCENTS.find((a) => a.id === accent);
  const color = /^#[0-9a-f]{6}$/i.test(accent) ? accent : null;
  const isDefault = preset?.id === 'default' || (!preset && !color);
  // A theme can bring its own default main color (Terminal: phosphor green).
  const base = isDefault && t.accent ? { accent: t.accent, blue: t.blue ?? t.accent } : null;
  const accentColor = base?.accent ?? preset?.accent ?? color ?? ACCENTS[0].accent;
  const blueColor = base?.blue ?? preset?.blue ?? color ?? ACCENTS[0].blue;
  root.style.setProperty('--accent', accentColor);
  root.style.setProperty('--blue', blueColor);
  root.style.setProperty('--on-accent', onColor(accentColor));
  root.style.setProperty('--on-blue', onColor(blueColor));
  // Default keeps the neutral send button; a chosen main color paints it.
  if (preset?.id === 'default' || (!preset && !color)) { root.style.removeProperty('--send-bg'); root.style.removeProperty('--send-fg'); }
  else { root.style.setProperty('--send-bg', color ?? preset.id); root.style.setProperty('--send-fg', onColor(color ?? preset.id)); }
  root.dataset.theme = name;
  if (name === 'terminal') root.dataset.term = current.term; else delete root.dataset.term;
  root.dataset.fx = current.fx; // UI effects level, read by fx.css
  root.style.colorScheme = t.scheme;
  try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* storage off */ }
  // Native title-bar buttons (minimize/maximize/close) follow the theme too.
  window.supercha?.setTitleBar?.({ color: t.vars.side, symbolColor: t.vars.muted }).catch?.(() => {});
  // Android app: status bar takes the title-bar color, the navigation bar the page color.
  try { window.SuperChaAndroid?.setBarColors?.(t.vars.side, t.vars.bg, t.scheme === 'light'); } catch { /* older app */ }
}

/** Before the first render: last saved choice, so there is no flash of the dark theme. */
export function applyCachedTheme() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* ignore */ }
  applyTheme(saved ?? {});
  media?.addEventListener?.('change', () => { if (current.theme === 'system') applyTheme(); });
}
