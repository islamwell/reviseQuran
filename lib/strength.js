export const WEAK_LIMIT = 50;
export const STRONG_LIMIT = 80;
export const RATING_SCALE = [
  { level: 1, label: 'Weak', icon: '🔴', pct: 10, iv: 1, class: 'lvl-weak', color: '#e05656' },
  { level: 2, label: 'Medium', icon: '🟡', pct: 60, iv: 4, class: 'lvl-medium', color: '#eab308' },
  { level: 3, label: 'Strong', icon: '🟢', pct: 100, iv: 14, class: 'lvl-strong', color: '#167566' }
];
export function ratingToStrength(level) { return RATING_SCALE.find(r => r.level === level)?.pct ?? 0; }
export function strengthToRating(strength) {
  if (strength == null || strength < WEAK_LIMIT) return 1;
  return strength < STRONG_LIMIT ? 2 : 3;
}
export function trackStrength(stat, now = Date.now()) {
  if (!stat?.last) return null;
  const elapsed = Math.max(0, (now - stat.last) / 86400000);
  return Math.max(0, Math.min(100, Math.round(ratingToStrength(stat.lvl) * Math.exp(-elapsed / Math.max(stat.iv, .1)))));
}
export function combinedStrength(tracks, now = Date.now()) {
  const values = ['a', 'm'].map(track => trackStrength(tracks?.[track], now)).filter(v => v !== null);
  return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
}
export function surahRollup(surah, stats, known, now = Date.now()) {
  const total = surah?.ayahs?.length || 0;
  let memCount = 0, sum = 0, ratedCount = 0, weakCount = 0, medCount = 0, strongCount = 0, unratedCount = 0;
  for (let idx = 0; idx < total; idx++) {
    const tracks = stats[`${surah.n}:${idx}`];
    const strength = combinedStrength(tracks, now);
    if (!known && !tracks?.a && !tracks?.m) continue;
    memCount++;
    if (strength === null) { unratedCount++; continue; }
    sum += strength; ratedCount++;
    const level = strengthToRating(strength);
    if (level === 1) weakCount++; else if (level === 2) medCount++; else strongCount++;
  }
  const avgStr = ratedCount ? Math.round(sum / ratedCount) : 0;
  return { total, memCount, ratedCount, pct: total ? Math.round(memCount / total * 100) : 0, avgStr,
    weakCount, medCount, strongCount, unratedCount,
    status: !memCount ? 'Not Started' : memCount === total ? 'Complete' : 'Partial',
    strengthClass: !memCount ? '' : !ratedCount ? 'card-unrated cell-unrated' : avgStr >= STRONG_LIMIT ? 'card-strong cell-strong' : avgStr >= WEAK_LIMIT ? 'card-medium cell-medium' : 'card-weak cell-weak' };
}
export function isTrackCycleOverdue(stat, cycleDays = 30, now = Date.now()) {
  if (!stat?.last) return true;
  return (now - stat.last) >= Math.max(1, cycleDays) * 86400000;
}
export function isVerseCycleOverdue(tracks, cycleDays = 30, mode = 'dual', now = Date.now()) {
  if (mode === 'arabic') return isTrackCycleOverdue(tracks?.a, cycleDays, now);
  if (mode === 'meaning') return isTrackCycleOverdue(tracks?.m, cycleDays, now);
  const last = Math.max(tracks?.a?.last || 0, tracks?.m?.last || 0);
  if (!last) return true;
  return (now - last) >= Math.max(1, cycleDays) * 86400000;
}
export function compareRevisionPriority(a, b) {
  if (!!a.overdue !== !!b.overdue) return a.overdue ? -1 : 1;
  if ((a.combined ?? 0) !== (b.combined ?? 0)) return (a.combined ?? 0) - (b.combined ?? 0);
  return (a.lastReviewed || 0) - (b.lastReviewed || 0);
}
