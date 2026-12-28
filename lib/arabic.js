const UTHMANI_MARKS_RE = /[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const LEADING_MARKS_RE = /^[\u0640\u064B-\u065F\u0670\u06D6-\u06ED]+/;
const ARABIC_BASE_LETTER_RE = /[\u0621-\u064A\u0671]/;

export function cleanArName(name) {
  if (!name) return '';
  return name.replace(/^سُورَةُ\s*/g, '').replace(/^سورة\s*/g, '').trim();
}

export function cleanEnName(name) {
  if (!name) return '';
  let s = name.replace(/^surah\s+/i, '').trim();
  s = s.replace(/^(Al|An|At|As|Az|Ad|Ar|Ash|Ath|Aa|Al-)\b[- ]?/i, '');
  s = s.replace(/^(Al|An|At|As|Az|Ad|Ar|Ash|Ath)-/i, '');
  return s.trim();
}

export function removeArabicDiacritics(text) {
  if (!text) return '';
  return text
    .replace(UTHMANI_MARKS_RE, '')
    .replace(/\u0671/g, '\u0627')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArabicSearch(text) {
  return removeArabicDiacritics(text)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

export function matchesSurahQuery(surah, rawQuery) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  if (!surah) return false;
  if (String(surah.n) === q) return true;
  if ((surah.name || '').toLowerCase().includes(q)) return true;
  if (cleanEnName(surah.name).toLowerCase().includes(q)) return true;
  if ((surah.en || '').toLowerCase().includes(q)) return true;
  if ((surah.ar || '').includes(q)) return true;
  const normalizedQuery = normalizeArabicSearch(q);
  if (!normalizedQuery) return false;
  return normalizeArabicSearch(surah.ar).includes(normalizedQuery);
}

export function getFirstLetterHint(text) {
  if (!text) return '';
  return text
    .trim()
    .split(/\s+/)
    .map(word => word.replace(LEADING_MARKS_RE, ''))
    .filter(word => ARABIC_BASE_LETTER_RE.test(word))
    .map(word => `${word.charAt(0)}…`)
    .join(' ');
}
