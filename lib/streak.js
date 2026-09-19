export function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function normalizeDay(value) {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : localDateKey(parsed);
}
export function updateStreak(state, completed = false, now = new Date()) {
  const before = JSON.stringify([state.today,state.streak,state.lastDay]);
  const today = localDateKey(now), yesterdayDate = new Date(now);
  yesterdayDate.setDate(yesterdayDate.getDate()-1);
  const yesterday = localDateKey(yesterdayDate);
  state.lastDay = normalizeDay(state.lastDay);
  state.today = normalizeDay(state.today?.day) === today ? {...state.today,day:today} : {day:today,done:0};
  if (state.lastDay !== today && state.lastDay !== yesterday) state.streak = 0;
  if (completed) {
    if (state.lastDay !== today) state.streak = state.lastDay === yesterday ? state.streak + 1 : 1;
    state.lastDay = today;
    state.today.done++;
  }
  return before !== JSON.stringify([state.today,state.streak,state.lastDay]);
}
