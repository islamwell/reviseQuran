// Shared by the browser and API. Account/session fields are never progress data.
export const PROGRESS_KEYS = ['memorized', 'stats', 'logs', 'streak', 'lastDay', 'today',
  'dailyGoal', 'cycleDays', 'onboarded', 'theme', 'zoom', 'arabicFont', 'arabicFontSize',
  'englishFontSize', 'qari', 'testMode', 'reminders'];
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const text = (v, max) => typeof v === 'string' && v.length <= max;
function requireValue(condition) { if (!condition) throw new Error('Invalid progress backup'); }
export function validateProgress(input) {
  requireValue(record(input) && record(input.memorized) && record(input.stats) && Array.isArray(input.logs));
  const output = {};
  for (const key of PROGRESS_KEYS) if (Object.hasOwn(input, key)) output[key] = input[key];
  requireValue(Object.keys(input.memorized).length <= 52 && Object.keys(input.stats).length <= 1048 && input.logs.length <= 5000);
  for (const [key, value] of Object.entries(input.memorized)) requireValue(/^(?:6[3-9]|[7-9]\d|10\d|11[0-4])$/.test(key) && typeof value === 'boolean');
  for (const [key, tracks] of Object.entries(input.stats)) {
    requireValue(/^(?:6[3-9]|[7-9]\d|10\d|11[0-4]):\d{1,3}$/.test(key) && record(tracks));
    requireValue(Object.keys(tracks).every(track => track === 'a' || track === 'm'));
    for (const v of Object.values(tracks)) {
      if (v === null) continue;
      requireValue(record(v) && integer(v.lvl, 1, 3) && typeof v.iv === 'number' && Number.isFinite(v.iv) && v.iv >= 0 && v.iv <= 3650 && integer(v.last, 0, 8640000000000000));
    }
  }
  for (const log of input.logs) {
    requireValue(record(log) && text(log.who, 200) && text(log.notes, 4000));
    if (log.id !== undefined) requireValue(text(log.id, 100) && /^[a-zA-Z0-9_-]+$/.test(log.id));
    if (log.timestamp !== undefined) requireValue(integer(log.timestamp, 0, 8640000000000000));
    if (log.count !== undefined) requireValue(integer(log.count, 1, 100000));
    if (log.date !== undefined) requireValue(text(log.date, 100));
    if (log.isoDate !== undefined) requireValue(text(log.isoDate, 10) && /^\d{4}-\d{2}-\d{2}$/.test(log.isoDate) && Number.isFinite(Date.parse(log.isoDate)));
  }
  for (const key of ['streak', 'dailyGoal', 'cycleDays']) if (input[key] !== undefined) requireValue(integer(input[key], key === 'streak' ? 0 : 1, 100000));
  if (input.lastDay !== undefined) requireValue(input.lastDay === null || text(input.lastDay, 40));
  if (input.today !== undefined) requireValue(record(input.today) && text(input.today.day, 40) && integer(input.today.done, 0, 1000000));
  if (input.onboarded !== undefined) requireValue(typeof input.onboarded === 'boolean');
  if (input.theme !== undefined) requireValue(['dark', 'light'].includes(input.theme));
  if (input.zoom !== undefined) requireValue(typeof input.zoom === 'number' && input.zoom >= .5 && input.zoom <= 3);
  for (const key of ['arabicFontSize', 'englishFontSize']) if (input[key] !== undefined) requireValue(['small', 'medium', 'large', 'xlarge'].includes(input[key]));
  if (input.arabicFont !== undefined) requireValue(["'Scheherazade New', serif", "'Amiri', serif", "'Noto Naskh Arabic', serif", "'Lateef', serif"].includes(input.arabicFont));
  if (input.qari !== undefined) requireValue(['Alafasy_128kbps', 'Husary_128kbps', 'Abdul_Basit_Murattal_192kbps', 'Minshawy_Murattal_128kbps', 'Abu_Bakr_Ash-Shaatree_128kbps'].includes(input.qari));
  if (input.testMode !== undefined) requireValue(['full', 'first_letter', 'pure'].includes(input.testMode));
  if (input.reminders !== undefined) requireValue(record(input.reminders) && typeof input.reminders.enabled === 'boolean' && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.reminders.time) && (input.reminders.lastFired == null || text(input.reminders.lastFired, 40)));
  return structuredClone(output);
}
export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
}
