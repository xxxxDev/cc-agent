import { lang } from './i18n.js';
import { ct } from './agent-i18n.js';

// The words of the two usage pages (pages/UsageStatsPage.vue, pages/AccountUsagePage.vue).
const zh = () => lang.value === 'zh-TW';
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export const RANGES = [7, 14, 30];
export const daysText = (n) => (zh() ? `${n} 天` : count(n, 'day', 'days'));
export const usedText = (n) => (zh() ? `用了 ${n} 天` : `used on ${daysText(n)}`);
export const messagesText = (n) => (zh() ? `${n} 則訊息` : count(n, 'message', 'messages'));
export const answersText = (n) => (zh() ? `完成 ${n} 次回覆` : count(n, 'answer', 'answers'));
export const workText = (minutes) => (zh() ? `處理 ${timeText(minutes)}` : `${timeText(minutes)} at work`);
export function timeText(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60, parts = zh() ? [`${h} 小時`, `${m} 分`] : [`${h} h`, `${m} min`];
  return (h ? (m ? parts : parts.slice(0, 1)) : parts.slice(1)).join(' ');
}
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// A day the server names, YYYY-MM-DD by its own clock.
export function dayText(date) {
  const now = new Date(), before = new Date(now); before.setDate(now.getDate() - 1);
  if (date === dayKey(now)) return ct('今天');
  if (date === dayKey(before)) return ct('昨天');
  const [, m, d] = date.split('-').map(Number);
  return `${m}/${d}`;
}
// Said while there is less behind the numbers than the range asks for.
export function sinceText(since, range) {
  const [y, m, d] = (since || '').split('-').map(Number);
  if (!y || Date.now() - new Date(y, m - 1, d) > range * 86400_000) return '';
  return zh() ? `使用時間從 ${m}/${d} 開始記錄。` : `Time in use has been noted since ${m}/${d}.`;
}
