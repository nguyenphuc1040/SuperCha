import { isEn, t, locale } from './i18n.jsx';

/** 14:32 today, 26/11 14:32 on other days. */
export function clockTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' })} ${time}`;
}
export const fullTime = (ts) => (ts ? new Date(ts).toLocaleString(locale()) : '');

export const AGENT_META = {
  claude: { color: '#d97757', short: 'C', logo: './brand/agents/claude.svg', name: 'Claude Code' },
  codex: { color: '#10a37f', short: 'X', logo: './brand/agents/openai.svg', name: 'Codex' },
  antigravity: { color: '#4c8bf5', short: 'A', logo: './brand/agents/antigravity.svg', name: 'Antigravity' },
};

export const agentMeta = (name) => AGENT_META[name] ?? { color: '#a78bfa', short: String(name || '?').slice(0, 1).toUpperCase(), name };

export function modelName(models, agent, id) {
  if (!id) return t('Mặc định');
  return t(models[agent]?.find((m) => m.id === id)?.name ?? id);
}

export function timeAgo(ts) {
  if (!ts) return '';
  const s = Math.round((Date.now() - ts) / 1000);
  const en = isEn();
  if (s < 60) return en ? 'just now' : 'vừa xong';
  const [n, unit] = s < 3600 ? [Math.floor(s / 60), en ? 'min' : 'phút'] : s < 86400 ? [Math.floor(s / 3600), en ? 'h' : 'giờ'] : [Math.floor(s / 86400), en ? 'd' : 'ngày'];
  return en ? `${n} ${unit} ago` : `${n} ${unit} trước`;
}

export function resetIn(iso) {
  if (!iso) return '';
  const en = isEn();
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return en ? 'refreshed' : 'đã làm mới';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h >= 48) return en ? `refreshes in ${Math.round(h / 24)} days` : `làm mới sau ${Math.round(h / 24)} ngày`;
  if (en) return h ? `refreshes in ${h}h ${m}m` : `refreshes in ${m}m`;
  return h ? `làm mới sau ${h} giờ ${m} phút` : `làm mới sau ${m} phút`;
}
